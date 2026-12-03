// Bildirishnomalar tarixi (cpanel-hook yozadi, JSONL). Fayl to'liq o'qilmaydi: offset saqlanadi, faqat
// qo'shilgan baytlar o'qiladi, yarim qator keyingi o'qishga qoladi. Fayl qisqarsa yoki almashsa (rotate) —
// qayta to'liq o'qiladi. O'sha inode'da bo'shatilib qayta yozilgani (hajmi eskisidan katta bo'lsa ham) fayl boshidagi
// baytlar o'zgarganidan aniqlanadi. Kuzatish: papkaga fs.watch + 2 s'lik fs.stat poll (watch ba'zan uziladi).
"use strict";

const fs = require("fs");
const path = require("path");
const { NOTIF_FILE } = require("./config");
const log = require("./log").createLogger("notifs");

const MAX = 200;
const TAIL_BYTES = 512 * 1024; // birinchi o'qishda faqat oxiri (200 yozuvga yetarli)
const MAX_READ = 4 << 20;       // birdan bundan ko'p qo'shilsa ham faqat oxirgi TAIL_BYTES o'qiladi
const MAX_LINE = 16 * 1024;     // hook yozuvi bir necha KB; bundan uzun qator tashlanadi (xotira: 200 × qator)
const MAX_PARTIAL = MAX_LINE;   // yangi qatorsiz bundan uzun "qator" tashlanadi (keyingi \n gacha)
const MAX_STR = 2048;           // yozuvdagi har bir satr maydoni shu uzunlikkacha qisqartiriladi
const HEAD_BYTES = 64;          // qayta yozishni aniqlash uchun eslab qolinadigan fayl boshi
const KINDS = new Set(["permission", "done", "error"]);

// Yozuvga ixtiyoriy maydonlar qo'shiladi, asl maydonlar (ts — soniyada, sess) o'zgarmaydi:
// office (= sess), kind (bor bo'lsa saqlanadi; aks holda warn -> "permission", qolgani "done"),
// key = `${office}:${role || service}:${kind}` — klient bir xodim/servis hodisalarini birlashtiradi
function normalize(x) {
  for (const k of Object.keys(x)) {
    if (typeof x[k] === "string" && x[k].length > MAX_STR) x[k] = x[k].slice(0, MAX_STR) + "…";
  }
  const office = typeof x.office === "string" ? x.office : typeof x.sess === "string" ? x.sess : undefined;
  const kind = KINDS.has(x.kind) ? x.kind : x.warn === true ? "permission" : "done";
  const out = { ...x, kind, key: `${office || ""}:${x.role || x.service || ""}:${kind}` };
  if (office !== undefined) out.office = office;
  return out;
}

