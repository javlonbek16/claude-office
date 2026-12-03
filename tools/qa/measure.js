// QA brauzer o'lchovi (PF-C*, PF-L*). tools/perf/measure.js asosida, lekin ilova ichki obyektlariga bog'lanmaydi:
// kadr va draw call WebGL'ning o'zidan sanaladi, shu sabab eski (window.__office3d) va yangi (2-bosqichdan keyin,
// window.__office.scene) klientda bir xil ishlaydi. tris/mode faqat ilova bersa (legacy renderer.info yoki scene.stats()).
//
//   node tools/qa/measure.js --port 7781 [--path '/?debug'] [--office cp-qa-sandbox] [--browser chrome|firefox]
//        [--scenarios load,active,quiet,drawer,hidden] [--secs 15] [--noao] [--sandbox] [--shot /tmp/qa-co/shots/x.png]
// --sandbox: server `tools/qa/sandbox.sh env` bilan ishga tushirilgan (ws-guard buni o'zi ham tekshiradi).
// --shot faqat --sandbox bilan: jonli ofis agentlarining ekranlari skrinshotga tushmasin (security Q4).
//
// Senariylar: load — yuklanish va long task'lar; active — kursor harakati; quiet — 6 s jimlikdan keyin;
// drawer — `1` tugmasi bilan drawer ochiq, jim; hidden — document.hidden emulyatsiyasi (Playwright haqiqiy yashirishga yo'l qo'ymaydi).
// Firefox'da CDP yo'q: jarayon CPU va TaskDuration chiqmaydi, faqat fps/draw call.
// 7788 (ishlab turgan nusxa) ga o'lchov qilinmaydi.
const fs = require("fs");
const PW = "/home/everlast/.npm/_npx/9833c18b2d85bc59/node_modules/playwright-core";
const { chromium, firefox } = require(PW);
const { guardWs } = require("./ws-guard.js");
const { ownerGoto } = require("./owner.js");

