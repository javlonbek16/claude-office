// Headless Chrome (SwiftShader) bilan furniture.html / prototype/scene-dev.html skrinshotlari.
// PW=<playwright> node shot.cjs <base url> <out dir> <name=path?query> ...
const { chromium } = require(process.env.PW || "playwright");
(async () => {
  const [base, out, ...jobs] = process.argv.slice(2);
  const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  for (const job of jobs) {
    // name=path[@waitMs] — waitMs berilmasa window.__ready kutiladi
    const eq = job.indexOf("="), name = job.slice(0, eq);
    const [path, wait = "0"] = job.slice(eq + 1).split("@");
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    page.on("pageerror", (e) => console.log(name, "pageerror:", e.message));
    page.on("console", (m) => { if ((m.type() === "error" || m.type() === "warning") && !/GPU stall|favicon|404/.test(m.text())) console.log(name, "console:", m.text()); });
    await page.goto(base + path, { waitUntil: "load" });
    if (+wait) await page.waitForTimeout(+wait);
    else await page.waitForFunction(() => window.__ready, null, { timeout: 120000 });
    const info = await page.evaluate(() => window.__ready || null);
    await page.screenshot({ path: `${out}/${name}.png` });
    console.log(name, JSON.stringify(info));
    await page.close();
  }
  await browser.close();
})();
