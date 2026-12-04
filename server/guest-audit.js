// Mehmon rejimi audit izi: kirish, rad etilgan WS ulanishlar, 1008/1009 yopilishlar, ruxsat etilmagan ofis so'rovlari.
// Har hodisa — bitta JSONL qatori {ts (ISO UTC), ev, ...}. Faqat mehmon serveri yozadi (egasi rejimida — bo'sh obyekt).
// Hech qachon yozilmaydi: parol, token, cookie, pane matni. Sessiya — sid (co_guest tokeni sha256'ining 8 hex belgisi).
// Bir xil (ev, ip, reason, code) coalesceMs ichida — bitta qator, `n` hisoblagich bilan (oyna yopilganda yoziladi).
// Minutiga ko'pi bilan maxLinesPerMin qator; ortiqchasi sanaladi va keyingi minutda {ev:"dropped", n}.
// Fayl: papka 0700, fayl 0600 (O_NOFOLLOW; symlink bo'lsa yozilmaydi), 1 MB dan oshsa .1 ga. Xato — bitta warn, throw yo'q.
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const log = require("./log").createLogger("guest-audit");
const { OFFICE_NAME_RE } = require("./office-name");

const GUEST_AUDIT_FILE = process.env.OFFICE_GUEST_AUDIT
  || path.join(os.homedir(), ".cache", "cpanel", "guest-audit.jsonl");
const MAX_BYTES = 1 << 20;
const MINUTE = 60 * 1000;
const UA_MAX = 120;
const ORIGIN_MAX = 100;
const REQ_RE = OFFICE_NAME_RE;
const COOKIE_RE = /(?:^|;\s*)co_guest=([a-f0-9]{64})/;

const NOOP = Object.freeze({ record() {}, flush() {}, stop() {}, stats: () => ({ pending: 0, dropped: 0 }) });

// Sessiya identifikatori: token emas, sha256(token) ning birinchi 8 hex belgisi
const sidOf = (tok) => (tok ? crypto.createHash("sha256").update(String(tok)).digest("hex").slice(0, 8) : undefined);
const sidFromReq = (req) => {
  const m = COOKIE_RE.exec((req && req.headers && req.headers.cookie) || "");
  return m ? sidOf(m[1]) : undefined;
};

// Boshqaruv belgilari olib tashlanadi, uzunlik chegaralanadi
const clean = (x, n) => String(x == null ? "" : x).replace(/[\u0000-\u001f\u007f-\u009f]/g, "").slice(0, n);
// Origin: faqat host qismi (host[:port]); yo'q yoki URL emas — "-"
function originHost(origin) {
  if (!origin) return "-";
  try { return clean(new URL(String(origin)).host, ORIGIN_MAX) || "-"; } catch { return "-"; }
}

// Maydonlar allowlist bo'yicha: noma'lum maydon (masalan kimdir token uzatsa) yozilmaydi
function normalize(ev, f = {}) {
  const o = { ev };
  if (f.ip !== undefined) o.ip = clean(f.ip, 64);
  if (f.ua !== undefined) o.ua = clean(f.ua, UA_MAX);
  if (f.sid !== undefined) o.sid = /^[0-9a-f]{8}$/.test(String(f.sid)) ? String(f.sid) : "-";
  if (f.code !== undefined) o.code = f.code;
  if (f.reason !== undefined) o.reason = clean(f.reason, 32);
  if (f.fails !== undefined) o.fails = f.fails;
  if (f.origin !== undefined) o.origin = originHost(f.origin);
  if (f.req !== undefined) {
    const s = typeof f.req === "string" ? f.req : "";
    if (REQ_RE.test(s)) o.req = s;
    else { o.req = "-"; o.len = s.length; }
  }
  if (Array.isArray(f.offices)) o.offices = f.offices.map((s) => clean(s, 70));
  if (f.showBranch !== undefined) o.showBranch = !!f.showBranch;
  if (f.trustedProxy !== undefined) o.trustedProxy = !!f.trustedProxy;
  return o;
}

