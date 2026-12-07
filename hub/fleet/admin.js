"use strict";
// Panel (admin) kirishi: admin token fayli (server/owner.js andozasi), bir martalik kodlar, xato urinishlar cheklovi.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const TOKEN_RE = /^[0-9a-f]{64}$/;          // 32 bayt hex
const CODE_TTL = 60 * 1000;                 // bir martalik kod umri
const MAX_CODES = 5;                        // bir vaqtda tirik kodlar; ortig'ida eng eskisi o'chadi
const CODE_LEN = 12;                        // base32 belgi (60 bit)
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const FAIL_WINDOW = 60 * 1000;              // xato urinishlar: minutiga ko'pi bilan MAX_FAILS, keyin 429
const MAX_FAILS = 10;

const hash = (x) => crypto.createHash("sha256").update(String(x)).digest("hex");

// Token fayli: oddiy fayl (symlink emas), egasi joriy foydalanuvchi, guruh/boshqalarga huquq yo'q. Aks holda throw
function readToken(file) {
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
    if (!TOKEN_RE.test(token)) throw new Error(`${file}: token formati noto'g'ri (64 ta kichik hex belgi kerak)`);
    return token;
  } finally { fs.closeSync(fd); }
}

// Fayl yo'q bo'lsa atomik yaratadi: 0700 papka, 0600 vaqtinchalik fayl -> rename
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

// Kodlar xotirada, faqat sha256 kaliti bilan
function createCodes({ now = Date.now } = {}) {
  const codes = new Map(); // sha256(kod) -> amal qilish muddati (ms)
  function issue() {
    const t = now();
    for (const [k, exp] of codes) if (exp <= t) codes.delete(k);
    while (codes.size >= MAX_CODES) codes.delete(codes.keys().next().value);
    let code = "";
    for (const b of crypto.randomBytes(CODE_LEN)) code += B32[b & 31];
    codes.set(hash(code), t + CODE_TTL);
    return code;
  }
  // Bir martalik: topilsa (muddati o'tgan bo'lsa ham) o'chiriladi. Kichik harf, bo'sh joy va "-" qabul qilinadi
  function use(input) {
    if (typeof input !== "string" || input.length > 64) return false;
    const code = input.replace(/[\s-]/g, "").toUpperCase();
    if (!/^[A-Z2-7]{12}$/.test(code)) return false;
    const k = hash(code);
    const exp = codes.get(k);
    if (exp === undefined) return false;
    codes.delete(k);
    return exp > now();
  }
  return { issue, use, size: () => codes.size };
}

function createLimiter({ now = Date.now, max = MAX_FAILS, windowMs = FAIL_WINDOW } = {}) {
  let fails = [];
  return {
    limited() {
      const t = now();
      fails = fails.filter((x) => t - x < windowMs);
      return fails.length >= max;
    },
    fail() { fails.push(now()); },
  };
}

module.exports = { readToken, ensureToken, createCodes, createLimiter, CODE_TTL, MAX_CODES, MAX_FAILS };
