// Egasi rejimi (mehmon emas) autentifikatsiyasi: token fayli, bir martalik kod (ofis boshqaruv CLI -> brauzer),
// co_owner cookie va cookie'siz ochilganda egasi sahifasi (owner.html).
// Token muddatsiz; faqat tashqaridan almashtiriladi (ofis boshqaruv CLI: owner-token new) — fayl o'zgarsa qayta o'qiladi.
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { isLocalRequest, isLocalOrigin } = require("./security");
const log = require("./log").createLogger("owner");

const PAGE_FILE = path.join(__dirname, "owner.html");
const TOKEN_RE = /^[0-9a-f]{64}$/;          // 32 bayt hex
const CODE_RE = /^[0-9a-f]{32}$/;
const CODE_TTL = 60 * 1000;                 // bir martalik kod umri
const MAX_CODES = 20;                       // bir vaqtda tirik kodlar; ortig'ida eng eskisi o'chadi
const FAIL_WINDOW = 60 * 1000;              // noto'g'ri token/kod: minutiga ko'pi bilan MAX_FAILS, keyin 429
const MAX_FAILS = 10;
const STAT_EVERY = 5000;                    // token fayli ko'pi bilan shuncha ms da bir marta tekshiriladi
const MAX_BODY = 1024;
const COOKIE_MAX_AGE = 30 * 24 * 3600;      // s
const FLEET_COOKIE_MAX_AGE = 12 * 3600;     // s: hub (mint_login) kodi yoki masofaviy (CO_FLEET_REMOTE_ORIGIN) kirish cookie'si
const COOKIE_LABEL = "co_owner-v1";

const sha = (x) => crypto.createHash("sha256").update(String(x)).digest();
// cookie qiymati tokenning o'zi emas: HMAC(token, label) — token almashsa eski cookie'lar o'z-o'zidan bekor bo'ladi
const cookieFor = (token) => crypto.createHmac("sha256", token).update(COOKIE_LABEL).digest("hex");
const sigOf = (st) => `${st.dev}:${st.ino}:${st.mtimeMs}:${st.size}:${st.mode}:${st.uid}`;

// Token faylini o'qiydi: oddiy fayl (symlink emas), egasi joriy foydalanuvchi, guruh/boshqalarga huquq yo'q.
// Aks holda throw. Qaytaradi {token, sig}. re — token formati (standart: egasi tokeni, 64 hex; fleet tokeni boshqa)
function readToken(file, re = TOKEN_RE) {
  let fd;
  try { fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW); } catch (e) {
    if (e.code === "ENOENT") throw e;
    throw new Error(`${file}: ochilmadi (${e.code || e.message}) — symlink bo'lmasin`);
  }
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile()) throw new Error(`${file}: oddiy fayl emas`);
    if (st.uid !== process.getuid()) throw new Error(`${file}: egasi boshqa foydalanuvchi (uid ${st.uid})`);
    if (st.mode & 0o077) throw new Error(`${file}: huquqlar ${(st.mode & 0o777).toString(8)}, 600 bo'lishi kerak (chmod 600)`);
    const token = fs.readFileSync(fd, "utf8").trim();
    if (!re.test(token)) throw new Error(`${file}: token formati noto'g'ri${re === TOKEN_RE ? " (64 ta kichik hex belgi kerak)" : ""}`);
    return { token, sig: sigOf(st) };
  } finally { fs.closeSync(fd); }
}

