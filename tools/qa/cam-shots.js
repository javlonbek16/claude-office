#!/usr/bin/env node
// Erkin kamera (feat-free-camera) vizual qabuli: harness'da HAQIQIY sichqoncha hodisalari bilan bir nechta kadr, oldin|keyin.
//   node tools/qa/cam-shots.js --base http://127.0.0.1:7801 --before /before --after /after [--out /tmp/fe1-co/cam-out] [--n 12]
// Kadrlar: default (tegilmagan uy kadri), close (xodim boshiga g'ildirak zoom'i, maksimumgacha), low (o'ng sudrash: yon + past
// burchak), top (o'ng sudrash: deyarli tepadan), home (low'dan keyin "uy" → sukut kadrga qaytdimi). Har kadrda kamera holati
// (zoom, azimut, balandlik) konsolga chiqadi. Faqat statik harness (prototype/scene-dev.html) — server/WS yo'q.
const fs = require("fs");
const path = require("path");
const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg("base", "http://127.0.0.1:7801"), OUT = arg("out", "/tmp/fe1-co/cam-out"), N = +arg("n", 12);
const SIDES = [["oldin", arg("before", "/before")], ["keyin", arg("after", "/after")]].filter(([s]) => !arg("only") || arg("only") === s);
const W = +arg("w", 1600), H = +arg("h", 900), WAIT = +arg("wait", 15000);
if (/:(7788|7799)\b/.test(BASE)) { console.error("jonli/mehmon porti taqiqlangan"); process.exit(2); }
const PW = process.env.QA_PLAYWRIGHT || "/home/everlast/.local/share/mcp-servers/node_modules/playwright";
const { chromium } = require(PW);

const camState = (page) => page.evaluate(() => {
  const r = window.__scene._debug.rig, c = r.camera, t = r.controls.target, d = c.position.clone().sub(t);
  const el = Math.atan2(d.y, Math.hypot(d.x, d.z)) * 180 / Math.PI;
  return { ppm: Math.round(r.pxPerMeter()), zoom: +c.zoom.toFixed(2), az: Math.round(r.azimuth() * 180 / Math.PI), el: Math.round(el), maxZoom: r.controls.maxZoom };
});
const settle = (page, ms = 2500) => page.waitForTimeout(ms);
async function rdrag(page, dx, dy, steps = 30) {
  const x = W / 2, y = H / 2;
  await page.mouse.move(x, y);
  await page.mouse.down({ button: "right" });
  for (let i = 1; i <= steps; i++) { await page.mouse.move(x + (dx * i) / steps, y + (dy * i) / steps); await page.waitForTimeout(16); }
  await page.mouse.up({ button: "right" });
}

async function run(browser, side, prefix) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const page = await ctx.newPage(), errs = [], res = {};
  page.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  page.on("crash", () => console.error(side, "sahifa yiqildi (crash)"));
  await page.goto(`${BASE}${prefix}/prototype/scene-dev.html?n=${N}&hud=0&labels=0&tod=day&states=busy`, { waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
  await page.waitForTimeout(WAIT);
  const shot = async (name) => { const f = path.join(OUT, `${name}-${side}.png`); await page.screenshot({ path: f }); res[name] = await camState(page); return f; };
  await shot("default");
  // close: birinchi xodimga fokus, keyin uning boshi ustida g'ildirak — maksimal zoom'gacha
  await page.evaluate(() => { const s = window.__scene; s.focus({ kind: "agent", role: "frontend-developer" }); });
  await settle(page, 3000);
  const head = await page.evaluate(() => {
    const r = window.__scene._debug.rig, v = r.controls.target.clone(); v.y = 1.2; v.project(r.camera);
    return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight };
  });
  await page.mouse.move(head.x, head.y);
  for (let i = 0; i < 30; i++) { await page.mouse.wheel(0, -120); await page.waitForTimeout(120); if (i % 10 === 9) console.log(side, "wheel", i + 1, JSON.stringify(await camState(page))); }
  await settle(page, 4000);
  await shot("close");
  // face: o'sha xodim, sukut tomondan (xodim yuzi shu tomonga qaragan), past burchak (~15°), g'ildirak bilan ~1000 px/m gacha
  await page.evaluate(() => {
    const r = window.__scene._debug.rig, t = r.controls.target, c = r.camera, d = c.position.distanceTo(t);
    const az = r.azimuth(), el = 15 * Math.PI / 180;
    c.zoom = 3; c.updateProjectionMatrix();
    c.position.set(t.x + Math.sin(az) * Math.cos(el) * d, t.y + Math.sin(el) * d, t.z + Math.cos(az) * Math.cos(el) * d);
    window.__scene.invalidate();
  });
  await settle(page, 2000);
  const face = await page.evaluate(() => {
    const r = window.__scene._debug.rig, v = r.controls.target.clone(); v.y = 1.2; v.project(r.camera);
    return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight };
  });
  await page.mouse.move(face.x, face.y);
  for (let i = 0; i < 7; i++) { await page.mouse.wheel(0, -120); await page.waitForTimeout(120); }
  await settle(page, 4000);
  await shot("face");
  // low / top: uy kadridan o'ng sudrash
  await page.evaluate(() => { window.__scene.focus(null); window.__scene.cameraCommand("home", { dur: 0.01 }); });
  await settle(page);
  await rdrag(page, 260, -170);                          // yuqoriga sudrash — kamera pastga tushadi
  await settle(page);
  await shot("low");
  await page.evaluate(() => window.__scene.cameraCommand("home", { dur: 0.3 }));
  await settle(page);
  await shot("home");
  await rdrag(page, -120, 260);                           // pastga sudrash — kamera tepaga
  await settle(page);
  await shot("top");
  await ctx.close();
  return { res, errs };
}

async function compose(browser, name, cap) {
  const page = await browser.newPage({ viewport: { width: W * 2 + 24, height: H + 56 } });
  const b64 = (f) => "data:image/png;base64," + fs.readFileSync(f).toString("base64");
  const [a, b] = SIDES.map(([s]) => path.join(OUT, `${name}-${s}.png`));
  await page.setContent(`<body style="margin:0;background:#111;color:#eee;font:600 22px system-ui"><div style="display:flex;gap:24px">
    <figure style="margin:0"><figcaption style="padding:12px">OLDIN (main) — ${cap[0]}</figcaption><img src="${b64(a)}"></figure>
    <figure style="margin:0"><figcaption style="padding:12px">KEYIN (feat-free-camera) — ${cap[1]}</figcaption><img src="${b64(b)}"></figure></div></body>`);
  await page.waitForTimeout(300);
  const f = path.join(OUT, `${name}-compare.png`);
  await page.screenshot({ path: f });
  await page.close();
  return f;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const launch = () => chromium.launch({ executablePath: process.env.QA_CHROME || "/usr/bin/google-chrome", headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const out = {};
  for (const [side, prefix] of SIDES) {                 // har taraf o'z brauzerida (SwiftShader xotirasi — 2-kontekst yiqilardi)
    const b = await launch();
    try { out[side] = await run(b, side, prefix); } finally { await b.close(); }
    console.log(side, JSON.stringify(out[side]));
  }
  const browser = await launch();
  try {
    const fmt = (s) => `zoom ${s.zoom} · ${s.ppm} px/m · az ${s.az}° · el ${s.el}°`;
    if (SIDES.length < 2) return;
    for (const name of ["default", "close", "face", "low", "home", "top"]) {
      console.log(await compose(browser, name, SIDES.map(([s]) => `${name} · ${fmt(out[s].res[name])}`)));
    }
  } finally { await browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
