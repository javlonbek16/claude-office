// Claude Office — cpanel agentlari uchun piksel ofis.
// Dvigatel o'zgarmaydi: agentlar tmux ichidagi Claude Code sessiyalari (cpanel), holat cpanel-state'dan.
// Bu server faqat ko'rinish: holatni brauzerga uzatadi, tanlangan agent ekranini (capture-pane) oynaga
// ko'chiradi va klaviaturani (send-keys) qaytaradi. Faqat 127.0.0.1 da tinglaydi — terminal = to'liq shell.
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const { execFile, spawn } = require("child_process");
const { WebSocketServer } = require("ws");

// Ilovalar menyusidan ochilganda PATH'da ~/.local/bin bo'lmasligi mumkin (cpanel-state, cpanel shu yerda)
process.env.PATH = `${path.join(require("os").homedir(), ".local", "bin")}:${process.env.PATH}`;

const PORT = Number(process.env.OFFICE_PORT || 7788);
// Mehmon rejimi (OFFICE_GUEST=1): sheriklarga ko'rsatish uchun — parol bilan kiriladi, faqat ko'rish mumkin
// (terminal, topshiriq, model, ofis ochish yopiq; papka yo'llari va buyruq matnlari yuborilmaydi).
const GUEST = process.env.OFFICE_GUEST === "1";
const HOST = GUEST ? process.env.OFFICE_HOST || "0.0.0.0" : "127.0.0.1";
const GUEST_PASSWORD = process.env.OFFICE_PASSWORD || "";
if (GUEST && GUEST_PASSWORD.length < 10) {
  console.error("OFFICE_PASSWORD kamida 10 belgi bo'lsin (cpanel-office guest start o'zi yaratadi)");
  process.exit(1);
}
const PUBLIC = path.join(__dirname, "public");
const XTERM = path.join(__dirname, "node_modules", "@xterm", "xterm");
const THREE_DIR = path.join(__dirname, "node_modules", "three");
// 3D ofis uchun three.js fayllari (importmap: "three" va "three/addons/")
const THREE_FILES = {
  "three.module.js": "build/three.module.js",
  "three.core.js": "build/three.core.js",
  "addons/controls/OrbitControls.js": "examples/jsm/controls/OrbitControls.js",
  "addons/renderers/CSS2DRenderer.js": "examples/jsm/renderers/CSS2DRenderer.js",
  "addons/environments/RoomEnvironment.js": "examples/jsm/environments/RoomEnvironment.js",
  "addons/geometries/RoundedBoxGeometry.js": "examples/jsm/geometries/RoundedBoxGeometry.js",
  "addons/loaders/GLTFLoader.js": "examples/jsm/loaders/GLTFLoader.js",
  "addons/utils/SkeletonUtils.js": "examples/jsm/utils/SkeletonUtils.js",
  "addons/utils/BufferGeometryUtils.js": "examples/jsm/utils/BufferGeometryUtils.js",
  "addons/postprocessing/EffectComposer.js": "examples/jsm/postprocessing/EffectComposer.js",
  "addons/postprocessing/Pass.js": "examples/jsm/postprocessing/Pass.js",
  "addons/postprocessing/ShaderPass.js": "examples/jsm/postprocessing/ShaderPass.js",
  "addons/postprocessing/MaskPass.js": "examples/jsm/postprocessing/MaskPass.js",
  "addons/postprocessing/RenderPass.js": "examples/jsm/postprocessing/RenderPass.js",
  "addons/postprocessing/GTAOPass.js": "examples/jsm/postprocessing/GTAOPass.js",
  "addons/postprocessing/OutputPass.js": "examples/jsm/postprocessing/OutputPass.js",
  "addons/shaders/CopyShader.js": "examples/jsm/shaders/CopyShader.js",
  "addons/shaders/GTAOShader.js": "examples/jsm/shaders/GTAOShader.js",
  "addons/shaders/PoissonDenoiseShader.js": "examples/jsm/shaders/PoissonDenoiseShader.js",
  "addons/shaders/OutputShader.js": "examples/jsm/shaders/OutputShader.js",
  "addons/math/SimplexNoise.js": "examples/jsm/math/SimplexNoise.js",
};

