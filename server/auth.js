// Mehmon rejimi: parol, token (cookie), noto'g'ri urinishlar limiti, mehmonga ketadigan holat (guestView).
"use strict";

const fs = require("fs");
const crypto = require("crypto");
const config = require("./config");
const security = require("./security");
const logger = require("./log").createLogger("auth");
const { sidOf, NOOP } = require("./guest-audit");

const TOKEN_TTL = 12 * 3600 * 1000;
const LOCK_MS = 10 * 60 * 1000;   // LOCK_FAILS noto'g'ri urinishdan keyingi blok; shuncha vaqt urinish bo'lmasa hisob o'chadi
const LOCK_FAILS = 5;
const SWEEP_MS = 60 * 1000;       // eskirgan yozuvlarni tozalash — ko'pi bilan minutiga bir marta
// Faqat login sahifasi uchun (ichida inline script/style bor); asosiy ilova CSP'si — http.js (OFFICE_CSP)
const LOGIN_CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:; "
  + "font-src 'self'; frame-ancestors 'none'; form-action 'self'";
const sha = (x) => crypto.createHash("sha256").update(String(x)).digest();
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Login sahifasi kirishdan oldin ham so'raydigan fayllar (faqat shular, GET/HEAD) — boshqa hamma narsa gate ortida
const PREAUTH = {
  "/styles/fonts.css": "text/css",
  "/styles/tokens.css": "text/css",
  "/styles/components.css": "text/css",
  "/styles/login.css": "text/css",
  "/icons.svg": "image/svg+xml",
};
const PREAUTH_FONT = /^\/vendor\/fonts\/[A-Za-z0-9._-]+\.woff2$/;

// So'rov ruxsat etilgan ochiq fayl bo'lsa {rel, type} (PUBLIC ga nisbatan), aks holda null
function preauthFile(req) {
  if (req.method !== "GET" && req.method !== "HEAD") return null;
  const raw = String(req.url || "").split("?")[0];
  let p;
  try { p = decodeURIComponent(raw); } catch { return null; }
  if (p.includes("..") || p.includes("//") || p.includes("\\") || p.includes("\0")) return null;
  if (Object.prototype.hasOwnProperty.call(PREAUTH, p)) return { rel: p.slice(1), type: PREAUTH[p] };
  if (PREAUTH_FONT.test(p)) return { rel: p.slice(1), type: "font/woff2" };
  return null;
}

// Mehmonga faqat shu maydonlar ketadi (allowlist): holatga yangi maydon (masalan permission) qo'shilsa, u bu yerga
// aniq yozilmaguncha mehmonga bormaydi
const pick = (o, keys) => {
  const r = {};
  for (const k of keys) if (o && Object.prototype.hasOwnProperty.call(o, k)) r[k] = o[k];
  return r;
};
const GUEST_OFFICE = ["sess", "repo", "branch"];
const GUEST_AGENT = ["role", "state", "when", "model", "color"];
const GUEST_TOKENS = ["today", "total", "ctx", "helpers", "parts"];
const GUEST_SERVICE = ["name", "running", "code"];

