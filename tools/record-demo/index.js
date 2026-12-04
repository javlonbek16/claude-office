#!/usr/bin/env node
// Records the README demo: docs/assets/demo.gif and docs/assets/screenshot.png.
//
//   node tools/record-demo                 # record and write both files
//   node tools/record-demo --keep          # keep the raw frames (prints the temp dir)
//   node tools/record-demo --port 7805 --width 1280 --height 800 --fps 12 --gif-width 960
//
// What it does: starts demo-server.js (real client, scripted fake office "demo-app", no tmux/cpanel), opens it in
// headless Chrome over the DevTools protocol, plays a ~20 s scenario (office → staff working/sleeping → a task is sent
// and messages fly → a permission request is answered), captures frames with Page.startScreencast and encodes the GIF
// with ffmpeg (two-pass palette). Nothing here reads real sessions, so the output is safe to publish.
//
// Needs: Google Chrome/Chromium (CHROME=/path, default /usr/bin/google-chrome), ffmpeg, repo node_modules (ws).
// Heavy-job rule: waits while the 1-minute load average is above LOAD_MAX (default 16).
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { spawn, spawnSync } = require("child_process");
const WebSocket = require("ws");
const { startDemoServer } = require("./demo-server.js");

const ROOT = path.join(__dirname, "..", "..");

function parseArgs(argv) {
  const o = { port: 7801, width: 1280, height: 800, fps: 12, gifWidth: 960, out: path.join(ROOT, "docs", "assets"), keep: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], v = () => argv[++i];
    if (a === "--port") o.port = Number(v());
    else if (a === "--width") o.width = Number(v());
    else if (a === "--height") o.height = Number(v());
    else if (a === "--fps") o.fps = Number(v());
    else if (a === "--gif-width") o.gifWidth = Number(v());
    else if (a === "--out") o.out = path.resolve(v());
    else if (a === "--keep") o.keep = true;
    else if (a === "-h" || a === "--help") { console.log(fs.readFileSync(__filename, "utf8").split("\n").slice(1, 6).join("\n")); process.exit(0); }
    else throw new Error(`unknown argument: ${a}`);
  }
  return o;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForLoad(max = Number(process.env.LOAD_MAX || 16)) {
  for (;;) {
    const l = os.loadavg()[0];
    if (l <= max) return;
    console.log(`load ${l.toFixed(1)} > ${max}, waiting 30 s…`);
    await sleep(30000);
  }
}

function findChrome() {
  const c = [process.env.CHROME, "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].filter(Boolean);
  const hit = c.find((p) => fs.existsSync(p));
  if (!hit) throw new Error("Chrome not found (set CHROME=/path/to/chrome)");
  return hit;
}

function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let b = "";
      res.on("data", (d) => { b += d; });
      res.on("end", () => { try { resolve(JSON.parse(b)); } catch (e) { reject(e); } });
    }).on("error", reject);
  });
}

// ---------- Chrome + minimal CDP client ----------
async function launchChrome(chrome, profile, { width, height }) {
  const args = [
    "--headless=new", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "--no-first-run", "--no-default-browser-check",
    "--disable-extensions", "--disable-sync", "--disable-background-networking", "--hide-scrollbars", "--mute-audio",
    ...(process.env.DEMO_CHROME_FLAGS ? process.env.DEMO_CHROME_FLAGS.split(/\s+/) : ["--enable-unsafe-swiftshader"]), "--force-device-scale-factor=1", `--window-size=${width},${height}`, "about:blank",
  ];
  const proc = spawn(chrome, args, { stdio: ["ignore", "ignore", "pipe"] });
  proc.stderr.resume();
  const portFile = path.join(profile, "DevToolsActivePort");
  for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await sleep(100);
  if (!fs.existsSync(portFile)) { proc.kill("SIGKILL"); throw new Error("Chrome did not start (no DevToolsActivePort)"); }
  const port = Number(fs.readFileSync(portFile, "utf8").split("\n")[0]);
  let page;
  for (let i = 0; i < 50 && !page; i++) {
    page = (await getJson(`http://127.0.0.1:${port}/json/list`)).find((t) => t.type === "page");
    if (!page) await sleep(100);
  }
  return { proc, wsUrl: page.webSocketDebuggerUrl };
}

