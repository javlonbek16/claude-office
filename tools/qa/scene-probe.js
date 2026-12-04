#!/usr/bin/env node
// Personaj IK va yuz ifodasi regressi (harness prototype/scene-dev.html, test-plan §10b VIS-05).
//   node tools/qa/scene-probe.js <port> "<query>" [soniya] [skrinshot.png]
//   masalan: node tools/qa/scene-probe.js 7782 "n=20&hud=0" 20
// Har busy/waiting xodimda suyaklarning dunyo pozitsiyasidan o'lchaydi: o'rta barmoq uchi − klaviatura tepasi (mm),
// gorizontal xato (mm, sichqonchaga o'tish oralig'idagi kadrlarsiz), kaft balandligi, tirsak burchagi, sichqonchaga
// yaqinlashish, qo'l stol ichiga kirishi. Yuz: H.setFace argumentlari (lid, brow, browIn).
// Chegaralar (Reliz D qabul qilingan qiymatlar, 2026-12-04): uch 2–10 mm (bo'g'in markazi — tegib turadi), median gorizontal
// ≤ 15 mm, tirsak 60–120°, stol ichida 0; busy browIn < 0, waiting brow > 0, off lid = 1. Exit 1 — FLAG bor.
// Diqqat: SwiftShader'da sahna vaqti real vaqtdan ~4× sekin — davriy harakat (sichqoncha 16–24 s) qisqa oynada ko'rinmasligi mumkin.
const { chromium } = require(process.env.QA_PLAYWRIGHT || "/home/everlast/.local/share/mcp-servers/node_modules/playwright");
const [port, q = "n=12&hud=0", secs = "10", out = ""] = process.argv.slice(2);
if (!port) { console.error("kerak: <port> [query] [soniya] [png]"); process.exit(2); }
const DESK_H = 0.753;

