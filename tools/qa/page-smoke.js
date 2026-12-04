#!/usr/bin/env node
// Faqat-ko'rish smoke (haqiqiy server): CSP sarlavhasi, /health.json, GLB statuslari, konsol/pageerror/4xx, CSP buzilishlari,
// ⋯ → "Ofisni yopish…" → modal → Esc (hech narsa yuborilmaydi), sahna stats va document.hidden → fps 0.
//   node tools/qa/page-smoke.js <port> [skrinshot.png]          — sandbox server (7781…)
//   node tools/qa/page-smoke.js 7788 out.png --allow-live         — deploy'dan keyingi jonli smoke (faqat ko'rish)
// ws-guard live rejimda: hello/visibility/office/watch/convos'dan boshqa xabar chiqmaydi. Exit 1 — muammo bor.
const http = require("http");
const { guardWs } = require("./ws-guard");
const [PORT, OUT = ""] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const LIVE = new Set(["7788", "7799"]);
if (!PORT) { console.error("kerak: <port> [png]"); process.exit(2); }
if (LIVE.has(PORT) && !process.argv.includes("--allow-live")) { console.error(`port ${PORT} jonli — ataylab bo'lsa --allow-live`); process.exit(2); }
const { chromium } = require(process.env.QA_PLAYWRIGHT || "/home/everlast/.local/share/mcp-servers/node_modules/playwright");

const get = (p) => new Promise((res) => http.get({ host: "127.0.0.1", port: +PORT, path: p }, (r) => {
  let b = ""; r.on("data", (c) => (b += c)); r.on("end", () => res({ status: r.statusCode, headers: r.headers, body: b }));
}).on("error", (e) => res({ status: 0, err: e.message })));

(async () => {
  const root = await get("/"), health = await get("/health.json");
  const cspHdr = root.headers && root.headers["content-security-policy"] ? "enforce" : root.headers && root.headers["content-security-policy-report-only"] ? "report-only" : "yo'q";
  const b = await chromium.launch({ executablePath: process.env.QA_CHROME || "/usr/bin/google-chrome", headless: true, args: ["--use-gl=angle", "--use-angle=swiftshader"] });
  const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } });
  const guard = await guardWs(ctx, { sandbox: false });
  await ctx.addInitScript(() => { window.__csp = []; document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(e.violatedDirective + " " + e.blockedURI)); });
  const page = await ctx.newPage(), cons = [], errs = [], bad = [], glb = {};
  page.on("console", (m) => { if (m.type() === "error") cons.push(m.text().slice(0, 200)); });
  page.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  page.on("response", (r) => { if (/\.glb/.test(r.url())) glb[r.url().split("/").pop().split("?")[0]] = r.status(); if (r.status() >= 400) bad.push(r.status() + " " + r.url()); });
  await page.goto(`http://127.0.0.1:${PORT}/?debug`, { waitUntil: "load", timeout: 60000 });
  await page.waitForTimeout(30000);
  if (OUT) await page.screenshot({ path: OUT });
  const vis = (sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(); return !e.closest("[hidden]") && r.width > 0; }, sel);
  const close = { more: await vis(".co-tab__more") };
  if (close.more) {
    await page.evaluate(() => (document.querySelector(".co-tab.is-active .co-tab__more") || document.querySelector(".co-tab__more")).click());
    await page.waitForTimeout(400);
    const idx = await page.evaluate(() => [...document.querySelectorAll(".co-menu .co-menu__item")].findIndex((e) => /yopish/i.test(e.textContent)));
    close.item = idx >= 0;
    if (idx >= 0) {
      await page.evaluate((i) => document.querySelectorAll(".co-menu .co-menu__item")[i].click(), idx); await page.waitForTimeout(400);
      close.modal = await vis(".co-closeoffice");
      await page.keyboard.press("Escape"); await page.waitForTimeout(300); close.closedByEsc = !(await vis(".co-closeoffice"));
    }
  }
  const csp = await page.evaluate(() => window.__csp);
  const st = await page.evaluate(() => { const s = window.__office.scene.stats(); return { mode: s.mode, fps: Math.round(s.fps), agents: s.agents, pods: s.pods }; });
  await page.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, get: () => true }); Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" }); document.dispatchEvent(new Event("visibilitychange")); });
  await page.waitForTimeout(3000);
  const hiddenFps = await page.evaluate(() => window.__office.scene.stats().fps);
  await b.close();
  const glbBad = Object.entries(glb).filter(([, s]) => s !== 200);
  const ok = cspHdr === "enforce" && health.status === 200 && !cons.length && !errs.length && !bad.length && !csp.length && !glbBad.length
    && close.item && close.modal && close.closedByEsc && hiddenFps === 0 && !guard.blocked.length;
  console.log(JSON.stringify({ port: PORT, ok, cspHeader: cspHdr, health: health.status, glb: { count: Object.keys(glb).length, bad: glbBad },
    humans: Object.keys(glb).filter((n) => /male|female|hair|anims/.test(n)), scene: st, hiddenFps, close, cspViolations: csp,
    console: cons, pageErrors: errs, http4xx: bad, guard: { mode: guard.mode, blocked: guard.blocked.length } }, null, 1));
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error("FATAL", e.message); process.exit(1); });