function cdp(wsUrl) {
  const ws = new WebSocket(wsUrl, { perMessageDeflate: false, maxPayload: 256 * 1024 * 1024 });
  let id = 0;
  const pending = new Map(), handlers = new Map();
  ws.on("message", (raw) => {
    const m = JSON.parse(raw);
    if (m.id && pending.has(m.id)) {
      const { resolve, reject } = pending.get(m.id);
      pending.delete(m.id);
      return m.error ? reject(new Error(`${m.error.message} (${m.error.code})`)) : resolve(m.result);
    }
    for (const f of handlers.get(m.method) || []) f(m.params);
  });
  return new Promise((resolve, reject) => {
    ws.once("error", reject);
    ws.once("open", () => resolve({
      send: (method, params = {}) => new Promise((res, rej) => {
        const i = ++id;
        pending.set(i, { resolve: res, reject: rej });
        ws.send(JSON.stringify({ id: i, method, params }));
      }),
      on: (method, f) => { if (!handlers.has(method)) handlers.set(method, []); handlers.get(method).push(f); },
      close: () => ws.close(),
    }));
  });
}

// ---------- page helpers ----------
// The office wall sign (scene/world/textures.js) still carries a company name; the recording shows a neutral one.
// Only that exact canvas string is replaced; the app itself is unchanged.
const WALL_SIGN_JS = `(() => {
  const f = CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.fillText = function (t, ...a) { return f.call(this, t === "ISHONCH IT" ? "CLAUDE OFFICE" : t, ...a); };
})();`;

// Fake mouse pointer (headless screenshots have none) + click ripple. Injected through CDP, not part of the app.
const CURSOR_JS = `(() => {
  if (document.getElementById("demo-cursor")) return;
  const c = document.createElement("div");
  c.id = "demo-cursor";
  c.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 2l15 11-6.5 1.2L16 21l-3 1.4-3.4-6.8L4 19z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg>';
  Object.assign(c.style, { position: "fixed", left: "640px", top: "820px", zIndex: 2147483647, pointerEvents: "none",
    transition: "left .7s cubic-bezier(.4,0,.2,1), top .7s cubic-bezier(.4,0,.2,1)", filter: "drop-shadow(0 2px 3px rgba(0,0,0,.5))" });
  document.body.appendChild(c);
  window.__demoClick = () => {
    const r = document.createElement("div");
    Object.assign(r.style, { position: "fixed", left: (parseFloat(c.style.left) - 14) + "px", top: (parseFloat(c.style.top) - 14) + "px",
      width: "28px", height: "28px", borderRadius: "50%", border: "3px solid #F0916B", zIndex: 2147483646, pointerEvents: "none",
      transition: "transform .45s ease-out, opacity .45s ease-out" });
    document.body.appendChild(r);
    requestAnimationFrame(() => { r.style.transform = "scale(2)"; r.style.opacity = "0"; });
    setTimeout(() => r.remove(), 600);
  };
})()`;

