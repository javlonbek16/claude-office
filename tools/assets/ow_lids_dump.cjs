#!/usr/bin/env node
// OW boshi qovoq geometriyasi → tools/assets/src/ow-lids.json (ow_lids.py uchun; atlas UV piksellarida).
//   python3 -m http.server <port> --bind 127.0.0.1   # repo ildizidan
//   node tools/assets/ow_lids_dump.cjs <port> [ow2]
// RPM boshlarida UV joylashuvi bir xil (OW3/OW6 morph'lari OW2 dan ko'chirilgan) — bitta asosdan olinadi.
// Yuqori qovoq: eyeBlink'da pastga siljiydigan (dy < 0) teri cho'qqilari; chekka (lash line) — har x ustunida eng ko'p
// siljigan cho'qqi; pastki qovoq chekkasi — yuqoriga siljiydiganlar (dy > 0) ichida eng tepadagisi.
const { chromium } = require(process.env.QA_PLAYWRIGHT || "/home/everlast/.local/share/mcp-servers/node_modules/playwright");
const fs = require("fs"), path = require("path");
const [port, kit = "ow2"] = process.argv.slice(2);
if (!port || ["7788", "7799"].includes(port)) { console.error("kerak: <port> (7788/7799 emas) [kit]"); process.exit(2); }

(async () => {
  const b = await chromium.launch({ executablePath: process.env.QA_CHROME || "/usr/bin/google-chrome", headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage();
  await p.goto(`http://127.0.0.1:${port}/prototype/scene-dev.html?n=1&hud=0&labels=0&chars=ow`, { waitUntil: "load" });
  await p.waitForFunction(() => window.__ready, null, { timeout: 180000 });
  const out = await p.evaluate(async (kit) => {
    const { loadOWKit } = await import("/public/src/scene/characters/humans-ow.js");
    const k = await loadOWKit(`/public/models/ow/${kit}.glb`);
    let m = null; k.scene.traverse((x) => { if (x.morphTargetDictionary && !m) m = x; });
    const g = m.geometry, uv = g.attributes.uv, id = g.attributes.uv1, ix = g.index, D = m.morphTargetDictionary;
    const A = 2048, skin = (i) => Math.round(id.getX(i) / k.partStep) === 5;
    const dl = g.morphAttributes.position[D.eyeBlinkLeft], dr = g.morphAttributes.position[D.eyeBlinkRight];
    const n = uv.count, dy = new Float32Array(n), dd = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      dy[i] = dl.getY(i) + dr.getY(i);
      dd[i] = Math.hypot(dl.getX(i) + dr.getX(i), dy[i], dl.getZ(i) + dr.getZ(i));
    }
    let max = 0; for (let i = 0; i < n; i++) if (skin(i)) max = Math.max(max, dd[i]);
    const px = (i) => [+(uv.getX(i) * A).toFixed(2), +(uv.getY(i) * A).toFixed(2)];
    const upper = [];                                   // yuqori qovoq uchburchaklari (UV px)
    for (let t = 0; t < ix.count; t += 3) {
      const v = [ix.getX(t), ix.getX(t + 1), ix.getX(t + 2)];
      if (!v.every(skin)) continue;
      const w = v.map((i) => (dy[i] < 0 ? dd[i] / max : 0));
      if (Math.max(...w) >= 0.25 && Math.min(...w) >= 0.12) upper.push(v.map(px));
    }
    // chekkalar: ko'z bo'yicha (u < 0.125 — o'ng ko'z), x ustunlari 1.5 px
    const margin = (sel, pick) => {
      const res = [];
      for (const side of [0, 1]) {
        const pts = [];
        for (let i = 0; i < n; i++) if (skin(i) && sel(i) && ((uv.getX(i) * A >= 256) === !!side)) pts.push([...px(i), i]);
        if (!pts.length) { res.push([]); continue; }
        const xs = pts.map((q) => q[0]), x0 = Math.min(...xs), x1 = Math.max(...xs), line = [];
        for (let x = x0; x <= x1 + 1e-6; x += 1.5) {
          const c = pts.filter((q) => Math.abs(q[0] - x) <= 1.5);
          if (!c.length) continue;
          const best = c.reduce((a, q) => (pick(q[2]) > pick(a[2]) ? q : a));
          line.push([+x.toFixed(2), best[1]]);
        }
        res.push(line);
      }
      return res;
    };
    const upperM = margin((i) => dy[i] < 0 && dd[i] > 0.6 * max, (i) => dd[i]);
    const lowerM = margin((i) => dy[i] > 0 && dd[i] > 0.15 * max, (i) => -uv.getY(i));      // eng tepadagi (UV y kichik)
    return { kit, atlas: A, upper, upperMargin: upperM, lowerMargin: lowerM, maxDisp: max };
  }, kit);
  const f = path.join(__dirname, "src", "ow-lids.json");
  fs.writeFileSync(f, JSON.stringify(out) + "\n");
  console.log(f, "upper tri", out.upper.length, "margins", out.upperMargin.map((l) => l.length), out.lowerMargin.map((l) => l.length));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
