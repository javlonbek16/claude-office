#!/usr/bin/env node
// Kontakt regressi (test-plan §10b VIS-08): laptop, qo'l ↔ klaviatura, qo'l ↔ bosh/bo'yin va kontakt varag'i.
// Harness prototype/scene-dev.html (repo ildizidan `python3 -m http.server <port>`), jonli serverga ulanmaydi.
//   node tools/qa/scene-contact.js <port> <papka> [--only=D,L,S,T,I] [--no-sheet]
//
//   L  laptop modeli (MacBook: korpus macbookSilver + ramka/tugmalar metalDark, displey "screen"): bo'laklar bir-biriga tegadi (bo'lak uchidan qolganlari
//      yuzasigacha ≤ 1 mm); displey yuzasi korpusdan ≤ 3 mm;
//      sahnadagi har laptop o'z sirtida (stol/yig'ilish stoli balandligi ± 2 mm).
//   D  stol qurilmalari (DEV_MODELS: monitor, klaviatura, sichqoncha, laptop): (a) model bo'laklari (har material, har bog'langan
//      bo'lak) bir-biriga tegib turadi — bo'laklar grafi bog'langan, eng katta tirqish ≤ 2 mm (monitor paneli↔oyog'i, laptop
//      qopqog'i↔korpusi); (b) sahnadagi HAR joylashuv (barcha stol va burilishlar): modelning eng past nuqtasi ostidagi sirtda
//      ± 2 mm (havoda emas, stolga kirmagan), izi sirt ichida. Kontakt varag'i: har qurilma turi × 2 burilish × 3 burchak (old, yon, orqa).
//   S  har ish joyining fx kod ekrani (st.screen) eng yaqin displey (monitor 'screen' sloti yoki laptop) ustida: markaz
//      displey tekisligidan ≤ 6 mm, burchak ≤ 5°, displey ichida.
//   T  team-lead ish joyi (laptop bo'lsa — laptop, bo'lmasa monitor klaviaturasi): barcha kiyim × jins × tana (ozg'in/to'la)
//      uchun busy holatda o'rta barmoq uchi ↔ st.anchors.kbL/kbR (24 kadr medianasi): tugma yuzasidan 0–12 mm yuqorida
//      (bo'g'in markazi — tegib turibdi), gorizontal ≤ 40 mm (tugmalar blokida), barmoq qurilma ichida 0. Animatsiya yoqiq
//      (C8_RM=1 — reduced motion: tap fazasi muzlaydi, barmoq ko'tarilgan qolishi mumkin). Sichqoncha/touchpad'dagi kadrlar o'ng qo'lda hisobga olinmaydi.
//   I  idle pozalar 0 (son ustida), 1 (qo'llar ensada), 2 (iyak kaftda) × kiyim × jins × tana: qo'l/bilak vertekslari bosh
//      va bo'yin ichiga kirmasin. LOD0 tana mesh'i CPU'da skin qilinadi; qo'l verteksi eng yaqin bosh/bo'yin verteksining
//      normaliga nisbatan ichkarida bo'lsa — chuqurlik. FLAG: max chuqurlik > PEN_MM yoki ≥ 3 verteks > PEN_MM/2.
//   Kontakt varag'i: har xodim × har poza yaqin kadr → <papka>/contact-T.png, contact-I.png (ko'z bilan, har relizda).
// Exit 1 — FLAG bor. Diqqat: headless SwiftShader sekin (~1–3 fps); to'liq ish ~8–12 daqiqa.
const fs = require("fs"), path = require("path");
const { chromium } = require(process.env.QA_PLAYWRIGHT || "/home/everlast/.local/share/mcp-servers/node_modules/playwright");
const argv = process.argv.slice(2), [port, outDir] = argv.filter((a) => !a.startsWith("--"));
const only = ((argv.find((a) => a.startsWith("--only=")) || "--only=D,L,S,T,I").slice(7)).split(",");
const sheet = !argv.includes("--no-sheet");
const poses = ((argv.find((a) => a.startsWith("--poses=")) || "--poses=0,1,2").slice(8)).split(",").map(Number);
const match = (argv.find((a) => a.startsWith("--match=")) || "").slice(8);   // kalit bo'yicha filtr (masalan sweater/e)
const zoomK = Number(process.env.C8_ZOOM || 6.5);   // yaqin kadr: 1 = 72.6 px/m
const maxRoles = +((argv.find((a) => a.startsWith("--roles=")) || "--roles=99").slice(8));   // tez tekshiruv uchun
if (!port || !outDir) { console.error("kerak: <port> <papka> [--only=L,S,T,I] [--no-sheet]"); process.exit(2); }
fs.mkdirSync(outDir, { recursive: true });
const LIM = { devGapMM: 2, gapMM: 1, skinMM: 3, surfMM: 2, scrPlaneMM: Number(process.env.C8_SCR_MM || 6), scrDeg: Number(process.env.C8_SCR_DEG || 5),   // Fab qurilmalar qabuli: C8_SCR_MM=2 C8_SCR_DEG=1
  tipDyMM: [0, 12], tipHorMM: 40, PEN_MM: Number(process.env.PEN_MM || 8) };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let flags = 0;
const flag = (msg) => { flags++; console.log("FLAG " + msg); };

