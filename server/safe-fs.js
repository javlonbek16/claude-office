// Symlink'ga ergashmaydigan yozuvlar (S-10): O_NOFOLLOW, fayl 0600. Nishon symlink bo'lsa — ELOOP xatosi, link orqali hech narsa yozilmaydi.
"use strict";

const fs = require("fs");
const path = require("path");

const { O_RDONLY, O_WRONLY, O_APPEND, O_CREAT, O_TRUNC, O_NOFOLLOW } = fs.constants;

// fd ochiq turganda 0600 qilib yozadi va yopadi
function writeFd(fd, data) {
  try {
    fs.fchmodSync(fd, 0o600);
    fs.writeSync(fd, data);
  } finally { fs.closeSync(fd); }
}

// Faylga qo'shib yozadi; papka yo'q bo'lsa 0700 bilan ochiladi
function appendNoFollow(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  writeFd(fs.openSync(file, O_WRONLY | O_APPEND | O_CREAT | O_NOFOLLOW, 0o600), text);
}

// src -> dst nusxa; ikkalasidan biri symlink bo'lsa throw (dst ga tegilmaydi)
function copyNoFollow(src, dst) {
  const rfd = fs.openSync(src, O_RDONLY | O_NOFOLLOW);
  let data;
  try { data = fs.readFileSync(rfd); } finally { fs.closeSync(rfd); }
  writeFd(fs.openSync(dst, O_WRONLY | O_CREAT | O_TRUNC | O_NOFOLLOW, 0o600), data);
}

module.exports = { appendNoFollow, copyNoFollow };
