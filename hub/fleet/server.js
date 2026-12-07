"use strict";
// Fleet hub HTTP: statik panel (public/), panel API (cookie + Origin + Host allowlist), admin kod (faqat lokal CLI),
// runner WS (runner.js). Registry'ni faqat o'qiydi; state.json va audit — hub yozadi.
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { ensureToken, readToken, createCodes, createLimiter } = require("./admin");
const { createRegistryReader, createState, validateEnterUrl } = require("./registry");
const { createRunnerLink } = require("./runner");
const { createAudit } = require("./audit");
const { LIVE_PORTS } = require("./config");

const PUBLIC_DIR = path.join(__dirname, "public");
const MAX_BODY = 4096;
const SESSION_TTL = 12 * 3600 * 1000;
const MAX_SESSIONS = 50;
const ENTER_WINDOW = 60 * 1000;            // "Kirish": sessiya boshiga minutiga ko'pi bilan ENTER_MAX
const ENTER_MAX = 10;
const REQUEST_MS = 10 * 1000;              // sarlavha/so'rov o'qish chegarasi
const CSP = "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp",
  ".ico": "image/x-icon", ".woff2": "font/woff2",
};
// Proxy/tailnet orqali kelgan so'rov belgisi — admin kod faqat bularsiz
const PROXY_HEADERS = new Set(["origin", "forwarded", "x-real-ip", "x-forwarded-for", "x-forwarded-proto", "x-forwarded-host"]);
const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const sha = (x) => crypto.createHash("sha256").update(String(x)).digest("hex");
const okStr = (v, max = 128) => typeof v === "string" && v.length > 0 && v.length <= max && !/[\x00-\x1f\x7f]/.test(v);

// Har javobga xavfsizlik sarlavhalari; CORS sarlavhasi hech qachon yo'q
function send(res, status, headers = {}, body) {
  res.writeHead(status, {
    "Content-Security-Policy": CSP, "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store", ...headers,
  });
  res.end(body);
}
const sendJson = (res, status, obj, headers = {}) => send(res, status, { "Content-Type": "application/json; charset=utf-8", ...headers }, JSON.stringify(obj));

function normOrigin(o) {
  let u;
  try { u = new URL(o); } catch { throw new Error(`CO_FLEET_ORIGINS: "${o}" URL emas`); }
  if ((u.protocol !== "http:" && u.protocol !== "https:") || u.origin !== o) throw new Error(`CO_FLEET_ORIGINS: "${o}" — faqat http(s)://host[:port], yo'lsiz`);
  return o;
}

