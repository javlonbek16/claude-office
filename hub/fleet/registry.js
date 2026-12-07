"use strict";
// Qurilmalar ikki faylda, har birining yagona yozuvchisi bor (revoke hech qachon yo'qolmasin):
//  registry.json — id, name, token_hash, enter_url, created_at, revoked_at; FAQAT hub yozadi (server.js writer: admin API va
//                  juftlash). add/revoke/setEnterUrl — fayl funksiyalari, ularni faqat hub chaqiradi; CLI admin API orqali so'raydi.
//  state.json    — runner_version, last_seen_at; FAQAT hub yozadi (touch, ≤ 1 marta / 10 s).
// Hub o'quvchisi (createRegistryReader) mtime o'zgarsa qayta yuklaydi (qo'lda tahrir ham). Keyin ikkalasi Postgres app.devices'ga birlashadi.
const crypto = require("crypto");
const { readJson, writeJsonAtomic, fileSig } = require("./files");

const STATE_WRITE_MS = 10 * 1000;
const HASH_RE = /^[0-9a-f]{64}$/;
const iso = (t) => new Date(t).toISOString();
const active = (d) => !d.revoked_at;
const tokenHash = (token) => crypto.createHash("sha256").update(String(token)).digest("hex");

// db-schema app.devices.name: 1..64 belgi, boshqaruv belgisisiz; CLI bayrog'i bilan adashmasin
function checkName(name) {
  if (typeof name !== "string" || !/^[^\x00-\x1f\x7f]{1,64}$/.test(name) || name !== name.trim() || name.startsWith("-")) {
    throw new Error(`qurilma nomi noto'g'ri: 1..64 belgi, boshqaruv belgisi va chetida bo'sh joy yo'q, "-" bilan boshlanmaydi`);
  }
  return name;
}

