"use strict";
// Fleet fayllari: papka 0700, fayl 0600, atomik yozish (tmp + rename), symlink orqali o'qilmaydi.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ensureDir = (dir) => fs.mkdirSync(dir, { recursive: true, mode: 0o700 });

// JSON fayl: yo'q bo'lsa null; symlink yoki oddiy fayl emas bo'lsa throw
function readJson(file) {
  let fd;
  try { fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW); } catch (e) {
    if (e.code === "ENOENT") return null;
    throw new Error(`${file}: ochilmadi (${e.code || e.message}) — symlink bo'lmasin`);
  }
  try {
    if (!fs.fstatSync(fd).isFile()) throw new Error(`${file}: oddiy fayl emas`);
    return JSON.parse(fs.readFileSync(fd, "utf8"));
  } finally { fs.closeSync(fd); }
}

// Shu papkada 0600 vaqtinchalik fayl -> fsync -> rename (o'quvchi hech qachon yarim faylni ko'rmaydi)
function writeJsonAtomic(file, data) {
  const dir = path.dirname(file);
  ensureDir(dir);
  const tmp = path.join(dir, `.${path.basename(file)}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`);
  try {
    const fd = fs.openSync(tmp, "wx", 0o600);
    try {
      fs.writeSync(fd, JSON.stringify(data, null, 2) + "\n");
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch {}
    throw e;
  }
}

// Fayl imzosi: rename (yangi inode) yoki mtime/hajm o'zgarsa boshqacha; fayl yo'q — null
function fileSig(file) {
  try {
    const st = fs.lstatSync(file);
    return `${st.ino}:${st.mtimeMs}:${st.size}`;
  } catch { return null; }
}

// Bir qator qo'shish (audit): O_APPEND, 0600, symlink emas
function appendLine(file, line) {
  ensureDir(path.dirname(file));
  const c = fs.constants;
  const fd = fs.openSync(file, c.O_WRONLY | c.O_APPEND | c.O_CREAT | c.O_NOFOLLOW, 0o600);
  try { fs.writeSync(fd, line); } finally { fs.closeSync(fd); }
}

module.exports = { ensureDir, readJson, writeJsonAtomic, fileSig, appendLine };
