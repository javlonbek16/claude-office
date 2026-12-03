const { chromium } = require("/home/everlast/.npm/_npx/9833c18b2d85bc59/node_modules/playwright-core");
// QUERY: yangi klient (2-bosqich) uchun "?debug" (window.__office), demo uchun "?debug&demo"
const URL0 = `http://127.0.0.1:${process.env.PORT || 7799}/${process.env.QUERY || ""}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const INIT = () => {
  window.__upd = []; window.__long = [];
  try { new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__long.push(e.duration))).observe({ type: "longtask", buffered: true }); } catch {}
  let sv; Object.defineProperty(window, "setView3d", { configurable: true, get: () => sv, set(fn) { sv = (v) => { const u = v.update; v.update = (o) => { const t = performance.now(); u(o); window.__upd.push(performance.now() - t); }; window.__firstFrameAt = null; fn(v); }; } });
  // yangi klient: `state` xabari ishlovi (store + UI + sahna) vaqti — WebSocket onmessage o'rami orqali
  const WS0 = window.WebSocket;
  window.WebSocket = class extends WS0 { set onmessage(fn) { super.onmessage = (ev) => { const st = typeof ev.data === "string" && ev.data.startsWith('{"t":"state"'); const t = performance.now(); fn(ev); if (st) window.__upd.push(performance.now() - t); }; } get onmessage() { return super.onmessage; } };
  // frame probe
  window.__fr = { renders: 0, frames: 0, calls: 0, tris: 0, samples: 0 };
  let hooked = false, lastR = 0;
  const tick = () => { requestAnimationFrame(tick);
    const o = window.__office3d || (window.__office && window.__office.scene.debug); if (!o) return;
    if (!hooked) { hooked = true; o.renderer.info.autoReset = false; const r0 = o.renderer.render.bind(o.renderer); o.renderer.render = (s, c) => { window.__fr.renders++; if (!window.__firstFrameAt) window.__firstFrameAt = performance.now(); return r0(s, c); }; }
    if (window.__fr.renders !== lastR) { lastR = window.__fr.renders; window.__fr.frames++; const i = o.renderer.info.render; window.__fr.calls += i.calls; window.__fr.tris += i.triangles; window.__fr.samples++; window.__fr.lastCalls = i.calls; window.__fr.lastTris = i.triangles; o.renderer.info.reset(); }
  }; requestAnimationFrame(tick);
};
async function procCpu(bcdp) { const { processInfo } = await bcdp.send("SystemInfo.getProcessInfo"); const m = {}; for (const p of processInfo) m[p.type] = (m[p.type] || 0) + p.cpuTime; return m; }
async function window_(page, cdp, bcdp, secs, active, label) {
  await page.evaluate(() => { window.__fr.frames = 0; window.__fr.calls = 0; window.__fr.tris = 0; window.__fr.samples = 0; window.__upd = []; window.__long = []; });
  const m0 = await cdp.send("Performance.getMetrics"); const c0 = await procCpu(bcdp); const t0 = Date.now();
  let iv; if (active) iv = setInterval(() => page.mouse.move(500 + Math.random() * 300, 400 + Math.random() * 100).catch(() => {}), 400);
  await sleep(secs * 1000); if (iv) clearInterval(iv);
  const dt = (Date.now() - t0) / 1000; const m1 = await cdp.send("Performance.getMetrics"); const c1 = await procCpu(bcdp);
  const g = (m, n) => m.metrics.find((x) => x.name === n).value;
  const fr = await page.evaluate(() => ({ ...window.__fr, upd: window.__upd, long: window.__long, labels: document.querySelectorAll(".labels3d > *").length, dom: document.getElementsByTagName("*").length, mode: window.__office ? window.__office.scene.stats().mode : "-" }));
  const upd = fr.upd.length ? (fr.upd.reduce((a, b) => a + b, 0) / fr.upd.length).toFixed(1) + "ms avg / " + Math.max(...fr.upd).toFixed(1) + "ms max" : "-";
  const cpu = {}; for (const k of Object.keys(c1)) cpu[k] = (((c1[k] - (c0[k] || 0)) / dt) * 100).toFixed(1) + "%";
  console.log(JSON.stringify({ label, fps: (fr.frames / dt).toFixed(1), drawCallsPerFrame: Math.round(fr.calls / Math.max(1, fr.samples)), trisPerFrame: Math.round(fr.tris / Math.max(1, fr.samples)),
    mainThreadBusy: (((g(m1, "TaskDuration") - g(m0, "TaskDuration")) / dt) * 100).toFixed(1) + "%", scriptBusy: (((g(m1, "ScriptDuration") - g(m0, "ScriptDuration")) / dt) * 100).toFixed(1) + "%",
    heapMB: (g(m1, "JSHeapUsedSize") / 1048576).toFixed(1), procCpu: cpu, mode: fr.mode, update: upd, longTasks: fr.long.length, longMax: fr.long.length ? Math.round(Math.max(...fr.long)) : 0, labels: fr.labels, domNodes: fr.dom }));
}
(async () => {
  const office = process.argv[2] || "claude-office", ao = process.argv[3] !== "noao";
  const b = await chromium.launch({ headless: false, executablePath: "/usr/bin/google-chrome", args: ["--window-position=4000,4000", "--window-size=1600,900", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--disable-background-timer-throttling"] });
  const ctxx = await b.newContext({ viewport: { width: 1600, height: 900 } });
  const bcdp = await b.newBrowserCDPSession();
  if (!ao) await ctxx.addInitScript(() => localStorage.setItem("claude-office-ao", "0"));
  await ctxx.addInitScript(INIT);
  const page = await ctxx.newPage(); const cdp = await ctxx.newCDPSession(page); await cdp.send("Performance.enable");
  const T = Date.now(); await page.goto(URL0, { waitUntil: "load" }); const loadMs = Date.now() - T;
  await page.waitForFunction(() => window.__firstFrameAt, null, { timeout: 30000 });
  const nav = await page.evaluate(() => { const n = performance.getEntriesByType("navigation")[0]; const res = performance.getEntriesByType("resource");
    const glb = res.filter((r) => r.name.endsWith(".glb")); return { dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd), firstFrame: Math.round(window.__firstFrameAt),
      transferKB: Math.round((res.reduce((a, r) => a + (r.transferSize || r.encodedBodySize || 0), 0) + (n.transferSize || 0)) / 1024), requests: res.length + 1,
      glbDone: glb.length ? Math.round(Math.max(...glb.map((r) => r.responseEnd))) : null, jsKB: Math.round(res.filter((r) => r.name.endsWith(".js")).reduce((a, r) => a + (r.encodedBodySize || 0), 0) / 1024) }; });
  // wait until humans are loaded (models) then a bit more for shader compile
  await sleep(6000);
  const nav2 = await page.evaluate(() => ({ glbDone: Math.round(Math.max(0, ...performance.getEntriesByType("resource").filter((r) => r.name.endsWith(".glb")).map((r) => r.responseEnd))), long: window.__long.slice(0), }));
  console.log(JSON.stringify({ office, ao, pageLoadWallMs: loadMs, ...nav, glbDoneMs: nav2.glbDone, startupLongTasks: nav2.long.length, startupLongestMs: Math.round(Math.max(0, ...nav2.long)), startupLongSumMs: Math.round(nav2.long.reduce((a, b) => a + b, 0)) }));
  // pick office
  const picked = await page.evaluate((name) => { const b = [...document.querySelectorAll("#offices button")].find((x) => x.textContent === name); if (b) { b.click(); return true; } return [...document.querySelectorAll("#offices button")].map((x) => x.textContent); }, office);
  if (picked !== true) console.log("offices:", picked);
  await sleep(8000);
  const nAgents = await page.evaluate(() => (window.__office3d || window.__office.scene.debug).ents.size); console.log("entities:", nAgents);
  await window_(page, cdp, bcdp, 15, true, "active(input, 60fps target)");
  await sleep(5000);
  await window_(page, cdp, bcdp, 20, false, "quiet(no input >4s)");
  // tab yashirin: boshqa tab oldinga chiqariladi (document.hidden = true)
  const other = await ctxx.newPage(); await other.goto("about:blank"); await other.bringToFront(); await sleep(2000);
  await window_(page, cdp, bcdp, 10, false, "hidden tab");
  await page.bringToFront(); await other.close(); await sleep(3000);
  // drawer open
  await page.keyboard.press("1"); await sleep(3000);
  await window_(page, cdp, bcdp, 15, false, "drawer open, quiet");
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
