#!/usr/bin/env node
// Bilak buralishi va uxlash qo'li ↔ stol old cheti (fix-type-wrist), faqat raqamlar. Kadrlar uchun — hand-shots.js.
//   node tools/qa/wrist-probe.js <port> ["<query>"] [--frames 24] [--gap 150]
// Statik server repo ildizidan (python3 -m http.server <port>), harness prototype/scene-dev.html. Query masalan
//   "n=20&states=busy&hud=0&labels=0" (yozish) yoki "n=20&states=off&hud=0&labels=0&chars=ubc" (uxlash).
// Har xodim × qo'l, <frames> kadr (har <gap> ms):
//   tw    — kaftning lowerarm'ga nisbatan buralishi (bind pozadan, bilak o'qi atrofida; hand-shots.js twist) — median/max
//   lo    — lowerarm'ning o'z bind pozasidan buralishi (o'sha o'q) — max
//   drift — birinchi va oxirgi kadr tw farqi (yig'ilib borayotgan buralish); FLAG faqat chap qo'lda (o'ng sichqonchaga o'tadi)
//   off/idle holatda: edge — kaft/barmoq cho'qqilari (LOD0 CPU skin, dominant suyak hand/barmoq) ichida stol old chetidan
//   (H.deskFront, root lokal z) eng uzoq kirgani, mm (> 0 — stol plitasi ostida) va shunday cho'qqilar soni;
//   lr — chap va o'ng barmoq bo'g'inlari orasidagi eng kichik masofa, mm.
// FLAG (exit 1): busy — tw median > 45 yoki max > 50, lo max > 70, |drift| > 2; off/idle — edge > 1 mm, lr < 5 mm.
const { chromium } = require(process.env.QA_PLAYWRIGHT || "/home/everlast/.local/share/mcp-servers/node_modules/playwright");
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); if (i < 0) return d; const v = args[i + 1]; args.splice(i, 2); return v; };
const frames = +opt("--frames", 24), gap = +opt("--gap", 150);
const LIM = { twMed: +(process.env.WP_TW_MED || 45), twMax: +(process.env.WP_TW_MAX || 50), lo: +(process.env.WP_LO || 70), drift: 2, edgeMM: 1, lrMM: 5 };
const [port, q = "n=12&states=busy&hud=0&labels=0"] = args;
if (!port) { console.error("kerak: <port> [query] [--frames 24] [--gap 150]"); process.exit(2); }
if (["7788", "7799"].includes(String(port))) { console.error("7788/7799 taqiq"); process.exit(2); }