const a = process.argv.slice(2);
const opt = { port: 7781, path: "/?debug", browser: "chrome", scenarios: "load,active,quiet,drawer,hidden", secs: 15 };
for (let i = 0; i < a.length; i++) {
  const k = a[i], v = a[i + 1];
  if (k === "--port") (opt.port = +v), i++;
  else if (k === "--path") (opt.path = v), i++;
  else if (k === "--office") (opt.office = v), i++;
  else if (k === "--browser") (opt.browser = v), i++;
  else if (k === "--scenarios") (opt.scenarios = v), i++;
  else if (k === "--secs") (opt.secs = +v), i++;
  else if (k === "--noao") opt.noao = true;
  else if (k === "--shot") (opt.shot = v), i++;
  else if (k === "--sandbox") opt.sandbox = true;
  else { console.error("noma'lum parametr:", k); process.exit(2); }
}
const FORBIDDEN = [7788, 7799, 3200, 3410, 3500, 3600, 7890, 10000]; // ishlab turgan nusxa va internetga ochiq (Funnel) portlar
if (FORBIDDEN.includes(opt.port)) { console.error(`${opt.port} — taqiqlangan port (architecture §6.1)`); process.exit(1); }
if (opt.shot && !opt.sandbox) { console.error("--shot faqat --sandbox bilan (jonli ofis skrinshoti olinmaydi)"); process.exit(1); }
const URL0 = `http://127.0.0.1:${opt.port}${opt.path}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Sahifa ichida: WebGL draw chaqiriqlarini sanash; rAF oralig'ida draw bo'lsa — chizilgan kadr.
const INIT = () => {
  window.__qa = { draws: 0, tris: 0, frames: 0, drawsInFrames: 0, trisInFrames: 0, firstDrawAt: null, long: [] };
  try { new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__qa.long.push(e.duration))).observe({ type: "longtask", buffered: true }); } catch {}
  const wrap = (proto) => {
    if (!proto) return;
    // [nomi, count indeksi, instanceCount indeksi]; mode=4 (TRIANGLES) bo'lsa uchburchak = count/3 × instance
    for (const [fn, ci, ii] of [["drawArrays", 2, -1], ["drawElements", 1, -1], ["drawArraysInstanced", 2, 3], ["drawElementsInstanced", 1, 4], ["drawRangeElements", 3, -1]]) {
      const orig = proto[fn];
      if (!orig) continue;
      proto[fn] = function (...args) {
        const q = window.__qa; q.draws++;
        if (args[0] === 4) q.tris += Math.floor(args[ci] / 3) * (ii >= 0 ? args[ii] : 1);
        if (q.firstDrawAt === null) q.firstDrawAt = performance.now();
        return orig.apply(this, args);
      };
    }
  };
  wrap(window.WebGL2RenderingContext && WebGL2RenderingContext.prototype);
  wrap(window.WebGLRenderingContext && WebGLRenderingContext.prototype);
  let last = 0, lastT = 0;
  const tick = () => {
    const q = window.__qa;
    if (q.draws !== last) { q.frames++; q.drawsInFrames += q.draws - last; q.trisInFrames += q.tris - lastT; last = q.draws; lastT = q.tris; }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

const appStats = () => {
  try {
    if (window.__office && window.__office.scene && window.__office.scene.stats) return { src: "scene.stats", ...window.__office.scene.stats() };
    const o = window.__office3d;
    if (o && o.renderer) return { src: "legacy (calls/tris GL hook'dan olinadi)" };
  } catch (e) { return { src: "error", err: String(e) }; }
  return { src: "none" };
};

async function procCpu(bcdp) {
  if (!bcdp) return null;
  const { processInfo } = await bcdp.send("SystemInfo.getProcessInfo");
  const m = {}; for (const p of processInfo) m[p.type] = (m[p.type] || 0) + p.cpuTime; return m;
}

async function windowMeasure(page, cdp, bcdp, label, { active = false } = {}) {
  await page.evaluate(() => { const q = window.__qa; q.frames = 0; q.drawsInFrames = 0; q.trisInFrames = 0; q.long = []; });
  const m0 = cdp ? await cdp.send("Performance.getMetrics") : null;
  const c0 = await procCpu(bcdp); const t0 = Date.now();
  let iv; if (active) iv = setInterval(() => page.mouse.move(500 + Math.random() * 300, 400 + Math.random() * 100).catch(() => {}), 200);
  await sleep(opt.secs * 1000); if (iv) clearInterval(iv);
  const dt = (Date.now() - t0) / 1000;
  const m1 = cdp ? await cdp.send("Performance.getMetrics") : null;
  const c1 = await procCpu(bcdp);
  const q = await page.evaluate(() => ({ frames: window.__qa.frames, draws: window.__qa.drawsInFrames, tris: window.__qa.trisInFrames, long: window.__qa.long.slice(0), heap: performance.memory ? performance.memory.usedJSHeapSize : null }));
  const st = await page.evaluate(appStats);
  const g = (m, n) => m.metrics.find((x) => x.name === n).value;
  const r = { label, fps: +(q.frames / dt).toFixed(1), drawCallsPerFrame: q.frames ? Math.round(q.draws / q.frames) : 0, trisPerFrame: q.frames ? Math.round(q.tris / q.frames) : 0, app: st,
    longTasks: q.long.length, longMaxMs: q.long.length ? Math.round(Math.max(...q.long)) : 0 };
  if (m0) Object.assign(r, { mainThreadBusy: +(((g(m1, "TaskDuration") - g(m0, "TaskDuration")) / dt) * 100).toFixed(1), heapMB: +(g(m1, "JSHeapUsedSize") / 1048576).toFixed(1) });
  if (c0) { r.procCpu = {}; for (const k of Object.keys(c1)) r.procCpu[k] = +(((c1[k] - (c0[k] || 0)) / dt) * 100).toFixed(1); }
  console.log(JSON.stringify(r));
  return r;
}

(async () => {
  const load = fs.readFileSync("/proc/loadavg", "utf8").split(" ").slice(0, 3).join(" ");
  console.log(JSON.stringify({ url: URL0, browser: opt.browser, office: opt.office || "standart", load }));
  const isFF = opt.browser === "firefox";
  const b = isFF
    ? await firefox.launch({ headless: false })
    : await chromium.launch({ headless: false, executablePath: "/usr/bin/google-chrome", args: ["--window-position=4000,4000", "--window-size=1600,900", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--disable-background-timer-throttling"] });
  try {
    const ctx = await b.newContext({ viewport: { width: 1600, height: 900 } });
    const bcdp = isFF ? null : await b.newBrowserCDPSession();
    if (opt.noao) await ctx.addInitScript(() => localStorage.setItem("claude-office-ao", "0"));
    await ctx.addInitScript(INIT);
    const guard = await guardWs(ctx, { sandbox: !!opt.sandbox });   // jonli ofis pane'lariga kiritish ketmasin (drawer senariysi `1` bosadi)
    const page = await ctx.newPage();
    const cdp = isFF ? null : await ctx.newCDPSession(page);
    if (cdp) await cdp.send("Performance.enable");
    const errors = [];
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 200)); });
    page.on("pageerror", (e) => errors.push("pageerror: " + String(e).slice(0, 200)));
    const external = [], bad = [];
    page.on("response", (r) => { const u = new URL(r.url()); if (u.hostname !== "127.0.0.1" && u.protocol.startsWith("http")) external.push(r.url()); if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`); });

    const T = Date.now();
    const auth = await ownerGoto(page, URL0, { sandbox: !!opt.sandbox });   // egasi tokeni (Reliz B) yoki oddiy ochish
    const loadWallMs = Date.now() - T;
    await page.waitForFunction(() => window.__qa.firstDrawAt !== null, null, { timeout: 30000 });
    await sleep(6000);
    const nav = await page.evaluate(() => {
      const n = performance.getEntriesByType("navigation")[0], res = performance.getEntriesByType("resource");
      const glb = res.filter((r) => r.name.endsWith(".glb"));
      return { dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd), firstDrawMs: Math.round(window.__qa.firstDrawAt),
        transferKB: Math.round((res.reduce((s, r) => s + (r.transferSize || 0), 0) + (n.transferSize || 0)) / 1024), requests: res.length + 1,
        glbDoneMs: glb.length ? Math.round(Math.max(...glb.map((r) => r.responseEnd))) : null,
        startupLongTasks: window.__qa.long.length, startupLongestMs: Math.round(Math.max(0, ...window.__qa.long)), startupLongSumMs: Math.round(window.__qa.long.reduce((s, x) => s + x, 0)) };
    });
    const sc = opt.scenarios.split(",");
    if (sc.includes("load")) console.log(JSON.stringify({ label: "load", auth: auth.mode, loadWallMs, ...nav }));

    if (opt.office) {
      await page.evaluate((name) => {
        const btns = [...document.querySelectorAll("button, [role=tab]")];
        const bt = btns.find((x) => x.textContent.trim() === name || x.textContent.trim() === name.replace(/^cp-/, ""));
        if (bt) bt.click();
      }, opt.office);
      await sleep(5000);
    }
    if (sc.includes("active")) await windowMeasure(page, cdp, bcdp, "active (kursor harakati)", { active: true });
    if (sc.includes("quiet")) { await page.mouse.move(5, 5); await sleep(6000); await windowMeasure(page, cdp, bcdp, "quiet (6 s jimlikdan keyin)"); }
    if (sc.includes("drawer")) { await page.keyboard.press("1"); await sleep(3000); await page.mouse.move(5, 5); await sleep(3000); await windowMeasure(page, cdp, bcdp, "drawer ochiq, jim"); await page.keyboard.press("Escape"); await sleep(1000); }
    if (opt.shot && guard.mode === "sandbox") await page.screenshot({ path: opt.shot });
    else if (opt.shot) console.log(`skrinshot olinmadi: guard rejimi ${guard.mode}`);
    if (sc.includes("hidden")) {
      // Playwright sahifalarni doim "visible" qilib turadi (tab almashtirish ham, minimallashtirish ham ta'sir qilmaydi).
      // Shuning uchun emulyatsiya: document.hidden/visibilityState almashtiriladi va visibilitychange chiqariladi.
      // Bu ilova mantig'ini (render to'xtashi, WS visibility xabari) tekshiradi; haqiqiy tab almashtirish — BR testida qo'lda.
      const setHidden = (h) => page.evaluate((hh) => {
        Object.defineProperty(document, "hidden", { configurable: true, get: () => hh });
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (hh ? "hidden" : "visible") });
        document.dispatchEvent(new Event("visibilitychange"));
      }, h);
      await setHidden(true); await sleep(1000);
      await windowMeasure(page, cdp, bcdp, "hidden (emulyatsiya)");
      await setHidden(false);
    }
    console.log(JSON.stringify({ label: "network/console", externalRequests: external.slice(0, 10), http4xx5xx: bad.slice(0, 10), consoleErrors: errors.slice(0, 10), wsGuardMode: guard.mode, wsGuardBlocked: guard.blocked.slice(0, 10) }));
  } finally {
    await b.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
