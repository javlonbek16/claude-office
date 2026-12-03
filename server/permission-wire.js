// Ruxsat dialoglari (permission.js) ni poller va ws'ga ulash: aniqlash (poller enrich) va javob (answer_permission).
// tmux bog'liqliklari tashqaridan beriladi — testlarda soxtasi bilan.
"use strict";

const exec = require("./exec");
const permission = require("./permission");
const { isOfficePane } = require("./security");

const PANE_RE = /^%\d+$/;
const LINES = 80; // permission.js WINDOW bilan bir xil: odatiy Edit diff'i sig'sin
const LITERAL_KEY = /^[1-9yn]$/; // permission.answer faqat shu kalitlarni literal yuboradi

// Poller enrich: `waiting` agentlar pane'i capture qilinadi (parallel), dialog topilsa agents[i].permission
function createPermissionEnricher({
  capture = (pane) => exec.capture(pane, LINES),
  detect = permission.detectWithId,
} = {}) {
  return async function enrich(state) {
    const agents = state && Array.isArray(state.agents) ? state.agents : [];
    await Promise.all(agents.map(async (a) => {
      if (!a || typeof a !== "object") return;
      delete a.permission;
      if (a.state !== "waiting" || typeof a.pane !== "string" || !PANE_RE.test(a.pane)) return;
      let perm = null;
      try { perm = detect(a.pane, await capture(a.pane)); } catch { perm = null; }
      if (perm) a.permission = perm;
    }));
  };
}

// permission.answer uchun tmux adapteri; interaktiv yo'l poll navbatini kutmaydi (tmuxNow bo'lsa)
function answerDeps(x = exec) {
  // runFull bo'lsa: navbatsiz va xatoni ajratadigan tmux (send-keys xatosi "" bilan yashirinmasin -> err "tmux")
  const now = typeof x.runFull === "function"
    ? async (...args) => {
      const r = await x.runFull("tmux", args, { unlimited: true });
      if (!r.ok) throw new Error("tmux");
      return r.stdout;
    }
    : typeof x.tmuxNow === "function" ? x.tmuxNow : null;
  return {
    capture: async (pane) => {
      const t = now
        ? await now("capture-pane", "-p", "-e", "-t", pane, "-S", `-${LINES}`)
        : await x.capture(pane, LINES);
      if (!t) throw new Error("capture");
      return t;
    },
    // send-keys bo'sh stdout qaytaradi — faqat tashlangan xato muvaffaqiyatsizlik
    sendKeys: async (pane, keys, { literal } = {}) => {
      if (!literal) return now ? x.sendKeys(pane, keys, { tmuxFn: now }) : x.sendKeys(pane, keys);
      if (!Array.isArray(keys) || !keys.length || !keys.every((k) => LITERAL_KEY.test(k))) return false;
      for (const k of keys) {
        if (now) await now("send-keys", "-t", pane, "-l", "--", k);
        else await x.sendKeysLiteral(pane, k);
      }
      return true;
    },
  };
}

// ws `answer_permission` uchun: ({pane, id, choice, confirm?}, {guest, state, kick}) -> {ok, err?}
// isOfficePane har doim beriladi (permission.answer usiz rad etadi); har urinish `log` ga yoziladi
function createAnswerHandler({ exec: x = exec, answer = permission.answer, log = console.warn } = {}) {
  const deps = answerDeps(x);
  return (msg, { guest, state, kick } = {}) => answer(msg, { ...deps, guest, state, kick, isOfficePane, log });
}

module.exports = { createPermissionEnricher, createAnswerHandler, answerDeps };
