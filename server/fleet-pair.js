// Fleet v0 juftlash (runner tomoni, RFC 8628 uslubidagi device code): token qo'lda ko'chirilmaydi.
//   node server/fleet-pair.js [hubUrl] [--name <nom>] [--force]
// 1) POST <hub>/fleet/v0/pair/start {name} -> user_code; egasi hub'da `node hub/fleet/cli.js approve <kod>` bilan tasdiqlaydi.
// 2) POST <hub>/fleet/v0/pair/poll {device_code} interval bilan -> {token, device_id, name}.
// 3) Token fayli (FLEET.tokenFile) atomik yoziladi: shu papkada 0600 vaqtinchalik fayl -> fsync -> rename.
// Ishlab turgan fleet-link token faylini 5 s da qayta o'qiydi va o'zi ulanadi. device_code va token ekranga chiqmaydi.
// Redirect'ga ergashilmaydi (device_code/token boshqa manzilga ketmasin); Origin sarlavhasi yuborilmaydi.
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { readToken } = require("./owner");
const { hubUrlOk, TOKEN_RE } = require("./fleet-link");

const REQ_TIMEOUT_MS = 10 * 1000;
const MAX_NAME = 64;
const INTERVAL_DEF = 5;                      // s
const INTERVAL_MAX = 60;
const EXPIRES_DEF = 600;                     // s
const EXPIRES_MAX = 3600;
const USER_CODE_RE = /^[A-Z0-9]{4}-[A-Z0-9]{4}$/;
const DEVICE_CODE_RE = /^[\x21-\x7e]{1,512}$/;
const USAGE = "Foydalanish: node server/fleet-pair.js [hubUrl] [--name <nom>] [--force]\n"
  + "  hubUrl — wss://... (yoki loopback'da ws://); berilmasa CO_FLEET_HUB_URL";

const fail = (exitCode, msg) => Object.assign(new Error(msg), { exitCode });
const noCtl = (s) => String(s).replace(/\p{Cc}/gu, "");
const posInt = (v, max) => (Number.isInteger(v) && v > 0 ? Math.min(v, max) : 0);

// Qurilma nomi: boshqaruv belgilari yo'q, boshidagi "-" olinadi (CLI bayrog'iga o'xshamasin), ≤ 64 belgi
function sanitizeName(v) {
  return noCtl(v).trim().replace(/^-+/, "").slice(0, MAX_NAME).trim();
}

// Runner WS manzili -> juftlash HTTP manzillari (wss -> https, loopback ws -> http). Yaroqsiz — null
function pairUrls(hubUrl) {
  const href = hubUrlOk(hubUrl);
  if (!href) return null;
  const u = new URL(href);
  u.protocol = u.protocol === "wss:" ? "https:" : "http:";
  u.search = "";
  const at = (p) => { u.pathname = p; return u.href; };
  return { start: at("/fleet/v0/pair/start"), poll: at("/fleet/v0/pair/poll") };
}

// Shell'ga ko'chirish uchun nom (bo'shliq va h.k. bo'lsa bitta qo'shtirnoqda)
const shellArg = (s) => (/^[\w.@:-]+$/.test(s) ? s : `'${s.replace(/'/g, "'\\''")}'`);

async function postJson(fetchFn, url, body) {
  const res = await fetchFn(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(REQ_TIMEOUT_MS),
  });
  let data = null;
  try { data = await res.json(); } catch {}
  return { status: res.status, data: data && typeof data === "object" ? data : {} };
}

const errText = (e) => (e && e.cause && (e.cause.code || e.cause.message)) || (e && e.message) || String(e);
const isRedirect = (e) => /redirect/i.test(`${e && e.message} ${e && e.cause && e.cause.message}`);

// Atomik yozish: shu papkada 0600 vaqtinchalik fayl -> fsync -> rename (symlink'ga ergashmaydi, uni almashtiradi)
function writeTokenFile(file, token) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmp = path.join(dir, `.${path.basename(file)}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`);
  try {
    const fd = fs.openSync(tmp, "wx", 0o600);
    try {
      fs.writeSync(fd, token + "\n");
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch {}
    throw e;
  }
}

function exists(file) {
  try { fs.lstatSync(file); return true; } catch (e) {
    if (e.code === "ENOENT") return false;
    throw fail(1, `${file}: tekshirib bo'lmadi (${e.code || e.message})`);
  }
}

const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));
const line = (stream) => (s) => stream.write(s + "\n");

