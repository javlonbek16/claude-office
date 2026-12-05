#!/usr/bin/env node
// G'ildirak / touchpad zoom regressi (fix-trackpad-zoom). Sandbox serverida haqiqiy (CDP) wheel hodisalari bilan:
//   QA_SANDBOX_ROOT=/tmp/<sb> node tools/qa/wheel-probe.js <port> [skrinshot-prefiks]   (sandbox serveri, egasi tokeni)
// O'lchaydi: 1 g'ildirak pog'onasi (−100) zoom ko'paytuvchisi va oraliq kadrlar soni (silliqlik), kursor ostidagi nuqta siljishi (px),
// chimdish (Ctrl + 30×deltaY −2) ko'paytuvchisi, sahifa zoom'i bloklanishi (defaultPrevented: kanvas, yorliq — ha; panel — yo'q),
// touchpad 2 barmoq (deltaX) — surish, zoom o'zgarmaydi. Exit 1 — FLAG bor.
const { ownerGoto } = require("./owner.js");
const { chromium } = require(process.env.QA_PLAYWRIGHT || "/home/everlast/.local/share/mcp-servers/node_modules/playwright");
const [port, shot = ""] = process.argv.slice(2);
if (!port) { console.error("kerak: <port> [skrinshot-prefiks]"); process.exit(2); }

