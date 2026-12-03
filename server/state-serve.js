// `cpanel-state --all --json --serve` adapteri: bitta uzoq yashovchi bola jarayon, har so'rovda stdin'ga "\n",
// stdout'dan aynan bitta JSON qator. request() null qaytarsa — chaqiruvchi shu tikda bir martalik `--all --json`
// yo'liga o'tadi. Xatolar:
//   - javob 5 s ichida kelmasa yoki qator 8 MB dan oshsa — bola o'ldiriladi, keyingi ishga tushirish backoff bilan
//     (1, 2, 4 .. 30 s; muvaffaqiyatli javobdan keyin yana 1 s);
//   - (qayta) ishga tushgandan keyingi birinchi so'rov: javob 1,5 s ichida kelmasa bola o'ldirilmaydi — shu tik null
//     (UI 5 s bo'sh turmaydi), kechikkan javob kelganda tashlab yuboriladi (keyingi so'rovga javob deb o'qilmaydi;
//     u kelguncha so'rovlar null, stdin'ga yozilmaydi). 5 s ichida ham kelmasa — oddiy timeout (kill + backoff);
//   - bola ≤1 javobdan keyin chiqsa (eski cpanel-state --serve'ni bilmaydi: bitta JSON chiqarib chiqib ketadi),
//     ishga tushmasa yoki xato kodi bilan chiqsa — "qo'llab-quvvatlanmaydi", 10 daqiqadan keyin qayta sinaladi.
//     --serve ishlashi isbotlangan bo'lsa (biror bola ≥2 javob bergan) erta chiqish — oddiy xato (backoff);
//     faqat bitta javob va kod 0 — eski binar belgisi, doim "qo'llab-quvvatlanmaydi".
// Bola birinchi so'rovda ishga tushadi; 30 s so'rov bo'lmasa (poller to'xtagan) stdin yopiladi — bola EOF bilan
// chiqadi. Bola va uning pipe'lari unref: Node event loop'ini (va testlarni) ushlab turmaydi.
"use strict";

const childProcess = require("child_process");
const log = require("./log").createLogger("state-serve");

const MAX_LINE = 8 << 20;