// onChange({ added, reset }) — added: yangi yozuvlar; reset: ro'yxat butunlay almashdi (rotate)
function createNotifs({ file = NOTIF_FILE, max = MAX, pollMs = 2000, onChange = () => {}, maxPartial = MAX_PARTIAL, maxLine = MAX_LINE, warn = log.warn } = {}) {
  let items = [];
  let offset = 0;
  let ino = null;
  let mtime = 0;
  let head = Buffer.alloc(0);
  let partial = Buffer.alloc(0);
  let skipping = false;          // uzun qator tashlangan — keyingi \n gacha o'tkazib yuboriladi
  let loaded = false;
  let reading = false;
  let again = false;
  let watcher = null;
  let pollTimer = null;
  let stopped = true;
  let own = [];                  // add() orqali qo'shilgan server yozuvlari

  const parseLines = (buf) => {
    const out = [];
    let long = 0;
    for (const line of buf.toString("utf8").split("\n")) {
      if (!line.trim()) continue;
      if (Buffer.byteLength(line) > maxLine) { long++; continue; }
      // faqat obyekt yozuvlar (raqam, satr, null, massiv — tashlanadi)
      try {
        const x = JSON.parse(line);
        if (x && typeof x === "object" && !Array.isArray(x)) out.push(normalize(x));
      } catch {}
    }
    if (long) warn(`notifs: ${long} ta qator ${maxLine} baytdan uzun — tashlandi`);
    return out;
  };

  async function readFrom(start, end) {
    const len = end - start;
    if (len <= 0) return Buffer.alloc(0);
    const fh = await fs.promises.open(file, "r");
    try {
      const buf = Buffer.alloc(len);
      let got = 0;
      while (got < len) {
        const { bytesRead } = await fh.read(buf, got, len - got, start + got);
        if (!bytesRead) break;
        got += bytesRead;
      }
      return buf.subarray(0, got);
    } finally {
      await fh.close();
    }
  }

  // Bitta o'qish: yangi yozuvlarni qaytaradi (yoki reset)
  async function readOnce() {
    const first = !loaded;
    loaded = true; // fayl hali yo'q bo'lsa, keyin paydo bo'lgan yozuvlar yangi hisoblanadi
    let st;
    try { st = await fs.promises.stat(file); } catch { return null; }
    let reset = false;
    if (!first) {
      if (st.size < offset || (ino != null && st.ino !== ino)) reset = true;
      // o'sha inode'da truncate + qayta yozish (hajmi eski offsetdan katta/teng): fayl boshi o'zgargan
      else if (head.length && (st.size !== offset || st.mtimeMs !== mtime) && !(await readFrom(0, head.length)).equals(head)) reset = true;
    }
    if (reset) {
      offset = 0;
      partial = Buffer.alloc(0);
      head = Buffer.alloc(0);
      skipping = false;
    }
    ino = st.ino;
    mtime = st.mtimeMs;
    if (st.size === offset && !reset) return null;
    let start = offset;
    if (st.size - start > (start === 0 ? TAIL_BYTES : MAX_READ)) {
      // birinchi o'qishda (yoki birdan juda ko'p qo'shilganda) faqat oxiri; birinchi qator yarim bo'lishi mumkin
      start = st.size - TAIL_BYTES;
      partial = Buffer.alloc(0);
      skipping = true;
    }
    let chunk = Buffer.concat([partial, await readFrom(start, st.size)]);
    offset = start + chunk.length - partial.length;
    if (skipping) {
      const nl = chunk.indexOf(10);
      chunk = nl < 0 ? Buffer.alloc(0) : chunk.subarray(nl + 1);
      skipping = nl < 0;
    }
    const lastNl = chunk.lastIndexOf(10);
    partial = Buffer.from(lastNl < 0 ? chunk : chunk.subarray(lastNl + 1));
    if (partial.length > maxPartial) {
      warn(`notifs: ${partial.length} baytlik qator yangi qatorsiz — tashlandi`);
      partial = Buffer.alloc(0);
      skipping = true;
    }
    if (head.length < HEAD_BYTES && st.size > head.length) head = await readFrom(0, Math.min(HEAD_BYTES, st.size));
    const added = lastNl < 0 ? [] : parseLines(chunk.subarray(0, lastNl));
    if (first || reset) {
      // server yozuvlari (add) fayl almashganda yo'qolmaydi — ts bo'yicha joyiga qo'shiladi
      items = (own.length ? added.concat(own).sort((a, b) => (Number(a.ts) || 0) - (Number(b.ts) || 0)) : added).slice(-max);
      return first ? null : { added: items, reset: true };
    }
    if (!added.length) return null;
    items = items.concat(added).slice(-max);
    return { added: added.slice(-max), reset: false };
  }

  // onChange xatosi (sinxron yoki async) watch/setInterval callback'ida unhandled bo'lmasin
  function notify(ch) {
    try {
      const r = onChange(ch);
      if (r && typeof r.catch === "function") r.catch((err) => warn(`notifs: onChange: ${err && err.message}`));
    } catch (err) {
      warn(`notifs: onChange: ${err && err.message}`);
    }
  }

  // O'qishlar ketma-ket; o'qish davomida kelgan hodisa — yana bir o'qish
  async function check() {
    if (reading) { again = true; return; }
    reading = true;
    try {
      do {
        again = false;
        const ch = await readOnce().catch(() => null);
        if (ch && !stopped) notify(ch);
      } while (again);
    } finally {
      reading = false;
    }
  }

  function startWatch() {
    if (watcher) return;
    try {
      watcher = fs.watch(path.dirname(file), (ev, name) => {
        if (!name || name === path.basename(file)) check().catch(() => {});
      });
      watcher.on("error", () => {
        try { watcher.close(); } catch {}
        watcher = null;
      });
    } catch {
      watcher = null; // papka yo'q — poll ishlaydi, keyinroq qayta urinamiz
    }
  }

  async function start() {
    stopped = false;
    await check();
    startWatch();
    pollTimer = setInterval(() => {
      startWatch();
      check().catch(() => {});
    }, pollMs);
    if (pollTimer.unref) pollTimer.unref();
  }

  function stop() {
    stopped = true;
    clearInterval(pollTimer);
    pollTimer = null;
    if (watcher) {
      try { watcher.close(); } catch {}
      watcher = null;
    }
  }

  // Server o'zi yaratgan hodisalar (masalan servis to'xtadi): faylga yozilmaydi, faqat xotiradagi ro'yxatga.
  // id yo'q bo'lsa beriladi; o'sha normalizatsiya, max bo'yicha kesish va onChange
  let seq = 0;
  function add(list) {
    const added = (Array.isArray(list) ? list : [list])
      .filter((x) => x && typeof x === "object" && !Array.isArray(x))
      .map((x) => normalize(x.id == null ? { ...x, id: `srv-${Date.now()}-${++seq}` } : x));
    if (!added.length) return [];
    own = own.concat(added).slice(-max);
    items = items.concat(added).slice(-max);
    const ch = { added: added.slice(-max), reset: false };
    if (!stopped) notify(ch);
    return ch.added;
  }

  return { start, stop, check, add, items: () => items };
}

module.exports = { createNotifs, normalize };
