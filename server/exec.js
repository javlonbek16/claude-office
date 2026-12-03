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
// buyruq topilmasa (ENOENT) callback'da, noto'g'ri argument (masalan \0 li satr) execFile'da sinxron xato — ikkalasi ok:false
async function runFull(cmd, args, opts = {}) {
  const { unlimited, ...execOpts } = opts;
  if (!unlimited) await acquire();
  try {
    return await new Promise((resolve) => {
      try {
        execFile(cmd, args, { maxBuffer: 8 << 20, timeout: 8000, ...execOpts }, (err, stdout, stderr) => {
          resolve({ ok: !err, stdout: err ? "" : String(stdout), stderr: String(stderr || ""), timedOut: !!(err && err.killed), code: err && typeof err.code === "string" ? err.code : null });
        });
      } catch {
        resolve({ ok: false, stdout: "", stderr: "", timedOut: false, code: null });
      }
    });
  } finally {
    if (!unlimited) release();
  }
}

// Xato bo'lsa "" (avvalgidek)
const run = (cmd, args, opts) => runFull(cmd, args, opts).then((r) => r.stdout);
const tmux = (...args) => run("tmux", args);
// Interaktiv amallar (klaviatura, g'ildirak, kiritishdan keyingi capture) — poll navbatini kutmaydi
const tmuxNow = (...args) => run("tmux", args, { unlimited: true });
// Pane tarixidan oxirgi `lines` qator (ranglar bilan)
const capture = (pane, lines) => tmux("capture-pane", "-p", "-e", "-t", pane, "-S", `-${Math.max(0, Number(lines) || 0)}`);
const sendKeysLiteral = (pane, key) => tmux("send-keys", "-t", pane, "-l", "--", key);
// Nomli tugmalar (literal emas) — faqat ruxsat etilgan ro'yxatdan; boshqasi bo'lsa tmux chaqirilmaydi
const SEND_KEYS = new Set(["Enter", "Escape", "Up", "Down", "Left", "Right", "Tab", "y", "n", "1", "2", "3", "4", "5", "6", "7", "8", "9"]);
async function sendKeys(pane, keys, { tmuxFn = tmux } = {}) {
  if (!Array.isArray(keys) || !keys.length || !keys.every((k) => SEND_KEYS.has(k))) return false;
  await tmuxFn("send-keys", "-t", pane, ...keys);
  return true;
}

const stats = () => ({ active, queued: queue.length });

module.exports = { run, runFull, tmux, tmuxNow, capture, sendKeysLiteral, sendKeys, SEND_KEYS, stats, LIMIT };