function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { maxBuffer: 8 << 20, timeout: 8000, ...opts }, (err, stdout) => {
      resolve(err ? "" : stdout);
    });
  });
}
const tmux = (...args) => run("tmux", args);

// ---------- holat ----------

async function listOffices() {
  const out = await tmux("list-sessions", "-F", "#{session_name}");
  return out.split("\n").filter((s) => s.startsWith("cp-"));
}

async function officeState(sess) {
  const [stateOut, panesOut, winOut, cwd] = await Promise.all([
    run("cpanel-state", [sess]),
    tmux("list-panes", "-s", "-t", sess, "-F", "#{pane_id}|#{@label}|#{@color}|#{@model}"),
    tmux("list-windows", "-t", sess, "-F", "#{window_id}|#{window_name}|#{pane_dead}|#{pane_dead_status}|#{pane_id}"),
    tmux("display", "-p", "-t", `${sess}:1`, "#{pane_current_path}"),
  ]);
  const meta = {};
  for (const line of panesOut.split("\n")) {
    const [pid, label, color, model] = line.split("|");
    if (pid) meta[pid] = { model: model || (/\(([^)]+)\)/.exec(label || "") || [])[1] || "", color };
  }
  const live = liveSessions();
  const repo = sess.slice(3);
  const agents = stateOut
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [role, pane, state, when, what, today, total, ctx, helpers, ...parts] = line.split("|");
      const tokens = { today: +today || 0, total: +total || 0, ctx: +ctx || 0, helpers: +helpers || 0, parts: parts.map((n) => +n || 0) };
      return { role, pane, state, when, what, tokens, ...(meta[pane] || {}), helpers: activeHelpers(live[`${repo}-${role}`]) };
    });
  const services = winOut
    .split("\n")
    .map((l) => l.split("|"))
    .filter((p) => (p[1] || "").startsWith("srv:"))
    .map(([, name, dead, code, pane]) => ({ name: name.slice(4), pane, running: dead !== "1", code }));
  const dir = cwd.trim();
  const branch = dir ? (await run("git", ["-C", dir, "branch", "--show-current"])).trim() : "";
  return { sess, repo: sess.slice(3), dir, branch, agents, services };
}

// ---------- yordamchilar (subagentlar) va modellar ----------

const HOME = require("os").homedir();
const MODELS = ["opus", "sonnet", "haiku", "fable"];
const MODELS_FILE = path.join(process.env.XDG_CONFIG_HOME || path.join(HOME, ".config"), "cpanel", "models.json");

// Tirik Claude sessiyalari: nom -> {sessionId, cwd} (~/.claude/sessions/<pid>.json)
function liveSessions() {
  const out = {};
  const dir = path.join(HOME, ".claude", "sessions");
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith(".json")); } catch { return out; }
  for (const f of files) {
    try {
      const info = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
      process.kill(info.pid, 0);
      if (info.name) out[info.name] = { sessionId: info.sessionId, cwd: info.cwd };
    } catch {}
  }
  return out;
}

// Xodimning hozir ishlayotgan subagentlari (coder, tester, ...) — ofisda stol yonida shogird bo'lib chiqadi
function activeHelpers(sess) {
  if (!sess) return [];
  const proj = path.join(HOME, ".claude", "projects", sess.cwd.replace(/[^A-Za-z0-9]/g, "-"), sess.sessionId, "subagents");
  let files = [];
  try { files = fs.readdirSync(proj).filter((f) => f.endsWith(".meta.json")); } catch { return []; }
  const now = Date.now();
  const helpers = [];
  for (const f of files) {
    try {
      const jsonl = path.join(proj, f.replace(".meta.json", ".jsonl"));
      const age = now - fs.statSync(jsonl).mtimeMs;
      if (age > 10 * 60 * 1000) continue;
      const meta = JSON.parse(fs.readFileSync(path.join(proj, f), "utf8"));
      if (meta.finished === true) continue;
      helpers.push({ type: meta.agentType || "agent", desc: meta.description || "" });
    } catch {}
  }
  return helpers.slice(0, 4);
}

