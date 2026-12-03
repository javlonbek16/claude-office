// Tuzilgan log: har yozuv — bitta qator. createLogger(mod) → {debug, info, warn, error}; chaqiruv: (msg, extra?).
// JSON (standart): {"ts","level","mod","msg",...extra}; text: oldingi odam o'qiydigan "mod: msg k=v" ko'rinishi.
// Chiqish: info/debug — stdout, warn/error — stderr; OFFICE_LOG_FILE berilsa — hammasi shu faylga (o'zi aylantiradi:
// OFFICE_LOG_MAX_BYTES dan oshsa .1 .. .OFFICE_LOG_KEEP). Yozish sinxron (exit oldidan ham yo'qolmaydi).
// Xavfsizlik: maxfiy kalitli maydonlar (token, cookie, password, authorization, x-office-token ...) va pane/topshiriq/
// prompt matni maydonlari "[redacted]" bo'ladi. msg matnining o'zi tekshirilmaydi — unga maxfiy qiymat qo'yilmasin.
// Bu modul boshqa server/* modullarini require qilmaydi (config.js ham shundan foydalanadi).
"use strict";

const fs = require("fs");
const path = require("path");

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const FORMATS = ["json", "text"];
const MAX_BYTES = 5 * 1024 * 1024;
const KEEP = 3;
const RESERVED = new Set(["ts", "level", "mod", "msg"]);
// Kalit nomi bo'yicha: maxfiy qiymatlar va foydalanuvchi matni (pane ekrani, topshiriq, ruxsat prompt'i)
const SECRET_KEY = /token|cookie|passw|authoriz|secret|^(text|screen|prompt)$/i;
const REDACTED = "[redacted]";

function redact(v, depth = 0) {
  if (v instanceof Error) return v.stack || v.message;
  if (!v || typeof v !== "object") return v;
  if (depth >= 4) return "[object]";
  if (Array.isArray(v)) return v.map((x) => redact(x, depth + 1));
  const out = {};
  for (const [k, x] of Object.entries(v)) out[k] = SECRET_KEY.test(k) ? REDACTED : redact(x, depth + 1);
  return out;
}

function parseLevel(v) {
  const s = String(v || "").trim().toLowerCase();
  return { level: LEVELS[s] ? s : "info", bad: !!s && !LEVELS[s] ? v : null };
}

function parseFormat(v) {
  const s = String(v || "").trim().toLowerCase();
  return { format: FORMATS.includes(s) ? s : "json", bad: !!s && !FORMATS.includes(s) ? v : null };
}

function intEnv(v, def, min) {
  const n = Number(v);
  return v != null && v !== "" && Number.isInteger(n) && n >= min ? n : def;
}

// Fayl: o'lcham xotirada kuzatiladi (har yozuvda stat yo'q); oshsa file -> file.1 -> ... -> file.keep
function createFileSink(file, { maxBytes = MAX_BYTES, keep = KEEP, fsx = fs } = {}) {
  let fd = null;
  let size = 0;
  function open() {
    fsx.mkdirSync(path.dirname(file), { recursive: true });
    fd = fsx.openSync(file, "a", 0o600);
    size = fsx.fstatSync(fd).size;
  }
  function rotate() {
    try { fsx.closeSync(fd); } catch {}
    fd = null;
    for (let i = keep - 1; i >= 1; i--) try { fsx.renameSync(`${file}.${i}`, `${file}.${i + 1}`); } catch {}
    try { keep >= 1 ? fsx.renameSync(file, `${file}.1`) : fsx.unlinkSync(file); } catch {}
    open();
  }
  return {
    write(line) {
      if (fd == null) open();
      const n = Buffer.byteLength(line);
      if (size > 0 && size + n > maxBytes) rotate();
      fsx.writeSync(fd, line);
      size += n;
    },
    close() {
      if (fd != null) try { fsx.closeSync(fd); } catch {}
      fd = null;
    },
  };
}

// Log tizimi: env bir marta o'qiladi. Testlar o'z env/stdout/stderr/now bilan yaratadi
function createLogSystem({
  env = process.env,
  stdout = (s) => process.stdout.write(s),
  stderr = (s) => process.stderr.write(s),
  now = () => new Date(),
  fsx = fs,
} = {}) {
  const lv = parseLevel(env.OFFICE_LOG_LEVEL);
  const fm = parseFormat(env.OFFICE_LOG_FORMAT);
  const min = LEVELS[lv.level];
  const format = fm.format;
  const fileName = env.OFFICE_LOG_FILE || "";
  let file = fileName
    ? createFileSink(fileName, { maxBytes: intEnv(env.OFFICE_LOG_MAX_BYTES, MAX_BYTES, 1), keep: intEnv(env.OFFICE_LOG_KEEP, KEEP, 0), fsx })
    : null;

  function line(level, mod, msg, extra) {
    let text = msg instanceof Error ? msg.message : String(msg);
    // Eski matnlar "mod: ..." bilan boshlanadi — mod alohida maydonda, takrorlanmaydi
    if (text.startsWith(`${mod}: `)) text = text.slice(mod.length + 2);
    const fields = {};
    if (extra && typeof extra === "object" && !(extra instanceof Error)) {
      for (const [k, v] of Object.entries(redact(extra))) if (!RESERVED.has(k) && v !== undefined) fields[k] = v;
    }
    if (format === "text") {
      const kv = Object.entries(fields).map(([k, v]) => ` ${k}=${typeof v === "string" && !/[\s"=]/.test(v) ? v : JSON.stringify(v)}`);
      return `${mod}: ${text}${kv.join("")}\n`;
    }
    return JSON.stringify({ ts: now().toISOString(), level, mod, msg: text, ...fields }) + "\n";
  }

  function write(level, s) {
    if (file) {
      try { return file.write(s); } catch (err) {
        // Fayl yozilmadi — bundan keyin stdout/stderr (bir marta xabar)
        file = null;
        stderr(line("error", "log", `OFFICE_LOG_FILE yozilmadi (${err.code || err.message}) — stdout/stderr ishlatiladi`, { file: fileName }));
      }
    }
    (LEVELS[level] >= LEVELS.warn ? stderr : stdout)(s);
  }

  function createLogger(mod) {
    const at = (level) => (msg, extra) => {
      if (LEVELS[level] < min) return;
      try { write(level, line(level, mod, msg, extra)); } catch {}
    };
    return { debug: at("debug"), info: at("info"), warn: at("warn"), error: at("error") };
  }

  // Ishga tushish qatori: stdout'ga har doim oddiy matn (odam va skriptlar o'qiydi) + log yozuvi (msg — aynan shu matn).
  // text + stdout rejimida faqat oddiy qator (ikki marta chiqmasin)
  function announce(mod, msg, extra) {
    try { stdout(`${msg}\n`); } catch {}
    if (format === "json" || file) createLogger(mod).info(msg, extra);
  }

  const self = createLogger("log");
  if (lv.bad != null) self.warn(`OFFICE_LOG_LEVEL="${lv.bad}" noma'lum (debug|info|warn|error) — info ishlatiladi`);
  if (fm.bad != null) self.warn(`OFFICE_LOG_FORMAT="${fm.bad}" noma'lum (json|text) — json ishlatiladi`);

  return { createLogger, announce, level: lv.level, format, file: fileName || null, close: () => file && file.close() };
}

let sys = null;
const system = () => (sys ||= createLogSystem());

module.exports = {
  createLogger: (mod) => system().createLogger(mod),
  announce: (mod, msg, extra) => system().announce(mod, msg, extra),
  createLogSystem, createFileSink, redact, LEVELS, REDACTED,
};
