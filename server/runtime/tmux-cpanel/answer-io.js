// Ruxsat dialogiga javob uchun tmux amallari (AgentRuntime answerPermission ichida): navbatsiz va xatoni ajratadigan.
// Javob mantig'i (dialogni qayta tekshirish, variant, pane egaligi) — ./permission.js da.
"use strict";

const LITERAL_KEY = /^[1-9yn]$/; // literal faqat shu kalitlar (permission.answer raqam/y/n yuboradi)

// x — exec.js ga o'xshash obyekt (runFull bo'lsa u ishlatiladi; testda tmuxNow/capture/sendKeysLiteral soxtasi),
// sendKeys — exec.sendKeys (nomli tugmalar ro'yxati). tmuxCmd — config.runtime.commands.tmux
function createAnswerIo(x, { tmuxCmd, sendKeys }) {
  // runFull bo'lsa: navbatsiz va xatoni ajratadigan tmux (send-keys xatosi "" bilan yashirinmasin -> err "tmux")
  const now = typeof x.runFull === "function"
    ? async (...args) => {
      const r = await x.runFull(tmuxCmd, args, { unlimited: true });
      if (!r.ok) throw new Error("tmux");
      return r.stdout;
    }
    : typeof x.tmuxNow === "function" ? x.tmuxNow : null;
  const named = x.sendKeys || sendKeys;
  return {
    capture: async (pane, lines) => {
      const t = now
        ? await now("capture-pane", "-p", "-e", "-t", pane, "-S", `-${lines}`)
        : await x.capture(pane, lines);
      if (!t) throw new Error("capture");
      return t;
    },
    // send-keys bo'sh stdout qaytaradi — faqat tashlangan xato muvaffaqiyatsizlik
    sendKeys: async (pane, keys, { literal } = {}) => {
      // now yo'q (test soxtasi): x.sendKeys o'zi yuboradi; exec.sendKeys esa tmuxFn'siz ishlamaydi — yuborilmadi
      if (!literal) return now ? named(pane, keys, { tmuxFn: now }) : x.sendKeys ? x.sendKeys(pane, keys, {}) : false;
      if (!Array.isArray(keys) || !keys.length || !keys.every((k) => LITERAL_KEY.test(k))) return false;
      for (const k of keys) {
        if (now) await now("send-keys", "-t", pane, "-l", "--", k);
        else await x.sendKeysLiteral(pane, k);
      }
      return true;
    },
  };
}

module.exports = { createAnswerIo, LITERAL_KEY };