function createHub({
  port = 7841, host = "127.0.0.1", registryFile, stateFile, adminTokenFile, auditFile, origins = null, secure = false,
  now = Date.now, timeouts = {}, maxPending, publicDir = PUBLIC_DIR, log = (m) => process.stderr.write(m + "\n"),
}) {
  if (LIVE_PORTS.includes(Number(port))) throw new Error(`port ${port} — jonli ofis porti, hub uchun ishlatilmaydi`);
  for (const [k, v] of Object.entries({ registryFile, stateFile, adminTokenFile, auditFile })) if (!v) throw new Error(`createHub: ${k} kerak`);
  const fixedOrigins = origins && origins.length ? origins.map(normOrigin) : null;
  ensureToken(adminTokenFile);

  const audit = createAudit(auditFile, { now, warn: log });
  const state = createState({ file: stateFile, writeMs: timeouts.stateWriteMs, warn: log });
  const codes = createCodes({ now });
  const loginFails = createLimiter({ now });
  const adminFails = createLimiter({ now });
  const sessions = new Map(); // sha256(sid) -> {exp, enters: [ms]}
  let link = null;
  const registry = createRegistryReader({ file: registryFile, warn: log, onChange: () => link && link.onRegistryChange() });

  // Origin allowlist: CO_FLEET_ORIGINS yoki http://127.0.0.1:<port>, http://localhost:<port> (port listen'dan keyin ma'lum)
  const allowedOrigins = () => fixedOrigins || [`http://127.0.0.1:${hub.port}`, `http://localhost:${hub.port}`];
  const originOk = (o) => typeof o === "string" && allowedOrigins().includes(o);
  // Host ham allowlist'dagi Origin host'laridan biri bo'lishi kerak (DNS rebinding)
  const hostOk = (req) => {
    const h = String(req.headers.host || "").toLowerCase();
    return allowedOrigins().some((o) => new URL(o).host === h);
  };

  link = createRunnerLink({ registry, state, audit, hostOk, now, log, timeouts, maxPending });

  // https rejimi faqat konfiguratsiyadan (CO_FLEET_SECURE yoki https origin) — klient X-Forwarded-Proto'siga ishonilmaydi
  const secureMode = !!secure || !!(fixedOrigins && fixedOrigins.some((o) => o.startsWith("https:")));
  const isSecure = () => secureMode;
  const cookieName = (req) => (isSecure(req) ? "__Host-fleet_sess" : "fleet_sess");
  const cookieAttrs = (req) => (isSecure(req) ? "HttpOnly; SameSite=Strict; Path=/" : "HttpOnly; SameSite=Strict; Path=/fleet");
  const cookieTail = (req) => (isSecure(req) ? "; Secure" : "");

  // Joriy rejimga mos nomdagi cookie bo'yicha sessiya (kalit) yoki null
  function sessionOf(req) {
    const re = new RegExp(`(?:^|;)\\s*${cookieName(req)}=([A-Za-z0-9_-]{43})\\s*(?=;|$)`, "g");
    const t = now();
    for (const m of String(req.headers.cookie || "").matchAll(re)) {
      const k = sha(m[1]);
      const s = sessions.get(k);
      if (!s) continue;
      if (s.exp > t) return k;
      sessions.delete(k);
    }
    return null;
  }

  function newSession() {
    const t = now();
    for (const [k, s] of sessions) if (s.exp <= t) sessions.delete(k);
    while (sessions.size >= MAX_SESSIONS) sessions.delete(sessions.keys().next().value);
    const sid = crypto.randomBytes(32).toString("base64url"); // tasodifiy id, ichida ma'lumot yo'q
    sessions.set(sha(sid), { exp: t + SESSION_TTL, enters: [] });
    return sid;
  }

  // Body MAX_BODY baytgacha; ortig'i — 413
  function readBody(req, res, done) {
    if (Number(req.headers["content-length"]) > MAX_BODY) { req.resume(); return send(res, 413, { Connection: "close" }); }
    let size = 0, over = false;
    const chunks = [];
    req.on("data", (d) => {
      if (over) return;
      size += d.length;
      if (size > MAX_BODY) { over = true; send(res, 413, { Connection: "close" }); return; }
      chunks.push(d);
    });
    req.on("end", () => {
      if (over) return;
      let data;
      try { data = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return send(res, 400); }
      if (!data || typeof data !== "object" || Array.isArray(data)) return send(res, 400);
      done(data);
    });
  }

  // ── Panel API ──

  function apiLogin(req, res, data) {
    // To'g'ri kod limiter'dan o'tadi (owner.js andozasi); limiter faqat xatolarni cheklaydi
    if (!codes.use(data.code)) {
      if (loginFails.limited()) { audit("login", { result: "limited" }); return sendJson(res, 429, { error: "rate" }); }
      loginFails.fail();
      audit("login", { result: "fail" });
      return sendJson(res, 401, { error: "bad-code" });
    }
    const sid = newSession();
    audit("login", { result: "ok" });
    send(res, 204, { "Set-Cookie": `${cookieName(req)}=${sid}; ${cookieAttrs(req)}; Max-Age=${SESSION_TTL / 1000}${cookieTail(req)}` });
  }

  function apiLogout(req, res, data, sid) {
    sessions.delete(sid);
    audit("logout", {});
    send(res, 204, { "Set-Cookie": `${cookieName(req)}=; ${cookieAttrs(req)}; Max-Age=0${cookieTail(req)}` });
  }

  async function apiEnter(req, res, data, sid) {
    const s = sessions.get(sid);
    const t = now();
    s.enters = s.enters.filter((x) => t - x < ENTER_WINDOW);
    const deviceId = typeof data.deviceId === "string" && UUID_RE.test(data.deviceId) ? data.deviceId : null;
    const office = okStr(data.office) ? data.office : null;
    registry.check();
    const dev = deviceId && registry.get(deviceId);
    // audit: faqat ts, deviceId, name, office, result — kod va URL hech qachon
    const done = (status, result, body) => {
      audit("enter", { deviceId, name: dev ? dev.name : null, office, result });
      sendJson(res, status, body);
    };
    if (s.enters.length >= ENTER_MAX) return done(429, "rate", { error: "rate" });
    s.enters.push(t);
    if (!deviceId || !office) return done(400, "bad-request", { error: "bad-request" });
    if (!dev) return done(404, "not-found", { error: "not-found" });
    // registry.json qo'lda tahrirlangan bo'lsa ham: enter_url har safar qayta tekshiriladi
    let enterOrigin = null;
    try { enterOrigin = dev.enter_url ? validateEnterUrl(dev.enter_url) : null; } catch { log(`fleet: ${dev.name}: registry enter_url noto'g'ri — Kirish o'chiq`); }
    if (!enterOrigin) return done(403, "enter-disabled", { error: "enter-disabled" });
    const r = await link.mint(deviceId, office);
    if (!r.code) return done(r.status, r.error, { error: r.error });
    const url = new URL("/", enterOrigin);
    url.searchParams.set("office", office);
    url.hash = "c=" + encodeURIComponent(r.code);
    done(200, "ok", { url: url.href });
  }

  const ROUTES = {
    "/fleet/api/me": { method: "GET", fn: (req, res) => sendJson(res, 200, { ok: true }) },
    "/fleet/api/devices": { method: "GET", fn: (req, res) => sendJson(res, 200, { devices: link.devices() }) },
    "/fleet/api/login": { method: "POST", fn: apiLogin, open: true },
    "/fleet/api/logout": { method: "POST", fn: apiLogout },
    "/fleet/api/enter": { method: "POST", fn: apiEnter },
  };

  function api(req, res, p) {
    const route = ROUTES[p];
    if (!hostOk(req)) { req.resume(); return send(res, 421); }
    if (!route) { req.resume(); return send(res, 404); }
    if (req.method !== route.method) { req.resume(); return send(res, 405, { Allow: route.method }); }
    if (route.method === "POST") {
      if (!originOk(req.headers.origin)) { req.resume(); return send(res, 403); }
      // faqat JSON: boshqa saytdan "oddiy" (preflight'siz) so'rov bu yerga yetmaydi
      if (String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase() !== "application/json") { req.resume(); return send(res, 415); }
    }
    const sid = route.open ? null : sessionOf(req);
    if (!route.open && !sid) { req.resume(); return sendJson(res, 401, { error: "unauthorized" }); }
    if (route.method === "GET") { req.resume(); return route.fn(req, res); }
    readBody(req, res, (data) => {
      Promise.resolve(route.fn(req, res, data, sid)).catch((e) => {
        log(`fleet: ${p}: ${e.message}`);
        if (!res.headersSent) send(res, 500);
      });
    });
  }

  // ── Admin kod (cli.js login): faqat loopback, proxy/tailscale sarlavhasisiz, Origin'siz ──

  function trulyLocal(req) {
    if (!LOOPBACK.has(req.socket.remoteAddress)) return false;
    // Host ham faqat loopback (proxy Host'ni tailnet nomiga almashtirsa — rad)
    const h = String(req.headers.host || "").toLowerCase();
    if (![`127.0.0.1:${hub.port}`, `localhost:${hub.port}`, `[::1]:${hub.port}`].includes(h)) return false;
    return !Object.keys(req.headers).some((h) => PROXY_HEADERS.has(h) || h.startsWith("x-forwarded-") || h.startsWith("tailscale-"));
  }

  function adminCode(req, res) {
    req.resume();
    if (req.method !== "POST") return send(res, 405, { Allow: "POST" });
    if (!trulyLocal(req)) return send(res, 403);
    let tok = null;
    try { tok = readToken(adminTokenFile); } catch (e) { log(`fleet admin token: ${e.code === "ENOENT" ? "fayl yo'q" : e.message}`); }
    const m = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.authorization || "");
    // To'g'ri token limiter'dan o'tadi (boshqa lokal foydalanuvchi adminni 429 bilan to'sa olmasin)
    if (!tok || !m || !crypto.timingSafeEqual(Buffer.from(m[1]), Buffer.from(tok))) {
      if (adminFails.limited()) return send(res, 429);
      adminFails.fail();
      audit("admin-code", { result: "fail" });
      return send(res, 401);
    }
    audit("admin-code", { result: "ok" });
    sendJson(res, 200, { code: codes.issue(), ttlSec: 60 });
  }

  // ── Statik panel: /fleet/<fayl>, faqat ruxsat etilgan kengaytmalar, papkadan tashqariga chiqib bo'lmaydi ──

  function serveStatic(req, res, p) {
    req.resume();
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, { Allow: "GET, HEAD" });
    let segs;
    try { segs = decodeURIComponent(p.slice("/fleet/".length) || "index.html").split("/"); } catch { return send(res, 404); }
    if (!segs.every((s) => /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(s))) return send(res, 404);
    const file = path.join(publicDir, ...segs);
    const type = MIME[path.extname(file).toLowerCase()];
    if (!type || !file.startsWith(publicDir + path.sep)) return send(res, 404);
    fs.lstat(file, (err, st) => {
      if (err || !st.isFile()) return send(res, 404);
      fs.readFile(file, (e, buf) => {
        if (e) return send(res, 404);
        send(res, 200, { "Content-Type": type, "Content-Length": buf.length, "Cache-Control": "no-cache" }, req.method === "HEAD" ? undefined : buf);
      });
    });
  }

  function handle(req, res) {
    let p;
    try { p = new URL(req.url, "http://x").pathname; } catch { req.resume(); return send(res, 400); }
    if (req.method === "OPTIONS") { req.resume(); return send(res, 405, { Allow: "GET, HEAD, POST" }); } // CORS yo'q
    if (p === "/" || p === "/fleet") { req.resume(); return send(res, 302, { Location: "/fleet/" }); }
    if (p === "/fleet/admin/code") return adminCode(req, res);
    if (p.startsWith("/fleet/api/")) return api(req, res, p);
    if (p.startsWith("/fleet/v0/") || p.startsWith("/fleet/admin/")) { req.resume(); return send(res, 404); }
    if (p.startsWith("/fleet/")) return serveStatic(req, res, p);
    req.resume();
    send(res, 404);
  }

  const requestMs = timeouts.requestMs || REQUEST_MS;
  const server = http.createServer({
    requestTimeout: requestMs, headersTimeout: requestMs,
    connectionsCheckingInterval: Math.max(50, Math.min(1000, Math.floor(requestMs / 3))),
  }, handle);
  server.on("upgrade", link.handleUpgrade);
  server.on("clientError", (err, socket) => socket.destroy());

  const hub = {
    server, link, registry, state,
    port: null,
    ready: new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, host, () => {
        hub.port = server.address().port;
        resolve(hub.port);
      });
    }),
    close() {
      link.close();
      state.flush();
      server.closeAllConnections();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
  return hub;
}

module.exports = { createHub, CSP, MAX_BODY, SESSION_TTL, ENTER_MAX };
