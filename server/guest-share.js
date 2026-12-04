// Egasi uchun "mehmonga nima ulashilgan" holati (architecture.md §3.6.2, B9).
// cpanel-office guest start/stop ~/.cache/claude-office-guest.json ni atomik yozadi:
//   {enabled, port, offices: [sess], showBranch, since}
// Server faylni mtime keshi bilan o'qiydi va faqat egasi klientlariga
// state.guestShare = {enabled, offices, showBranch} | null sifatida beradi (fayl yo'q/buzilgan — null).
// Mehmon klientiga bu maydon hech qachon yuborilmaydi (poller shuni ta'minlaydi).
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const log = require("./log").createLogger("guest-share");
const { OFFICE_NAME_ANY_RE } = require("./office-name");

const GUEST_SHARE_FILE = process.env.OFFICE_GUEST_SHARE_FILE || path.join(os.homedir(), ".cache", "claude-office-guest.json");
const SESS_RE = OFFICE_NAME_ANY_RE;
const MAX_BYTES = 64 * 1024;
const MAX_OFFICES = 64;

// Ishonchsiz fayl mazmunidan faqat kerakli maydonlar, tekshirilgan holda
function normalize(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const offices = Array.isArray(raw.offices)
    ? [...new Set(raw.offices.filter((s) => typeof s === "string" && SESS_RE.test(s)))].slice(0, MAX_OFFICES)
    : [];
  return { enabled: raw.enabled === true, offices, showBranch: raw.showBranch === true };
}

// read() -> {enabled, offices, showBranch} | null. Fayl o'zgarmasa (mtime+size) qayta o'qilmaydi.
function createGuestShare({ file = GUEST_SHARE_FILE, warn = log.warn } = {}) {
  let key = null;
  let value = null;
  let warned = false;
  function read() {
    let st;
    try {
      st = fs.statSync(file);
    } catch {
      key = null;
      value = null;
      return null;
    }
    const k = `${st.mtimeMs}:${st.size}:${st.ino}`;
    if (k === key) return value;
    key = k;
    value = null;
    if (!st.isFile() || st.size > MAX_BYTES) return null;
    try {
      value = normalize(JSON.parse(fs.readFileSync(file, "utf8")));
      warned = false;
    } catch (err) {
      if (!warned) warn(`guest-share: ${path.basename(file)} o'qilmadi (${(err && err.code) || "JSON"})`);
      warned = true;
      value = null;
    }
    return value;
  }
  return { read };
}

module.exports = { createGuestShare, normalize, GUEST_SHARE_FILE };
