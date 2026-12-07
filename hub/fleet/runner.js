"use strict";
// Runner WS (fleet/0, docs/saas/fleet-v0.md §3): auth upgrade'da (Bearer, handleUpgrade'dan OLDIN), kadrlar allowlist bilan
// nusxalanadi (pane/matn saqlanmaydi), snapshot faqat xotirada. deviceId faqat tokendan olinadi, kadr ichidan hech qachon.
const crypto = require("crypto");
const { WebSocketServer, WebSocket } = require("ws");

const PATH = "/fleet/v0/runner";
const MAX_PAYLOAD = 64 * 1024;             // oshsa ws o'zi 1009 bilan yopadi
const MAX_OFFICES = 50;
const MAX_AGENTS = 64;
const MAX_STR = 128;
const STATUSES = new Set(["busy", "waiting", "idle", "off"]);
const RATE_WINDOW = 1000;                  // shu oynada RATE_MAX dan ko'p kadr — 1008
const RATE_MAX = 2;
const TIMEOUTS = {
  helloMs: 10 * 1000,                      // birinchi kadr (hello) shu vaqt ichida
  onlineMs: 20 * 1000,                     // onlayn = ulangan VA oxirgi kadr shundan yangi
  silentMs: 20 * 1000,                     // kadr ham, pong ham kelmasa — terminate
  pingMs: 10 * 1000,
  sweepMs: 1000,                           // registry mtime + jimlik tekshiruvi
  enterMs: 5 * 1000,                       // mint_login javobini kutish
};
const MAX_PENDING = 16;                    // hello'gacha bo'lgan ulanishlar; ortig'i — 503

class FrameError extends Error {}

// Satr: 1..max belgi, boshqaruv belgisisiz; optional bo'lsa null/undefined/"" -> null (modelsiz xodim model:"" keladi)
function str(v, { max = MAX_STR, optional = false } = {}) {
  if (optional && (v == null || v === "")) return null;
  if (typeof v !== "string" || !v.length || v.length > max || /[\x00-\x1f\x7f]/.test(v)) throw new FrameError("bad field");
  return v;
}

// Ixtiyoriy maydon: yaroqsiz qiymat (bo'sh, uzun, boshqaruv belgili, satr emas) -> null; kadr yiqilmaydi
function soft(v, max = MAX_STR) {
  try { return str(v, { max, optional: true }); } catch { return null; }
}

function parseHello(m) {
  if (m.v !== 3 || m.proto !== "fleet/0" || typeof m.enter !== "boolean") throw new FrameError("bad hello");
  // m.enterUrl ataylab olinmaydi: "Kirish" manzili registry'da (CLI --enter-url)
  return { runnerVersion: str(m.runnerVersion, { max: 64 }), enter: m.enter };
}

// Faqat allowlist maydonlar nusxalanadi; ortiqcha maydonlar (pane, text, ...) tashlab yuboriladi.
// Tuzilma buzilsa (massiv emas, chegaradan oshdi) — 1008. Bitta yomon yozuv esa butun kadrni yiqitmaydi (fail-soft):
// ixtiyoriy maydon (name, role, model) -> null, kalit maydoni (office, agentId) yoki status yaroqsiz -> faqat shu yozuv tashlanadi.
function parseState(m) {
  if (!Array.isArray(m.offices) || m.offices.length > MAX_OFFICES) throw new FrameError("bad offices");
  const out = [];
  for (const o of m.offices) {
    if (!o || typeof o !== "object" || !Array.isArray(o.agents) || o.agents.length > MAX_AGENTS) throw new FrameError("bad office");
    const office = soft(o.office);
    if (!office) continue;
    const agents = [];
    for (const a of o.agents) {
      if (!a || typeof a !== "object") continue;
      const agentId = soft(a.agentId);
      if (!agentId || !STATUSES.has(a.status)) continue;
      agents.push({ agentId, role: soft(a.role), status: a.status, model: soft(a.model) });
    }
    out.push({ office, name: soft(o.name) ?? office, agents });
  }
  return out;
}

function reject(socket, status, text) {
  try { socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); } catch {}
  socket.destroy();
}

