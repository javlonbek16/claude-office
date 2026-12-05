#!/usr/bin/env node
// Idle pozalari: qo'l ↔ bosh/bo'yin kesishuvi (test-plan VIS-08). Harness prototype/scene-dev.html, barcha xodimlar idle.
//   node tools/qa/pose-probe.js <port> [n=20] [poza=0,1,2] [skrinshot-prefiks] [qo'shimcha query, masalan "ow=../public/models/ow/ow2-lod0.glb"]
// Har xodim × har poza: qo'l (bilak, kaft, barmoq bo'g'inlari + oraliq nuqtalar) va bilak (lowerarm) nuqtalari uchun
// eng yaqin bosh/bo'yin cho'qqisigacha ishorali masofa (cho'qqi normali bo'yicha; < 0 — ichida). Bosh/bo'yin = dominant
// suyagi Head yoki neck_01 bo'lgan tana va kiyim cho'qqilari (soch hisobga olinmaydi). FLAG: ichkarilik > 4 mm.
// Iyak pozasida (2) qo'shimcha: kaft tepasi (mushtning eng yuqori nuqtasi) iyak ostidan qancha (mm, + — pastda).
const { chromium } = require(process.env.QA_PLAYWRIGHT || "/home/everlast/.local/share/mcp-servers/node_modules/playwright");
const [port, n = "20", poses = "0,1,2", shot = "", extra = ""] = process.argv.slice(2);
if (!port) { console.error("kerak: <port> [n] [pozalar] [skrinshot-prefiks]"); process.exit(2); }
const TOL = 0.004;