(async () => {
  const b = await chromium.launch({ executablePath: process.env.QA_CHROME || "/usr/bin/google-chrome", headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: 900, height: 600 } }); const errs = [];
  p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await p.goto(`http://127.0.0.1:${port}/prototype/scene-dev.html?${q}`, { waitUntil: "load" });
  await p.waitForFunction(() => window.__ready && [...window.__scene._debug.agents.ents.values()].every((e) => e.H), null, { timeout: 180000 });
  await p.evaluate(() => { for (const e of window.__scene._debug.agents.ents.values()) { e.H.setLod(0); e.H.setLod = () => {}; } });
  await p.waitForTimeout(6000);   // o'tish animatsiyalari tugasin

  const sample = (withMesh) => p.evaluate((withMesh) => {
    const THREE = window.__THREE, D = window.__scene._debug, out = [];
    window.__scene.invalidate();
    // swing-twist: q ning ax atrofidagi komponenti, grad
    const twistDeg = (q, ax) => {
      const pr = ax.clone().multiplyScalar(ax.dot(new THREE.Vector3(q.x, q.y, q.z)));
      const tq = new THREE.Quaternion(pr.x, pr.y, pr.z, q.w).normalize();
      return 2 * Math.acos(Math.min(1, Math.abs(tq.w))) * 180 / Math.PI;
    };
    for (const e of D.agents.ents.values()) {
      const H = e.H; if (!H) continue;
      H.root.updateMatrixWorld(true);
      const row = { role: e.role, state: e.state, kind: H.kind || "ubc", female: !!H.female, build: e.look && e.look.build, outfit: e.look && e.look.outfit, sd: {} };
      const inv = new THREE.Matrix4().copy(H.root.matrixWorld).invert();
      const joints = { l: [], r: [] };
      for (const sd of ["l", "r"]) {
        const h = H.bones["hand_" + sd], lo = H.bones["lowerarm_" + sd];
        const rh = h && H.rest.get(h), rl = lo && H.rest.get(lo);
        if (!rh || !rl) continue;
        const ax = h.position.clone().normalize();
        const tw = twistDeg(h.quaternion.clone().multiply(rh.clone().invert()), ax);
        const lt = twistDeg(rl.clone().invert().multiply(lo.quaternion), ax);
        row.sd[sd] = { tw, lo: lt, edge: null, nEdge: 0 };
        for (const f of ["thumb", "index", "middle", "ring", "pinky"]) for (const j of ["01", "02", "03", "04_leaf"]) {
          const bn = H.bones[`${f}_${j}_${sd}`]; if (bn) joints[sd].push(bn.getWorldPosition(new THREE.Vector3()));
        }
      }
      let lr = Infinity;
      for (const a of joints.l) for (const c of joints.r) lr = Math.min(lr, a.distanceTo(c));
      row.lr = lr === Infinity ? null : lr * 1000;
      if (withMesh && Number.isFinite(H.deskFront)) {
        const re = /^(hand|thumb|index|middle|ring|pinky)_.*_?([lr])$/;
        H.root.traverse((o) => {
          if (!o.isSkinnedMesh || !o.visible) return;
          const g = o.geometry, pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
          if (!pos || !si) return;
          const bones = o.skeleton.bones, v = new THREE.Vector3();
          for (let i = 0; i < pos.count; i++) {
            let best = -1, bw = 0;
            for (let c = 0; c < 4; c++) { const w = sw.getComponent(i, c); if (w > bw) { bw = w; best = si.getComponent(i, c); } }
            const m = bones[best] && re.exec(bones[best].name); if (!m) continue;
            v.fromBufferAttribute(pos, i); o.applyBoneTransform(i, v); o.localToWorld(v); v.applyMatrix4(inv);
            const s = row.sd[m[2]]; if (!s) continue;
            const mm = (v.z - H.deskFront) * 1000;
            if (s.edge === null || mm > s.edge) s.edge = mm;
            if (mm > 1) s.nEdge++;
          }
        });
      }
      out.push(row);
    }
    return out;
  }, withMesh);

  const series = [];
  for (let f = 0; f < frames; f++) { series.push(await sample(f === 0 || f === frames - 1)); await p.waitForTimeout(gap); }
  await b.close();

  const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN; };
  const r1 = (x) => (x == null || !Number.isFinite(x) ? "-" : Math.round(x));
  let flags = 0;
  const flag = (m) => { flags++; console.log("FLAG " + m); };
  for (let k = 0; k < series[0].length; k++) {
    const rows = series.map((s) => s[k]), a = rows[0], last = rows[rows.length - 1];
    const sit = a.state === "off" || a.state === "idle";
    const parts = [];
    for (const sd of ["l", "r"]) {
      if (!a.sd[sd]) continue;
      const tws = rows.map((r) => r.sd[sd] && r.sd[sd].tw).filter(Number.isFinite), los = rows.map((r) => r.sd[sd] && r.sd[sd].lo).filter(Number.isFinite);
      const m = med(tws), mx = Math.max(...tws), lmx = Math.max(...los), drift = last.sd[sd].tw - a.sd[sd].tw;
      const edge = Math.max(a.sd[sd].edge ?? -Infinity, last.sd[sd].edge ?? -Infinity), nEdge = Math.max(a.sd[sd].nEdge, last.sd[sd].nEdge);
      parts.push(`${sd.toUpperCase()} tw ${r1(m)}/${r1(mx)}° lo ${r1(lmx)}° drift ${r1(drift)}°${sit && Number.isFinite(edge) ? ` edge ${r1(edge)}mm(${nEdge})` : ""}`);
      const id = `${a.role} ${a.kind}${a.female ? "F" : "M"} ${a.build || ""}/${a.outfit || ""} ${a.state} ${sd}`;
      if (a.state === "busy") {
        if (m > LIM.twMed || mx > LIM.twMax) flag(`${id}: kaft buralishi median ${r1(m)}° max ${r1(mx)}° (≤ ${LIM.twMed}/${LIM.twMax})`);
        if (lmx > LIM.lo) flag(`${id}: lowerarm buralishi ${r1(lmx)}° (≤ ${LIM.lo})`);
        if (sd === "l" && Math.abs(drift) > LIM.drift) flag(`${id}: buralish drift ${r1(drift)}° ${frames} kadrda`);
      }
      if (sit && Number.isFinite(edge) && edge > LIM.edgeMM) flag(`${id}: kaft/barmoq stol old chetidan ${r1(edge)} mm ichkarida (${nEdge} cho'qqi)`);
    }
    const lr = Math.min(...rows.map((r) => r.lr ?? Infinity));
    if (sit && lr < LIM.lrMM) flag(`${a.role} ${a.kind}${a.female ? "F" : "M"} ${a.state}: chap va o'ng barmoqlar ${r1(lr)} mm (≥ ${LIM.lrMM})`);
    console.log(`  ${a.role.padEnd(24)} ${(a.kind + (a.female ? "F" : "M")).padEnd(5)} ${String(a.build || "").padEnd(6)} ${String(a.outfit || "").padEnd(8)} ${a.state.padEnd(7)} ${parts.join(" | ")}${sit ? ` lr ${r1(lr)}mm` : ""}`);
  }
  if (errs.length) { console.log("XATO sahifa: " + errs.join(" | ")); flags++; }
  console.log(`NATIJA: ${flags ? flags + " FLAG" : "OK"} (${series[0].length} xodim, ${frames} kadr)`);
  process.exit(flags ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
