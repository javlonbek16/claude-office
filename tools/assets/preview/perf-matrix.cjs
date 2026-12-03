// Yangi sahna: haqiqiy GPU'da FPS matritsasi (xodimlar × sifat). Headed Chrome, vsync o'chiq — FPS = GPU/CPU zaxirasi.
// FAQAT architect o'lchov navbati kelganda va load ≤ 16 bo'lsa ishga tushiring (noutbuk qoidasi).
// PW=<playwright> node perf-matrix.cjs <base url, masalan http://127.0.0.1:7794/prototype/scene-dev.html> [n=1,12,20] [q=low,med,high]
// Sahna render-on-demand: o'lchov paytida har kadrda invalidate() chaqiriladi (doimiy render), aks holda idle'da 0 fps.
const { chromium } = require(process.env.PW || "playwright");
(async () => {
  const [base, ns = "1,12,20", qs = "low,med,high"] = process.argv.slice(2);
  const b = await chromium.launch({ channel: "chrome", headless: false,
    args: ["--disable-gpu-vsync", "--disable-frame-rate-limit", "--ignore-gpu-blocklist", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--window-size=1440,980"] });
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  const rows = [];
  for (const n of ns.split(",")) for (const q of qs.split(",")) {
    await p.goto(`${base}?n=${n}&q=${q}&hud=0`);
    await p.waitForFunction(() => window.__ready, null, { timeout: 90000 }).catch(() => {});
    await p.waitForTimeout(3000);
    await p.evaluate(() => { const f = () => { window.__scene.invalidate(); window.__bench = requestAnimationFrame(f); }; f(); });
    await p.waitForTimeout(2000);
    const s = [];
    for (let i = 0; i < 10; i++) { await p.waitForTimeout(500); s.push(await p.evaluate(() => window.__stats())); }
    await p.evaluate(() => cancelAnimationFrame(window.__bench));
    const fps = s.map((x) => x.fps), last = s.at(-1);
    const row = { n: +n, q, fpsMin: Math.round(Math.min(...fps)), fpsAvg: Math.round(fps.reduce((a, c) => a + c, 0) / fps.length), calls: last.calls, tris: last.tris, cpuMs: +last.frameMs.toFixed(2), pr: last.pixelRatio };
    rows.push(row);
    console.log(JSON.stringify(row));
  }
  const gpu = await p.evaluate(() => { const c = document.createElement("canvas").getContext("webgl2"); const e = c.getExtension("WEBGL_debug_renderer_info"); return c.getParameter(e.UNMASKED_RENDERER_WEBGL); });
  console.log(`\nGPU: ${gpu}\n| n | q | fps min / avg | calls | tri | CPU ms |\n|---|---|---|---|---|---|`);
  for (const r of rows) console.log(`| ${r.n} | ${r.q} | ${r.fpsMin} / ${r.fpsAvg} | ${r.calls} | ${(r.tris / 1000).toFixed(0)}k | ${r.cpuMs} |`);
  await b.close();
})();