function createStateServe({
  cmd,
  spawn = childProcess.spawn,
  now = Date.now,
  setTimer = (fn, ms) => {
    const t = setTimeout(fn, ms);
    if (t && typeof t.unref === "function") t.unref();
    return t;
  },
  clearTimer = clearTimeout,
  timeout = 5000,              // javob kutish
  firstTimeout = 1500,         // (qayta) ishga tushgandan keyingi birinchi javob kutish (kechikkani tashlanadi)
  idleMs = 30000,              // shuncha vaqt so'rov bo'lmasa stdin yopiladi
  exitGraceMs = 5000,          // stdin yopilgach shuncha vaqtda chiqmasa — kill
  backoffMin = 1000,
  backoffMax = 30000,
  reprobeMs = 10 * 60 * 1000,  // qo'llab-quvvatlanmasa qayta sinash oralig'i
  warn = log.warn,
}) {
  let child = null;            // joriy bola: { proc, buf, responses, asked, late, waiter, gone, closing, stderr, killTimer }
  const procs = new Set();     // hali chiqmagan barcha bolalar (yopilayotganlari ham)
  let idleTimer = null;
  let retryAt = 0;             // backoff: shu vaqtgacha yangi bola ishga tushirilmaydi
  let backoff = backoffMin;
  let unsupportedUntil = 0;
  let failing = false;         // ketma-ket xatolar seriyasi (warn faqat birinchisida)
  let served = false;          // --serve ishlashi isbotlangan: biror bola ≥2 javob bergan
  let spawns = 0;
  let restarts = 0;            // xato (timeout, chiqish, katta qator) tufayli backoff bilan qayta ishga tushirishlar

  const errText = (err) => (err && err.message) || String(err);

  function fail(why) {
    restarts++;
    retryAt = now() + backoff;
    backoff = Math.min(backoff * 2, backoffMax);
    if (!failing) warn(`state-serve: ${why} — bir martalik --all --json, qayta ishga tushirish backoff bilan`);
    failing = true;
  }

  function unsupported(why) {
    unsupportedUntil = now() + reprobeMs;
    warn(`state-serve: ${cmd} --serve ishlamadi (${why}) — bir martalik --all --json, 10 daqiqadan keyin qayta sinaladi`);
  }

  function answer(c, line) {
    const w = c.waiter;
    if (!w) return;
    c.waiter = null;
    clearTimer(w.timer);
    w.resolve(line);
  }

  // Kechikkan birinchi javob kutilmaydi (keldi yoki bola yopildi)
  function clearLate(c) {
    if (!c.late) return;
    clearTimer(c.late);
    c.late = null;
  }

  // Bolani to'xtatish: stdin yopiladi; kill — darhol yoki exitGraceMs dan keyin
  function close(c, { kill = false } = {}) {
    c.closing = true;
    if (child === c) child = null;
    clearLate(c);
    answer(c, null);
    try { c.proc.stdin.end(); } catch {}
    if (c.gone) return;
    if (kill) {
      try { c.proc.kill("SIGTERM"); } catch {}
    } else if (!c.killTimer) {
      c.killTimer = setTimer(() => {
        c.killTimer = null;
        if (!c.gone) try { c.proc.kill("SIGTERM"); } catch {}
      }, exitGraceMs);
    }
  }

  function onData(c, d) {
    if (c.gone) return;
    let s = String(d), i;
    while ((i = s.indexOf("\n")) !== -1) {
      const line = c.buf + s.slice(0, i);
      c.buf = "";
      s = s.slice(i + 1);
      if (line.length > MAX_LINE) return tooLong(c);
      c.responses++;
      if (c.responses >= 2) served = true;
      if (c.late) {
        clearLate(c); // kechikkan birinchi javob: shu tik bir martalik yo'l bilan o'tgan — tashlanadi
        continue;
      }
      if (child === c && c.waiter) {
        backoff = backoffMin;
        failing = false;
      }
      answer(c, line);
    }
    c.buf += s;
    if (c.buf.length > MAX_LINE) tooLong(c);
  }

  function tooLong(c) {
    c.buf = "";
    if (child === c) fail("javob qatori 8 MB dan katta");
    close(c, { kill: true });
  }

  // Bola chiqdi (close/exit) yoki ishga tushmadi (error) — bir marta ishlanadi
  function onGone(c, code, err) {
    if (c.gone) return;
    c.gone = true;
    procs.delete(c);
    clearLate(c);
    if (c.killTimer) {
      clearTimer(c.killTimer);
      c.killTimer = null;
    }
    answer(c, null);
    const mine = child === c;
    if (mine) child = null;
    if (c.closing || !mine) return; // o'zimiz yopdik (idle, timeout, shutdown)
    if (err || (c.responses <= 1 && (!served || (c.responses === 1 && code === 0)))) {
      const why = err ? errText(err) : c.stderr.trim().split("\n")[0] || `${c.responses} javobdan keyin chiqdi, kod ${code}`;
      unsupported(why.slice(0, 200));
    } else {
      fail(`bola chiqdi (kod ${code})`);
    }
  }

  function start() {
    let proc;
    spawns++;
    try {
      proc = spawn(cmd, ["--all", "--json", "--serve"], { stdio: ["pipe", "pipe", "pipe"] });
    } catch (err) {
      unsupported(errText(err));
      return null;
    }
    const c = { proc, buf: "", responses: 0, asked: false, late: null, waiter: null, gone: false, closing: false, stderr: "", killTimer: null };
    procs.add(c);
    for (const h of [proc, proc.stdin, proc.stdout, proc.stderr]) if (h && typeof h.unref === "function") h.unref();
    if (proc.stdout && typeof proc.stdout.setEncoding === "function") proc.stdout.setEncoding("utf8");
    proc.stdout.on("data", (d) => onData(c, d));
    if (proc.stderr) proc.stderr.on("data", (d) => { if (c.stderr.length < 4096) c.stderr += String(d); });
    if (proc.stdin && typeof proc.stdin.on === "function") proc.stdin.on("error", () => {}); // EPIPE — close hal qiladi
    proc.on("error", (err) => onGone(c, null, err));
    proc.on("close", (code) => onGone(c, code, null));
    return c;
  }

  function armIdle() {
    if (idleTimer) clearTimer(idleTimer);
    idleTimer = setTimer(() => {
      idleTimer = null;
      if (child && !child.waiter) close(child);
    }, idleMs);
  }

  // Bitta JSON qator (satr) yoki null (shu tikda bir martalik yo'l)
  function request() {
    const t = now();
    if (t < unsupportedUntil || t < retryAt) return Promise.resolve(null);
    if (child && child.waiter) return Promise.resolve(null); // parallel so'rov (poller'da bo'lmaydi)
    if (child && child.late) return Promise.resolve(null); // birinchi javob hali kelmadi — juftlik buzilmasin
    if (!child) child = start();
    const c = child;
    if (!c) return Promise.resolve(null);
    armIdle();
    const first = !c.asked && firstTimeout < timeout;
    c.asked = true;
    return new Promise((resolve) => {
      const kill = () => {
        if (child === c) fail(first
          ? `birinchi javob ${timeout} ms ichida ham kelmadi (${firstTimeout} ms dan beri tiklar bir martalik yo'l bilan o'tyapti)`
          : `javob ${timeout} ms ichida kelmadi`);
        close(c, { kill: true });
      };
      const w = { resolve };
      w.timer = setTimer(() => {
        if (c.waiter !== w) return;
        if (!first) return kill();
        // birinchi javob kechikdi: bola tirik qoladi, shu tik null; javob kelsa tashlanadi, 5 s gacha kelmasa — kill
        c.waiter = null;
        c.late = setTimer(() => {
          c.late = null;
          kill();
        }, timeout - firstTimeout);
        resolve(null);
      }, first ? firstTimeout : timeout);
      c.waiter = w;
      try { c.proc.stdin.write("\n"); } catch {} // bola o'lgan bo'lsa close hodisasi javob beradi
    });
  }

  // Server to'xtashi: stdin yopiladi, tirik bolalar o'ldiriladi
  function shutdown() {
    if (idleTimer) {
      clearTimer(idleTimer);
      idleTimer = null;
    }
    for (const c of [...procs]) {
      close(c, { kill: true });
      if (c.killTimer) {
        clearTimer(c.killTimer);
        c.killTimer = null;
      }
    }
    child = null;
  }

  return {
    request, shutdown,
    stats: () => ({ running: !!child, alive: procs.size, spawns, backoff, retryAt, unsupportedUntil }),
    // /health uchun: alive — joriy bola tirik (30 s so'rovsiz yopiladi, bu xato emas)
    health: () => ({ enabled: true, alive: !!child && !child.gone, unsupported: now() < unsupportedUntil, restarts }),
  };
}

module.exports = { createStateServe, MAX_LINE };