(async () => {
  const b = await chromium.launch({ executablePath: process.env.QA_CHROME || "/usr/bin/google-chrome", headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: 900, height: 700 } }); const errs = [];
  p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  p.on("response", (r) => { if (r.status() >= 400 && !/favicon/.test(r.url())) errs.push(r.status() + " " + r.url()); });
  await p.goto(`http://127.0.0.1:${port}/prototype/scene-dev.html?n=20&hud=0&labels=0${process.env.C8_RM ? "&rm=1" : ""}`, { waitUntil: "load" });
  await p.waitForFunction(() => window.__ready, null, { timeout: 180000 });
  await p.evaluate(HELPERS);   // window.__c8 — sahifadagi yordamchilar

  const tiles = { D: [], T: [], I: [] };
  if (only.includes("D")) {
    const r = await p.evaluate(() => window.__c8.devices());
    for (const m of r.models) {
      console.log(`  D model ${m.name.padEnd(17)} bo'laklar ${m.comps} (${m.mats}), guruhlar ${m.groups}, eng katta tirqish ${m.gapMM} mm${m.loose ? " — ajralgan: " + m.loose : ""}`);
      if (m.missing) flag(`D ${m.name}: model yuklanmadi`);
      else if (m.groups > 1 && m.gapMM > LIM.devGapMM) flag(`D ${m.name}: bo'lak ajralgan (${m.loose}), tirqish ${m.gapMM} mm`);
    }
    const bad = r.places.filter((x) => x.surface == null || Math.abs(x.dyMM) > LIM.surfMM || !x.inside);
    const byM = {}; for (const x of r.places) (byM[x.name] ||= []).push(x);
    for (const [n, xs] of Object.entries(byM)) {
      const d = xs.map((x) => x.dyMM).filter((v) => v != null);
      console.log(`  D joy ${n.padEnd(17)} ${xs.length} ta, sirtdan ${Math.min(...d)}…${Math.max(...d)} mm, burilishlar ${[...new Set(xs.map((x) => x.ry))].join(" ")}`);
    }
    for (const x of bad.slice(0, 12)) flag(`D ${x.name} @(${x.x}, ${x.z}) ry ${x.ry}: sirt ${x.on} ${x.surface}, past nuqta ${x.minY} (${x.dyMM} mm), izi ichida ${x.inside}`);
    if (bad.length > 12) flag(`D yana ${bad.length - 12} ta joy`);
    if (sheet && r.views.length) { await p.evaluate((v) => window.__c8.look(v.x, v.y, v.z, v.az, v.zk), r.views[0]); await sleep(5000); }   // birinchi kadr eskirib qolmasin
    if (sheet) for (const v of r.views) {
      await p.evaluate((v) => window.__c8.look(v.x, v.y, v.z, v.az, v.zk), v);
      await sleep(2500);
      tiles.D.push({ label: v.label, png: await p.screenshot({ clip: await p.evaluate(() => ({ x: innerWidth / 2 - 150, y: innerHeight / 2 - 150, width: 300, height: 300 })) }) });
    }
  }

  if (only.includes("L") || only.includes("S")) {
    const r = await p.evaluate(() => window.__c8.laptop());
    console.log(JSON.stringify({ laptop: r.model, placements: r.places.length }));
    if (only.includes("L")) {
      if (r.model.parts > 1 && r.model.gapMM > LIM.gapMM) flag(`L laptop qopqog'i korpusdan ajralgan: tirqish ${r.model.gapMM} mm (${r.model.parts} bo'lak)`);
      if (r.model.displayMM > LIM.skinMM) flag(`L laptop displey yuzasi korpusdan ${r.model.displayMM} mm uzoqda`);
      for (const pl of r.places) {
        console.log(`  laptop @(${pl.x}, ${pl.z}) y=${pl.y} sirt=${pl.surface} (${pl.on})`);
        if (pl.surface == null || Math.abs(pl.y - pl.surface) * 1000 > LIM.surfMM) flag(`L laptop @(${pl.x}, ${pl.z}) sirtda emas: y ${pl.y}, sirt ${pl.surface}`);
      }
    }
    if (only.includes("S")) {
      const sc = await p.evaluate(() => window.__c8.screens());
      const byD = {}; for (const x of sc) (byD[x.dev] ||= []).push(x);
      for (const [d, xs] of Object.entries(byD)) {
        const pm = xs.map((x) => x.planeMM).filter((v) => v != null), dg = xs.map((x) => x.deg).filter((v) => v != null);
        console.log(`  S fx ekran → ${d}: ${xs.length} ta, tekislikdan ${Math.min(...pm)}…${Math.max(...pm)} mm, burchak ≤ ${Math.max(...dg)}°, displey ichida ${xs.filter((x) => x.inside).length}/${xs.length}`);
      }
      for (const x of sc) if (x.planeMM == null || x.planeMM > LIM.scrPlaneMM || x.deg > LIM.scrDeg || !x.inside)
        flag(`S fx ekran #${x.i} (${x.dev} @${x.lx},${x.lz}) displeyda emas: tekislik ${x.planeMM} mm, ${x.deg}°, ichida ${x.inside}`);
    }
  }

  if (only.includes("T")) {
    const roles = (await p.evaluate(() => window.__c8.pickRoles("team-lead", true))).slice(0, maxRoles + 1);
    for (const c of roles) {
      await p.evaluate((c) => window.__c8.office([{ role: c.role, state: "busy" }]), c);
      await p.waitForFunction((role) => window.__c8.ready(role), c.role, { timeout: 60000 });
      await sleep(5000);
      const acc = { l: [], r: [], inside: 0, pad: [] };
      for (let k = 0; k < 24; k++) {
        const m = await p.evaluate((role) => window.__c8.tips(role), c.role);
        if (m) { if (m.l != null) acc.l.push(m.l); if (m.r != null) acc.r.push(m.r); if (m.pad != null) acc.pad.push(m.pad); acc.inside += m.inside; }
        await sleep(220);
      }
      const q = (a, f) => (a.length ? +[...a].map(f).sort((x, y) => x - y)[Math.floor((a.length - 1) / 2)].toFixed(1) : null);
      const S = (a) => (a.length ? { d: q(a, (x) => x.d), dy: q(a, (x) => x.dy), h: q(a, (x) => x.h) } : null);
      const L = S(acc.l), R = S(acc.r), dev = await p.evaluate((role) => window.__c8.device(role), c.role);
      // uch bo'g'in markazi (~6 mm) — tugma yuzasidan 0–12 mm yuqorida = tegib turibdi; gorizontal — tugmalar bloki ichida
      const bad = (x) => !x || x.dy < LIM.tipDyMM[0] || x.dy > LIM.tipDyMM[1] || x.h > LIM.tipHorMM;
      const f = [];
      if (bad(L)) f.push(`chap ${JSON.stringify(L)}`);
      if (bad(R) && !(R == null && acc.pad.length)) f.push(`o'ng ${JSON.stringify(R)}`);
      console.log(`  T ${c.key.padEnd(24)} ${c.role.padEnd(16)} ${dev} chap ${L ? `${L.dy}↑/${L.h}↔ (${L.d})` : "-"} mm, o'ng ${R ? `${R.dy}↑/${R.h}↔ (${R.d})` : "-"} mm, pad ${acc.pad.length ? Math.min(...acc.pad) + " mm" : "-"}${f.length ? "  FLAG " + f.join(", ") : ""}`);
      if (f.length) flag(`T ${c.key} (${c.role}): ${f.join(", ")}`);
      if (sheet) tiles.T.push({ label: `${c.key} · L${L && L.dy}↑${L && L.h} R${R && R.dy}↑${R && R.h}${f.length ? " ✗" : ""}`, png: await closeUp(p, c.role, "hands") });
    }
  }

  if (only.includes("I")) {
    const roles = [...(await p.evaluate(() => window.__c8.pickRoles("qa-v8", false))).slice(0, maxRoles), { role: "team-lead", key: "team-lead (blazer/m)" }].filter((c) => !match || c.key.includes(match));
    await p.evaluate((rs) => window.__c8.office(rs.map((c) => ({ role: c.role, state: "idle" }))), roles);
    await p.waitForFunction((rs) => rs.every((r) => window.__c8.ready(r)), roles.map((c) => c.role), { timeout: 120000 });
    for (const pose of poses) {
      await p.evaluate((pose) => window.__c8.pose(pose), pose);
      await sleep(7000);
      for (const c of roles) {
        const m = await p.evaluate((role) => window.__c8.pen(role), c.role);
        const bad = m.maxMM > LIM.PEN_MM || m.n >= 3;
        console.log(`  I poza ${pose} ${c.key.padEnd(24)} ${c.role.padEnd(12)} qo'l↔bosh/bo'yin max ${m.maxMM} mm (${m.where}), >${LIM.PEN_MM / 2} mm: ${m.n} verteks${m.hair ? ` · soch max ${m.hair.maxMM} mm (${m.hair.n})` : ""} [${m.rig} ${m.counts.join("/")}]${bad ? "  FLAG" : ""}`);
        if (!m.counts[0] || !m.counts[2]) flag(`I ${c.key} (${c.role}): o'lchov ko'r — bosh/bo'yin ${m.counts[0]}, qo'l ${m.counts[2]} verteks`);
        if (bad) flag(`I poza ${pose} ${c.key} (${c.role}): qo'l bosh/bo'yin ichida ${m.maxMM} mm (${m.where})`);
        if (sheet) tiles.I.push({ label: `p${pose} ${c.key} · ${m.maxMM}mm${bad ? " ✗" : ""}`, png: await closeUp(p, c.role, "head") });
        if (sheet && zoomK > 10) tiles.I.push({ label: `p${pose} ${c.key} · profil`, png: await closeUp(p, c.role, "profile") });
      }
    }
  }

  if (sheet) for (const [k, list] of Object.entries(tiles)) if (list.length) {
    const file = path.join(outDir, `contact-${k}.png`);
    await contactSheet(b, list, k === "I" ? 7 : k === "D" ? 6 : 5, file);
    console.log(`kontakt varag'i: ${file} (${list.length} kadr)`);
  }
  await b.close();
  if (errs.length) { console.log("xatolar:", JSON.stringify(errs)); flags++; }
  console.log(flags ? `NATIJA: ${flags} ta FLAG` : "NATIJA: OK");
  process.exit(flags ? 1 : 0);
})().catch((e) => { console.error("FATAL", e.message); process.exit(1); });

