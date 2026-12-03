#!/usr/bin/env node
// QA chaos/soak testi: claude-office serverini FAQAT QA sandbox'ida (tools/qa/sandbox.sh) uzoq vaqt nosozliklar
// ostida ushlab turadi: yiqilish, /health uzilishi, xotira oqishi (RSS qiyaligi) qidiriladi.
//
//   node tools/qa/chaos.cjs [--minutes 10] [--port 7784] [--attach <port>] [--up [N]] [--repo <dir>]
//        [--clients 20] [--warmup 60] [--seed N]
//
// Server: standart holatda o'zi ishga tushiradi (`node server.js` --repo papkasida (standart — shu worktree), sandbox
// env, OFFICE_PORT=--port, OFFICE_PERMISSION_AUDIT va OFFICE_GUEST_SHARE_FILE natija papkasida) va oxirida
// to'xtatadi. --attach <port> — ishlab turgan serverga ulanadi (uning HOME'i sandbox HOME bo'lishi shart), to'xtatmaydi.
// --up [N]: sandbox ishlamayotgan bo'lsa `sandbox.sh up N` (standart 4) va oxirida `down`. --up'siz sandbox
// ishlamasa rad etadi; o'zi `up` qilmagan sandbox'ni `down` qilmaydi.
// Bir nechta jamoa: QA_SANDBOX_ROOT=/tmp/<nom> QA_TMUX_SOCK=<nom> (sandbox.sh bilan bir xil).
//
// Fazalar navbat bilan (slot = davomiylik/4, 15..30 s), har biri vaqt belgisi bilan logga:
//   state  — cpanel-state shim nosozligi: $QA_SANDBOX_ROOT/fault = fail | slow:<ms> | empty | garbage | die
//   tmux   — sandbox tmux serveri o'chiriladi (`tmux -L <sandbox socket> kill-server`, default socket hech qachon),
//            keyin `sandbox.sh up N` (N — avvalgi rollar soni); ofis qaytgani kuzatiladi
//   ws     — --clients tagacha WS klient tasodifiy to'lqinlarda: v1/v2, hidden, sandbox pane'ini watch, buzuq va
//            chuqur JSON kadrlar, binary, 64 KiB'dan katta kadr, begona Origin (403 kutiladi)
//   notifs — sandbox HOME'dagi notifications.jsonl: to'g'ri qatorlar, axlat, yarim qator, ulkan qator, truncate,
//            joyida qayta yozish, rotate
// Har 5 s: server (va bola jarayonlar) RSS /proc'dan, /health javobi. Natija /tmp/qa-chaos-<ts>/: samples.csv,
// sparkline.txt, events.log, server.log, summary.json.
// Exit: 0 — ok; 1 — server o'ldi, /health ketma-ket >3 marta javob bermadi yoki server RSS qiyaligi > 2 MB/min
// (warm-up'dan keyin); 2 — parametr; 3 — sandbox emas / rad etildi; 4 — serverda jonli ofis ko'rindi; 130 — Ctrl+C.
//
// Xavfsizlik: faqat 127.0.0.1; §6.1 portlari rad; server sandbox ekani ikki marta tekshiriladi (env HOME va birinchi
// `state`dagi offices faqat cp-qa-*, ws-guard.observe). WS'ga faqat hello/visibility/office/watch/convos, JSON
// bo'lmagan kadrlar va noma'lum "qa-*" turlari yuboriladi — input/task/model/open/answer hech qachon.
// Sandbox'ni boshqa jarayon (sandbox.sh who) ishlatayotgan bo'lsa ishga tushmaydi.
"use strict";

const fs = require("fs");
const path = require("path");
const http = require("http");
const net = require("net");
const { spawn, spawnSync, execFileSync, execSync } = require("child_process");
const WebSocket = require(path.join(__dirname, "../../node_modules/ws"));
const { observe, SAFE } = require("./ws-guard.js");
const { authHeaders } = require("./owner.js");

const SANDBOX_SH = path.join(__dirname, "sandbox.sh");
const FORBIDDEN = [7788, 7799, 3200, 3410, 3500, 3600, 7890, 8443, 10000]; // architecture §6.1
const SESS = "cp-qa-sandbox";
const SAMPLE_MS = 5000;
const FAULTS = ["fail", "slow:800", "empty", "garbage", "slow:6000", "die"];

const a = process.argv.slice(2);
const opt = { minutes: 10, port: 7784, clients: 20, warmup: 60, repo: path.join(__dirname, "../..") };
for (let i = 0; i < a.length; i++) {
  const k = a[i], v = a[i + 1];
  if (k === "--minutes") (opt.minutes = +v), i++;
  else if (k === "--port") (opt.port = +v), i++;
  else if (k === "--attach") (opt.attach = true), (opt.port = +v), i++;
  else if (k === "--up") { opt.up = 4; if (/^\d+$/.test(v || "")) (opt.up = +v), i++; }
  else if (k === "--repo") (opt.repo = path.resolve(v)), i++;
  else if (k === "--clients") (opt.clients = +v), i++;
  else if (k === "--warmup") (opt.warmup = +v), i++;
  else if (k === "--seed") (opt.seed = +v), i++;
  else { console.error("noma'lum parametr:", k); process.exit(2); }
}
if (!(opt.minutes > 0) || !(opt.clients >= 1 && opt.clients <= 200) || !(opt.warmup >= 0)) { console.error("--minutes > 0, --clients 1..200, --warmup >= 0"); process.exit(2); }
if (!Number.isInteger(opt.port) || opt.port < 1024 || opt.port > 65535) { console.error(`port noto'g'ri: ${opt.port}`); process.exit(2); }
if (FORBIDDEN.includes(opt.port)) { console.error(`${opt.port} — taqiqlangan port (architecture §6.1)`); process.exit(2); }
if (opt.up != null && !(opt.up >= 1 && opt.up <= 12)) { console.error("--up N: 1..12"); process.exit(2); }