function saveModel(role, model) {
  let data = {};
  try { data = JSON.parse(fs.readFileSync(MODELS_FILE, "utf8")); } catch {}
  data[role] = model;
  fs.mkdirSync(path.dirname(MODELS_FILE), { recursive: true });
  fs.writeFileSync(MODELS_FILE, JSON.stringify(data, null, 2) + "\n");
}

// ---------- ekran ko'zgusi ----------

// back — sichqonchani qabul qilmaydigan pane'lar (servis loglari) uchun tmux tarixidagi siljish (qatorlar)
async function capture(pane, back = 0) {
  const info = await tmux("display", "-p", "-t", pane, "#{pane_width} #{pane_height} #{cursor_x} #{cursor_y} #{cursor_flag} #{pane_dead}");
  const [cols, rows, cx, cy, cursor, dead] = info.trim().split(" ").map(Number);
  // back > 0: ekran o'rniga tarixdagi oyna — [-back .. rows-1-back] qatorlar
  const range = back > 0 && rows > 0 ? ["-S", String(-back), "-E", String(rows - 1 - back)] : [];
  const screen = await tmux("capture-pane", "-p", "-e", "-t", pane, ...range);
  return { screen, cols, rows, cx, cy, cursor: back > 0 ? 0 : cursor, dead, back };
}

// Sichqoncha g'ildiragi: Claude kabi sichqonchani qabul qiladigan dasturlarga SGR hodisasini yuboramiz
// (o'zi scroll qiladi); qabul qilmaydiganlar uchun tmux tarixidan ko'rsatamiz.
async function scroll(pane, up, n, x, y, back) {
  const [mouse, hist] = (await tmux("display", "-p", "-t", pane, "#{mouse_any_flag} #{history_size}")).trim().split(" ").map(Number);
  if (mouse === 1) {
    const ev = `\x1b[<${up ? 64 : 65};${Math.max(1, x)};${Math.max(1, y)}M`;
    await sendHex(pane, ev.repeat(Math.min(10, Math.max(1, n))));
    return 0;
  }
  return Math.max(0, Math.min(hist || 0, back + (up ? 1 : -1) * 3 * n));
}

function sendHex(pane, str) {
  const hex = [...Buffer.from(str, "utf8")].map((b) => b.toString(16).padStart(2, "0"));
  if (hex.length) return tmux("send-keys", "-t", pane, "-H", ...hex);
}

async function sendTask(pane, text) {
  await tmux("send-keys", "-t", pane, "-l", "--", text);
  await new Promise((r) => setTimeout(r, 400));
  await tmux("send-keys", "-t", pane, "Enter");
}

// Ofis drawer'i ochilganda agent oynasini drawer o'lchamiga moslaymiz (Claude ekranni qayta chizadi),
// yopilganda tmux'ning odatiy o'lchamiga (eng oxirgi ulangan terminal) qaytaramiz.
async function fitWindow(pane, cols, rows, prev) {
  if (!(cols >= 40 && cols <= 400 && rows >= 10 && rows <= 200)) return prev;
  const query = async () => (await tmux("display", "-p", "-t", pane, "#{window_id} #{window_panes} #{window_width} #{window_height} #{session_name}")).trim().split(" ");
  let [win, panes, w, h, sess] = await query();
  if (win && panes !== "1" && (await tmux("show", "-v", "-t", sess, "@grid")).trim() === "1") {
    // tmux "hammasi" ko'rinishi (bir oynada bir necha pane) — har bir agentni o'z oynasiga qaytaramiz
    await run("cpanel-view", [sess]);
    [win, panes, w, h] = await query();
  }
  if (!win || panes !== "1") return prev;
  // Asl o'lcham va window-size bir marta eslab qolinadi (drawer o'lchami o'zgarsa qayta yozilmaydi)
  const orig = prev && prev.win === win ? prev : {
    win, w, h, mode: (await tmux("show", "-wv", "-t", win, "window-size")).trim() || "latest",
  };
  await tmux("resize-window", "-t", win, "-x", String(cols), "-y", String(rows));
  return orig;
}