function pageApi(c) {
  const evaluate = async (expr) => {
    const r = await c.send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(`page: ${r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text}`);
    return r.result.value;
  };
  const waitFor = async (expr, ms = 20000) => {
    const t0 = Date.now();
    for (;;) {
      if (await evaluate(expr).catch(() => false)) return;
      if (Date.now() - t0 > ms) throw new Error(`timeout waiting for: ${expr}`);
      await sleep(100);
    }
  };
  // Element centre once it is visible and has stopped moving (the sheet slides in; clicking mid-animation misses).
  // One round trip: the polling runs inside the page (CDP calls are slow while the 3D scene renders).
  const center = (sel) => evaluate(`new Promise((resolve, reject) => {
    const t0 = performance.now();
    let prev = null, still = 0;
    const tick = () => {
      const e = document.querySelector(${JSON.stringify(sel)});
      const r = e && e.getClientRects().length ? e.getBoundingClientRect() : null;
      const p = r && { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      still = p && prev && Math.abs(p.x - prev.x) < 1 && Math.abs(p.y - prev.y) < 1 ? still + 1 : 0;
      prev = p;
      if (p && still >= 4) return resolve(p);
      if (performance.now() - t0 > 15000) return reject(new Error("not found or still moving: ${sel.replace(/["`\\]/g, "")}"));
      setTimeout(tick, 40);
    };
    tick();
  })`);
  const mouse = (type, x, y, extra = {}) => c.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1, ...extra });
  let pos = { x: 640, y: 820 };
  async function moveTo(sel, { dx = 0, dy = 0 } = {}) {
    const p = await center(sel);
    const to = { x: Math.round(p.x + dx), y: Math.round(p.y + dy) };
    await evaluate(`(() => { const c = document.getElementById("demo-cursor"); c.style.left = "${to.x}px"; c.style.top = "${to.y}px"; })()`);
    // real hover events along the way (rail/label hover states), timed with the CSS transition. Not awaited one by one:
    // while the 3D scene renders, CDP round trips are slow and would stretch the clip.
    const from = pos;
    for (let i = 1; i <= 7; i++) {
      setTimeout(() => mouse("mouseMoved", from.x + ((to.x - from.x) * i) / 7, from.y + ((to.y - from.y) * i) / 7, { button: "none" }).catch(() => {}), i * 100);
    }
    pos = to;
    await sleep(850);
    return to;
  }
  async function click(sel, opts) {
    const p = await moveTo(sel, opts);
    await evaluate("window.__demoClick && window.__demoClick()");
    await mouse("mousePressed", p.x, p.y);
    await sleep(60);
    await mouse("mouseReleased", p.x, p.y);
  }
  // Typing paced by the wall clock: when a round trip is slow, the next insert carries the characters that are due.
  async function type(text, cps = 30) {
    const t0 = Date.now();
    for (let i = 0; i < text.length;) {
      const due = Math.min(text.length, Math.floor(((Date.now() - t0) / 1000) * cps) + 1);
      if (due > i) { await c.send("Input.insertText", { text: text.slice(i, due) }); i = due; }
      await sleep(15);
    }
  }
  const key = async (k, code, vk) => {
    await c.send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
    await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  };
  const api = { evaluate, waitFor, moveTo, click, type, key };
  if (process.env.DEMO_DEBUG) {   // per-step timing, to see where CDP round trips stretch the clip
    for (const k of ["waitFor", "moveTo", "click", "type", "key"]) {
      const f = api[k];
      api[k] = async (...a) => { const t = Date.now(); try { return await f(...a); } finally { console.log(`  ${k} ${String(a[0]).slice(0, 40)} ${Date.now() - t} ms`); } };
    }
  }
  return api;
}

// ---------- scenario ----------
const PERMISSION = {
  id: "a1b2c3d4e5f6", type: "tool", prompt: "Do you want to proceed?", detail: "Bash command · npm test -- checkout",
  options: [
    { key: "1", label: "Yes", kind: "allow" },
    { key: "2", label: "Yes, and don't ask again for npm test commands in demo-app", kind: "allow_always" },
    { key: "3", label: "No, and tell Claude what to do differently (esc)", kind: "deny" },
  ],
};

async function scenario({ page, srv, mark, cut }) {
  const row = (role) => `.co-agent-row[data-role="${role}"] button`;
  await sleep(1800);                                                         // 1. office overview, envelope team-lead → backend
  srv.agent("qa-engineer", { state: "busy", when: "0s", what: "Read test/checkout.spec.ts" });   // 2. a sleeper wakes up
  await sleep(1100);
  srv.agent("backend-developer", { state: "idle", when: "0s", what: "", helpers: [] });
  srv.notify("backend-developer", "backend-developer ishini tugatdi", "done");
  srv.agent("team-lead", { what: "SendMessage qa-engineer", when: "0s" });
  await sleep(1100);
  await page.click(row("frontend-developer"));                               // 3. open a teammate, send a task
  await sleep(400);
  await page.click(".co-composer textarea");
  await page.type("Add a promo-code field to the checkout page");
  await sleep(300);
  await page.key("Enter", "Enter", 13);
  await sleep(1100);
  // closing the sheet resizes the 3D canvas; software rendering shows a few blank frames — cut them out
  await cut(async () => {
    await page.key("Escape", "Escape", 27);
    await sleep(1500);
  });
  await page.moveTo("#co-hud", { dx: -330, dy: -160 });                      // pointer away from the rail
  await sleep(1600);                                                         // working: bubbles + envelopes
  srv.agent("frontend-developer", { state: "waiting", when: "0s", what: "Bash npm test -- checkout", helpers: [],
    permission: { ...PERMISSION, since: Date.now() } });                     // 4. permission request
  // no notif-add here: at 1280 px its toast covers the right end of the attention banner (Yo'q button)
  await page.waitFor(`!!document.querySelector('.co-attention:not([hidden]) .co-permit__btn[data-key="1"]')`);
  await sleep(1000);
  await mark("screenshot");
  await sleep(500);
  await page.click(`.co-attention .co-permit__btn[data-key="1"]`);
  await sleep(2000);                                                         // 5. back to work
}

function wireServer(srv) {
  srv.onTask((role, text) => {
    setTimeout(() => srv.agent(role, { state: "busy", when: "0s", what: "Edit src/checkout/CartSummary.tsx", lastTask: text,
      helpers: [{ type: "coder", desc: "promo-code field" }] }), 500);
    setTimeout(() => srv.agent("team-lead", { what: `SendMessage ${role}`, when: "0s" }), 900);
  });
  srv.onAnswer((role) => {
    setTimeout(() => srv.agent(role, { state: "busy", when: "0s", what: "Bash npm test -- checkout", permission: undefined }), 400);
  });
}

// ---------- encoding ----------
function encodeGif(frames, dir, { fps, gifWidth, out }) {
  const list = [];
  for (let i = 0; i < frames.length; i++) {
    const next = i + 1 < frames.length ? frames[i + 1].ts : frames[i].ts + 1.5;   // hold the last frame
    list.push(`file '${frames[i].file}'`, `duration ${Math.max(0.001, next - frames[i].ts).toFixed(4)}`);
  }
  list.push(`file '${frames[frames.length - 1].file}'`);
  const listFile = path.join(dir, "frames.txt");
  fs.writeFileSync(listFile, list.join("\n") + "\n");
  const vf = `fps=${fps},scale=${gifWidth}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=192:stats_mode=diff[p];`
    + "[b][p]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle";
  const r = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", listFile, "-vf", vf, "-loop", "0", out], { stdio: "inherit" });
  if (r.status !== 0) throw new Error("ffmpeg failed");
}

async function main() {
  const opt = parseArgs(process.argv.slice(2));
  if (spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status !== 0) throw new Error("ffmpeg not found");
  const chrome = findChrome();
  await waitForLoad();
  fs.mkdirSync(opt.out, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "co-demo-"));
  const framesDir = path.join(tmp, "frames");
  fs.mkdirSync(framesDir);

  let srv, browser, c;
  const cleanup = async () => {
    try { if (c) c.close(); } catch { /* closed */ }
    if (browser) { browser.proc.kill("SIGTERM"); await sleep(300); browser.proc.kill("SIGKILL"); }
    if (srv) await srv.close();
    if (!opt.keep) fs.rmSync(tmp, { recursive: true, force: true });
  };
  process.once("SIGINT", () => { cleanup().then(() => process.exit(130)); });

  try {
    srv = await startDemoServer({ port: opt.port });
    wireServer(srv);
    browser = await launchChrome(chrome, path.join(tmp, "profile"), opt);
    c = await cdp(browser.wsUrl);
    const page = pageApi(c);
    await c.send("Page.enable");
    await c.send("Runtime.enable");
    await c.send("Emulation.setDeviceMetricsOverride", { width: opt.width, height: opt.height, deviceScaleFactor: 1, mobile: false });
    // first visit: no onboarding hints, Uzbek UI as shipped
    await c.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `try { localStorage.setItem("co.hints.v1", JSON.stringify(["rail","waiting","sheet","camera"])); } catch (e) {}
        ${WALL_SIGN_JS}`,
    });
    await c.send("Page.navigate", { url: `${srv.url}?debug` });
    await page.waitFor(`!!(window.__office && window.__office.store.get().office && window.__office.store.get().ui.sceneState === "ready")`, 60000);
    await page.waitFor(`document.querySelectorAll(".co-label").length >= 8`);
    await page.evaluate(CURSOR_JS);
    if (process.env.DEMO_DEBUG) {
      console.log("  webgl:", await page.evaluate(`(() => { const g = document.createElement("canvas").getContext("webgl2"); const x = g && g.getExtension("WEBGL_debug_renderer_info"); return x ? g.getParameter(x.UNMASKED_RENDERER_WEBGL) : "?"; })()`));
      const t = Date.now(); for (let i = 0; i < 10; i++) await page.evaluate("1"); console.log(`  evaluate round trip ${(Date.now() - t) / 10} ms`);
    }
    await sleep(2500);   // models, shadows and idle animations settle before the first frame

    const frames = [];
    let shotAt = null, cutting = false, gap = false, offset = 0;
    c.on("Page.screencastFrame", (p) => {
      c.send("Page.screencastFrameAck", { sessionId: p.sessionId }).catch(() => {});
      if (cutting) { gap = true; return; }
      if (gap && frames.length) offset = p.metadata.timestamp - (frames[frames.length - 1].ts + 1 / 30);   // close the gap
      gap = false;
      const file = path.join(framesDir, `f${String(frames.length).padStart(5, "0")}.jpg`);
      fs.writeFileSync(file, Buffer.from(p.data, "base64"));
      frames.push({ file, ts: p.metadata.timestamp - offset });
    });
    await c.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: opt.width, maxHeight: opt.height, everyNthFrame: 1 });
    const t0 = Date.now();
    await scenario({
      page, srv,
      cut: async (fn) => { cutting = true; try { await fn(); } finally { cutting = false; } },
      // a full-size PNG for the README; the capture stalls rendering, so its frames are cut from the GIF
      mark: async () => {
        cutting = true;
        try { shotAt = Buffer.from((await c.send("Page.captureScreenshot", { format: "png" })).data, "base64"); } finally { cutting = false; }
      },
    });
    await c.send("Page.stopScreencast");
    const secs = (Date.now() - t0) / 1000;
    console.log(`captured ${frames.length} frames in ${secs.toFixed(1)} s (${(frames.length / secs).toFixed(1)} fps)`);
    if (frames.length < 20) throw new Error("too few frames captured");

    const gif = path.join(opt.out, "demo.gif"), png = path.join(opt.out, "screenshot.png");
    encodeGif(frames, tmp, { ...opt, out: gif });
    if (shotAt) fs.writeFileSync(png, shotAt);
    console.log(`${path.relative(ROOT, gif)}: ${(fs.statSync(gif).size / 1048576).toFixed(2)} MB`);
    if (shotAt) console.log(`${path.relative(ROOT, png)}: ${(fs.statSync(png).size / 1024).toFixed(0)} KB`);
    if (opt.keep) console.log(`frames kept in ${tmp}`);
  } finally {
    await cleanup();
  }
}

main().catch((e) => { console.error(`record-demo: ${e.message}`); process.exit(1); });