// Fayl yo'q bo'lsa atomik yaratadi: shu papkada 0600 vaqtinchalik fayl -> rename
function ensureToken(file) {
  try { return readToken(file); } catch (e) { if (e.code !== "ENOENT") throw e; }
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmp = path.join(dir, `.${path.basename(file)}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`);
  try {
    const fd = fs.openSync(tmp, "wx", 0o600);
    try {
      fs.writeSync(fd, crypto.randomBytes(32).toString("hex") + "\n");
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch {}
    throw e;
  }
  return readToken(file);
}

// Egasi sahifasidagi yagona inline script uchun CSP (hash ishga tushganda hisoblanadi)
function pageCsp(html) {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  if (scripts.length !== 1 || /<script[\s>]/.test(html.replace(scripts[0][0], ""))) throw new Error("owner.html: aynan bitta inline <script> bo'lishi kerak");
  const h = crypto.createHash("sha256").update(scripts[0][1], "utf8").digest("base64");
  return `default-src 'none'; script-src 'sha256-${h}'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'`;
}

function reply(res, status, headers = {}, body) {
  res.writeHead(status, { "Cache-Control": "no-store", ...headers });
  res.end(body);
}

// Body MAX_BODY baytgacha; ortig'i — 413 (qolgani o'qib tashlanadi)
function readBody(req, res, done) {
  let body = "", over = false;
  req.setEncoding("utf8");
  req.on("data", (d) => {
    if (over) return;
    body += d;
    if (Buffer.byteLength(body) > MAX_BODY) { over = true; reply(res, 413, { Connection: "close" }); }
  });
  req.on("end", () => { if (!over) done(body); });
}

// file — token fayli; port — server porti (lokal Host/Origin tekshiruvi uchun).
// remote — server/fleet-link.js createRemoteGate() yoki null: POST /owner masofadan (tailscale serve) faqat shu orqali
function createOwner({ file, port, now = Date.now, warn = log.warn, pageFile = PAGE_FILE, statEveryMs = STAT_EVERY, remote = null }) {
  let cur = ensureToken(file);
  let cookie = cookieFor(cur.token);
  let seen = cur.sig, checkedAt = now();
  const html = fs.readFileSync(pageFile, "utf8");
  const csp = pageCsp(html);

  // Joriy token (yoki null — fayl buzilgan/o'chirilgan bo'lsa: hamma so'rov rad etiladi). Fayl almashsa qayta o'qiladi
  function token() {
    const t = now();
    if (t - checkedAt >= statEveryMs) {
      checkedAt = t;
      let sig = null;
      try { sig = sigOf(fs.lstatSync(file)); } catch {}
      if (sig !== seen) {
        seen = sig;
        try {
          cur = readToken(file);
          cookie = cookieFor(cur.token);
          warn("egasi tokeni qayta o'qildi (fayl o'zgardi)");
        } catch (e) {
          cur = null;
          cookie = null;
          warn(`egasi tokeni: ${e.code === "ENOENT" ? `${file}: fayl yo'q` : e.message} — so'rovlar rad etiladi`);
        }
      }
    }
    return cur ? cur.token : null;
  }

  // co_owner cookie joriy token HMAC'iga teng (bir nechta co_owner bo'lsa — birortasi)
  function cookieOk(req) {
    token();
    if (!cookie) return false;
    const want = Buffer.from(cookie, "hex");
    let ok = false;
    for (const m of String(req.headers.cookie || "").matchAll(/(?:^|;)\s*co_owner=([0-9a-f]{64})\s*(?=;|$)/g)) {
      if (crypto.timingSafeEqual(Buffer.from(m[1], "hex"), want)) ok = true;
    }
    return ok;
  }

  // X-Office-Token sarlavhasi (CLI/QA uchun)
  function headerOk(req) {
    const tok = token();
    const h = req.headers["x-office-token"];
    return !!tok && typeof h === "string" && crypto.timingSafeEqual(sha(h), sha(tok));
  }

  const authed = (req) => cookieOk(req) || headerOk(req);

  // Yagona kod do'koni: CLI (POST /owner/code) va fleet hub (mintCode) kodlari shu yerda. fleet — cookie 12 soatlik
  const codes = new Map(); // sha256(kod) hex -> { exp (ms), fleet }
  function newCode(fleet = false) {
    const t = now();
    for (const [k, c] of codes) if (c.exp <= t) codes.delete(k);
    while (codes.size >= MAX_CODES) codes.delete(codes.keys().next().value);
    const code = crypto.randomBytes(16).toString("hex");
    codes.set(sha(code).toString("hex"), { exp: t + CODE_TTL, fleet });
    return code;
  }
  // Bir martalik: topilsa (muddati o'tgan bo'lsa ham) o'chiriladi. Yaroqli bo'lsa {fleet}, aks holda null
  function useCode(code) {
    if (typeof code !== "string" || !CODE_RE.test(code)) return null;
    const k = sha(code).toString("hex");
    const c = codes.get(k);
    if (c === undefined) return null;
    codes.delete(k);
    return c.exp > now() ? c : null;
  }

  let fails = [];
  const limited = () => {
    const t = now();
    fails = fails.filter((x) => t - x < FAIL_WINDOW);
    return fails.length >= MAX_FAILS;
  };
  const fail = () => fails.push(now());

  // POST /owner/code: X-Office-Token -> {"code"} (60 s, bir martalik)
  function issue(req, res) {
    req.resume();
    // To'g'ri token limiter'dan o'tadi (boshqa lokal foydalanuvchi egasini 429 bilan to'sa olmasin)
    if (!headerOk(req)) {
      if (limited()) return reply(res, 429);
      fail();
      return reply(res, 403);
    }
    reply(res, 200, { "Content-Type": "application/json" }, JSON.stringify({ code: newCode() }));
  }

  // POST /owner {"code"}: kod to'g'ri bo'lsa co_owner cookie. remoteReq — masofaviy (tailscale serve) so'rov: cookie Secure
  function login(req, res, remoteReq = false) {
    readBody(req, res, (body) => {
      let code;
      try { code = JSON.parse(body).code; } catch { return reply(res, 400); }
      // Yaroqli kod (128 bit, bir martalik) limiter'dan o'tadi; limiter faqat xatolarni cheklaydi
      const used = useCode(code);
      if (!used) {
        if (limited()) return reply(res, 429);
        fail();
        return reply(res, 401);
      }
      if (!token()) return reply(res, 401);
      // fleet kodi yoki masofaviy kirish — 12 soat; masofadan (https) — Secure. Oddiy lokal kirish — avvalgidek
      const maxAge = used.fleet || remoteReq ? FLEET_COOKIE_MAX_AGE : COOKIE_MAX_AGE;
      reply(res, 204, { "Set-Cookie": `co_owner=${cookie}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${remoteReq ? "; Secure" : ""}` });
    });
  }

  // HTTP: egasi yo'llari va cookie'siz "/" uchun egasi sahifasi. So'rovga javob berilgan bo'lsa true
  function handle(req, res, url) {
    const p = url.pathname;
    if (p === "/owner" || p === "/owner/code") {
      if (req.method !== "POST") { req.resume(); reply(res, 405, { Allow: "POST" }); return true; }
      const lp = port || req.socket.localPort;
      const local = isLocalRequest(req, lp) && isLocalOrigin(req.headers.origin, lp);
      // masofadan faqat POST /owner (kod bilan kirish); /owner/code (token -> kod) — faqat lokal
      const remoteReq = !local && p === "/owner" && !!remote && remote.allows(req, { needOrigin: true });
      if (!local && !remoteReq) { req.resume(); reply(res, 403); return true; }
      // faqat JSON: boshqa saytdan "oddiy" (preflight'siz) so'rov bu yerga yetmaydi
      if (String(req.headers["content-type"] || "").trim().toLowerCase() !== "application/json") { req.resume(); reply(res, 415); return true; }
      if (p === "/owner/code") issue(req, res);
      else login(req, res, remoteReq);
      return true;
    }
    // Statik fayllar (JS/CSS/modellar/vendor) cookie'siz ham beriladi — ularda maxfiy narsa yo'q
    if ((p === "/" || p === "/index.html") && !authed(req)) {
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": csp,
        "Content-Length": Buffer.byteLength(html),
      });
      res.end(req.method === "HEAD" ? undefined : html);
      return true;
    }
    return false;
  }

  // mintCode — fleet hub'ning mint_login'i uchun (server/fleet-link.js): o'sha do'kon, 60 s, bir martalik, cookie 12 soat
  const mintCode = () => newCode(true);
  return { handle, authed, cookieOk, headerOk, token, csp, mintCode, sizes: () => ({ codes: codes.size, fails: fails.length }) };
}

// index.js uchun. mode (config.OWNER_TOKEN): "default"/"on" — egasi tokeni yoqilgan; "off" — yo'q (false, fayl yaratilmaydi,
// ogohlantirish). Mehmon rejimida hech qachon yo'q (false); faqat aniq "on" + mehmon — throw. Xatoda throw — index.js chiqib ketadi
function setupOwner({ guest = false, mode = "default", warn = log.warn, info = log.info, ...opts }) {
  if (guest) {
    if (mode === "on") throw new Error("OFFICE_OWNER_TOKEN=on mehmon serveri (OFFICE_GUEST=1) bilan ishlatilmaydi — mehmon serverida egasi rejimi yo'q");
    return false;
  }
  if (mode === "off") {
    warn("egasi tokeni o'chirilgan (OFFICE_OWNER_TOKEN=off) — faqat dev/test uchun");
    return false;
  }
  const owner = createOwner({ warn, ...opts });
  info(`egasi tokeni yoqilgan: ${opts.file}`);
  return owner;
}

module.exports = { createOwner, setupOwner, readToken, ensureToken, cookieFor, pageCsp, PAGE_FILE, CODE_TTL, MAX_CODES, MAX_FAILS, COOKIE_MAX_AGE, FLEET_COOKIE_MAX_AGE };