(async () => {
  const b = await chromium.launch({ executablePath: process.env.QA_CHROME || "/usr/bin/google-chrome", headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await ownerGoto(p, `http://127.0.0.1:${port}/?debug`, { sandbox: true });
  await p.waitForFunction(() => window.__office && window.__office.scene.debug, null, { timeout: 180000 });
  await p.waitForTimeout(4000);
  // sahnadan tashqari panel (sahifa zoom'i bu yerda bloklanmasligi kerak)
  await p.evaluate(() => { const el = document.createElement("div"); el.id = "wp-panel";
    el.style.cssText = "position:fixed;left:0;top:0;width:120px;height:40px;z-index:99;background:#333"; document.body.append(el); });
  await p.evaluate(() => {
    const d = window.__office.scene.debug, cv = d.renderer.domElement;
    window.__wp = { log: [], prevented: [] };
    // har kadr zoom'ni yozib boramiz (silliqlik)
    const tick = (t) => { window.__wp.log.push([t || 0, d.camera.zoom]); requestAnimationFrame(tick); }; tick();
    // window capture — sahna stopPropagation qilsa ham ko'rinadi; defaultPrevented dispatch tugagach o'qiladi (ev obyektidan)
    window.__wp.evs = [];
    window.addEventListener("wheel", (e) => window.__wp.evs.push(e), { capture: true, passive: true });
    Object.defineProperty(window.__wp, "prevented", { get: () => window.__wp.evs.map((e) => ({ ctrl: e.ctrlKey, prev: e.defaultPrevented, onCanvas: e.target === cv })),
      set: () => { window.__wp.evs = []; } });
  });
  const cv = await p.evaluate(() => { const r = window.__office.scene.debug.renderer.domElement.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  const at = { x: Math.round(cv.x + cv.w * 0.62), y: Math.round(cv.y + cv.h * 0.4) };   // markazdan chetroq — kursorga zoom ko'rinsin
  const state = () => p.evaluate(({ x, y }) => {
    const d = window.__office.scene.debug, T = d.camera.constructor, cvr = d.renderer.domElement.getBoundingClientRect();
    // kursor ostidagi pol nuqtasi (y = 0): NDC → nur → tekislik
    const ndc = { x: ((x - cvr.left) / cvr.width) * 2 - 1, y: -((y - cvr.top) / cvr.height) * 2 + 1 };
    const o = d.camera.position.clone().set(ndc.x, ndc.y, -1).unproject(d.camera), e = o.clone().set(ndc.x, ndc.y, 1).unproject(d.camera);
    const t = -o.y / (e.y - o.y);
    return { zoom: d.camera.zoom, ground: { x: o.x + (e.x - o.x) * t, y: 0, z: o.z + (e.z - o.z) * t }, target: d.rig.controls.target.toArray(), T: !!T };
  }, at);
  const toScreen = (g) => p.evaluate((g) => {
    const d = window.__office.scene.debug, cvr = d.renderer.domElement.getBoundingClientRect();
    const v = d.camera.position.clone().set(g.x, g.y, g.z).project(d.camera);
    return { x: cvr.left + ((v.x + 1) / 2) * cvr.width, y: cvr.top + ((1 - v.y) / 2) * cvr.height };
  }, g);
  const flags = [], out = {};
  // zoom barqaror bo'lguncha (oxirgi 3 kadr bir xil, kamida 600 ms) — sekin headless'da (fps 1–5) ham yakuniy qiymat o'lchansin
  const settle = async () => {
    await p.waitForTimeout(600);
    await p.waitForFunction(() => { const L = window.__wp.log; const n = L.length;
      return n > 3 && L[n - 1][1] === L[n - 2][1] && L[n - 2][1] === L[n - 3][1]; }, null, { timeout: 20000, polling: 100 }).catch(() => {});
  };

  // 1) sichqoncha g'ildiragi: bir pog'ona yaqinlashtirish
  await p.mouse.move(at.x, at.y); await settle();
  if (shot) await p.screenshot({ path: `${shot}-0-oldin.png` });
  let s0 = await state();
  let n0 = await p.evaluate(() => window.__wp.log.length);
  await p.mouse.wheel(0, -100); await settle();
  let s1 = await state();
  // silliqlik: zoom o'zgargan kadrlar soni va birinchi→oxirgi o'zgarish oralig'i (ms); fps — sekin headless'da kadrlar kam
  const sm = await p.evaluate((n) => { const L = window.__wp.log.slice(n - 1); const ch = [];
    for (let i = 1; i < L.length; i++) if (L[i][1] !== L[i - 1][1]) ch.push(L[i][0]);
    const fps = L.length > 1 ? (L.length - 1) / ((L[L.length - 1][0] - L[0][0]) / 1000) : 0;
    return { frames: ch.length, spanMs: ch.length ? Math.round(ch[ch.length - 1] - ch[0]) : 0, fps: Math.round(fps) }; }, n0);
  const frames = sm.frames;
  const sp = await toScreen(s0.ground);
  out.wheel = { factor: +(s1.zoom / s0.zoom).toFixed(3), changedFrames: frames, spanMs: sm.spanMs, fps: sm.fps, cursorDriftPx: +Math.hypot(sp.x - at.x, sp.y - at.y).toFixed(1) };
  if (out.wheel.factor < 1.1) flags.push("g'ildirak pog'onasi < 10%");
  if (sm.spanMs < 60 && sm.fps >= 20) flags.push("g'ildirak zoom'i sakraydi (bitta kadrda)");
  if (out.wheel.cursorDriftPx > 3) flags.push("kursor ostidagi nuqta siljidi");
  // 5 pog'ona uzoqlashtirish — qaytib keladi
  for (let i = 0; i < 5; i++) await p.mouse.wheel(0, 100);
  await settle();
  out.wheelOut5 = +((await state()).zoom / s1.zoom).toFixed(3);

  // 2) chimdish: Ctrl + 30 ta mayda delta (Chrome touchpad pinch shunday keladi)
  await p.mouse.move(at.x, at.y);
  s0 = await state();
  await p.keyboard.down("Control");
  for (let i = 0; i < 30; i++) { await p.mouse.wheel(0, -2); await p.waitForTimeout(16); }
  await p.keyboard.up("Control");
  await settle();
  s1 = await state();
  const sp2 = await toScreen(s0.ground);
  out.pinch = { factor: +(s1.zoom / s0.zoom).toFixed(3), cursorDriftPx: +Math.hypot(sp2.x - at.x, sp2.y - at.y).toFixed(1) };
  if (out.pinch.factor < 1.3) flags.push("chimdish zoom'i juda sust (< ×1.3)");
  if (out.pinch.cursorDriftPx > 3) flags.push("chimdishda kursor nuqtasi siljidi");
  if (shot) await p.screenshot({ path: `${shot}-1-keyin.png` });

  // 3) sahifa zoom'i: kanvas — bloklanadi
  const prevOn = await p.evaluate(() => window.__wp.prevented.filter((e) => e.ctrl));
  out.ctrlCanvasPrevented = prevOn.length && prevOn.every((e) => e.prev);
  if (!out.ctrlCanvasPrevented) flags.push("Ctrl+wheel kanvasda sahifa zoom'ini bloklamadi");
  // yorliq (label) ustida
  const lab = await p.evaluate(() => {
    const el = [...document.querySelectorAll("#labels *")].find((e) => { const r = e.getBoundingClientRect(); return r.width > 10 && r.height > 6 && getComputedStyle(e).pointerEvents !== "none"; });
    if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, cls: String(el.className).slice(0, 40) };
  });
  if (lab) {
    await p.evaluate(() => { window.__wp.prevented = []; });
    await p.mouse.move(lab.x, lab.y);
    await p.keyboard.down("Control"); await p.mouse.wheel(0, -2); await p.keyboard.up("Control");
    await p.waitForTimeout(100);
    const r = await p.evaluate(() => window.__wp.prevented.slice(-1)[0]);
    out.ctrlLabel = { cls: lab.cls, hitCanvas: r && r.onCanvas, prevented: r && r.prev };
    if (r && !r.prev) flags.push("Ctrl+wheel yorliq ustida sahifa zoom'ini bloklamadi");
  } else out.ctrlLabel = "yorliq topilmadi";
  // sahnadan tashqari panel (topbar) — bloklanmaydi
  const ui = await p.evaluate(() => { const el = document.getElementById("wp-panel"); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + 20, y: r.top + r.height / 2 }; });
  if (ui) {
    await p.evaluate(() => { window.__wp.prevented = []; });
    await p.mouse.move(ui.x, ui.y);
    await p.keyboard.down("Control"); await p.mouse.wheel(0, -2); await p.keyboard.up("Control");
    await p.waitForTimeout(100);
    const r = await p.evaluate(() => window.__wp.prevented.slice(-1)[0]);
    out.ctrlPanelPrevented = r ? r.prev : "hodisa yo'q";
    if (r && r.prev) flags.push("panel ustida ham preventDefault (kerak emas)");
  }

  // 4) touchpad 2 barmoq: deltaX oqimi — surish, zoom o'zgarmaydi
  await p.mouse.move(at.x, at.y); await settle();
  s0 = await state();
  for (let i = 0; i < 10; i++) { await p.mouse.wheel(6, 3); await p.waitForTimeout(16); }
  await settle();
  s1 = await state();
  out.pad = { zoomSame: Math.abs(s1.zoom - s0.zoom) < 1e-6, targetMoved: +Math.hypot(s1.target[0] - s0.target[0], s1.target[2] - s0.target[2]).toFixed(3) };
  if (!out.pad.zoomSame || out.pad.targetMoved < 0.05) flags.push("touchpad 2 barmoq surish buzildi");

  out.errors = errs;
  if (errs.length) flags.push("sahifa xatolari");
  console.log(JSON.stringify(out, null, 1));
  console.log(flags.length ? "FLAG: " + flags.join("; ") : "OK");
  await b.close();
  process.exit(flags.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