// Juftlash. Muvaffaqiyat — {ok:true, deviceId, name}; xato — Error, .exitCode (2 — foydalanish, 1 — juftlanmadi)
async function pair({
  hubUrl, name, tokenFile, force = false, fetch: fetchFn = globalThis.fetch,
  sleep = defaultSleep, out = line(process.stdout), err = line(process.stderr), now = Date.now,
} = {}) {
  const urls = pairUrls(hubUrl);
  if (!urls) throw fail(2, `hub manzili yo'q yoki yaroqsiz: ${JSON.stringify(noCtl(hubUrl || ""))} (faqat wss://, loopback'da ws://)\n${USAGE}`);
  const nm = sanitizeName(name == null ? os.hostname() : name);
  if (!nm) throw fail(2, `qurilma nomi bo'sh (--name <nom>)\n${USAGE}`);
  if (!tokenFile) throw fail(2, "token fayli yo'li berilmagan");
  if (!force && exists(tokenFile)) {
    throw fail(2, `${tokenFile} allaqachon bor — bu noutbuk juftlangan. Qayta juftlash (eski token almashadi): --force`);
  }

  let r;
  try { r = await postJson(fetchFn, urls.start, { name: nm }); } catch (e) {
    throw fail(1, isRedirect(e) ? "hub redirect qaytardi — ergashilmaydi, hub manzilini tekshiring" : `hub'ga ulanib bo'lmadi: ${errText(e)}`);
  }
  if (r.status !== 200) {
    const why = { rate: "juda ko'p urinish, birozdan keyin qayta urining", busy: "hub band (navbat to'la), birozdan keyin qayta urining",
      invalid_request: "so'rov rad etildi (nom yaroqsizmi?)" }[r.data.error];
    throw fail(1, `juftlash boshlanmadi: HTTP ${r.status}${why ? ` — ${why}` : ""}`);
  }
  const { device_code: deviceCode, user_code: userCode } = r.data;
  if (typeof deviceCode !== "string" || !DEVICE_CODE_RE.test(deviceCode) || typeof userCode !== "string" || !USER_CODE_RE.test(userCode)) {
    throw fail(1, "hub javobi yaroqsiz (device_code/user_code)");
  }
  let interval = posInt(r.data.interval, INTERVAL_MAX) || INTERVAL_DEF;
  const expiresIn = posInt(r.data.expires_in, EXPIRES_MAX) || EXPIRES_DEF;
  const deadline = now() + expiresIn * 1000;
  const vuri = typeof r.data.verification_uri === "string" ? noCtl(r.data.verification_uri).slice(0, 200) : "";

  out("");
  out("Juftlash kodi:");
  out("");
  out(`    ${userCode}`);
  out("");
  out(`Hub egasida tasdiqlang: node hub/fleet/cli.js approve ${userCode} --name ${shellArg(nm)}`);
  if (/^https?:\/\//.test(vuri)) out(`Yoki: ${vuri}`);
  out(`Kod ${Math.ceil(expiresIn / 60)} daqiqa amal qiladi. Tasdiq kutilmoqda...`);

  const expired = () => fail(1, "kod muddati o'tdi, qayta ishga tushiring");
  let warned = false;
  for (;;) {
    await sleep(interval * 1000);
    if (now() >= deadline) throw expired();
    try { r = await postJson(fetchFn, urls.poll, { device_code: deviceCode }); } catch (e) {
      if (isRedirect(e)) throw fail(1, "hub redirect qaytardi — ergashilmaydi, hub manzilini tekshiring");
      if (!warned) { err(`hub'ga ulanib bo'lmadi (${errText(e)}), qayta urinilmoqda...`); warned = true; }
      continue;
    }
    if (r.status === 200) break;
    if (r.status === 429) { interval = Math.min(interval + 5, INTERVAL_MAX); continue; }
    if (r.status >= 500) {
      if (!warned) { err(`hub HTTP ${r.status}, qayta urinilmoqda...`); warned = true; }
      continue;
    }
    const code = r.status === 400 ? r.data.error : "";
    if (code === "authorization_pending") continue;
    if (code === "slow_down") { interval = posInt(r.data.interval, INTERVAL_MAX) || Math.min(interval + 5, INTERVAL_MAX); continue; }
    if (code === "expired_token") throw expired();
    if (code === "access_denied") throw fail(1, "hub egasi juftlashni rad etdi");
    if (code === "invalid_grant") throw fail(1, "kod yaroqsiz yoki allaqachon ishlatilgan, qayta ishga tushiring");
    throw fail(1, `kutilmagan hub javobi: HTTP ${r.status}${typeof code === "string" && code ? ` (${noCtl(code).slice(0, 40)})` : ""}`);
  }

  const { token } = r.data;
  if (typeof token !== "string" || !TOKEN_RE.test(token)) throw fail(1, "hub yaroqsiz token qaytardi — fayl yozilmadi");
  try { writeTokenFile(tokenFile, token); } catch (e) { throw fail(1, `${tokenFile}: yozib bo'lmadi (${e.code || e.message})`); }
  try { readToken(tokenFile, TOKEN_RE); } catch (e) { throw fail(1, `token yozildi, lekin tekshiruvdan o'tmadi: ${e.message}`); }
  out(`Token saqlandi: ${tokenFile} (0600). Ofis server ishlayotgan bo'lsa 5 s ichida hub'ga ulanadi; CO_FLEET_HUB_URL o'rnatilganini tekshiring.`);
  const str = (x) => (typeof x === "string" ? noCtl(x).slice(0, MAX_NAME) : "");
  return { ok: true, deviceId: str(r.data.device_id), name: str(r.data.name) || nm };
}

function parseArgs(argv) {
  const o = { hubUrl: undefined, name: undefined, force: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--force") o.force = true;
    else if (a === "-h" || a === "--help") o.help = true;
    else if (a === "--name") {
      if (i + 1 >= argv.length) throw fail(2, `--name qiymati yo'q\n${USAGE}`);
      o.name = argv[++i];
    } else if (a.startsWith("--name=")) o.name = a.slice(7);
    else if (a.startsWith("-")) throw fail(2, `noma'lum bayroq: ${noCtl(a).slice(0, 40)}\n${USAGE}`);
    else if (o.hubUrl === undefined) o.hubUrl = a;
    else throw fail(2, `ortiqcha argument: ${noCtl(a).slice(0, 80)}\n${USAGE}`);
  }
  return o;
}

if (require.main === module) {
  (async () => {
    try {
      const o = parseArgs(process.argv.slice(2));
      if (o.help) { process.stdout.write(USAGE + "\n"); return; }
      const { FLEET } = require("./config");
      await pair({ hubUrl: o.hubUrl || FLEET.hubUrl, name: o.name, tokenFile: FLEET.tokenFile, force: o.force });
    } catch (e) {
      process.stderr.write(`fleet-pair: ${e.message}\n`);
      process.exitCode = e.exitCode || 1;
    }
  })();
}

module.exports = { pair, pairUrls, sanitizeName, parseArgs, writeTokenFile };
