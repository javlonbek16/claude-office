const { chromium } = require(process.env.PW);
(async () => {
  const b = await chromium.launch({ channel: "chrome", headless: false, args: ["--disable-gpu-vsync", "--disable-frame-rate-limit", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--window-size=1440,980"] });
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  await p.addInitScript(() => localStorage.setItem("claude-office-view", "3d"));
  for (const u of process.argv.slice(2)) {
    await p.goto(u); await p.waitForTimeout(9000);
    const fps = await p.evaluate(() => new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 4000) requestAnimationFrame(f); else r(n / ((performance.now() - t0) / 1000)); }; requestAnimationFrame(f); }));
    console.log(u, "rAF fps", fps.toFixed(0));
  }
  await b.close();
})();