// "Kirish" manzili faqat admin (CLI/juftlash tasdig'i) orqali (runner hello'sidan olinmaydi): https + *.ts.net yoki http + 127.0.0.1/localhost,
// login/parol, yo'l, query va fragment yo'q. Qaytaradi origin satri, aks holda throw
function validateEnterUrl(s) {
  let u;
  try { u = new URL(String(s)); } catch { throw new Error(`enter-url noto'g'ri: URL emas`); }
  const host = u.hostname.toLowerCase();
  const okHost = (u.protocol === "https:" && host.endsWith(".ts.net") && host.length > ".ts.net".length)
    || (u.protocol === "http:" && (host === "127.0.0.1" || host === "localhost"));
  if (!okHost) throw new Error(`enter-url noto'g'ri: faqat https://<host>.ts.net yoki http://127.0.0.1 | http://localhost`);
  if (u.username || u.password) throw new Error(`enter-url noto'g'ri: login/parol bo'lmasin`);
  if (u.pathname !== "/" || u.search || u.hash || /[?#]/.test(String(s))) throw new Error(`enter-url noto'g'ri: yo'l, query va fragment bo'lmasin`);
  return u.origin;
}

function load(file) {
  const d = readJson(file);
  if (d === null) return { version: 1, devices: [] };
  if (!d || typeof d !== "object" || !Array.isArray(d.devices)) throw new Error(`${file}: registry formati noto'g'ri`);
  return d;
}

const validRow = (d) => !!d && typeof d.id === "string" && typeof d.name === "string" && HASH_RE.test(d.token_hash);
const publicRow = (d) => {
  const { token_hash: _hash, ...rest } = d;
  return rest;
};

// Faol (bekor qilinmagan) qurilmani nomi bo'yicha topadi, yo'q bo'lsa throw
function findActive(reg, name) {
  const row = reg.devices.find((d) => active(d) && d.name === name);
  if (!row) throw new Error(`"${name}" nomli faol qurilma yo'q`);
  return row;
}

// ── Yozuvchi: faqat hub chaqiradi (registry.json'ning yagona yozuvchisi) ──

// Token = 32 bayt base64url (43 belgi); faqat sha256 saqlanadi. Nom faol qurilmalar orasida yagona
function add(file, name, { enterUrl = null, now = Date.now } = {}) {
  checkName(name);
  const url = enterUrl == null ? null : validateEnterUrl(enterUrl);
  const reg = load(file);
  if (reg.devices.some((d) => active(d) && d.name === name)) throw new Error(`"${name}" nomli qurilma allaqachon bor`);
  const token = crypto.randomBytes(32).toString("base64url");
  const row = { id: crypto.randomUUID(), name, token_hash: tokenHash(token), enter_url: url, created_at: iso(now()), revoked_at: null };
  reg.devices.push(row);
  writeJsonAtomic(file, reg);
  return { id: row.id, token };
}

function revoke(file, name, { now = Date.now } = {}) {
  const reg = load(file);
  const row = findActive(reg, name);
  row.revoked_at = iso(now());
  writeJsonAtomic(file, reg);
  return publicRow(row);
}

function setEnterUrl(file, name, enterUrl) {
  const url = validateEnterUrl(enterUrl);
  const reg = load(file);
  const row = findActive(reg, name);
  row.enter_url = url;
  writeJsonAtomic(file, reg);
  return publicRow(row);
}

// Token xeshisiz qatorlar (bekor qilinganlar ham)
const list = (file) => load(file).devices.filter(validRow).map(publicRow);

// ── Hub o'quvchisi (xotiradagi nusxa) ──

// check() — fayl imzosi o'zgarsa qayta yuklaydi, onChange() chaqiradi va true qaytaradi. Fayl buzilgan bo'lsa — bo'sh (hamma rad etiladi)
function createRegistryReader({ file, onChange = () => {}, warn = () => {} }) {
  let sig, devices = [];
  function check() {
    const s = fileSig(file);
    if (s === sig) return false;
    sig = s;
    try { devices = load(file).devices.filter(validRow); } catch (e) {
      devices = [];
      warn(`fleet registry: ${e.message} — barcha qurilmalar rad etiladi`);
    }
    onChange();
    return true;
  }
  check();

  // Barcha qatorlar timingSafeEqual bilan solishtiriladi (erta chiqish yo'q); bekor qilingani hisobga olinmaydi
  function findByToken(token) {
    check();
    if (typeof token !== "string") return null;
    const want = Buffer.from(tokenHash(token), "hex");
    let found = null;
    for (const d of devices) {
      const h = Buffer.from(d.token_hash, "hex");
      if (h.length === want.length && crypto.timingSafeEqual(h, want) && active(d)) found = d;
    }
    return found;
  }

  return {
    check,
    findByToken,
    list: () => devices.filter(active),
    get: (id) => devices.find((d) => d.id === id && active(d)) || null,
  };
}

// state.json: xotirada darhol, diskka ≤ 1 marta / writeMs (tmp + rename)
function createState({ file, writeMs = STATE_WRITE_MS, warn = () => {} }) {
  const data = new Map();
  try {
    const d = readJson(file);
    if (d && d.devices && typeof d.devices === "object") {
      for (const [id, row] of Object.entries(d.devices)) {
        if (row && typeof row === "object") data.set(id, { runner_version: row.runner_version ?? null, last_seen_at: row.last_seen_at ?? null });
      }
    }
  } catch (e) { warn(`fleet state: ${e.message} — bo'sh holatdan boshlanadi`); }

  let timer = null, lastWrite = 0, dirty = false;
  function flush() {
    clearTimeout(timer);
    timer = null;
    if (!dirty) return;
    dirty = false;
    lastWrite = Date.now();
    try { writeJsonAtomic(file, { version: 1, devices: Object.fromEntries(data) }); } catch (e) { warn(`fleet state: yozilmadi (${e.code || e.message})`); }
  }
  function touch(id, { runnerVersion, lastSeenAt } = {}) {
    const row = data.get(id) || { runner_version: null, last_seen_at: null };
    if (runnerVersion !== undefined) row.runner_version = runnerVersion;
    if (lastSeenAt !== undefined) row.last_seen_at = iso(lastSeenAt);
    data.set(id, row);
    dirty = true;
    if (!timer) {
      timer = setTimeout(flush, Math.max(0, lastWrite + writeMs - Date.now()));
      timer.unref();
    }
  }
  return { touch, get: (id) => data.get(id) || null, flush };
}

module.exports = { add, revoke, setEnterUrl, list, validateEnterUrl, checkName, tokenHash, createRegistryReader, createState, STATE_WRITE_MS };