// registry — createRegistryReader, state — createState; hostOk(req) — Host allowlist (server.js)
function createRunnerLink({ registry, state, audit, hostOk, now = Date.now, log = () => {}, timeouts = {}, maxPending = MAX_PENDING }) {
  const T = { ...TIMEOUTS, ...timeouts };
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD });
  const conns = new Map(); // deviceId -> ulanish
  let handshaking = 0;
  const authFailAt = new Map(); // ip -> oxirgi audit ms: auth xatosi audit'i IP boshiga ≤ 1 qator/s (log cheksiz o'smasin)
  const pendingCount = () => handshaking + [...conns.values()].filter((c) => !c.hello).length;

  const online = (c) => !!c && !!c.hello && c.ws.readyState === WebSocket.OPEN && now() - c.lastFrameAt <= T.onlineMs;

  function kill(c, code, reason) {
    log(`fleet: ${c.name}: ulanish yopildi ${code} (${reason})`);
    c.ws.close(code, reason);
  }

  function handleUpgrade(req, socket, head) {
    socket.on("error", () => {});
    let url;
    try { url = new URL(req.url, "http://x"); } catch { return socket.destroy(); }
    if (url.pathname !== PATH) return socket.destroy();
    if (url.search) return reject(socket, 400, "Bad Request");            // token URL'da emas
    if (!hostOk(req)) return reject(socket, 421, "Misdirected Request");
    if (req.headers.origin !== undefined) return reject(socket, 403, "Forbidden"); // brauzer emas
    if (pendingCount() >= maxPending) return reject(socket, 503, "Service Unavailable");
    const m = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.authorization || "");
    const dev = m ? registry.findByToken(m[1]) : null;
    if (!dev) {
      const ip = req.socket.remoteAddress || null, t = now();
      if (!(t - (authFailAt.get(ip) || -Infinity) < 1000)) {
        if (authFailAt.size > 1000) authFailAt.clear();
        authFailAt.set(ip, t);
        audit("device-auth-fail", { reason: m ? "token" : "no-token", ip });
      }
      return reject(socket, 401, "Unauthorized");
    }
    handshaking++;
    wss.handleUpgrade(req, socket, head, (ws) => {
      handshaking--;
      attach(ws, dev);
    });
  }

  function attach(ws, dev) {
    const old = conns.get(dev.id);
    const t = now();
    const c = { ws, id: dev.id, name: dev.name, hello: null, offices: [], lastFrameAt: t, lastAliveAt: t, frames: [], pending: new Map() };
    conns.set(dev.id, c);
    if (old) kill(old, 4409, "replaced");
    audit("device-connect", { deviceId: dev.id, name: dev.name });
    c.helloTimer = setTimeout(() => { if (!c.hello) kill(c, 1008, "hello timeout"); }, T.helloMs);
    ws.on("error", (e) => log(`fleet: ${c.name}: ws xato (${e.code || e.message})`)); // 1009 va h.k. — ws o'zi yopadi
    ws.on("pong", () => { c.lastAliveAt = now(); });
    ws.on("message", (data, isBinary) => onFrame(c, data, isBinary));
    ws.on("close", (code) => {
      clearTimeout(c.helloTimer);
      if (conns.get(c.id) === c) conns.delete(c.id);
      for (const p of c.pending.values()) { clearTimeout(p.timer); p.resolve({ status: 409, error: "offline" }); }
      c.pending.clear();
      audit("device-disconnect", { deviceId: c.id, name: c.name, code });
    });
  }

  function onFrame(c, data, isBinary) {
    if (c.ws.readyState !== WebSocket.OPEN) return; // yopilayotgan ulanish kadrlari e'tiborsiz
    const t = now();
    let m = null;
    if (!isBinary) { try { m = JSON.parse(data.toString("utf8")); } catch {} }
    const valid = !!m && typeof m === "object" && !Array.isArray(m) && typeof m.t === "string";
    // Kutilgan login javobi tezlik hisobiga kirmaydi (aks holda "Kirish" heartbeat bilan to'qnashib runner'ni uzadi)
    const expectedReply = valid && m.t === "login" && typeof m.reqId === "string" && c.pending.has(m.reqId);
    if (!expectedReply) {
      c.frames = c.frames.filter((x) => t - x < RATE_WINDOW);
      c.frames.push(t);
      if (c.frames.length > RATE_MAX) return kill(c, 1008, "rate");
    }
    if (!valid) return kill(c, 1008, "bad frame");
    try {
      if (!c.hello) {
        if (m.t !== "hello") throw new FrameError("first frame not hello");
        c.hello = parseHello(m);
        clearTimeout(c.helloTimer);
      } else if (m.t === "fleet-state") c.offices = parseState(m);
      else if (m.t === "login") onLogin(c, m);
      else if (m.t === "hello") throw new FrameError("second hello");
      else if (m.t !== "heartbeat") log(`fleet: ${c.name}: noma'lum kadr t=${JSON.stringify(m.t.slice(0, 32))} — e'tiborsiz`);
    } catch (e) {
      if (e instanceof FrameError) return kill(c, 1008, e.message);
      throw e;
    }
    c.lastFrameAt = c.lastAliveAt = t;
    state.touch(c.id, { runnerVersion: c.hello.runnerVersion, lastSeenAt: t });
  }

  // Faqat shu ulanishning kutilayotgan reqId'si; noma'lum/takror — tashlanadi
  function onLogin(c, m) {
    const p = typeof m.reqId === "string" ? c.pending.get(m.reqId) : undefined;
    if (!p) { log(`fleet: ${c.name}: kutilmagan login javobi — e'tiborsiz`); return; }
    c.pending.delete(m.reqId);
    clearTimeout(p.timer);
    if (typeof m.code === "string" && m.code.length <= 256 && /^[\x21-\x7e]+$/.test(m.code)) return p.resolve({ code: m.code });
    const err = typeof m.err === "string" && /^[A-Za-z0-9._ -]{1,64}$/.test(m.err) ? m.err : "runner-error";
    p.resolve({ status: 502, error: err });
  }

  // "Kirish": runner'dan bir martalik kod. Qaytaradi {code} yoki {status, error}
  function mint(deviceId, office) {
    const c = conns.get(deviceId);
    if (!online(c)) return Promise.resolve({ status: 409, error: "offline" });
    if (!c.hello.enter) return Promise.resolve({ status: 403, error: "enter-disabled" });
    if (c.pending.size) return Promise.resolve({ status: 429, error: "busy" });
    return new Promise((resolve) => {
      const reqId = crypto.randomUUID();
      const timer = setTimeout(() => { c.pending.delete(reqId); resolve({ status: 504, error: "timeout" }); }, T.enterMs);
      c.pending.set(reqId, { resolve, timer });
      c.ws.send(JSON.stringify({ t: "mint_login", reqId, office }));
    });
  }

  // registry qayta yuklanganda: bekor qilingan/o'chirilgan qurilma ulanishi 4401 bilan yopiladi
  function onRegistryChange() {
    for (const c of conns.values()) {
      const d = registry.get(c.id);
      if (!d) kill(c, 4401, "revoked");
      else c.name = d.name;
    }
  }

  function sweep() {
    registry.check();
    const t = now();
    for (const c of conns.values()) {
      if (t - c.lastAliveAt > T.silentMs) {
        log(`fleet: ${c.name}: ${T.silentMs} ms jim — terminate`);
        c.ws.terminate();
      }
    }
  }
  const sweepTimer = setInterval(sweep, T.sweepMs);
  const pingTimer = setInterval(() => { for (const c of conns.values()) { try { c.ws.ping(); } catch {} } }, T.pingMs);

  // /fleet/api/devices qatorlari: registry (faol) + state.json + xotiradagi snapshot
  function devices() {
    registry.check();
    return registry.list().map((d) => {
      const c = conns.get(d.id);
      const st = state.get(d.id) || {};
      return {
        id: d.id,
        name: d.name,
        online: online(c),
        lastSeenAt: st.last_seen_at || null,
        runnerVersion: (c && c.hello && c.hello.runnerVersion) || st.runner_version || null,
        enter: !!(d.enter_url && c && c.hello && c.hello.enter),
        offices: c ? c.offices.map((o) => ({
          office: o.office,
          name: o.name,
          agents: o.agents.map((a) => ({ agentId: `${d.id}/${a.agentId}`, role: a.role, status: a.status, model: a.model })),
        })) : [],
      };
    });
  }

  function close() {
    clearInterval(sweepTimer);
    clearInterval(pingTimer);
    for (const c of conns.values()) c.ws.terminate();
    wss.close();
  }

  return { handleUpgrade, mint, devices, onRegistryChange, close, conns, pendingCount };
}

module.exports = { createRunnerLink, PATH, MAX_PAYLOAD, MAX_OFFICES, MAX_AGENTS, TIMEOUTS };
