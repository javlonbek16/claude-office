// Real-GPU FPS: headed Chrome (short-lived window), vsync off => uncapped fps = GPU/CPU headroom.
const { chromium } = require(process.env.PW);
(async () => {
  const urls = process.argv.slice(2);
  const b = await chromium.launch({ channel: "chrome", headless: false,
    args: ["--disable-gpu-vsync", "--disable-frame-rate-limit", "--ignore-gpu-blocklist", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--window-size=1440,980"] });
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  for (const u of urls) {
    await p.goto(u); await p.waitForTimeout(6000);
    const samples = [];
    for (let i = 0; i < 8; i++) { await p.waitForTimeout(500); samples.push(await p.evaluate(() => window.__stats && window.__stats())); }
    const gpu = await p.evaluate(() => { const c = document.createElement("canvas").getContext("webgl2"); const e = c.getExtension("WEBGL_debug_renderer_info"); return c.getParameter(e.UNMASKED_RENDERER_WEBGL); });
    const fps = samples.filter(Boolean).map((s) => s.fps), last = samples[samples.length - 1] || {};
    console.log(JSON.stringify({ url: u.split("?")[1] || "", gpu, fpsMin: Math.min(...fps).toFixed(0), fpsAvg: (fps.reduce((a, b) => a + b, 0) / fps.length).toFixed(0), calls: last.calls, tris: last.tris, cpuMs: last.frameMs && last.frameMs.toFixed(2) }));
  }
  await b.close();
})();