// Tasodif: seed bilan qayta takrorlanadi (mulberry32)
opt.seed = Number.isInteger(opt.seed) ? opt.seed : Math.floor(Math.random() * 1e9);
let seedState = opt.seed >>> 0;
const rnd = () => {
  seedState = (seedState + 0x6d2b79f5) >>> 0;
  let t = seedState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const rand = (lo, hi) => Math.floor(lo + rnd() * (hi - lo));
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T0 = Date.now();
const pad = (n, w = 2) => String(n).padStart(w, "0");
const hms = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
const now0 = new Date();
const OUT = `/tmp/qa-chaos-${now0.getFullYear()}${pad(now0.getMonth() + 1)}${pad(now0.getDate())}-${pad(now0.getHours())}${pad(now0.getMinutes())}${pad(now0.getSeconds())}`;
fs.mkdirSync(OUT, { recursive: true });
const EVENTS = fs.openSync(path.join(OUT, "events.log"), "a");
function log(phase, msg) {
  const line = `[${hms()} +${((Date.now() - T0) / 1000).toFixed(1)}s] [${phase}] ${msg}`;
  console.log(line);
  try { fs.writeSync(EVENTS, line + "\n"); } catch {}
}

// ---------- holat ----------
const st = {
  crashes: 0, serverExit: null,
  health: { n: 0, fails: 0, consec: 0, maxConsec: 0, bodies: {} },
  ws: {
    opened: 0, connected: 0, framesSent: 0, blocked: 0, kinds: {}, errors: 0, errorMsgs: {},
    originRejected: 0, selfAborted: 0, oversizeSent: 0, oversize1009: 0, closes: {}, recv: {}, monitorReconnects: 0,
  },
  notifs: {}, faults: {}, tmux: { kills: 0, ups: 0, skipped: 0, recoverMs: [] },
  anomalies: [], toolErrors: 0,
};
const samples = [];
let phase = "init", fault = "-";
let aborted = false, abortCode = 0, abortWhy = "", interrupted = false, finishing = false;
let child = null, serverPid = 0, stopping = false, weUp = false, tmuxDown = false;
let sbx = null, roleCount = 4, shimFaults = false;
const guard = { claimSandbox: true, mode: "pending", blocked: [] };
const monitor = { ws: null, offices: [], panes: [], states: 0, lastSessAt: 0 };
const clients = new Set();

function anomaly(msg) { st.anomalies.push(`${hms()} [${phase}] ${msg}`); log(phase, `ANOMALIYA: ${msg}`); }
function abort(code, why) {
  if (aborted) return;
  aborted = true; abortCode = code; abortWhy = why;
  log(phase, `to'xtatildi: ${why}`);
}
function refuse(msg) {
  console.error(`rad etildi: ${msg}`);
  try { fs.writeSync(EVENTS, `rad etildi: ${msg}\n`); } catch {}
  process.exit(3);
}

// ---------- sandbox env ----------
// sandbox.sh uchun "haqiqiy" env: chaos sandbox env ichida ishga tushirilgan bo'lsa ham tmux serveri va pane'lar
// sandbox HOME'ni olmasin (aks holda `who`/`down` ularni foydalanuvchi deb biladi). OFFICE_* o'tkazilmaydi.
function hostEnv() {
  const e = { ...process.env };
  if (e.QA_REAL_HOME && e.HOME !== e.QA_REAL_HOME) {
    const qh = e.HOME;
    e.HOME = e.QA_REAL_HOME;
    if ((e.XDG_CONFIG_HOME || "").startsWith(qh)) delete e.XDG_CONFIG_HOME;
    e.PATH = (e.PATH || "").split(":").filter((p) => !p.startsWith(qh + "/")).join(":");
  }
  for (const k of Object.keys(e)) if (k.startsWith("OFFICE_")) delete e[k];
  return e;
}
function runSandbox(args) {
  const r = spawnSync("bash", [SANDBOX_SH, ...args], { env: hostEnv(), encoding: "utf8", timeout: 60000 });
  return { code: r.status, out: `${r.stdout || ""}${r.stderr || ""}`.trim() };
}
function sandboxEnv() {
  const r = runSandbox(["env"]);
  if (r.code !== 0) return null;
  const env = {};
  for (const m of r.out.matchAll(/([A-Z_]+)='([^']*)'/g)) env[m[1]] = m[2];
  return env;
}
function validateSandbox(e) {
  const root = e.QA_SANDBOX_ROOT || "";
  if (!/^\/tmp\/[^/]+/.test(root) || root.includes("..")) refuse(`QA_SANDBOX_ROOT /tmp/<nom> emas: '${root}'`);
  if (e.HOME !== `${root}/home`) refuse(`sandbox HOME kutilgandek emas: '${e.HOME}'`);
  if (e.HOME === hostEnv().HOME) refuse("sandbox HOME haqiqiy HOME bilan bir xil");
  if (!e.QA_TMUX_SOCK || e.QA_TMUX_SOCK === "default" || !/^[A-Za-z0-9._-]+$/.test(e.QA_TMUX_SOCK)) refuse(`tmux socket ruxsat etilmaydi: '${e.QA_TMUX_SOCK}'`);
  if (!e.QA_TMUXDIR || !e.QA_TMUXDIR.startsWith(root + "/")) refuse(`tmux katalogi sandbox ichida emas: '${e.QA_TMUXDIR}'`);
  if (!e.OFFICE_NOTIF_FILE || !e.OFFICE_NOTIF_FILE.startsWith(e.HOME + "/")) refuse(`bildirishnoma fayli sandbox HOME'da emas: '${e.OFFICE_NOTIF_FILE}'`);
  if (!fs.existsSync(`${e.HOME}/.local/bin/tmux`) || !fs.existsSync(`${e.HOME}/.local/bin/cpanel-state`)) refuse("sandbox shim'lari topilmadi");
  if (!e.QA_REAL_TMUX || !fs.existsSync(e.QA_REAL_TMUX)) refuse("haqiqiy tmux yo'li topilmadi");
}
const tmuxEnv = () => ({ ...hostEnv(), TMUX: "", TMUX_TMPDIR: sbx.QA_TMUXDIR });
const sbxTmux = (...args) => execFileSync(sbx.QA_REAL_TMUX, ["-L", sbx.QA_TMUX_SOCK, ...args], { env: tmuxEnv(), stdio: ["ignore", "pipe", "ignore"], timeout: 10000 }).toString();

// ---------- /proc ----------
function procTable() {
  const t = new Map();
  for (const d of fs.readdirSync("/proc")) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const s = fs.readFileSync(`/proc/${d}/stat`, "utf8");
      const r = s.slice(s.lastIndexOf(")") + 2).split(" ");
      t.set(+d, { ppid: +r[1], comm: s.slice(s.indexOf("(") + 1, s.lastIndexOf(")")) });
    } catch {}
  }
  return t;
}
function descendants(root, t) {
  const kids = new Map();
  for (const [p, x] of t) { if (!kids.has(x.ppid)) kids.set(x.ppid, []); kids.get(x.ppid).push(p); }
  const out = new Set(), q = [root];
  while (q.length) for (const k of kids.get(q.pop()) || []) if (!out.has(k)) { out.add(k); q.push(k); }
  return out;
}
function ancestors(pid, t) {
  const out = new Set();
  for (let p = pid; p > 1 && !out.has(p); p = (t.get(p) || {}).ppid || 0) out.add(p);
  return out;
}
const rssKb = (pid) => {
  try { const m = /VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${pid}/status`, "utf8")); return m ? +m[1] : 0; } catch { return 0; }
};
// Sandbox HOME bilan ishlayotgan begona jarayonlar (sandbox.sh who bilan bir xil mezon), o'zimiz va serverimizdan tashqari
function otherUsers() {
  const t = procTable();
  const mine = ancestors(process.pid, t);
  if (serverPid) { mine.add(serverPid); for (const d of descendants(serverPid, t)) mine.add(d); }
  for (const [p, x] of t) if (x.comm === "tmux: server") { mine.add(p); for (const d of descendants(p, t)) mine.add(d); }
  for (const d of descendants(process.pid, t)) mine.add(d);
  const out = [];
  for (const p of t.keys()) {
    if (mine.has(p)) continue;
    let env;
    try { env = fs.readFileSync(`/proc/${p}/environ`, "utf8"); } catch { continue; }
    if (!env.split("\0").includes(`HOME=${sbx.HOME}`)) continue;
    let cmd = "";
    try { cmd = fs.readFileSync(`/proc/${p}/cmdline`, "utf8").replace(/\0/g, " ").slice(0, 80); } catch {}
    out.push(`${p} ${cmd}`);
  }
  return out;
}

// ---------- HTTP ----------
function getHealth(p = "/health") {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const req = http.get({ host: "127.0.0.1", port: opt.port, path: p, timeout: 3000 }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (d) => { if (body.length < 65536) body += d; });
      res.on("end", () => resolve({ ok: res.statusCode === 200, status: res.statusCode, body: body.trim(), ms: Date.now() - t0 }));
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", (e) => resolve({ ok: false, status: 0, body: e.message, ms: Date.now() - t0 }));
  });
}
const portBusy = (port) => new Promise((resolve) => {
  const s = net.connect({ host: "127.0.0.1", port });
  s.once("connect", () => { s.destroy(); resolve(true); });
  s.once("error", () => resolve(false));
});

// ---------- WS ----------
const URL_WS = () => `ws://127.0.0.1:${opt.port}/ws`;
// Yuboriladigan kadr: JSON bo'lmasa (server tashlaydi), obyekt bo'lmasa, t satr bo'lmasa — o'tadi;
// t satr bo'lsa faqat ws-guard SAFE ro'yxati yoki "qa-*" (serverda bunday tur yo'q)
function frameOk(raw) {
  let m;
  try { m = JSON.parse(String(raw)); } catch { return true; }
  if (!m || typeof m !== "object" || Array.isArray(m) || typeof m.t !== "string") return true;
  return SAFE.has(m.t) || /^qa-/.test(m.t);
}
function onServerMsg(d, c) {
  observe(d, guard, false);
  if (guard.mode === "live") return abort(4, "serverda jonli ofis ko'rindi (ws-guard live) — sandbox emas");
  let m;
  try { m = JSON.parse(d); } catch { m = { t: "?raw" }; }
  const k = (m && m.t) || "?";
  st.ws.recv[k] = (st.ws.recv[k] || 0) + 1;
  if (m.t === "state") {
    const panes = [];
    for (const key of ["agents", "services"]) for (const x of (m.office && m.office[key]) || []) if (x && typeof x.pane === "string") panes.push(x.pane);
    if (c === monitor) {
      monitor.states++;
      monitor.offices = Array.isArray(m.offices) ? m.offices : [];
      if (monitor.offices.includes(SESS)) monitor.lastSessAt = Date.now();
      if (panes.length && m.office && m.office.sess === SESS) monitor.panes = panes;
    }
    if (c && c !== monitor && panes.length) c.panes = panes;
  }
  return m;
}

function startMonitor() {
  const ws = new WebSocket(URL_WS(), { headers: authHeaders({ sandbox: true }), handshakeTimeout: 5000 });
  monitor.ws = ws;
  ws.on("open", () => {
    ws.send(JSON.stringify({ t: "hello", v: 2 }));
    ws.send(JSON.stringify({ t: "office", sess: SESS }));
  });
  ws.on("message", (d) => onServerMsg(d, monitor));
  ws.on("error", (e) => { if (!stopping && !aborted) wsError(`monitor: ${e.message}`); });
  ws.on("close", () => {
    if (stopping || aborted || finishing) return;
    st.ws.monitorReconnects++;
    setTimeout(() => { if (!stopping && !aborted && !finishing) startMonitor(); }, 1000);
  });
}
function wsError(msg) {
  st.ws.errors++;
  const k = msg.replace(/\d+/g, "N").slice(0, 70);
  st.ws.errorMsgs[k] = (st.ws.errorMsgs[k] || 0) + 1;
}

const BOGUS_OFFICES = ["cp-qa-nope", "", "x".repeat(4000), 42, null, "cp-qa-sandbox\u0000", "../../tmp", ["cp-qa-sandbox"]];
const deep = (n) => `{"t":"hello","v":${"[".repeat(n)}2${"]".repeat(n)}}`;
const JUNK = [
  () => "not json", () => "{", () => "null", () => "[]", () => "42", () => '"str"', () => "",
  () => JSON.stringify({ t: 123 }), () => JSON.stringify({ t: "qa-unknown", x: 1 }), () => JSON.stringify({ t: null }),
  () => JSON.stringify({ t: "office", sess: pick(BOGUS_OFFICES) }),
  () => JSON.stringify({ t: "watch", pane: pick(["%999999", "", "../../etc/passwd", "%-1", "%1e9"]) }),
  () => JSON.stringify({ t: "watch", pane: { a: 1 } }),
  () => JSON.stringify({ t: "hello", v: "2; drop" }), () => JSON.stringify({ t: "hello", v: 1e308 }),
  () => JSON.stringify({ t: "visibility", hidden: "maybe" }),
  () => JSON.stringify({ t: "convos", dir: 42 }),
  () => '{"t":"hello","__proto__":{"polluted":1},"constructor":{"prototype":{"x":1}}}',
  () => "[".repeat(20000),
  () => deep(3000),
  () => deep(30000), // ~60 KB, Number() -> toString rekursiyasi
  () => "\u0000￿\ud800",
  () => Buffer.from(Array.from({ length: rand(1, 4096) }, () => rand(0, 256))),
];
const bigFrame = () => {
  const n = pick([65 * 1024, 100000, 1 << 20]);
  return rnd() < 0.5 ? "x".repeat(n) : JSON.stringify({ t: "hello", v: 2, pad: "y".repeat(n) });
};

function spawnClient() {
  if (clients.size >= opt.clients || aborted) return;
  const r = rnd();
  const kind = r < 0.15 ? "v1" : r < 0.33 ? "v2" : r < 0.48 ? "hidden" : r < 0.68 ? "watch" : r < 0.86 ? "junk" : r < 0.95 ? "oversize" : "badorigin";
  st.ws.opened++;
  st.ws.kinds[kind] = (st.ws.kinds[kind] || 0) + 1;
  const headers = authHeaders({ sandbox: true });
  if (kind === "badorigin") headers.Origin = pick(["http://evil.test", "null", `http://127.0.0.1:${opt.port + 1}`]);
  const c = { kind, timers: [], panes: null, watching: null, oversize: false, self: false };
  const ws = (c.ws = new WebSocket(URL_WS(), { headers, handshakeTimeout: 5000 }));
  clients.add(c);
  const later = (ms, fn) => c.timers.push(setTimeout(() => { if (!aborted) fn(); }, ms));
  const send = (raw) => {
    if (ws.readyState !== 1 || aborted) return;
    if (!frameOk(raw)) { st.ws.blocked++; return; }
    ws.send(raw);
    st.ws.framesSent++;
  };
  const end = () => { c.self = true; rnd() < 0.3 ? ws.terminate() : ws.close(); };
  ws.on("open", () => {
    st.ws.connected++;
    if (kind === "badorigin") anomaly(`begona Origin bilan WS qabul qilindi (${headers.Origin})`);
    if (kind !== "v1" && rnd() < 0.85) send(JSON.stringify({ t: "hello", v: 2 }));
    if (rnd() < 0.85) send(JSON.stringify({ t: "office", sess: rnd() < 0.85 ? SESS : pick(BOGUS_OFFICES) }));
    if (kind === "hidden") {
      send(JSON.stringify({ t: "visibility", hidden: true }));
      if (rnd() < 0.5) later(rand(500, 4000), () => send(JSON.stringify({ t: "visibility", hidden: false })));
    }
    if (kind === "junk") {
      const tick = () => { send(pick(JUNK)()); later(rand(50, 400), tick); };
      later(rand(0, 200), tick);
    }
    if (kind === "oversize") later(rand(100, 1500), () => { c.oversize = true; st.ws.oversizeSent++; send(bigFrame()); });
    if (rnd() < 0.08) end(); // ochilishi bilan uzish
  });
  ws.on("message", (d) => {
    onServerMsg(d, c);
    if (kind === "watch" && c.panes && !c.watching) {
      c.watching = pick(c.panes);
      send(JSON.stringify({ t: "watch", pane: c.watching }));
      later(rand(1000, 5000), () => send(JSON.stringify({ t: "watch", pane: rnd() < 0.5 ? "" : pick(c.panes) })));
    }
  });
  ws.on("error", (e) => {
    const m = /Unexpected server response: (\d+)/.exec(e.message);
    if (kind === "badorigin" && m && m[1] === "403") st.ws.originRejected++;
    else if (c.self && /closed before the connection/.test(e.message)) st.ws.selfAborted++;
    else if (!aborted) wsError(`${kind}: ${e.message}`);
  });
  ws.on("close", (code) => {
    st.ws.closes[code] = (st.ws.closes[code] || 0) + 1;
    if (c.oversize && code === 1009) st.ws.oversize1009++;
    c.timers.forEach(clearTimeout);
    clients.delete(c);
  });
  later(rnd() < 0.1 ? rand(0, 50) : rand(300, 10000), end); // umr: ba'zilari ulanish paytidayoq uziladi
}
async function closeClients() {
  for (const c of [...clients]) { c.self = true; c.timers.forEach(clearTimeout); try { c.ws.close(); } catch {} }
  for (let i = 0; i < 20 && clients.size; i++) await sleep(100);
  for (const c of [...clients]) { try { c.ws.terminate(); } catch {} clients.delete(c); }
}

// ---------- fazalar ----------
async function sleepUntil(t) { while (!aborted && Date.now() < t) await sleep(Math.min(250, t - Date.now())); }
const faultFile = () => `${sbx.QA_SANDBOX_ROOT}/fault`;
function setFault(f) {
  const tmp = `${faultFile()}.tmp`;
  fs.writeFileSync(tmp, f + "\n");
  fs.renameSync(tmp, faultFile());
  fault = f;
  st.faults[f] = (st.faults[f] || 0) + 1;
}
function clearFault() { try { fs.unlinkSync(faultFile()); } catch {} fault = "-"; }

let faultIdx = 0;
async function phaseState(until) {
  if (!shimFaults) {
    log("state", "shim'da fault hook yo'q (sandbox eski sandbox.sh bilan up qilingan) — o'tkazib yuborildi; down + up kerak");
    return sleepUntil(until);
  }
  const per = Math.max(3000, Math.floor((until - Date.now()) / FAULTS.length));
  while (!aborted && Date.now() < until) {
    const f = FAULTS[faultIdx++ % FAULTS.length];
    setFault(f);
    log("state", `fault=${f}`);
    await sleepUntil(Math.min(until, Date.now() + per));
  }
  clearFault();
  log("state", "fault olib tashlandi");
}

async function phaseTmux(until) {
  const others = otherUsers();
  if (others.length) {
    st.tmux.skipped++;
    log("tmux", `sandbox'ni boshqa jarayon ishlatmoqda — kill-server o'tkazib yuborildi: ${others.slice(0, 3).join("; ")}`);
    return sleepUntil(until);
  }
  try { sbxTmux("kill-server"); } catch {}
  tmuxDown = true;
  st.tmux.kills++;
  log("tmux", `kill-server (-L ${sbx.QA_TMUX_SOCK})`);
  await sleepUntil(Date.now() + Math.max(2000, (until - Date.now()) * 0.4));
  const t0 = Date.now();
  const r = runSandbox(["up", String(roleCount)]);
  if (r.code !== 0) { anomaly(`sandbox.sh up ${roleCount} xato: ${r.out.slice(0, 200)}`); return sleepUntil(until); }
  tmuxDown = false;
  st.tmux.ups++;
  log("tmux", `sandbox.sh up ${roleCount} (${Date.now() - t0} ms)`);
  while (!aborted && monitor.lastSessAt < t0 && Date.now() - t0 < 15000) await sleep(200);
  if (monitor.lastSessAt >= t0) {
    st.tmux.recoverMs.push(monitor.lastSessAt - t0);
    log("tmux", `${SESS} serverda qaytdi (${monitor.lastSessAt - t0} ms)`);
  } else if (!aborted) anomaly(`${SESS} up'dan keyin 15 s ichida state'da ko'rinmadi`);
  await sleepUntil(until);
}

async function phaseWs(until) {
  while (!aborted && Date.now() < until) {
    const room = opt.clients - clients.size;
    if (room > 0) {
      const n = rand(1, room + 1);
      for (let i = 0; i < n; i++) spawnClient();
      log("ws", `to'lqin +${n} (ochiq ${clients.size})`);
    }
    await sleepUntil(Math.min(until, Date.now() + rand(500, 3000)));
  }
  await closeClients();
  log("ws", "klientlar yopildi");
}

let notifSeq = 0;
const ROLES = ["team-lead", "system-architect", "project-manager", "business-analyst"];
const notifLine = (extra = {}) => JSON.stringify({
  ts: Math.floor(Date.now() / 1000), sess: SESS, role: pick(ROLES), warn: rnd() < 0.3, id: `qa-chaos-${++notifSeq}`, msg: `qa chaos #${notifSeq}`, ...extra,
}) + "\n";
async function phaseNotifs(until) {
  const f = sbx.OFFICE_NOTIF_FILE;
  if (!f.startsWith(sbx.HOME + "/")) throw new Error("notif fayli sandbox HOME'da emas");
  const act = (k) => (st.notifs[k] = (st.notifs[k] || 0) + 1);
  while (!aborted && Date.now() < until) {
    const r = rnd();
    let what;
    try {
      if (r < 0.35) {
        const n = rand(1, 21);
        fs.appendFileSync(f, Array.from({ length: n }, () => notifLine()).join(""));
        what = `append ${n} to'g'ri qator`; act("valid");
      } else if (r < 0.48) {
        fs.appendFileSync(f, pick(["}{ not json\n", "\u0000\u0001\u0002\n", "[1,2,3]\n", "null\n", "42\n", '{"ts":\n', "\n\n\n"]));
        what = "axlat qator"; act("garbage");
      } else if (r < 0.55) {
        fs.appendFileSync(f, '{"ts":1,"sess":"cp-qa-sandbox","msg":"yarim');
        what = "yarim qator (yangi qatorsiz)"; act("partial");
      } else if (r < 0.62) {
        fs.appendFileSync(f, "z".repeat(1200 * 1024));
        await sleep(300);
        fs.appendFileSync(f, "\n");
        what = "ulkan qator 1.2 MB (yangi qatorsiz, keyin \\n)"; act("hugeRaw");
      } else if (r < 0.68) {
        fs.appendFileSync(f, notifLine({ msg: "m".repeat(200 * 1024) }));
        what = "ulkan to'g'ri qator 200 KB"; act("hugeValid");
      } else if (r < 0.77) {
        fs.truncateSync(f, 0);
        what = "truncate 0"; act("truncate");
      } else if (r < 0.88) {
        const body = Array.from({ length: rand(1, 30) }, () => notifLine()).join("");
        const fd = fs.openSync(f, "r+");
        try { fs.writeSync(fd, body, 0); fs.ftruncateSync(fd, Buffer.byteLength(body)); } finally { fs.closeSync(fd); }
        what = `joyida qayta yozish (${Buffer.byteLength(body)} B)`; act("rewrite");
      } else {
        fs.renameSync(f, `${f}.qa-old`);
        fs.writeFileSync(f, Array.from({ length: rand(1, 10) }, () => notifLine()).join(""));
        setTimeout(() => { try { fs.unlinkSync(`${f}.qa-old`); } catch {} }, 500);
        what = "rotate (yangi inode)"; act("rotate");
      }
      log("notifs", what);
    } catch (e) {
      st.toolErrors++;
      log("notifs", `xato: ${e.message}`);
    }
    await sleepUntil(Math.min(until, Date.now() + rand(200, 1200)));
  }
}

// ---------- o'lchov ----------
let sampling = false;
async function sample() {
  if (sampling || !serverPid) return;
  sampling = true;
  try {
    const t = procTable();
    const alive = t.has(serverPid);
    if (!alive && opt.attach && !stopping && !st.serverExit) {
      st.crashes++;
      st.serverExit = { code: null, signal: null, at: hms() };
      abort(1, `server (pid ${serverPid}) yo'qoldi`);
    }
    const kids = alive ? [...descendants(serverPid, t)] : [];
    const rss = alive ? rssKb(serverPid) / 1024 : 0;
    const krss = kids.reduce((s, p) => s + rssKb(p), 0) / 1024;
    const h = await getHealth();
    // V8 heap (egasi rejimida /health.json); leak'ni RSS zinapoyasidan ajratish uchun
    let heap = null;
    const hj = await getHealth("/health.json");
    if (hj.ok) { try { const j = JSON.parse(hj.body); heap = j.memory ? j.memory.heapUsedMB : (j.mem ? j.mem.heapUsedMB : null); } catch {} }
    const H = st.health;
    H.n++;
    if (h.ok) { H.consec = 0; H.bodies[h.body] = (H.bodies[h.body] || 0) + 1; }
    else {
      H.fails++; H.consec++; H.maxConsec = Math.max(H.maxConsec, H.consec);
      log(phase, `/health javob bermadi (${h.status || h.body}), ketma-ket ${H.consec}`);
    }
    samples.push({
      t: (Date.now() - T0) / 1000, time: hms(), phase, fault, rss, krss, kids: kids.length, heap,
      health: h.ok ? "ok" : "fail", hms: h.ms, body: h.ok ? h.body : String(h.status || h.body).slice(0, 40), ws: clients.size,
    });
  } finally {
    sampling = false;
  }
}

// ---------- server ----------
async function startServer() {
  if (await portBusy(opt.port)) refuse(`port ${opt.port} band — boshqa port bering yoki --attach ${opt.port}`);
  if (!fs.existsSync(path.join(opt.repo, "server.js"))) refuse(`${opt.repo}/server.js topilmadi`);
  const env = { ...hostEnv(), ...sbx, OFFICE_PORT: String(opt.port),
    OFFICE_PERMISSION_AUDIT: path.join(OUT, "permission-audit.jsonl"), OFFICE_GUEST_SHARE_FILE: path.join(OUT, "guest-share.json") };
  if (env.OFFICE_GUEST) refuse("OFFICE_GUEST o'rnatilgan");
  const fd = fs.openSync(path.join(OUT, "server.log"), "a");
  // alohida jarayon guruhi: terminaldagi Ctrl+C serverga to'g'ridan-to'g'ri bormaydi, uni o'zimiz to'xtatamiz
  child = spawn(process.execPath, ["server.js"], { cwd: opt.repo, env, stdio: ["ignore", fd, fd], detached: true });
  serverPid = child.pid;
  child.on("exit", (code, signal) => {
    st.serverExit = { code, signal, at: hms() };
    if (stopping) return;
    st.crashes++;
    log(phase, `SERVER O'LDI: code=${code} signal=${signal}`);
    abort(1, "server o'ldi");
  });
  log("init", `server ishga tushirildi: pid ${serverPid}, ${opt.repo}, port ${opt.port}`);
  for (let i = 0; i < 80 && !aborted; i++) {
    if ((await getHealth()).ok) return;
    await sleep(250);
  }
  if (!aborted) abort(1, "server 20 s ichida /health'ga javob bermadi");
}
async function stopServer() {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  stopping = true;
  try { process.kill(-child.pid, "SIGTERM"); } catch {}
  for (let i = 0; i < 50 && child.exitCode === null && child.signalCode === null; i++) await sleep(100);
  if (child.exitCode === null && child.signalCode === null) {
    log("cleanup", "server SIGTERM'da to'xtamadi — SIGKILL");
    anomaly("server SIGTERM'dan keyin 5 s ichida chiqmadi");
    try { process.kill(-child.pid, "SIGKILL"); } catch {}
  }
}
function attachServer() {
  let out = "";
  try { out = execSync(`ss -ltnpH 'sport = :${opt.port}'`, { stdio: ["ignore", "pipe", "ignore"] }).toString(); } catch {}
  if (!/127\.0\.0\.1:\d+/.test(out)) refuse(`port ${opt.port} da 127.0.0.1 server topilmadi`);
  const m = /pid=(\d+)/.exec(out);
  if (!m) refuse(`port ${opt.port} jarayoni topilmadi`);
  serverPid = +m[1];
  let env = "";
  try { env = fs.readFileSync(`/proc/${serverPid}/environ`, "utf8"); } catch {}
  if (!env.split("\0").includes(`HOME=${sbx.HOME}`)) refuse(`pid ${serverPid} sandbox HOME (${sbx.HOME}) bilan ishlamayapti`);
  log("init", `--attach: pid ${serverPid}, port ${opt.port}`);
}

// ---------- xulosa ----------
function slope(xs) {
  if (xs.length < 3) return null;
  const n = xs.length, mx = xs.reduce((s, p) => s + p.x, 0) / n, my = xs.reduce((s, p) => s + p.y, 0) / n;
  let num = 0, den = 0;
  for (const p of xs) { num += (p.x - mx) * (p.y - my); den += (p.x - mx) ** 2; }
  return den ? num / den : null;
}
function sparkline(vals, width = 60) {
  if (!vals.length) return "";
  const CH = " .:-=+*#%@";
  const step = Math.max(1, Math.ceil(vals.length / width));
  const pts = [];
  for (let i = 0; i < vals.length; i += step) pts.push(Math.max(...vals.slice(i, i + step)));
  const lo = Math.min(...pts), hi = Math.max(...pts);
  return pts.map((v) => CH[hi > lo ? Math.round(((v - lo) / (hi - lo)) * (CH.length - 1)) : 0]).join("");
}
function serverWarnings() {
  let txt = "";
  try { txt = fs.readFileSync(path.join(OUT, "server.log"), "utf8"); } catch { return {}; }
  const c = {};
  for (const line of txt.split("\n")) {
    if (!line.trim() || /^Claude Office/.test(line)) continue;
    const k = line.replace(/%\d+/g, "%N").replace(/\d+/g, "N").slice(0, 90);
    c[k] = (c[k] || 0) + 1;
  }
  return Object.fromEntries(Object.entries(c).sort((x, y) => y[1] - x[1]).slice(0, 12));
}

async function finish() {
  if (finishing) return;
  finishing = true;
  phase = "cleanup";
  if (serverPid) await sample();
  const hj = serverPid ? await getHealth("/health.json") : null;
  await closeClients();
  if (monitor.ws) try { monitor.ws.terminate(); } catch {}
  if (sbx) {
    clearFault();
    if (tmuxDown) {
      const r = runSandbox(["up", String(roleCount)]);
      log("cleanup", `tmux qayta: sandbox.sh up ${roleCount} → ${r.code === 0 ? "ok" : r.out.slice(0, 160)}`);
      tmuxDown = r.code !== 0;
    }
    try { fs.unlinkSync(`${sbx.OFFICE_NOTIF_FILE}.qa-old`); } catch {}
    try { if (fs.existsSync(sbx.OFFICE_NOTIF_FILE)) fs.truncateSync(sbx.OFFICE_NOTIF_FILE, 0); } catch {}
  }
  await stopServer();
  if (weUp) {
    const r = runSandbox(["down"]);
    log("cleanup", `sandbox.sh down → ${r.code === 0 ? "ok" : r.out.slice(0, 200)}`);
  }

  // CSV, sparkline
  const csv = ["t_s,time,phase,fault,rss_server_mb,heap_used_mb,rss_children_mb,children,health,health_ms,health_body,ws_open"];
  for (const s of samples) csv.push([s.t.toFixed(1), s.time, s.phase, s.fault, s.rss.toFixed(1), s.heap == null ? "" : Number(s.heap).toFixed(1), s.krss.toFixed(1), s.kids, s.health, s.hms, JSON.stringify(s.body), s.ws].join(","));
  fs.writeFileSync(path.join(OUT, "samples.csv"), csv.join("\n") + "\n");
  const live = samples.filter((s) => s.rss > 0);
  const rssV = live.map((s) => s.rss);
  const spark = sparkline(rssV);
  const R = rssV.length ? { start: rssV[0], max: Math.max(...rssV), end: rssV[rssV.length - 1] } : null;
  const kmax = live.length ? Math.max(...live.map((s) => s.krss)) : 0;
  const after = live.filter((s) => s.t >= opt.warmup).map((s) => ({ x: s.t / 60, y: s.rss }));
  const sl = slope(after);
  fs.writeFileSync(path.join(OUT, "sparkline.txt"), `server RSS (MB) ${R ? `${R.start.toFixed(1)} → max ${R.max.toFixed(1)} → ${R.end.toFixed(1)}` : "-"}\n|${spark}|\n`);

  const fails = [];
  if (st.crashes) fails.push(`server o'ldi (${JSON.stringify(st.serverExit)})`);
  if (st.health.maxConsec > 3) fails.push(`/health ketma-ket ${st.health.maxConsec} marta javob bermadi`);
  if (sl != null && sl > 2) fails.push(`RSS qiyaligi ${sl.toFixed(2)} MB/min > 2`);
  if (abortCode === 1 && !st.crashes) fails.push(abortWhy);
  const summary = {
    out: OUT, seed: opt.seed, port: opt.port, attach: !!opt.attach, repo: opt.repo, pid: serverPid,
    secs: +((Date.now() - T0) / 1000).toFixed(1), interrupted, abort: abortWhy || null,
    crashes: st.crashes, serverExit: st.serverExit, health: st.health,
    rssMb: R && { start: +R.start.toFixed(1), max: +R.max.toFixed(1), end: +R.end.toFixed(1), slopeMbPerMin: sl == null ? null : +sl.toFixed(3), slopeSamples: after.length, childrenMax: +kmax.toFixed(1) },
    ws: st.ws, faults: st.faults, tmux: st.tmux, notifs: st.notifs, anomalies: st.anomalies, toolErrors: st.toolErrors,
    healthJson: hj && hj.status ? (() => { try { return JSON.parse(hj.body); } catch { return hj.body.slice(0, 300); } })() : null,
    serverWarnings: serverWarnings(), fails,
  };
  fs.writeFileSync(path.join(OUT, "summary.json"), JSON.stringify(summary, null, 1) + "\n");

  const W = st.ws;
  console.log("\n=== chaos xulosasi ===");
  console.log(`davomiylik ${summary.secs} s, seed ${opt.seed}, port ${opt.port}, pid ${serverPid}${abortWhy ? `, to'xtatildi: ${abortWhy}` : ""}`);
  console.log(`yiqilish: ${st.crashes}${st.serverExit && st.crashes ? ` (${JSON.stringify(st.serverExit)})` : ""}`);
  console.log(`/health: ${st.health.n} so'rov, ${st.health.fails} xato, ketma-ket max ${st.health.maxConsec}; javoblar ${JSON.stringify(st.health.bodies)}`);
  if (R) console.log(`RSS server MB: start ${R.start.toFixed(1)}, max ${R.max.toFixed(1)}, end ${R.end.toFixed(1)}; qiyalik (${opt.warmup} s warm-up'dan keyin, ${after.length} nuqta): ${sl == null ? "n/a (yugurish qisqa)" : `${sl >= 0 ? "+" : ""}${sl.toFixed(2)} MB/min`}; bolalar max ${kmax.toFixed(1)} MB`);
  console.log(`RSS |${spark}|`);
  console.log(`WS: ochilgan ${W.opened} (ulangan ${W.connected}), xatolar ${W.errors} ${JSON.stringify(W.errorMsgs)}, begona Origin 403 ${W.originRejected}, o'zimiz uzgan ${W.selfAborted}, katta kadr ${W.oversizeSent} → 1009 ${W.oversize1009}, bloklangan kadr ${W.blocked}, monitor qayta ulanish ${W.monitorReconnects}`);
  console.log(`WS yopilish kodlari ${JSON.stringify(W.closes)}; olingan ${JSON.stringify(W.recv)}`);
  console.log(`faultlar ${JSON.stringify(st.faults)}; tmux ${JSON.stringify(st.tmux)}; notifs ${JSON.stringify(st.notifs)}`);
  if (summary.healthJson && typeof summary.healthJson === "object") console.log(`/health.json: ${JSON.stringify(summary.healthJson)}`);
  if (st.anomalies.length) console.log(`anomaliyalar (${st.anomalies.length}):\n  ${st.anomalies.slice(0, 15).join("\n  ")}`);
  const sw = Object.entries(summary.serverWarnings);
  if (sw.length) console.log(`server.log (eng ko'p):\n  ${sw.map(([k, v]) => `${v}× ${k}`).join("\n  ")}`);
  console.log(`natija: ${fails.length ? `FAIL — ${fails.join("; ")}` : "OK"}${interrupted ? " (Ctrl+C bilan to'xtatildi)" : ""}`);
  console.log(`papka: ${OUT}`);
  const code = abortCode === 4 || abortCode === 3 ? abortCode : fails.length ? 1 : interrupted ? 130 : 0;
  setTimeout(() => process.exit(code), 100);
}

// Oxirgi chora: chaos o'zi yiqilsa ham server va fault fayli qolmasin
process.on("exit", () => {
  if (child && child.exitCode === null && child.signalCode === null) try { process.kill(-child.pid, "SIGTERM"); } catch {}
  if (sbx) try { fs.unlinkSync(faultFile()); } catch {}
});
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    if (interrupted) process.exit(130); // ikkinchi Ctrl+C — darhol (exit handler serverni to'xtatadi)
    interrupted = true;
    abort(0, sig);
  });
}
process.on("uncaughtException", (e) => {
  st.toolErrors++;
  log(phase, `chaos ichki xato: ${(e && e.stack) || e}`);
  abort(1, "chaos ichki xato");
});

