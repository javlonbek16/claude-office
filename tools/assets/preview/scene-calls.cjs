// Yangi sahna (prototype/scene-dev.html) skrinshoti + draw call taqsimoti guruhlar bo'yicha.
// PW=<playwright> node scene-calls.cjs <url> <out.png> [waitMs]
// Chiqish: har guruh uchun ko'rinadigan mesh soni (asosiy pass) va soya tashuvchilar (soya pass) — statik dunyo byudjeti uchun.
const { chromium } = require(process.env.PW || "playwright");
(async () => {
  const [url, out, wait = "30000"] = process.argv.slice(2);
  const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on("pageerror", (e) => console.log("pageerror:", e.message));
  await page.goto(url, { waitUntil: "load" });
  await page.waitForTimeout(+wait);
  const info = await page.evaluate(() => {
    const d = window.__scene._debug, groups = {};
    const visible = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
    for (const top of d.scene.children) {
      const key = top.name || top.type;
      const g = (groups[key] ||= { meshes: 0, shadow: 0, tris: 0 });
      top.traverse((o) => {
        if (!(o.isMesh || o.isPoints || o.isLine) || !visible(o)) return;
        g.meshes++; if (o.castShadow) g.shadow++;
        const geo = o.geometry; g.tris += ((geo.index ? geo.index.count : geo.attributes.position?.count || 0) / 3) * (o.isInstancedMesh ? o.count : 1);
      });
    }
    return { stats: window.__stats(), groups };
  });
  console.log(JSON.stringify(info));
  await page.screenshot({ path: out });
  await browser.close();
})();
