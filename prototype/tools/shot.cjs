// Usage: PW=<playwright path> node shot.cjs <url> <out.png> [waitMs] [w] [h] [localStorageJSON]
// Headless Chrome (SwiftShader => FPS is NOT representative; draw calls / triangles are).
// Wraps WebGL draw calls to count calls + triangles per frame (works on any three.js page).
const { chromium } = require(process.env.PW || "playwright");
(async () => {
  const [url, out, wait = "6000", w = "1600", h = "900", ls = "{}"] = process.argv.slice(2);
  const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const page = await browser.newPage({ viewport: { width: +w, height: +h } });
  await page.addInitScript((ls) => {
    try { for (const [k, v] of Object.entries(JSON.parse(ls))) localStorage.setItem(k, v); } catch {}
    const S = (window.__gl = { calls: 0, tris: 0, frames: [], cur: { calls: 0, tris: 0 } });
    const tri = (mode, n, inst = 1) => (mode === 4 ? n / 3 : mode === 5 || mode === 6 ? n - 2 : 0) * inst;
    for (const C of [WebGL2RenderingContext, WebGLRenderingContext]) {
      const p = C.prototype;
      const de = p.drawElements, da = p.drawArrays, dei = p.drawElementsInstanced, dai = p.drawArraysInstanced;
      p.drawElements = function (m, n, t, o) { S.cur.calls++; S.cur.tris += tri(m, n); return de.apply(this, arguments); };
      p.drawArrays = function (m, f, n) { S.cur.calls++; S.cur.tris += tri(m, n); return da.apply(this, arguments); };
      if (dei) p.drawElementsInstanced = function (m, n, t, o, i) { S.cur.calls++; S.cur.tris += tri(m, n, i); return dei.apply(this, arguments); };
      if (dai) p.drawArraysInstanced = function (m, f, n, i) { S.cur.calls++; S.cur.tris += tri(m, n, i); return dai.apply(this, arguments); };
    }
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => raf((t) => { if (S.cur.calls) { S.frames.push(S.cur); if (S.frames.length > 120) S.frames.shift(); } S.cur = { calls: 0, tris: 0 }; cb(t); });
  }, ls);
  page.on("console", (m) => { if (m.type() === "error" || /\[proto\]/.test(m.text())) console.log("console:", m.text()); });
  page.on("pageerror", (e) => console.log("pageerror:", e.message));
  await page.goto(url, { waitUntil: "load" });
  await page.waitForTimeout(+wait);
  const info = await page.evaluate(() => {
    const f = window.__gl.frames, n = f.length || 1;
    const max = f.reduce((a, x) => ({ calls: Math.max(a.calls, x.calls), tris: Math.max(a.tris, x.tris) }), { calls: 0, tris: 0 });
    return { framesSampled: f.length, maxCallsPerFrame: max.calls, maxTrisPerFrame: Math.round(max.tris), extra: window.__stats ? window.__stats() : null };
  });
  console.log(JSON.stringify(info));
  await page.screenshot({ path: out });
  await browser.close();
})();