(async () => {
  const b = await chromium.launch({ executablePath: process.env.QA_CHROME || "/usr/bin/google-chrome", headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } }); const errs = [];
  p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  p.on("response", (r) => { if (r.status() >= 400 && !/favicon/.test(r.url())) errs.push(r.status() + " " + r.url()); });
  await p.goto(`http://127.0.0.1:${port}/prototype/scene-dev.html?${q}`, { waitUntil: "load" });
  await p.waitForFunction(() => window.__ready, null, { timeout: 120000 });
  await p.waitForTimeout(4000);
  await p.evaluate(() => {
    const A = window.__scene._debug.agents; window.__face = {}; window.__acc = {};
    for (const e of A.ents.values()) if (e.H) {
      const f = e.H.setFace;
      e.H.setFace = (...a) => { const F = (window.__face[e.role] ||= []); F.push(a); if (F.length > 400) F.shift(); return f(...a); };
    }
  });
  const t0 = Date.now();
  while (Date.now() - t0 < +secs * 1000) {
    await p.evaluate((DESK_H) => {
      const D = window.__scene._debug, A = D.agents, V = D.scene.children[0].position.constructor;
      for (const e of A.ents.values()) {
        if (!e.H || (!e.H.bones.middle_04_leaf_l && !e.H.bones.middle_03_l)) continue;
        const r = e.H.root, an = e.st.anchors;
        const acc = (window.__acc[e.role] ||= { state: e.state, tipDy: [], horiz: [], palm: [], mouseMin: 9, elbow: [], below: 0, lod: 1 });
        acc.lod = e.H.lod;
        if (!an || (e.state !== "busy" && e.state !== "waiting")) continue;
        const W = (bn) => { const bo = e.H.bones[bn]; return bo ? bo.getWorldPosition(new V()) : null; };
        const loc = (a) => r.localToWorld(new V(a.x, a.y, a.z));
        for (const sd of e.state === "waiting" ? ["l"] : ["l", "r"]) {
          const tip = W("middle_04_leaf_" + sd) || W("middle_03_" + sd), hand = W("hand_" + sd), kn = W("middle_01_" + sd);
          const k = loc(sd === "l" ? an.kbL : an.kbR);
          let onMouse = 9;
          if (sd === "r" && an.mouse) { const m = loc({ ...an.mouse, z: an.mouse.z + 0.035 }); onMouse = Math.hypot(tip.x - m.x, tip.z - m.z); acc.mouseMin = Math.min(acc.mouseMin, onMouse); }
          if (onMouse > 0.03) { acc.tipDy.push(tip.y - k.y); acc.horiz.push(Math.hypot(tip.x - k.x, tip.z - k.z)); acc.palm.push((hand.y + kn.y) / 2 - k.y); }
          const ua = W("upperarm_" + sd), la = W("lowerarm_" + sd), v1 = ua.clone().sub(la), v2 = hand.clone().sub(la);
          acc.elbow.push(Math.acos(v1.dot(v2) / v1.length() / v2.length()) * 180 / Math.PI);
          for (const bn of ["hand_" + sd, "middle_01_" + sd, "index_03_" + sd, "pinky_03_" + sd]) {
            const w = W(bn); if (w && w.y < DESK_H - 0.002 && Math.hypot(w.x - r.position.x, w.z - r.position.z) > 0.4) acc.below++;
          }
        }
      }
    }, DESK_H);
    await p.waitForTimeout(150);
  }
  const res = await p.evaluate(() => {
    const pick = (a, f) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return f === "min" ? s[0] : f === "max" ? s[s.length - 1] : s[Math.floor(s.length / 2)]; };
    const mm = (v) => (v == null ? null : +(v * 1000).toFixed(1));
    const o = {};
    for (const [role, a] of Object.entries(window.__acc)) {
      const F = window.__face[role] || [];
      o[role] = { st: a.state, lod: a.lod,
        tip_mm: a.tipDy.length ? [pick(a.tipDy, "min"), pick(a.tipDy), pick(a.tipDy, "max")].map(mm) : null,
        horiz_mm: a.horiz.length ? [pick(a.horiz), pick(a.horiz, "max")].map(mm) : null,
        palm_mm: a.palm.length ? mm(pick(a.palm)) : null,
        mouse_mm: a.mouseMin < 9 ? Math.round(a.mouseMin * 1000) : null,
        elbow: a.elbow.length ? [pick(a.elbow, "min"), pick(a.elbow, "max")].map(Math.round) : null,
        below: a.below,
        face: F.length ? { lid: [pick(F.map((x) => x[0]), "min"), pick(F.map((x) => x[0]), "max")].map((v) => +v.toFixed(2)),
          brow_mm: mm(pick(F.map((x) => x[1]))), browIn_mm: mm(pick(F.map((x) => x[2]))) } : null };
    }
    return { stats: window.__stats(), o };
  });
  if (out) await p.screenshot({ path: out });
  await b.close();
  let flags = 0;
  console.log(JSON.stringify({ q, mode: res.stats.mode, agents: res.stats.agents, errs }));
  for (const [r, v] of Object.entries(res.o)) {
    const f = [], s = v.st, fc = v.face || {};
    if (s === "busy" || s === "waiting") {
      if (!v.tip_mm || v.tip_mm[1] < 2 || v.tip_mm[1] > 10) f.push("uch");
      if (!v.horiz_mm || v.horiz_mm[0] > 15) f.push("gorizontal");
      if (!v.elbow || v.elbow[0] < 60 || v.elbow[1] > 120) f.push("tirsak");
    }
    if (v.below) f.push("stol-ichida");
    if (s === "busy" && !(fc.browIn_mm < 0)) f.push("ifoda");
    if (s === "waiting" && !(fc.brow_mm > 0)) f.push("ifoda");
    if (s === "off" && !(fc.lid && fc.lid[0] === 1)) f.push("ifoda");
    if (f.length) flags++;
    console.log(r.padEnd(22), s.padEnd(8), `uch ${JSON.stringify(v.tip_mm)} gor ${JSON.stringify(v.horiz_mm)} tirsak ${JSON.stringify(v.elbow)} sichq ${v.mouse_mm} yuz ${JSON.stringify(fc)}`, f.length ? "FLAG " + f.join(",") : "");
  }
  if (errs.length) flags++;
  console.log(flags ? `NATIJA: ${flags} ta FLAG` : "NATIJA: OK");
  process.exit(flags ? 1 : 0);
})().catch((e) => { console.error("FATAL", e.message); process.exit(1); });
