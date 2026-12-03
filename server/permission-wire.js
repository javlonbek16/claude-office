// Ruxsat dialoglari (permission.js) ni poller va ws'ga ulash: aniqlash (poller enrich) va javob (answer_permission).
// tmux bog'liqliklari tashqaridan beriladi — testlarda soxtasi bilan.
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const exec = require("./exec");
const permission = require("./permission");
const { isOfficePane } = require("./security");
const log = require("./log").createLogger("permission-wire");
const permLog = require("./log").createLogger("permission");

const PANE_RE = /^%\d+$/;
const LINES = 80; // permission.js WINDOW bilan bir xil: odatiy Edit diff'i sig'sin
const LITERAL_KEY = /^[1-9yn]$/; // permission.answer faqat shu kalitlarni literal yuboradi

// Poller enrich: `waiting` agentlar pane'i capture qilinadi (parallel), dialog topilsa agents[i].permission.
// permission.since — shu id birinchi aniqlangan vaqt (ms); ofis bo'yicha `${pane}:${id}` kaliti bilan saqlanadi,
// tikda ko'rinmagan kalitlar o'chiriladi (yangi dialog — yangi since). Tiklar orasida barqaror: state dedupe buzilmaydi
function createPermissionEnricher({
  capture = (pane) => exec.capture(pane, LINES),
  detect = permission.detectWithId,
  now = Date.now,
} = {}) {
  const sinceBy = new Map(); // sess -> Map<`${pane}:${id}`, ms>
  return async function enrich(state, sess) {
    const agents = state && Array.isArray(state.agents) ? state.agents : [];
    const office = typeof sess === "string" ? sess : "";
    const prev = sinceBy.get(office) || new Map();
    const cur = new Map();
    await Promise.all(agents.map(async (a) => {
      if (!a || typeof a !== "object") return;
      delete a.permission;
      if (a.state !== "waiting" || typeof a.pane !== "string" || !PANE_RE.test(a.pane)) return;
      let perm = null;
      try { perm = detect(a.pane, await capture(a.pane)); } catch { perm = null; }
      if (!perm) return;
      const k = `${a.pane}:${perm.id}`;
      const since = cur.get(k) || prev.get(k) || now();
      cur.set(k, since);
      a.permission = { ...perm, since };
    }));
    if (cur.size) sinceBy.set(office, cur);
    else sinceBy.delete(office);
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

// Audit: har javob urinishi JSONL qatori — qachon, qaysi ofis/pane, qaysi variant, natija.
// Pane matni, prompt va label yozilmaydi. Fayl 1 MB dan oshsa .1 ga aylantiriladi.
const AUDIT_FILE = process.env.OFFICE_PERMISSION_AUDIT
  || path.join(os.homedir(), ".cache", "cpanel", "permission-audit.jsonl");
const AUDIT_MAX = 1 << 20;
function createAuditWriter(file = AUDIT_FILE, { warn = log.warn } = {}) {
  let failed = false;
  return (rec) => {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      try { if (fs.statSync(file).size > AUDIT_MAX) fs.renameSync(file, file + ".1"); } catch {}
      fs.appendFileSync(file, JSON.stringify(rec) + "\n", { mode: 0o600 });
      failed = false;
    } catch (err) {
      if (!failed) warn(`permission audit: ${err && err.code || err}`);
      failed = true;
    }
  };
}

const str = (x, n) => (typeof x === "string" && x.length <= n ? x : null);

// ws `answer_permission` uchun: ({pane, id, choice, confirm?}, {guest, state, kick, office, who}) -> {ok, err?}
// isOfficePane har doim beriladi (permission.answer usiz rad etadi); har urinish `log` va `audit` ga yoziladi
function createAnswerHandler({ exec: x = exec, answer = permission.answer, log = permLog.warn, audit = null, now = () => new Date() } = {}) {
  const deps = answerDeps(x);
  const record = (msg, { state, office, who, r }) => {
    if (!audit) return;
    // type/kind poller keshidan (javobdan oldingi holat)
    const pane = str(msg && msg.pane, 16);
    const agent = state && Array.isArray(state.agents) ? state.agents.find((a) => a && a.pane === pane) : null;
    const perm = agent && agent.permission;
    const choice = str(msg && msg.choice, 8);
    const opt = perm && Array.isArray(perm.options) ? perm.options.find((o) => o.key === choice) : null;
    audit({
      ts: now().toISOString(), who, office: str(office, 128), pane: pane && PANE_RE.test(pane) ? pane : null,
      role: agent ? str(agent.role, 64) : null, id: str(msg && msg.id, 64), type: perm ? perm.type : null,
      choice, kind: opt ? opt.kind : null, confirm: msg && msg.confirm === "always" ? "always" : null,
      ok: !!(r && r.ok), err: r && !r.ok ? r.err : null,
    });
  };
  const handler = async (msg, { guest, state, kick, office = null, who = "local" } = {}) => {
    let r;
    try {
      r = await answer(msg, { ...deps, guest, state, kick, isOfficePane, log });
    } catch {
      r = { ok: false, err: "tmux" };
    }
    record(msg, { state, office, who, r });
    return r;
  };
  // ws darajasida (handler'gacha) rad etilgan urinishlar — holat keshisiz, faqat so'rov maydonlari
  handler.reject = (msg, { err, office = null, guest = false } = {}) =>
    record(msg, { state: null, office, who: guest ? "guest" : "local", r: { ok: false, err } });
  return handler;
}

module.exports = { createPermissionEnricher, createAnswerHandler, answerDeps, createAuditWriter, AUDIT_FILE };