function createGuestAudit({
  guest = true, file = GUEST_AUDIT_FILE, now = Date.now, maxLinesPerMin = 600, coalesceMs = 10000,
  maxBytes = MAX_BYTES, warn = log.warn, maxPending = 2000,
} = {}) {
  if (!guest) return NOOP;
  const pending = new Map(); // key -> { line, n, at }
  let minute = Math.floor(now() / MINUTE);
  let lines = 0;
  let dropped = 0;
  let timer = null;
  let stopped = false;
  const warned = new Set(); // har xato turi bir marta (yozish qayta muvaffaqiyatli bo'lsa — yana xabar berishi mumkin)
  const once = (kind, msg) => {
    if (warned.has(kind)) return;
    warned.add(kind);
    try { warn(msg, { file }); } catch {}
  };

  // Faylga qatorlar: har safar ochiladi (O_NOFOLLOW, 0600), kerak bo'lsa .1 ga aylantiriladi
  function append(text) {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      let st = null;
      try { st = fs.lstatSync(file); } catch {}
      if (st && st.isSymbolicLink()) return once("symlink", "guest audit: fayl symlink — yozilmaydi");
      if (st && st.isFile() && st.size + Buffer.byteLength(text) > maxBytes && st.size > 0) {
        fs.renameSync(file, `${file}.1`);
        fs.chmodSync(`${file}.1`, 0o600);
      }
      const { O_WRONLY, O_APPEND, O_CREAT, O_NOFOLLOW } = fs.constants;
      const fd = fs.openSync(file, O_WRONLY | O_APPEND | O_CREAT | O_NOFOLLOW, 0o600);
      try {
        fs.fchmodSync(fd, 0o600);
        fs.writeSync(fd, text);
      } finally { fs.closeSync(fd); }
      warned.delete("write");
    } catch (err) {
      if (err && err.code === "ELOOP") return once("symlink", "guest audit: fayl symlink — yozilmaydi");
      once("write", `guest audit yozilmadi: ${(err && err.code) || err}`);
    }
  }

  // Minut almashganda yig'ilgan tashlanganlar bitta qator bo'lib chiqadi (cheklovdan tashqari)
  function rollMinute(out, force = false) {
    const m = Math.floor(now() / MINUTE);
    if (m === minute && !force) return;
    if (dropped > 0) out.push(JSON.stringify({ ts: new Date(now()).toISOString(), ev: "dropped", n: dropped }));
    dropped = 0;
    if (m !== minute) { minute = m; lines = 0; }
  }

  function emit(out, entry) {
    rollMinute(out);
    if (lines >= maxLinesPerMin) { dropped += entry.n; return; }
    lines++;
    out.push(JSON.stringify(entry.n > 1 ? { ...entry.line, n: entry.n } : entry.line));
  }

  // Oynasi yopilgan (yoki all bo'lsa hammasi) kutilayotgan yozuvlar faylga
  function drain(all) {
    const out = [];
    const t = now();
    for (const [k, e] of pending) {
      if (!all && t - e.at < coalesceMs) continue;
      pending.delete(k);
      emit(out, e);
    }
    rollMinute(out);
    if (out.length) append(out.join("\n") + "\n");
    schedule();
  }

  function schedule() {
    if (timer || stopped || !pending.size) return;
    timer = setTimeout(() => { timer = null; drain(false); }, coalesceMs);
    if (timer.unref) timer.unref();
  }

  function record(ev, fields) {
    if (stopped) return;
    try {
      const t = now();
      const line = { ts: new Date(t).toISOString(), ...normalize(ev, fields) };
      if (ev === "start") {
        const out = [];
        emit(out, { line, n: 1 });
        return append(out.join("\n") + "\n");
      }
      drain(false);
      const key = JSON.stringify([line.ev, line.ip, line.reason, line.code]);
      const e = pending.get(key);
      if (e) e.n++;
      // ko'p IP'li flood: yig'ish oynasidagi kalitlar cheklangan, ortig'i "dropped" ga sanaladi
      else if (pending.size >= maxPending) dropped++;
      else pending.set(key, { line, n: 1, at: t });
      schedule();
    } catch (err) {
      once("record", `guest audit: ${(err && err.message) || err}`);
    }
  }

  function flush() {
    try { drain(true); } catch {}
  }

  function stop() {
    if (stopped) return;
    if (timer) clearTimeout(timer);
    timer = null;
    try {
      drain(true);
      const out = [];
      rollMinute(out, true);
      if (out.length) append(out.join("\n") + "\n");
    } catch {}
    stopped = true;
  }

  return { record, flush, stop, stats: () => ({ pending: pending.size, dropped }) };
}

module.exports = { createGuestAudit, sidOf, sidFromReq, originHost, NOOP, GUEST_AUDIT_FILE };
