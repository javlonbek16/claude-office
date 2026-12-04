// Ofis nomlash qoidasi — bitta joyda (docs/architecture-review.md §8 R1: S-01, S-02, S-03). Barg modul: hech narsa
// require qilmaydi. Ofis = runtime sessiyasi `<OFFICE_PREFIX><repo>`; prefiks va himoyalangan ofislar env'dan.
"use strict";

// Prefiks (OFFICE_PREFIX, standart "cp-"); bo'sh qiymat — standart
const OFFICE_PREFIX = process.env.OFFICE_PREFIX || "cp-";
const reEscape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const NAME_CHARS = "[A-Za-z0-9._-]";
// Qat'iy: prefiksdan keyin 1–64 belgi (close_office, guest-audit req)
const OFFICE_NAME_RE = new RegExp(`^${reEscape(OFFICE_PREFIX)}${NAME_CHARS}{1,64}$`);
// Uzunlik chegarasisiz variant: OFFICE_GUEST_OFFICES va mehmon ulashish fayli shu bilan tekshiriladi (hozirgi xulq;
// u yerda ro'yxat uzunligi boshqa chegaralar bilan cheklangan)
const OFFICE_NAME_ANY_RE = new RegExp(`^${reEscape(OFFICE_PREFIX)}${NAME_CHARS}+$`);

const isOfficeName = (s) => typeof s === "string" && OFFICE_NAME_RE.test(s);

// Ofis nomidan repo (sessiya kaliti `<repo>-<rol>` uchun). Nom prefiksli deb hisoblanadi — prefiks uzunligicha kesiladi
const officeRepo = (name) => String(name).slice(OFFICE_PREFIX.length);

// Himoyalangan ofislar (OFFICE_PROTECTED="a,b"): UI'dan yopilmaydi (close-result err "personal"). Standart — bo'sh
function parseProtected(v) {
  return Object.freeze([...new Set(String(v || "").split(",").map((s) => s.trim()).filter(Boolean))]);
}
const PROTECTED = parseProtected(process.env.OFFICE_PROTECTED);
const isProtected = (name, list = PROTECTED) => typeof name === "string" && list.includes(name);

module.exports = {
  OFFICE_PREFIX, OFFICE_NAME_RE, OFFICE_NAME_ANY_RE, isOfficeName, officeRepo, PROTECTED, parseProtected, isProtected,
};