(async () => {
  const b = await chromium.launch({ executablePath: process.env.QA_CHROME || "/usr/bin/google-chrome", headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } }); const errs = [];
  p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  const states = Array(+n).fill("idle").join(",");
  await p.goto(`http://127.0.0.1:${port}/prototype/scene-dev.html?n=${n}&hud=0&labels=0&states=${states}${extra ? "&" + extra : ""}`, { waitUntil: "load" });
  await p.waitForFunction(() => window.__ready && [...window.__scene._debug.agents.ents.values()].every((e) => e.H), null, { timeout: 180000 });
  await p.waitForTimeout(3000);
  let flags = 0;
  for (const k of poses.split(",").map(Number)) {
    await p.evaluate((k) => { for (const e of window.__scene._debug.agents.ents.values()) { e.persona.idle = k; if (e.idle) Object.assign(e.idle, { pose: k, from: k, k: 1, next: Infinity }); } window.__scene.invalidate(); }, k);
    await p.waitForTimeout(2500);
    const rows = await p.evaluate(() => {
      const THREE = window.__THREE;
      const out = [];
      for (const e of window.__scene._debug.agents.ents.values()) {
        const H = e.H; if (!H) continue;
        H.setLod(0);                                  // to'liq mesh (uzoq kadrda LOD1 — bosh ~200 cho'qqi)
        H.root.updateMatrixWorld(true);
        const V = (o) => o.getWorldPosition(new THREE.Vector3());
        // bosh/bo'yin cho'qqilari (tana + kiyim, soch emas)
        const pts = [], nrm = [], src = [];
        H.root.traverse((o) => {
          if (!o.isSkinnedMesh || !o.visible || /hair|soch/i.test(o.name + " " + (o.material && o.material.name))) return;
          const g = o.geometry, pos = g.attributes.position, sn = g.attributes.normal, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
          if (!pos || !si) return;
          const bones = o.skeleton.bones;
          for (let i = 0; i < pos.count; i++) {
            let best = -1, bw = 0;
            for (let c = 0; c < 4; c++) { const w = sw.getComponent(i, c); if (w > bw) { bw = w; best = si.getComponent(i, c); } }
            const bn = bones[best] && bones[best].name;
            if (bn !== "Head" && bn !== "neck_01") continue;
            const v = new THREE.Vector3().fromBufferAttribute(pos, i); o.applyBoneTransform(i, v); o.localToWorld(v);
            let nn = null;
            if (sn) { const q = new THREE.Vector3().fromBufferAttribute(pos, i).addScaledVector(new THREE.Vector3().fromBufferAttribute(sn, i), 0.01); o.applyBoneTransform(i, q); o.localToWorld(q); nn = q.sub(v).normalize(); }
            pts.push(v); nrm.push(nn); src.push(bn + "/" + (o.name || "?"));
          }
        });
        const probes = [];
        for (const sd of ["l", "r"]) {
          const chain = ["lowerarm_" + sd, "hand_" + sd];
          for (const f of ["thumb", "index", "middle", "ring", "pinky"]) for (const j of ["01", "02", "03", "04_leaf"]) chain.push(`${f}_${j}_${sd}`);
          const P = chain.map((nm) => H.bones[nm]).filter(Boolean).map(V);
          // bilak bo'ylab 4 nuqta, barmoq bo'g'inlari orasida o'rta nuqta
          const la = P[0], hd = P[1];
          for (let t = 0.25; t <= 1; t += 0.25) probes.push({ sd, p: la.clone().lerp(hd, t), nm: `bilak${t}` });
          const names = chain.filter((nm) => H.bones[nm]);
          for (let i = 1; i < P.length; i++) probes.push({ sd, p: P[i], nm: names[i] });
          for (let f = 0; f < 5; f++) for (let j = 0; j < 3; j++) { const a = P[2 + f * 4 + j], c = P[3 + f * 4 + j]; if (a && c) probes.push({ sd, p: a.clone().lerp(c, 0.5), nm: "barmoq" }); }
        }
        let worst = Infinity, where = "";
        for (const pr of probes) {
          let bi = -1, bd = Infinity;
          for (let i = 0; i < pts.length; i++) { const d = pts[i].distanceToSquared(pr.p); if (d < bd) { bd = d; bi = i; } }
          if (bi < 0 || !nrm[bi]) continue;
          const sdist = pr.p.clone().sub(pts[bi]).dot(nrm[bi]);
          if (Math.sqrt(bd) < 0.04 && sdist < worst) { worst = sdist; where = `${pr.sd} ${pr.nm}↔${src[bi]} ${Math.round(Math.sqrt(bd) * 1000)}mm`; }
        }
        // iyak: bosh cho'qqilarining old-pastki nuqtasi (root lokal: +z oldinga)
        let chin = null;
        const inv = new THREE.Matrix4().copy(H.root.matrixWorld).invert();
        const hc = V(H.bones.Head).applyMatrix4(inv);
        let cy = Infinity;
        for (const v of pts) { const l = v.clone().applyMatrix4(inv); if (Math.abs(l.x - hc.x) < 0.02 && l.z > hc.z + 0.04 && l.y < cy) { cy = l.y; chin = l; } }
        out.push({ role: e.role, female: !!H.female, outfit: e.look.outfit, build: e.look.build, n: pts.length, worst: worst === Infinity ? null : Math.round(worst * 1000), side: where,
          chin: chin && { y: Math.round((chin.y - hc.y) * 1000), z: Math.round((chin.z - hc.z) * 1000) } });
      }
      return out;
    });
    console.log(`\n# poza ${k} (${["son ustida", "qo'llar ensada", "iyak kaftda", "cho'zilish", "ekrandan o'qish"][k]})`);
    for (const r of rows) {
      const bad = r.worst != null && r.worst < -TOL * 1000; if (bad) flags++;
      console.log(`${bad ? "FLAG" : "ok  "} ${r.role.padEnd(22)} ${r.female ? "ayol" : "erk "} ${String(r.outfit).padEnd(8)} ichkarilik ${r.worst == null ? "—" : r.worst + " mm"} ${r.side} · iyak Head'dan y${r.chin ? r.chin.y : "?"} z${r.chin ? r.chin.z : "?"} mm (n=${r.n})`);
    }
    if (shot) await p.screenshot({ path: `${shot}-pose${k}.png` });
  }
  if (errs.length) console.log("pageerror:", errs);
  await b.close();
  process.exit(flags ? 1 : 0);
})();