// Xodimga yaqin kadr (kamera bosh/qo'l balandligida), keyin qirqib olingan PNG
async function closeUp(p, role, what) {
  const box = await p.evaluate(([role, what, zk]) => window.__c8.frame(role, what, zk), [role, what, zoomK]);
  await sleep(2500);
  const clip = await p.evaluate(([role, what]) => window.__c8.clip(role, what), [role, what]);
  return box && clip ? p.screenshot({ clip }) : null;
}

async function contactSheet(b, list, cols, file) {
  const pg = await b.newPage({ viewport: { width: cols * 250, height: 400 } });
  const cells = list.map((t) => `<figure><img src="data:image/png;base64,${t.png ? t.png.toString("base64") : ""}"><figcaption>${t.label.replace(/</g, "&lt;")}</figcaption></figure>`).join("");
  await pg.setContent(`<style>body{margin:0;background:#111;color:#ddd;font:12px sans-serif;display:grid;grid-template-columns:repeat(${cols},250px)}
    figure{margin:0;padding:3px}img{width:244px;height:244px;object-fit:cover;background:#222;display:block}figcaption{height:28px;overflow:hidden}</style>${cells}`);
  await pg.screenshot({ path: file, fullPage: true });
  await pg.close();
}

// ---------- sahifa ichidagi kod (string sifatida evaluate qilinadi) ----------
const HELPERS = async () => {
  const T = await import("three");
  const looks = await import("/public/src/scene/characters/looks.js");
  const { loadGLB } = await import("/public/src/scene/assets.js");
  const D = () => window.__scene._debug;
  const r3 = (v) => +v.toFixed(3), mm = (v) => +(v * 1000).toFixed(1);
  const cat = await (await fetch("/public/models/furniture/catalog.json")).json();
  const lapG = await loadGLB("/public/models/devices/laptop.glb");   // MacBook (desk-devices paketi)
  lapG.scene.updateMatrixWorld(true);
  // laptop qismlari model lokal tizimida: material → nuqtalar va uchburchaklar
  const parts = {};
  lapG.scene.traverse((o) => {
    if (!o.isMesh) return;
    const pos = o.geometry.attributes.position, idx = o.geometry.index, P = [];
    for (let i = 0; i < pos.count; i++) P.push(new T.Vector3().fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld));
    const I = idx ? [...idx.array] : [...Array(pos.count).keys()];
    parts[o.material.name] = { P, I };
  });
  const comps = (P, I) => {   // pozitsiya bo'yicha birlashtirilgan bog'langan bo'laklar
    const par = [...P.keys()], f = (x) => (par[x] === x ? x : (par[x] = f(par[x]))), u = (a, c) => { par[f(a)] = f(c); };
    const key = new Map(); P.forEach((v, i) => { const k = v.toArray().map((x) => Math.round(x * 1e4)).join(); key.has(k) ? u(i, key.get(k)) : key.set(k, i); });
    for (let i = 0; i < I.length; i += 3) { u(I[i], I[i + 1]); u(I[i], I[i + 2]); }
    const G = new Map(); P.forEach((v, i) => { const r = f(i); if (!G.has(r)) G.set(r, []); G.get(r).push(v); });
    return [...G.values()];
  };
  const tris = (P, I) => { const out = []; for (let i = 0; i < I.length; i += 3) out.push(new T.Triangle(P[I[i]], P[I[i + 1]], P[I[i + 2]])); return out; };
  const distToTris = (v, TR) => { let d = Infinity; const c = new T.Vector3(); for (const t of TR) { t.closestPointToPoint(v, c); d = Math.min(d, c.distanceTo(v)); } return d; };
  const placeM = (pl) => { const [, x, z, ry, y = 0, s = 1] = pl; return new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), ry), new T.Vector3(s, s, s)); };
  // MacBook (desk-devices, tools/assets/blender/laptop_macbook.py): korpus va qopqoq — macbookSilver, ramka/tugmalar/sharnir — metalDark,
  // displey — "screen" sloti (displey to'rtburchagi + klaviatura o'yig'i; displey — eng katta uchburchak). Model lokal tizimida.
  const LAP_BODY = ["macbookSilver", "metalDark"], LAP_DISPLAY = "screen";
  const disp = parts[LAP_DISPLAY];

  const ROLE_COLORS = ["#F0916B", "#7aa2f7", "#9ece6a", "#e0af68", "#bb9af7", "#7dcfff", "#f7768e", "#73daca"];
  let current = [];

  // stol qurilmalari: sahna ishlatadigan kutubxona (loadFurniture → qism geometriyasi + local matritsa), model lokal tizimida
  const DEV_MODELS = ["computerScreen", "computerKeyboard", "computerMouse", "laptop"];
  const { loadFurniture } = await import("/public/src/scene/props/furniture.js");
  const flib = await loadFurniture("/public/models/furniture/");
  const devParts = (n) => (flib[n] || []).map((pt) => {
    const pos = pt.geo.attributes.position, P = [];
    for (let i = 0; i < pos.count; i++) P.push(new T.Vector3().fromBufferAttribute(pos, i).applyMatrix4(pt.local));
    return { mat: pt.mat, P, I: pt.geo.index ? [...pt.geo.index.array] : [...Array(pos.count).keys()] };
  });
  window.__c8 = {
    devices() {
      const models = [], places = [], views = [], lb = {};
      for (const n of DEV_MODELS) {
        const parts = devParts(n);
        if (!parts.length) { models.push({ name: n, missing: true, comps: 0, groups: 0, gapMM: null, mats: "" }); continue; }
        const C = [];   // bo'laklar: {mat, P, tris, box}
        for (const pt of parts) for (const vs of comps(pt.P, pt.I)) {
          const set = new Set(vs), tr = [];
          for (let i = 0; i < pt.I.length; i += 3) if (set.has(pt.P[pt.I[i]])) tr.push(new T.Triangle(pt.P[pt.I[i]], pt.P[pt.I[i + 1]], pt.P[pt.I[i + 2]]));
          C.push({ mat: pt.mat, P: vs, tris: tr, box: new T.Box3().setFromPoints(vs) });
        }
        // ikki bo'lak orasidagi masofa: cho'qqi → uchburchak (ikki tomonlama), bbox oldindan filtr
        const dist = (a, b) => {
          const bd = Math.hypot(...["x", "y", "z"].map((k) => Math.max(0, a.box.min[k] - b.box.max[k], b.box.min[k] - a.box.max[k])));
          if (bd > 0.01) return bd;   // uzoq bo'laklar: bbox oralig'i (pastki baho) yetarli
          let d = Infinity; for (const v of a.P) d = Math.min(d, distToTris(v, b.tris)); for (const v of b.P) d = Math.min(d, distToTris(v, a.tris)); return d;
        };
        const N = C.length, D2 = [...Array(N)].map(() => Array(N).fill(0));
        for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) D2[i][j] = D2[j][i] = dist(C[i], C[j]);
        // tirqishi ≤ 2 mm bo'lganlarni birlashtir; qolgan guruhlar orasidagi eng kichik masofa — "osilib turgan" tirqish
        const g = [...Array(N).keys()], f = (x) => (g[x] === x ? x : (g[x] = f(g[x])));
        for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) if (i !== j && D2[i][j] <= 0.002) g[f(i)] = f(j);
        const groups = [...new Set(C.map((_, i) => f(i)))];
        let gap = 0, loose = "";
        if (groups.length > 1) {
          const main = groups.map((r) => [r, C.filter((_, i) => f(i) === r).reduce((s, c) => s + c.P.length, 0)]).sort((a, b) => b[1] - a[1])[0][0];
          for (const r of groups) if (r !== main) {
            let d = Infinity; for (let i = 0; i < N; i++) if (f(i) === r) for (let j = 0; j < N; j++) if (f(j) !== r) d = Math.min(d, D2[i][j]);
            if (d > gap) { gap = d; const c = C.find((_, i) => f(i) === r); loose = `${c.mat} y ${r3(c.box.min.y)}…${r3(c.box.max.y)}`; }
          }
        }
        models.push({ name: n, comps: N, mats: [...new Set(C.map((c) => c.mat))].join("+"), groups: groups.length, gapMM: mm(gap), loose });
        lb[n] = new T.Box3(); for (const c of C) lb[n].union(c.box);
      }
      // joylashuvlar: past nuqta va iz (model bbox burchaklari) ostidagi sirtda
      const L = D().layout;
      for (const pl of L.placements) {
        const [n, x, z, ry, y = 0, s = 1] = pl; if (!lb[n]) continue;
        const M = placeM(pl), bb = lb[n], corners = [];
        for (const cx of [bb.min.x, bb.max.x]) for (const cz of [bb.min.z, bb.max.z]) corners.push(new T.Vector3(cx, bb.min.y, cz).applyMatrix4(M));
        const minY = y + bb.min.y * s;
        let best = null, on = "-", sup = null;
        for (const q of L.placements) {
          if (q === pl || !cat.models[q[0]] || DEV_MODELS.includes(q[0])) continue;
          const [qn, qx, qz, qry, qy = 0, qs = 1] = q, sz = cat.models[qn].size, top = qy + sz[1] * qs;
          const loc = (p) => { const dx = p.x - qx, dz = p.z - qz, c = Math.cos(-qry), si = Math.sin(-qry); return [dx * c - dz * si, dx * si + dz * c]; };
          const [lx, lz] = loc({ x, z });
          if (Math.abs(lx) > (sz[0] * qs) / 2 || Math.abs(lz) > (sz[2] * qs) / 2) continue;
          if (top <= minY + 0.05 && (best == null || top > best)) { best = top; on = qn; sup = { loc, hx: (sz[0] * qs) / 2, hz: (sz[2] * qs) / 2 }; }
        }
        const inside = !!sup && corners.every((c) => { const [lx, lz] = sup.loc(c); return Math.abs(lx) <= sup.hx + 0.002 && Math.abs(lz) <= sup.hz + 0.002; });
        places.push({ name: n, x: r3(x), z: r3(z), ry: +(((ry % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)).toFixed(2), minY: r3(minY), surface: best == null ? null : r3(best), on, dyMM: best == null ? null : mm(minY - best), inside });
      }
      // kontakt varag'i: har qurilma turi — har xil burilishdagi 1–2 joy, old-o'ng va orqa-chap burchakdan
      for (const n of DEV_MODELS) {
        const xs = places.filter((p) => p.name === n), seen = new Set();
        for (const p of xs) {
          if (seen.has(p.ry) || seen.size >= 2) continue; seen.add(p.ry);
          const yy = p.minY + (lb[n].max.y - lb[n].min.y) / 2;
          for (const [k, a] of [["old", Math.PI + Math.PI / 4], ["yon", Math.PI / 2], ["orqa", Math.PI / 4]]) views.push({ label: `${n} ry ${p.ry} · ${k}`, x: p.x, y: yy, z: p.z, az: p.ry + a, zk: Math.min(12, 300 / (1.6 * Math.max(lb[n].max.x - lb[n].min.x, lb[n].max.z - lb[n].min.z, lb[n].max.y - lb[n].min.y)) / 72.6) });
        }
      }
      return { models, places, views };
    },
    look(x, y, z, az, ZK) {
      const { rig, camera: cam } = D(), t = new T.Vector3(x, y, z), DIST = 60, EL = Math.atan(1 / Math.SQRT2), r = DIST * Math.cos(EL);
      const zz = (ZK * 72.6) / (innerHeight / (cam.top - cam.bottom));
      rig.controls.maxZoom = Math.max(rig.controls.maxZoom, zz); rig.controls.target.copy(t);
      cam.position.set(t.x + Math.sin(az) * r, t.y + Math.sin(EL) * DIST, t.z + Math.cos(az) * r);
      cam.zoom = zz; cam.lookAt(t); cam.updateProjectionMatrix(); rig.controls.update(); window.__scene.invalidate();
    },
    laptop() {
      const body = LAP_BODY.reduce((b, m) => { const p = parts[m], o = b.P.length; b.P.push(...p.P); b.I.push(...p.I.map((i) => i + o)); return b; }, { P: [], I: [] });
      const cs = comps(body.P, body.I), bodyTris = tris(body.P, body.I);
      let gap = 0;
      if (cs.length > 1) {   // har bo'lak uchidan boshqa bo'laklar yuzasigacha eng yaqin masofa; eng kattasi — "osilib turgan" bo'lak
        const own = cs.map((c) => new Set(c));
        const triOf = bodyTris.map((t) => own.findIndex((o) => o.has(t.a) || o.has(t.b) || o.has(t.c)));
        gap = Math.max(...cs.map((c, i) => Math.min(...c.map((v) => distToTris(v, bodyTris.filter((_, k) => triOf[k] !== i))))));
      }
      const displayMM = disp ? mm(Math.max(...disp.P.map((v) => distToTris(v, bodyTris)))) : null;
      const L = D().layout, places = [];
      for (const pl of L.placements.filter((x) => x[0] === "laptop")) {
        const [, x, z, , y = 0] = pl;
        // ostidagi mebel: markazi laptop markazini o'z ichiga olgan eng baland sirt (y ≤ laptop y + 5 sm)
        let best = null, on = "-";
        for (const q of L.placements) {
          if (q === pl || !cat.models[q[0]]) continue;
          const [n, qx, qz, qry, qy = 0, qs = 1] = q, sz = cat.models[n].size;
          const dx = x - qx, dz = z - qz, c = Math.cos(-qry), s = Math.sin(-qry), lx = dx * c - dz * s, lz = dx * s + dz * c;
          if (Math.abs(lx) > (sz[0] * qs) / 2 || Math.abs(lz) > (sz[2] * qs) / 2) continue;
          const top = qy + sz[1] * qs;
          if (top <= y + 0.05 && (best == null || top > best)) { best = top; on = n; }
        }
        places.push({ x: r3(x), z: r3(z), y: r3(y), surface: best == null ? null : r3(best), on });
      }
      return { model: { parts: cs.length, gapMM: mm(gap), displayMM }, places };
    },
    // fx kod ekrani (st.screen tekisligi) ↔ eng yaqin displey: laptop yoki monitor ("screen" sloti)
    screens() {
      const L = D().layout, out = [], DISP = { laptop: LAP_DISPLAY, computerScreen: "screen" };
      const quads = {}; for (const [n, mat] of Object.entries(DISP)) { const pt = devParts(n).find((x) => x.mat === mat); if (pt) quads[n] = pt; }
      L.stations.forEach((st, i) => {
        const sc = st.screen; if (!sc) return;
        const c = new T.Vector3(sc.x, sc.y, sc.z);
        let best = null;
        for (const pl of L.placements) {
          const qd = quads[pl[0]]; if (!qd) continue;
          const d = Math.hypot(pl[1] - c.x, pl[2] - c.z); if (d > 0.6 || (best && d >= best.d)) continue;
          best = { d, pl, qd };
        }
        if (!best) { out.push({ i, dev: "-", planeMM: null, deg: null, inside: false, size: "" }); return; }
        const M = placeM(best.pl), Q = best.qd.P.map((v) => v.clone().applyMatrix4(M)), idx = best.qd.I;
        let tri = null, ar = -1;   // displey tekisligi: eng katta yuzali uchburchak
        for (let k = 0; k < idx.length; k += 3) { const t = new T.Triangle(Q[idx[k]], Q[idx[k + 1]], Q[idx[k + 2]]), a = t.getArea(); if (a > ar) { ar = a; tri = t; } }
        const pn = tri.getPlane(new T.Plane());
        const q = new T.Quaternion().setFromEuler(new T.Euler(sc.rx || 0, sc.ry, 0, "YXZ")), n = new T.Vector3(0, 0, 1).applyQuaternion(q);
        const deg = Math.acos(Math.min(1, Math.abs(n.dot(pn.normal)))) * 180 / Math.PI;
        const pr = pn.projectPoint(c, new T.Vector3());
        let inside = false; for (let k = 0; k < idx.length; k += 3) if (new T.Triangle(Q[idx[k]], Q[idx[k + 1]], Q[idx[k + 2]]).containsPoint(pr)) inside = true;
        out.push({ i, dev: best.pl[0], lx: r3(best.pl[1]), lz: r3(best.pl[2]), planeMM: mm(Math.abs(pn.distanceToPoint(c))), deg: +deg.toFixed(1), inside, size: `${r3(sc.w)}×${r3(sc.h)}` });
      });
      return out;
    },
    // rol nomlari: har (kiyim × jins × tana) kombinatsiyasi uchun bittadan, hash bo'yicha qidiriladi
    pickRoles(prefix, lead) {
      const want = new Map(), B = (L) => (L.build <= -0.005 ? "ozg'in" : L.build >= (L.style === "long" ? 0.006 : 0.02) ? "to'la" : null);
      for (let k = 2; k < 20000 && want.size < 20; k++) {
        const role = `${prefix}-${k}`;
        if (lead !== looks.isLead(role)) continue;
        const L = looks.lookFor(role), b = B(L); if (!b) continue;
        const key = `${L.outfit}/${L.style === "long" ? "a" : "e"}/${b}`;
        if (!want.has(key)) want.set(key, role);
      }
      const out = [...want].sort().map(([key, role]) => ({ key, role }));
      if (lead) out.unshift({ key: "team-lead (asl)", role: "team-lead" });
      return out;
    },
    office(list) {
      current = list.map((a, i) => ({ role: a.role, state: a.state, color: ROLE_COLORS[i % ROLE_COLORS.length], model: "opus", helpers: [], what: "" }));
      window.__scene.setOffice({ sess: "qa-vis08", repo: "qa-vis08", agents: current, services: [] });
    },
    ready(role) { const e = D().agents.ents.get(role); return !!(e && e.H && e.H.body); },
    pose(k) { for (const e of D().agents.ents.values()) { e.persona.idle = k; if (e.idle) Object.assign(e.idle, { pose: k, from: k, k: 1, next: Infinity }); } window.__scene.invalidate(); },
    device(role) {
      const e = D().agents.ents.get(role), an = e.st.anchors, lp = D().layout.placements.find((x) => x[0] === "laptop" && Math.hypot(x[1] - e.st.x, x[2] - e.st.z) < 1.2);
      return an && an.touchpad ? "laptop" : an && an.mouse ? "monitor+klaviatura" : lp ? "laptop?" : "?";
    },
    tips(role) {
      const e = D().agents.ents.get(role); if (!e || !e.H || e.state !== "busy" || !e.st.anchors) return null;
      const H = e.H, r = H.root, an = e.st.anchors, V = T.Vector3; r.updateMatrixWorld(true);
      const W = (bn) => { const bo = H.bones[bn]; return bo ? bo.getWorldPosition(new V()) : null; };
      const loc = (a) => r.localToWorld(new V(a.x, a.y, a.z));
      const out = { l: null, r: null, inside: 0, pad: null };
      for (const sd of ["l", "r"]) {
        const tip = W("middle_04_leaf_" + sd) || W("middle_03_" + sd), k = loc(sd === "l" ? an.kbL : an.kbR);
        const M = an.mouse || an.touchpad;   // sichqoncha/touchpad'dagi kadr — klaviatura o'lchovidan chiqariladi
        if (sd === "r" && M) {   // sichqoncha/touchpad'da yoki unga o'tish yo'lida (klaviaturadan 3 sm dan uzoq, kbR→M kesmasiga 3 sm yaqin)
          const m = loc(M), h2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), seg = h2(k, m), t2 = Math.max(0, Math.min(1, ((tip.x - k.x) * (m.x - k.x) + (tip.z - k.z) * (m.z - k.z)) / (seg * seg || 1)));
          const onPath = h2(tip, k) > 0.03 && Math.hypot(tip.x - (k.x + (m.x - k.x) * t2), tip.z - (k.z + (m.z - k.z) * t2)) < 0.03;
          if (h2(tip, m) < (an.touchpad ? 0.03 : 0.06) || onPath) { out.pad = mm(tip.distanceTo(m)); continue; }
        }
        out[sd] = { d: mm(tip.distanceTo(k)), dy: mm(tip.y - k.y), h: mm(Math.hypot(tip.x - k.x, tip.z - k.z)) };
        for (const f of ["index", "middle", "ring", "pinky"]) {   // barmoq qurilma ichida: kbTop'dan 3 mm pastda va 12 sm radiusda
          const w = W(`${f}_03_${sd}`); if (w && w.y < k.y - 0.003 && Math.hypot(w.x - k.x, w.z - k.z) < 0.12) out.inside++;
        }
      }
      return out;
    },
    pen(role) {
      // UBC: bitta tana mesh'i (H.body). OW (Fab Office Worker): LOD0 dagi barcha SkinnedMesh — H.body faqat bosh/yuz, qo'l va
      // yoqa/soch ow_body'da. OW qism id = round(uv1.x / qadam): 5 bosh/yuz terisi, 1 ko'ylak/yoqa, 4 soch; 6/7 ko'z/tish va
      // 9 ko'zoynak chiqariladi. Bosh/bo'yin = id 5 + 1 (dominant Head/neck_01), soch (id 4) alohida o'lchanadi (FLAG emas).
      const e = D().agents.ents.get(role), H = e.H; H.root.updateMatrixWorld(true);
      const ow = H.kind === "ow";
      if (ow && H.setLod) H.setLod(0);
      const ms = [];
      if (ow) H.model.traverse((o) => { if (o.isSkinnedMesh && o.visible) ms.push(o); }); else ms.push(H.body);
      let step = 1 / 8;
      if (ow) { const vals = new Set(); for (const m of ms) { const a = m.geometry.attributes.uv1; if (a) for (let i = 0; i < a.count; i++) vals.add(Math.round(a.getX(i) * 1e5)); }
        const v = [...vals].sort((x, y) => x - y); let d = Infinity; for (let i = 1; i < v.length; i++) if (v[i] - v[i - 1] > 10) d = Math.min(d, v[i] - v[i - 1]); if (Number.isFinite(d)) step = d / 1e5; }
      const HN = [], HAIR = [], HAND = [];   // {m, i}
      for (const m of ms) {
        m.skeleton.update();
        const g = m.geometry, pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, uv1 = g.attributes.uv1;
        const names = m.skeleton.bones.map((b) => b.name);
        for (let i = 0; i < pos.count; i++) {
          let bi = 0, bw = -1; for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; bi = si.getComponent(i, k); } }
          const n = names[bi] || "", id = ow && uv1 ? Math.round(uv1.getX(i) / step) : -1;
          if (/^(hand|lowerarm|index|middle|ring|pinky|thumb)_/.test(n)) HAND.push({ m, i });
          else if (n === "Head" || n === "neck_01") {
            if (!ow || id === 5 || id === 1) HN.push({ m, i });
            else if (id === 4) HAIR.push({ m, i });
          }
        }
      }
      const v = new T.Vector3(), w = new T.Vector3();
      const sk = ({ m, i }, off) => { const g = m.geometry; v.fromBufferAttribute(g.attributes.position, i);
        if (off) v.addScaledVector(w.fromBufferAttribute(g.attributes.normal, i), off); m.applyBoneTransform(i, v); return v.applyMatrix4(m.matrixWorld).clone(); };
      const boneOf = ({ m, i }) => { const g = m.geometry; let bi = 0, bw = -1; for (let k = 0; k < 4; k++) { const ww = g.attributes.skinWeight.getComponent(i, k); if (ww > bw) { bw = ww; bi = g.attributes.skinIndex.getComponent(i, k); } } return m.skeleton.bones[bi].name; };
      const hand = HAND.map((x) => sk(x));
      const measure = (SET, tag) => {
        const hp = SET.map((x) => sk(x)), hn = SET.map((x, k) => sk(x, 0.01).sub(hp[k]).normalize());
        let max = 0, n = 0, where = "-";
        for (let j = 0; j < hand.length; j++) {
          const h = hand[j]; let best = Infinity, bk = -1;
          for (let k = 0; k < hp.length; k++) { const d = h.distanceToSquared(hp[k]); if (d < best) { best = d; bk = k; } }
          if (best > 0.03 * 0.03) continue;
          const depth = -h.clone().sub(hp[bk]).dot(hn[bk]);
          if (depth > max) { max = depth; where = boneOf(HAND[j]) + "→" + tag; }
          if (depth > 0.004) n++;
        }
        return { maxMM: mm(max), n, where };
      };
      const r = measure(HN, "bosh/bo'yin");
      return { ...r, rig: ow ? "ow" : "ubc", counts: [HN.length, HAIR.length, HAND.length], hair: ow ? measure(HAIR, "soch") : null };
    },
    // yaqin kadr: kamera xodimning old-o'ng tomonida (3/4 — yuz, iyak, tomoq va qo'llar ko'rinadi), izometrik balandlik
    frame(role, what, ZK = 6.5) {
      const e = D().agents.ents.get(role); if (!e || !e.H) return null;
      const t = e.H.bones.Head.getWorldPosition(new T.Vector3()); if (what === "hands") t.y -= 0.35;
      const { rig, camera: cam } = D(), ry = e.st.ry, side = what === "hands" ? 0.35 : what === "profile" ? 6 : 1;
      const fx = Math.sin(ry), fz = Math.cos(ry), rx = -Math.cos(ry), rz = Math.sin(ry);   // old va o'ng (+x — xodimning chapi)
      const az = Math.atan2(rx * side + fx, rz * side + fz), DIST = 60, EL = Math.atan(1 / Math.SQRT2), r = DIST * Math.cos(EL);
      const z = (ZK * 72.6) / (innerHeight / (cam.top - cam.bottom));
      rig.controls.target.copy(t);
      cam.position.set(t.x + Math.sin(az) * r, t.y + Math.sin(EL) * DIST, t.z + Math.cos(az) * r);
      rig.controls.maxZoom = Math.max(rig.controls.maxZoom, z); cam.zoom = z; cam.lookAt(t); cam.updateProjectionMatrix(); rig.controls.update(); window.__scene.invalidate();
      return true;
    },
    clip(role, what) {
      const e = D().agents.ents.get(role); if (!e || !e.H) return null;
      const t = e.H.bones.Head.getWorldPosition(new T.Vector3()); if (what === "hands") t.y -= 0.35;
      const p = t.project(D().camera), x = (p.x + 1) / 2 * innerWidth, y = (1 - p.y) / 2 * innerHeight, s = 300;
      return { x: Math.max(0, Math.min(innerWidth - s, x - s / 2)), y: Math.max(0, Math.min(innerHeight - s, y - s / 2)), width: s, height: s };
    },
  };
};
