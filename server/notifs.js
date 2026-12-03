// Bildirishnomalar tarixi (cpanel-hook yozadi, JSONL). Fayl to'liq o'qilmaydi: offset saqlanadi, faqat
// qo'shilgan baytlar o'qiladi, yarim qator keyingi o'qishga qoladi. Fayl qisqarsa yoki almashsa (rotate) —
// qayta to'liq o'qiladi. Kuzatish: papkaga fs.watch + 2 s'lik fs.stat poll (watch ba'zan uziladi).
"use strict";

const fs = require("fs");
const path = require("path");
const { NOTIF_FILE } = require("./config");

const MAX = 200;
const TAIL_BYTES = 512 * 1024; // birinchi o'qishda faqat oxiri (200 yozuvga yetarli)

// onChange({ added, reset }) — added: yangi yozuvlar; reset: ro'yxat butunlay almashdi (rotate)
function createNotifs({ file = NOTIF_FILE, max = MAX, pollMs = 2000, onChange = () => {} } = {}) {
  let items = [];
  let offset = 0;
  let ino = null;
  let partial = Buffer.alloc(0);
  let loaded = false;
  let reading = false;
  let again = false;
  let watcher = null;
  let pollTimer = null;
  let stopped = true;

  const parseLines = (buf) => {
    const out = [];
    for (const line of buf.toString("utf8").split("\n")) {
      if (!line.trim()) continue;
      try { out.push(JSON.parse(line)); } catch {}
    }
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
    if (!first && (st.size < offset || (ino != null && st.ino !== ino))) {
      reset = true;
      offset = 0;
      partial = Buffer.alloc(0);
    }
    ino = st.ino;
    if (st.size === offset && !reset) return null;
    let start = offset;
    let skipFirst = false;
    if (start === 0 && st.size > TAIL_BYTES) {
      start = st.size - TAIL_BYTES;
      skipFirst = true; // birinchi qator yarim bo'lishi mumkin
    }
    let chunk = Buffer.concat([partial, await readFrom(start, st.size)]);
    offset = start + chunk.length - partial.length;
    if (skipFirst) {
      const nl = chunk.indexOf(10);
      chunk = nl < 0 ? Buffer.alloc(0) : chunk.subarray(nl + 1);
    }
    const lastNl = chunk.lastIndexOf(10);
    partial = Buffer.from(lastNl < 0 ? chunk : chunk.subarray(lastNl + 1));
    const added = lastNl < 0 ? [] : parseLines(chunk.subarray(0, lastNl));
    if (first || reset) {
      items = added.slice(-max);
      return first ? null : { added: items, reset: true };
    }
    if (!added.length) return null;
    items = items.concat(added).slice(-max);
    return { added: added.slice(-max), reset: false };
  }

  // O'qishlar ketma-ket; o'qish davomida kelgan hodisa — yana bir o'qish
  async function check() {
    if (reading) { again = true; return; }
    reading = true;
    try {
      do {
        again = false;
        const ch = await readOnce().catch(() => null);
        if (ch && !stopped) onChange(ch);
      } while (again);
    } finally {
      reading = false;
    }
  }

  function startWatch() {
    if (watcher) return;
    try {
      watcher = fs.watch(path.dirname(file), (ev, name) => {
        if (!name || name === path.basename(file)) check();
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
      check();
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

  return { start, stop, check, items: () => items };
}

module.exports = { createNotifs };