async function restoreWindow(orig) {
  if (!orig) return;
  // resize-window o'lchamni "manual" qilib qotiradi — avval asl o'lchamga qaytarib, keyin asl rejimni tiklaymiz
  await tmux("resize-window", "-t", orig.win, "-x", orig.w, "-y", orig.h);
  await tmux("set", "-w", "-t", orig.win, "window-size", orig.mode);
}

// ---------- HTTP ----------

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".glb": "model/gltf-binary", ".txt": "text/plain; charset=utf-8" };

function serveFile(res, file) {
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404);
      return res.end("topilmadi");
    }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" });
    res.end(data);
  });
}

// ---------- mehmon rejimi: parol va sessiyalar ----------

const crypto = require("crypto");
const guestTokens = new Map(); // token -> amal qilish muddati (ms)
const loginFails = new Map();  // ip -> {n, until}
const TOKEN_TTL = 12 * 3600 * 1000;
const sha = (x) => crypto.createHash("sha256").update(String(x)).digest();
function clientIp(req) {
  return String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
}
function guestAuthed(req) {
  const m = /(?:^|;\s*)co_guest=([a-f0-9]{64})/.exec(req.headers.cookie || "");
  const exp = m && guestTokens.get(m[1]);
  if (!exp) return false;
  if (exp < Date.now()) { guestTokens.delete(m[1]); return false; }
  return true;
}
const LOGIN_HTML = (err) => `<!doctype html><html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Claude Office</title><link rel="icon" href="data:,"><script>if(!location.pathname.endsWith("/"))location.replace(location.pathname+"/"+location.search)</script>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0f1117;color:#e6e6e6;font:15px system-ui,sans-serif}
form{background:#1a1d27;padding:28px 30px;border-radius:14px;box-shadow:0 10px 40px #0008;display:grid;gap:12px;width:min(320px,86vw)}
h1{margin:0 0 4px;font-size:20px}input,button{font:inherit;padding:10px 12px;border-radius:8px;border:1px solid #333a4d;background:#0f1117;color:inherit}
button{background:#e5c07b;color:#111;border:0;font-weight:700;cursor:pointer}.err{color:#ff7b72;font-size:13px}.muted{color:#8b93a7;font-size:13px}</style></head>
<body><form method="post" action="login"><h1>🏢 Claude Office</h1><div class="muted">Mehmon sifatida ko'rish uchun parolni kiriting</div>
<input type="password" name="p" placeholder="Parol" autofocus autocomplete="current-password">${err ? `<div class="err">${err}</div>` : ""}<button>Kirish</button></form></body></html>`;

