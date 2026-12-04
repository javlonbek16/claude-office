#!/usr/bin/env node
// Ko'rinish qabuli (test-plan §10b, VIS-01): sukut kamera kadrida OLDIN | KEYIN skrinshoti bitta rasmda.
// Ikkala server/harness bir xil rollar, holatlar va viewport bilan ochiladi; kamera tegilmaydi (home), maslahatlar yopiq.
//
//   node tools/qa/vis-compare.js --before 7781 --after 7782 [--path '/?debug'] [--out /tmp/qa-vis] \
//        [--label-before reliz-d --label-after <hash>] [--w 1600 --h 900] [--wait 30000] [--name day-12]
//   harness: --path '/prototype/scene-dev.html?n=12&hud=0&labels=0&tod=day'
//
// Natija: <out>/<name>-before.png, -after.png, <name>-compare.png (yonma-yon, yorliqli) va piksel farqi % (faqat yordamchi
// raqam — qabul mezoni ko'z bilan: farq birinchi qarashda ko'rinishi kerak). Faqat o'qiydi: ws-guard live rejimda
// hello/visibility/office/watch/convos'dan boshqa xabarlar bloklanadi.
const fs = require("fs");
const path = require("path");
const { guardWs } = require("./ws-guard");

const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const BEFORE = +arg("before"), AFTER = +arg("after");
const PATH = arg("path", "/?debug"), OUT = arg("out", "/tmp/qa-vis"), NAME = arg("name", "vis");
const W = +arg("w", 1600), H = +arg("h", 900), WAIT = +arg("wait", 30000);
const LB = arg("label-before", `oldin :${BEFORE}`), LA = arg("label-after", `keyin :${AFTER}`);
const FORBIDDEN = new Set([7788, 7799, 3200, 3410, 3500, 3600, 7890, 10000]);
if (!BEFORE || !AFTER) { console.error("kerak: --before <port> --after <port>"); process.exit(2); }
for (const p of [BEFORE, AFTER]) if (FORBIDDEN.has(p) && !process.argv.includes("--allow-live")) {
  console.error(`port ${p} taqiqlangan (jonli/mehmon). Faqat-ko'rish uchun ataylab kerak bo'lsa --allow-live`); process.exit(2);
}
const PW = process.env.QA_PLAYWRIGHT || "/home/everlast/.local/share/mcp-servers/node_modules/playwright";
const { chromium } = require(PW);

async function shot(browser, port, file) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  await guardWs(ctx, { sandbox: false });
  await ctx.addInitScript(() => { try { localStorage.setItem("co.hints.v1", JSON.stringify(["rail", "waiting", "sheet", "camera"])); } catch {} });
  const page = await ctx.newPage(), errs = [];
  page.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  page.on("response", (r) => { if (r.status() >= 400 && !/favicon/.test(r.url())) errs.push(r.status() + " " + r.url()); });
  await page.goto(`http://127.0.0.1:${port}${PATH}`, { waitUntil: "load", timeout: 60000 });
  await page.waitForTimeout(WAIT);                      // headless SwiftShader sekin: kamera/yuklanish tinchlansin
  await page.screenshot({ path: file });
  await ctx.close();
  return errs;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.QA_CHROME || "/usr/bin/google-chrome", headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const fb = path.join(OUT, `${NAME}-before.png`), fa = path.join(OUT, `${NAME}-after.png`), fc = path.join(OUT, `${NAME}-compare.png`);
  const eb = await shot(browser, BEFORE, fb), ea = await shot(browser, AFTER, fa);
  // yonma-yon kompozit + piksel farqi (brauzer canvas'ida, qo'shimcha paketsiz)
  const page = await browser.newPage({ viewport: { width: W * 2 + 24, height: H + 56 } });
  const b64 = (f) => "data:image/png;base64," + fs.readFileSync(f).toString("base64");
  await page.setContent(`<body style="margin:0;background:#111;color:#eee;font:600 22px system-ui">
    <div style="display:flex;gap:24px"><figure style="margin:0"><figcaption style="padding:12px">OLDIN — ${LB}</figcaption><img id="a" src="${b64(fb)}"></figure>
    <figure style="margin:0"><figcaption style="padding:12px">KEYIN — ${LA}</figcaption><img id="b" src="${b64(fa)}"></figure></div></body>`);
  const diff = await page.evaluate(async () => {
    const imgs = [document.getElementById("a"), document.getElementById("b")];
    await Promise.all(imgs.map((i) => i.decode()));
    const data = imgs.map((i) => { const c = document.createElement("canvas"); c.width = i.naturalWidth; c.height = i.naturalHeight;
      const x = c.getContext("2d"); x.drawImage(i, 0, 0); return x.getImageData(0, 0, c.width, c.height).data; });
    let n = 0; const tot = data[0].length / 4;
    for (let k = 0; k < data[0].length; k += 4) if (Math.abs(data[0][k] - data[1][k]) + Math.abs(data[0][k + 1] - data[1][k + 1]) + Math.abs(data[0][k + 2] - data[1][k + 2]) > 48) n++;
    return +(100 * n / tot).toFixed(1);
  });
  await page.screenshot({ path: fc, fullPage: true });
  await browser.close();
  console.log(JSON.stringify({ compare: fc, before: fb, after: fa, pixelDiffPct: diff, errors: { before: eb, after: ea } }));
  // Reliz D: sukut kadrda 1.5–2.2 % → foydalanuvchi "sezilmaydi" dedi (test-plan VIS-02)
  if (diff <= 3) console.log(`OGOHLANTIRISH: piksel farqi ${diff} % ≤ 3 % — farq sukut kadrda sezilmasligi mumkin, ko'z bilan qat'iy tekshiring`);
})().catch((e) => { console.error("FATAL", e.message); process.exit(1); });