// Mehmonga ketadigan holat: papka yo'li, pane, buyruq matnlari va yordamchi tavsiflari olib tashlanadi.
// branch — faqat showBranch (OFFICE_GUEST_SHOW_BRANCH=1) bilan, aks holda bo'sh.
// ids — protokol v3 (docs/protocol-v3.md §6.4): bo'sh `pane` o'rnida shaffof agentId/serviceId (ofis va rol mehmonga
// baribir ko'rinadi); v2 da (standart) `pane: ""`
function guestView(o, { showBranch = config.GUEST_SHOW_BRANCH, ids = false } = {}) {
  if (!o) return o;
  const what = (w) => {
    const m = /^SendMessage\s+\S+/.exec(w || "");
    return m ? m[0] : String(w || "").split(/[\s:(]/)[0];
  };
  return {
    ...pick(o, GUEST_OFFICE), dir: "", ...(showBranch ? {} : { branch: "" }),
    agents: o.agents.map((a) => ({
      ...pick(a, GUEST_AGENT), ...(ids ? { agentId: a.agentId } : { pane: "" }),
      what: a.state === "waiting" ? "ruxsat kutyapti" : what(a.what),
      ...(a.tokens ? { tokens: pick(a.tokens, GUEST_TOKENS) } : {}),
      helpers: (a.helpers || []).map((h) => ({ type: h.type, desc: "" })),
    })),
    services: o.services.map((x) => ({ ...pick(x, GUEST_SERVICE), ...(ids ? { serviceId: x.serviceId } : { pane: "" }) })),
  };
}

// Xaritaga hajm chegarasi bilan yozish: kalit oxiriga o'tadi, to'lsa boshidagi (eng eski) yozuv o'chiriladi.
// Token muddati ham, urinish yozuvining eskirishi ham oxirgi yozilgan vaqtdan hisoblanadi — boshidagi yozuv birinchi
// eskiradi, ya'ni avval eskirganlar, keyin eng eskilari o'chadi.
// keep(val) true bo'lgan yozuvlar (bloklangan IP'lar) faqat hammasi shunday bo'lsa o'chiriladi — aks holda ko'p IP'li
// hujumchi ularni siqib chiqarib blokni bekor qilardi
function capSet(map, key, val, max, keep) {
  map.delete(key);
  while (map.size >= max) {
    let victim = map.keys().next().value;
    if (keep) for (const [k, v] of map) if (!keep(v)) { victim = k; break; }
    map.delete(victim);
  }
  map.set(key, val);
}

// Login shabloni: __LOGIN_STATE__ ("" | "error" | "locked") va <!--ERR--> (xato matni, HTML-escape qilingan)
function renderLogin(template, state = "", err = "") {
  return template
    .split("__LOGIN_STATE__").join(state)
    .split("<!--ERR-->").join(err ? `<div class="err">${escapeHtml(err)}</div>` : "");
}

function createAuth({
  password = config.GUEST_PASSWORD,
  trustedProxies = config.TRUSTED_PROXIES,
  loginFile = config.LOGIN_FILE,
  log = logger.info,
  delayMs = 400,
  now = Date.now,
  globalPerMin = config.LOGIN_GLOBAL_PER_MIN,
  globalDelayMs = config.LOGIN_GLOBAL_DELAY_MS,
  maxTokens = config.GUEST_TOKENS_MAX,
  maxFails = config.LOGIN_FAILS_MAX,
  audit = NOOP,                    // server/guest-audit.js: login_ok/login_fail/token_expired
} = {}) {
  const guestTokens = new Map(); // token -> amal qilish muddati (ms)
  const loginFails = new Map();  // ip -> {n, until, at}
  const loginBusy = new Set();   // hozir tekshirilayotgan /login so'rovlari (ip)
  // Umumiy /login limiti (token bucket, barcha IP'lar uchun): sig'im globalPerMin, minutiga globalPerMin to'ladi.
  // Tugasa so'rov rad etilmaydi (aks holda bir necha o'nlab IP hamma mehmonni bloklaydi) — parol tekshiruvi
  // globalDelayMs ga sekinlashadi
  const bucket = { n: globalPerMin, at: now() };
  function takeGlobal() {
    const t = now();
    bucket.n = Math.min(globalPerMin, bucket.n + ((t - bucket.at) * globalPerMin) / 60000);
    bucket.at = t;
    if (bucket.n < 1) return false;
    bucket.n -= 1;
    return true;
  }
  let template = "";
  try { template = fs.readFileSync(loginFile, "utf8"); } catch (e) { logger.error(`login sahifasi o'qilmadi: ${loginFile}`); }
  const page = (state, err) => renderLogin(template, state, err);

  const cookieTok = (req) => {
    const m = /(?:^|;\s*)co_guest=([a-f0-9]{64})/.exec(req.headers.cookie || "");
    return m && m[1];
  };
  // Token muddati tugadi (audit): ip — shu token bilan kelgan so'rovniki, boshqa so'rov paytida tozalangan bo'lsa "-"
  const expired = (tok, req) => audit.record("token_expired", { ip: tok === cookieTok(req) ? clientIp(req) : "-", sid: sidOf(tok) });

  // Muddati o'tgan tokenlar va eski urinishlar o'chiriladi (xaritalar cheksiz o'smasin); so'rov kelganda chaqiriladi
  let sweptAt = 0;
  function sweep(req) {
    const t = now();
    if (t - sweptAt < SWEEP_MS) return;
    sweptAt = t;
    for (const [tok, exp] of guestTokens) if (exp < t) { guestTokens.delete(tok); expired(tok, req); }
    for (const [ip, f] of loginFails) if (f.until <= t && t - f.at >= LOCK_MS) loginFails.delete(ip);
  }

  // X-Forwarded-For faqat ishonchli proxy'dan kelgan so'rovda (security.clientIp)
  const clientIp = (req) => security.clientIp(req, { trustProxy: trustedProxies });

  function guestAuthed(req) {
    sweep(req);
    const tok = cookieTok(req);
    const exp = tok && guestTokens.get(tok);
    if (!exp) return false;
    if (exp < now()) { guestTokens.delete(tok); expired(tok, req); return false; }
    return true;
  }

  function guestGate(req, res, url) {
    sweep(req);
    if (url.pathname === "/login" && req.method === "POST") {
      const ip = clientIp(req);
      const ua = req.headers["user-agent"] || "";
      const tooMany = (reason, fails, err = "Ko'p noto'g'ri urinish — 10 daqiqadan keyin qayta urinib ko'ring") => {
        audit.record("login_fail", { ip, ua, reason, fails });
        req.resume();
        res.writeHead(429, { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": LOGIN_CSP });
        res.end(page("locked", err));
        return true;
      };
      // Lock tekshiruvi va urinish hisobi so'rov boshida (kutishdan oldin) — parallel so'rovlar limitni chetlab o'tmasin.
      // To'g'ri parol hisobni o'chiradi.
      const f = loginFails.get(ip) || { n: 0, until: 0, at: 0 };
      if (f.until > now()) return tooMany("locked", LOCK_FAILS);
      // Umumiy limit tugagan — qo'shimcha kutish, keyin oddiy tekshiruv (IP qoidalari o'zgarmaydi)
      const throttled = !takeGlobal();
      const wait = delayMs + (throttled ? globalDelayMs : 0);
      f.n += 1;
      f.at = now();
      const fails = f.n;
      if (f.n >= LOCK_FAILS) { f.n = 0; f.until = f.at + LOCK_MS; }
      capSet(loginFails, ip, f, maxFails, (x) => x.until > now());
      // IP bo'yicha bir vaqtda bitta /login; ikkinchisi darhol 429 (urinish sifatida sanalgan)
      if (loginBusy.has(ip)) return tooMany("busy", fails);
      loginBusy.add(ip);
      res.on("close", () => loginBusy.delete(ip));
      let body = "";
      req.on("data", (d) => { body += d; if (body.length > 4096) req.destroy(); });
      req.on("end", () => setTimeout(() => {
        loginBusy.delete(ip);
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        const p = new URLSearchParams(body).get("p") || "";
        if (!crypto.timingSafeEqual(sha(p), sha(password))) {
          log(`mehmon: noto'g'ri parol (${ip})`);
          // global_limit — noto'g'ri parol umumiy limit tugagan paytda (sekinlashtirilgan urinish)
          audit.record("login_fail", { ip, ua, reason: throttled ? "global_limit" : "password", fails });
          res.writeHead(401, { "Content-Security-Policy": LOGIN_CSP }); return res.end(page("error", "Parol noto'g'ri. Qayta urinib ko'ring."));
        }
        loginFails.delete(ip);
        const tok = crypto.randomBytes(32).toString("hex");
        capSet(guestTokens, tok, now() + TOKEN_TTL, maxTokens);
        log(`mehmon: kirdi (${ip})`);
        audit.record("login_ok", { ip, ua, sid: sidOf(tok) });
        const secure = req.headers["x-forwarded-proto"] === "https" || /\.ts\.net$/.test(String(req.headers.host || "").split(":")[0]) ? "; Secure" : "";
        // G5: Location doim qat'iy "./" (Funnel /office/ prefiksi saqlanadi); next/redirect/returnTo/Referer o'qilmaydi — ochiq redirect yo'q
        res.writeHead(303, { "Set-Cookie": `co_guest=${tok}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${TOKEN_TTL / 1000}${secure}`, Location: "./" });
        res.end();
      }, wait));
      return true;
    }
    if (guestAuthed(req)) return false;
    res.writeHead(url.pathname === "/" ? 200 : 401, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": LOGIN_CSP });
    res.end(page("", ""));
    return true;
  }

  const sizes = () => ({ tokens: guestTokens.size, fails: loginFails.size });
  return { guestGate, guestAuthed, clientIp, preauthFile, sizes };
}

module.exports = { createAuth, guestView, renderLogin, preauthFile, escapeHtml, PREAUTH, TOKEN_TTL, LOGIN_CSP };
