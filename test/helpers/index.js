"use strict";
// Umumiy test yordamchilari (R0). Faqat yangi testlar va R1–R4 tegadigan testlar shularga o'tadi — ommaviy ko'chirish yo'q.
// ESM testlar (test/client) uchun: test/helpers/index.mjs.
const fs = require("fs");
const os = require("os");
const path = require("path");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// fn() rost (truthy) qiymat qaytarguncha kutadi (fn async bo'lishi mumkin) — o'sha qiymatni qaytaradi.
// Vaqt tugasa — xato (msg bilan).
async function until(fn, { timeout = 2000, interval = 20, msg = "until: shart bajarilmadi" } = {}) {
  const end = Date.now() + timeout;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() >= end) throw new Error(`${msg} (${timeout} ms)`);
    await sleep(interval);
  }
}

// Vaqtinchalik papka. t (node:test konteksti) berilsa — t.after'da, aks holda jarayon tugaganda o'chiriladi.
function tmpDir(t, prefix = "co-test-") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const rm = () => fs.rmSync(dir, { recursive: true, force: true });
  if (t && typeof t.after === "function") t.after(rm);
  else process.once("exit", rm);
  return dir;
}

// Serverni 127.0.0.1 ning bo'sh portida tinglatadi (port 0) — portni qaytaradi
function listen0(server, host = "127.0.0.1") {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, host, () => {
      server.off("error", reject);
      resolve(server.address().port);
    });
  });
}

// tmux-cpanel runtime adapteri (R2b) soxta exec/spawn bilan: deps — runFull, run, tmux, tmuxNow, spawn, sleep, env,
// serve, answerExec, warn; cfg.commands — config.runtime.commands ustidan, qolgan cfg — adapter config'i
function tmuxRuntime(deps = {}, { commands = {}, ...cfg } = {}) {
  const { createTmuxCpanelRuntime } = require("../../server/runtime/tmux-cpanel");
  const config = require("../../server/config");
  const { OFFICE_PREFIX } = require("../../server/office-name");
  return createTmuxCpanelRuntime({ commands: { ...config.runtime.commands, ...commands }, officePrefix: OFFICE_PREFIX, stateServe: false, ...cfg }, deps);
}

module.exports = { sleep, until, tmpDir, listen0, tmuxRuntime };
