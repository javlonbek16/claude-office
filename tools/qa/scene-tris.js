#!/usr/bin/env node
// Sahna budjeti (harness prototype/scene-dev.html): kadrdagi draw call va uchburchaklar (oxirgi 30 kadr medianasi), rejim, fps.
//   node tools/qa/scene-tris.js '<JSON>'   JSON = [[nom, port, query, kutish_ms], ...]
//   masalan: node tools/qa/scene-tris.js '[["oldin n=12",7783,"n=12&hud=0",15000],["keyin n=12",7782,"n=12&hud=0",15000]]'
// Idle tekshiruvi: query'ga &states=idle,off,idle,idle,off va kutish ≥ 40000 → mode=idle, fps 0 bo'lishi kerak.
// SwiftShader: fps vakil emas (faqat idle 0 ma'noli), draw/tri — vakil.
const { chromium } = require(process.env.QA_PLAYWRIGHT || "/home/everlast/.local/share/mcp-servers/node_modules/playwright");
const runs = JSON.parse(process.argv[2] || "[]");
if (!runs.length) { console.error("kerak: JSON ro'yxat [[nom, port, query, kutish_ms], ...]"); process.exit(2); }

(async () => {
  const b = await chromium.launch({ executablePath: process.env.QA_CHROME || "/usr/bin/google-chrome", headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  for (const [name, port, q, wait] of runs) {
    const p = await b.newPage({ viewport: { width: 1600, height: 900 } }); const errs = [];
    p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
    p.on("response", (r) => { if (r.status() >= 400 && !/favicon/.test(r.url())) errs.push(r.status() + " " + r.url()); });
    await p.addInitScript(() => {
      const S = (window.__gl = { frames: [], cur: { calls: 0, tris: 0 } });
      const tri = (m, n, i = 1) => (m === 4 ? n / 3 : m === 5 || m === 6 ? n - 2 : 0) * i;
      for (const C of [WebGL2RenderingContext, WebGLRenderingContext]) {
        const P = C.prototype, de = P.drawElements, da = P.drawArrays, dei = P.drawElementsInstanced, dai = P.drawArraysInstanced;
        P.drawElements = function (m, n) { S.cur.calls++; S.cur.tris += tri(m, n); return de.apply(this, arguments); };
        P.drawArrays = function (m, f, n) { S.cur.calls++; S.cur.tris += tri(m, n); return da.apply(this, arguments); };
        if (dei) P.drawElementsInstanced = function (m, n, t, o, i) { S.cur.calls++; S.cur.tris += tri(m, n, i); return dei.apply(this, arguments); };
        if (dai) P.drawArraysInstanced = function (m, f, n, i) { S.cur.calls++; S.cur.tris += tri(m, n, i); return dai.apply(this, arguments); };
      }
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (cb) => raf((t) => { if (S.cur.calls) { S.frames.push(S.cur); if (S.frames.length > 200) S.frames.shift(); } S.cur = { calls: 0, tris: 0 }; cb(t); });
    });
    await p.goto(`http://127.0.0.1:${port}/prototype/scene-dev.html?${q}`, { waitUntil: "load" });
    await p.waitForFunction(() => window.__ready, null, { timeout: 120000 });
    await p.waitForTimeout(wait);
    const r = await p.evaluate(() => {
      const f = window.__gl.frames.slice(-30), med = (a) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)], s = window.__stats();
      return { frames: window.__gl.frames.length, calls: med(f.map((x) => x.calls)), tris: Math.round(med(f.map((x) => x.tris)) / 1000) + "k", mode: s.mode, fps: s.fps };
    });
    console.log(String(name).padEnd(16), JSON.stringify({ ...r, errs }));
    await p.close();
  }
  await b.close();
})().catch((e) => { console.error("FATAL", e.message); process.exit(1); });
