// Tashqi buyruqlar: timeout va parallellik chegarasi (bir vaqtda ≤ 4 exec, qolganlari navbatda — FIFO).
// Uzoq kutadigan buyruqlar (cpanel-wake, cpanel-view) { unlimited: true } bilan navbatni band qilmaydi.
"use strict";

const { execFile } = require("child_process");

const LIMIT = 4;
let active = 0;
const queue = [];

function release() {
  active--;
  const next = queue.shift();
  if (next) next();
}

function acquire() {
  if (active < LIMIT) {
    active++;
    return Promise.resolve();
  }
  return new Promise((resolve) => queue.push(() => { active++; resolve(); }));
}

// {ok, stdout, stderr, timedOut, code} — code: spawn xatosi (masalan "ENOENT") yoki null. poller xatoni bo'sh natijadan ajratishi uchun. Hech qachon throw qilmaydi:
// buyruq topilmasa (ENOENT) callback'da, noto'g'ri argument (masalan \0 li satr) execFile'da sinxron xato — ikkalasi ok:false.
// { keepOutput: true } — xatoda ham stdout saqlanadi va `exit` (chiqish kodi, son yoki null) qo'shiladi (cpanel-office close)
async function runFull(cmd, args, opts = {}) {
  const { unlimited, keepOutput, ...execOpts } = opts;
  if (!unlimited) await acquire();
  try {
    return await new Promise((resolve) => {
      try {
        execFile(cmd, args, { maxBuffer: 8 << 20, timeout: 8000, ...execOpts }, (err, stdout, stderr) => {
          const r = { ok: !err, stdout: err ? "" : String(stdout), stderr: String(stderr || ""), timedOut: !!(err && err.killed), code: err && typeof err.code === "string" ? err.code : null };
          if (keepOutput) Object.assign(r, { stdout: String(stdout || ""), exit: !err ? 0 : typeof err.code === "number" ? err.code : null });
          resolve(r);
        });
      } catch {
        resolve({ ok: false, stdout: "", stderr: "", timedOut: false, code: null, ...(keepOutput ? { exit: null } : {}) });
      }
    });
  } finally {
    if (!unlimited) release();
  }
}

// Xato bo'lsa "" (avvalgidek)
const run = (cmd, args, opts) => runFull(cmd, args, opts).then((r) => r.stdout);

// tmux yordamchilari; cmd — config.runtime.commands.tmux (OFFICE_CMD_TMUX), index.js beradi
function createTmux(cmd) {
  const tmux = (...args) => run(cmd, args);
  // Interaktiv amallar (klaviatura, g'ildirak, kiritishdan keyingi capture) — poll navbatini kutmaydi
  const tmuxNow = (...args) => run(cmd, args, { unlimited: true });
  // Pane tarixidan oxirgi `lines` qator (ranglar bilan)
  const capture = (pane, lines) => tmux("capture-pane", "-p", "-e", "-t", pane, "-S", `-${Math.max(0, Number(lines) || 0)}`);
  const sendKeysLiteral = (pane, key) => tmux("send-keys", "-t", pane, "-l", "--", key);
  return { tmux, tmuxNow, capture, sendKeysLiteral };
}

// Nomli tugmalar (literal emas) — faqat ruxsat etilgan ro'yxatdan; boshqasi bo'lsa tmux chaqirilmaydi
const SEND_KEYS = new Set(["Enter", "Escape", "Up", "Down", "Left", "Right", "Tab", "y", "n", "1", "2", "3", "4", "5", "6", "7", "8", "9"]);
async function sendKeys(pane, keys, { tmuxFn } = {}) {
  if (!Array.isArray(keys) || !keys.length || !keys.every((k) => SEND_KEYS.has(k))) return false;
  if (typeof tmuxFn !== "function") return false;
  await tmuxFn("send-keys", "-t", pane, ...keys);
  return true;
}

const stats = () => ({ active, queued: queue.length });

module.exports = { run, runFull, createTmux, sendKeys, SEND_KEYS, stats, LIMIT };