function guestGate(req, res, url) {
  if (url.pathname === "/login" && req.method === "POST") {
    const ip = clientIp(req);
    const f = loginFails.get(ip) || { n: 0, until: 0 };
    let body = "";
    req.on("data", (d) => { body += d; if (body.length > 4096) req.destroy(); });
    req.on("end", () => setTimeout(() => {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      if (f.until > Date.now()) { res.writeHead(429); return res.end(LOGIN_HTML("Ko'p noto'g'ri urinish — 10 daqiqadan keyin qayta urinib ko'ring")); }
      const p = new URLSearchParams(body).get("p") || "";
      if (!crypto.timingSafeEqual(sha(p), sha(GUEST_PASSWORD))) {
        f.n += 1;
        if (f.n >= 5) { f.n = 0; f.until = Date.now() + 10 * 60 * 1000; }
        loginFails.set(ip, f);
        console.log(`mehmon: noto'g'ri parol (${ip})`);
        res.writeHead(401); return res.end(LOGIN_HTML("Parol noto'g'ri"));
      }
      loginFails.delete(ip);
      const tok = crypto.randomBytes(32).toString("hex");
      guestTokens.set(tok, Date.now() + TOKEN_TTL);
      console.log(`mehmon: kirdi (${ip})`);
      const secure = req.headers["x-forwarded-proto"] === "https" || /\.ts\.net$/.test(String(req.headers.host || "").split(":")[0]) ? "; Secure" : "";
      res.writeHead(303, { "Set-Cookie": `co_guest=${tok}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${TOKEN_TTL / 1000}${secure}`, Location: "./" });
      res.end();
    }, 400));
    return true;
  }
  if (guestAuthed(req)) return false;
  res.writeHead(url.pathname === "/" ? 200 : 401, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  res.end(LOGIN_HTML(""));
  return true;
}

// Mehmonga ketadigan holat: papka yo'li, buyruq matnlari va yordamchi tavsiflari olib tashlanadi
function guestView(o) {
  if (!o) return o;
  const what = (w) => {
    const m = /^SendMessage\s+\S+/.exec(w || "");
    return m ? m[0] : String(w || "").split(/[\s:(]/)[0];
  };
  return {
    ...o, dir: "",
    agents: o.agents.map((a) => ({ ...a, pane: "", what: a.state === "waiting" ? "ruxsat kutyapti" : what(a.what), helpers: (a.helpers || []).map((h) => ({ type: h.type, desc: "" })) })),
    services: o.services.map((x) => ({ ...x, pane: "" })),
  };
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${HOST}`);
  if (url.pathname === "/health") return res.end("ok");
  if (GUEST && guestGate(req, res, url)) return;
  if (url.pathname === "/vendor/xterm.js") return serveFile(res, path.join(XTERM, "lib", "xterm.js"));
  if (url.pathname === "/vendor/xterm.css") return serveFile(res, path.join(XTERM, "css", "xterm.css"));
  if (url.pathname.startsWith("/vendor/three/")) {
    const rel3 = THREE_FILES[url.pathname.slice("/vendor/three/".length)];
    if (!rel3) { res.writeHead(404); return res.end(); }
    return serveFile(res, path.join(THREE_DIR, rel3));
  }
  const rel = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC)) {
    res.writeHead(403);
    return res.end();
  }
  serveFile(res, file);
});

// ---------- WebSocket ----------

const wss = new WebSocketServer({
  server,
  // Boshqa saytlar brauzeringiz orqali localhost'ga ulana olmasin
  verifyClient: ({ origin, req }) => GUEST
    ? guestAuthed(req) && !!origin && new URL(origin).host === req.headers.host
    : !origin || /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin),
});

// Bildirishnomalar tarixi (cpanel-hook yozadi): o'zgarsa barcha ulangan brauzerlarga yuboriladi (mehmonga emas)
const NOTIF_FILE = path.join(HOME, ".cache", "cpanel", "notifications.jsonl");
let notifs = [];
let notifStamp = "";
function loadNotifs() {
  let st;
  try {
    st = fs.statSync(NOTIF_FILE);
  } catch {
    return false;
  }
  const stamp = `${st.size}:${st.mtimeMs}`;
  if (stamp === notifStamp) return false;
  notifStamp = stamp;
  notifs = fs.readFileSync(NOTIF_FILE, "utf8").split("\n").slice(-201).map((l) => {
    try { return JSON.parse(l); } catch { return null; }
  }).filter(Boolean).slice(-200);
  return true;
}
if (!GUEST) {
  loadNotifs();
  setInterval(() => {
    if (!loadNotifs()) return;
    const msg = JSON.stringify({ t: "notifs", items: notifs });
    for (const c of wss.clients) if (c.readyState === 1) c.send(msg);
  }, 1000);
}

wss.on("connection", (ws) => {
  let office = null;
  let watched = null;
  let lastScreen = "";
  let stateTimer = null;
  let screenTimer = null;
  let fitted = null; // drawer o'lchamiga moslangan oyna (yopilganda qaytariladi)
  let back = 0;      // tarixda qancha qator yuqoriga siljigan (sichqonchasiz pane'lar)
  let scrollChain = Promise.resolve(); // g'ildirak hodisalari ketma-ket (bir-birini bosib ketmasin)
  const send = (obj) => ws.readyState === 1 && ws.send(JSON.stringify(obj));

  async function pushState() {
    const offices = await listOffices();
    if (!office || !offices.includes(office)) office = offices[0] || null;
    const st = office ? await officeState(office) : null;
    send({ t: "state", offices, office: GUEST ? guestView(st) : st });
  }

  async function pushScreen() {
    if (!watched) return;
    const c = await capture(watched, back);
    if (!Number.isInteger(c.cols) || !Number.isInteger(c.rows)) return; // pane yopilgan
    const key = c.screen + c.cx + "," + c.cy + c.cols + "x" + c.rows;
    if (key === lastScreen) return;
    lastScreen = key;
    send({ t: "screen", pane: watched, ...c });
  }

  stateTimer = setInterval(pushState, 1000);
  send({ t: "hello", guest: GUEST });
  if (!GUEST) send({ t: "notifs", items: notifs, initial: true });
  pushState();

  ws.on("message", async (raw) => {
    let m;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    // Papka yo'li: "~/x", "/abs/x" yoki uy papkasiga nisbatan ("Desktop/x")
    if (typeof m.dir === "string" && m.dir.trim()) {
      const d = m.dir.trim();
      m.dir = d.startsWith("~") ? path.join(HOME, d.slice(1)) : path.isAbsolute(d) ? d : path.join(HOME, d);
    }
    if (GUEST && m.t !== "office") return; // mehmon faqat ofislar orasida o'tadi
    switch (m.t) {
      case "office":
        office = m.sess;
        pushState();
        break;
      case "watch":
        if (fitted && m.pane !== watched) {
          await restoreWindow(fitted);
          fitted = null;
        }
        watched = m.pane || null;
        back = 0;
        lastScreen = "";
        clearInterval(screenTimer);
        if (watched) {
          screenTimer = setInterval(pushScreen, 150);
          pushScreen();
        }
        break;
      case "fit":
        if (m.pane && m.pane === watched) {
          fitted = await fitWindow(m.pane, Number(m.cols), Number(m.rows), fitted);
          setTimeout(pushScreen, 120);
        }
        break;
      case "scroll":
        if (m.pane && m.pane === watched) {
          scrollChain = scrollChain.then(async () => {
            if (m.pane !== watched) return;
            back = await scroll(m.pane, !!m.up, Number(m.n) || 1, Number(m.x) || 1, Number(m.y) || 1, back);
            setTimeout(pushScreen, 40);
          });
        }
        break;
      case "model": {
        const pane = m.pane;
        if (!pane || !MODELS.includes(m.model)) break;
        const role = (await tmux("show", "-pv", "-t", pane, "@role")).trim();
        const launch = (await tmux("show", "-pv", "-t", pane, "@launch")).trim();
        const st = (await run("cpanel-state", [office || ""])).split("\n").map((l) => l.split("|")).find((p) => p[1] === pane);
        const fail = (err) => send({ t: "model-result", ok: false, role, err });
        if (!launch) { fail("bu panel eski versiyada ochilgan — panelni qayta oching"); break; }
        if (st && st[2] === "busy") { fail(`${role} hozir band — ishini tugatgach almashtiring`); break; }
        const live = liveSessions()[`${office.slice(3)}-${role}`];
        if (!live) { fail(`${role} sessiyasi topilmadi`); break; }
        // /model global standart modelni ham o'zgartiradi — shuning uchun o'sha suhbatni yangi model bilan qayta ochamiz
        await sendTask(pane, "/exit");
        let exited = false;
        for (let i = 0; i < 40 && !exited; i++) {
          await new Promise((r) => setTimeout(r, 250));
          exited = (await tmux("display", "-p", "-t", pane, "#{pane_current_command}")).trim() !== "claude";
        }
        if (!exited) { fail(`${role} yopilmadi — keyinroq urinib ko'ring`); break; }
        const cmd = `${launch.replace("__MODEL__", m.model)} -r ${live.sessionId}`;
        await tmux("send-keys", "-t", pane, `clear; ${cmd}`, "Enter");
        const label = (await tmux("show", "-pv", "-t", pane, "@label")).trim();
        await tmux("set", "-p", "-t", pane, "@model", m.model);
        await tmux("set", "-p", "-t", pane, "@label", label.replace(/\([^)]*\)$/, `(${m.model})`));
        if (role) saveModel(role, m.model);
        send({ t: "model-result", ok: true, role, model: m.model });
        pushState();
        break;
      }
      case "input":
        back = 0;
        if (m.pane && typeof m.data === "string") await sendHex(m.pane, m.data);
        setTimeout(pushScreen, 30);
        break;
      case "task":
        if (m.pane && m.text) {
          // xodim uxlab yotgan bo'lsa — avval uyg'otamiz (Claude ochilib, tayyor bo'lguncha)
          if ((await tmux("display", "-p", "-t", m.pane, "#{pane_current_command}")).trim() !== "claude" && (await tmux("show", "-pv", "-t", m.pane, "@launch")).trim()) {
            send({ t: "toast", text: "⏰ xodim uyg'onyapti…" });
            await run("cpanel-wake", ["--pane", m.pane, "--wait", "45"], { timeout: 60000 });
          }
          await sendTask(m.pane, String(m.text));
        }
        break;
      case "convos": {
        const out = await run("cpanel-sessions", [m.dir || ".", "15"]);
        const list = out
          .split("\n")
          .filter(Boolean)
          .map((l) => {
            const [id, when, title] = l.split("\t");
            return { id, when, title };
          });
        send({ t: "convos", dir: m.dir, list });
        break;
      }
      case "open": {
        if (!m.dir || !fs.existsSync(m.dir) || !fs.statSync(m.dir).isDirectory()) {
          send({ t: "opened", ok: false, err: `papka topilmadi: ${m.dir || "(bo'sh)"}` });
          break;
        }
        // cpanel stdin TTY bo'lmasa savol bermay, sessiyani fonda yaratadi
        const args = [m.dir];
        if (m.resume) args.push("-r", m.resume);
        const p = spawn("cpanel", args, { stdio: ["ignore", "pipe", "pipe"], detached: true });
        let err = "", out = "";
        p.stdout.on("data", (d) => (out += d));
        p.stderr.on("data", (d) => (err += d));
        p.on("close", (code) => {
          send({ t: "opened", ok: code === 0, err: err.trim() });
          // cpanel ochilgan (yoki allaqachon ochiq) ofis nomini aytadi — bir xil nomli papkalar farqlanadi
          const named = /^OFFICE=(\S+)/m.exec(out);
          office = named ? named[1] : "cp-" + path.basename(m.dir).replace(/[^A-Za-z0-9_-]/g, "-").replace(/-+$/, "");
          pushState();
        });
        break;
      }
    }
  });

  ws.on("close", () => {
    clearInterval(stateTimer);
    clearInterval(screenTimer);
    restoreWindow(fitted);
  });
});

server.listen(PORT, HOST, () => console.log(`Claude Office${GUEST ? " (mehmon rejimi, faqat ko'rish)" : ""}: http://${HOST}:${PORT}`));