(async () => {
  const load = fs.readFileSync("/proc/loadavg", "utf8").split(" ").slice(0, 3).join(" ");
  sbx = sandboxEnv();
  if (!sbx) {
    if (opt.up == null) refuse("sandbox ishlamayapti — avval: tools/qa/sandbox.sh up (yoki --up N)");
    const r = runSandbox(["up", String(opt.up)]);
    if (r.code !== 0) refuse(`sandbox.sh up ${opt.up}: ${r.out.slice(0, 300)}`);
    weUp = true;
    sbx = sandboxEnv();
    if (!sbx) refuse("up'dan keyin ham sandbox env olinmadi");
  }
  validateSandbox(sbx);
  // owner.js tokenni sandbox ROOT'idan o'qisin (aniq fayl env'i bo'lsa — u haqiqiy token bo'lishi mumkin)
  process.env.QA_SANDBOX_ROOT = sbx.QA_SANDBOX_ROOT;
  delete process.env.OFFICE_OWNER_TOKEN_FILE;
  shimFaults = fs.readFileSync(`${sbx.HOME}/.local/bin/cpanel-state`, "utf8").includes("QA-FAULT");
  try { roleCount = Math.min(12, Math.max(1, sbxTmux("show-options", "-v", "-t", SESS, "@roles").trim().split(/\s+/).filter(Boolean).length)); } catch {}
  if (opt.attach) attachServer();
  const others = otherUsers();
  if (others.length) {
    const hint = "o'z sandbox'ingizni oling: QA_SANDBOX_ROOT=/tmp/<nom> QA_TMUX_SOCK=<nom> tools/qa/sandbox.sh up N";
    if (weUp) runSandbox(["down"]);
    refuse(`sandbox'ni boshqa jarayonlar ishlatmoqda (${others.slice(0, 3).join("; ")}) — ${hint}`);
  }
  log("init", `load ${load}; sandbox ${sbx.QA_SANDBOX_ROOT} (tmux -L ${sbx.QA_TMUX_SOCK}, ${roleCount} rol${weUp ? ", chaos up qildi" : ""}); shim fault: ${shimFaults ? "bor" : "yo'q"}; seed ${opt.seed}; natija ${OUT}`);
  if (+load.split(" ")[0] > 14) log("init", "ogohlantirish: 1 daqiqalik load > 14 — RSS/health natijalari shovqinli bo'lishi mumkin");

  if (!opt.attach) await startServer();
  if (aborted) return finish();
  startMonitor();
  for (let i = 0; i < 80 && guard.mode === "pending" && !aborted; i++) await sleep(250);
  if (guard.mode !== "sandbox") {
    if (!aborted) abort(3, `server sandbox ekani tasdiqlanmadi (ws-guard: ${guard.mode})`);
    return finish();
  }
  log("init", `ws-guard: sandbox tasdiqlandi (offices: ${monitor.offices.join(", ")})`);

  const total = opt.minutes * 60000;
  const endAt = Date.now() + total;
  const slot = Math.min(30000, Math.max(15000, Math.floor(total / 4)));
  await sample();
  const iv = setInterval(() => sample().catch((e) => log(phase, `o'lchov xatosi: ${e.message}`)), SAMPLE_MS);
  const PHASES = [["state", phaseState], ["tmux", phaseTmux], ["ws", phaseWs], ["notifs", phaseNotifs]];
  for (let i = 0; !aborted && Date.now() < endAt; i++) {
    const [name, fn] = PHASES[i % PHASES.length];
    const until = Math.min(endAt, Date.now() + slot);
    phase = name;
    log(name, `boshlandi (${Math.round((until - Date.now()) / 1000)} s)`);
    try { await fn(until); } catch (e) { st.toolErrors++; log(name, `xato: ${e.message}`); }
    log(name, "tugadi");
  }
  clearInterval(iv);
  if (!aborted) { phase = "cooldown"; log("cooldown", "5 s"); await sleep(SAMPLE_MS); }
  await finish();
})().catch((e) => { log(phase, `chaos xato: ${(e && e.stack) || e}`); abortCode = abortCode || 1; return finish(); });
