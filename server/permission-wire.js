// Ruxsat dialoglarini poller va ws'ga ulash: aniqlash (poller enrich) va javob (answer_permission).
// R2c: dialog parseri, eskirish tekshiruvi, pane egaligi va tugmalar — AgentRuntime adapterida (detectPermission,
// answerPermission); bu yerda faqat wire kadri (permission.since), mehmon rad etish, log va audit.
"use strict";

const fs = require("fs");
const path = require("path");
const config = require("./config");
const { appendNoFollow } = require("./safe-fs");
const { ERR_RUNTIME } = require("./runtime/port");
const log = require("./log").createLogger("permission-wire");
const permLog = require("./log").createLogger("permission");

const PANE_RE = /^%\d+$/;
const ID_RE = /^[0-9a-f]{12}$/;
const SAFE_WORD_RE = /^[a-z_]{1,16}$/;
const own = (o, k) => !!o && typeof o === "object" && Object.prototype.hasOwnProperty.call(o, k);

// Poller enrich: `waiting` agentlar pane'lari bitta detectPermission bilan so'raladi (adapter ularni parallel o'qiydi),
// dialog topilsa agents[i].permission. permission.since — shu id birinchi aniqlangan vaqt (ms); ofis bo'yicha
// `${pane}:${id}` kaliti bilan saqlanadi, tikda ko'rinmagan kalitlar o'chiriladi (yangi dialog — yangi since).
// Tiklar orasida barqaror: state dedupe buzilmaydi. waiting agent bo'lmasa ham so'raladi — adapter keshi yangilanadi.
// detect(office, panes) -> {<pane>: permission} (testlarda soxtasi); runtime.capabilities.permissions false — so'ralmaydi
function createPermissionEnricher({
  runtime,
  detect = async (office, panes) => (await runtime.call("detectPermission", { office, panes })).permissions,
  now = Date.now,
} = {}) {
  const sinceBy = new Map(); // sess -> Map<`${pane}:${id}`, ms>
  return async function enrich(state, sess) {
    const agents = state && Array.isArray(state.agents) ? state.agents : [];
    const office = typeof sess === "string" ? sess : "";
    const prev = sinceBy.get(office) || new Map();
    const cur = new Map();
    const waiting = [];
    for (const a of agents) {
      if (!a || typeof a !== "object") continue;
      delete a.permission;
      if (a.state === "waiting" && typeof a.pane === "string" && PANE_RE.test(a.pane)) waiting.push(a);
    }
    if (!runtime || runtime.capabilities.permissions) {
      let found = null;
      try { found = await detect(office, [...new Set(waiting.map((a) => a.pane))]); } catch { found = null; }
      for (const a of waiting) {
        const perm = own(found, a.pane) ? found[a.pane] : null;
        if (!perm || typeof perm !== "object") continue;
        const k = `${a.pane}:${perm.id}`;
        const since = cur.get(k) || prev.get(k) || now();
        cur.set(k, since);
        a.permission = { ...perm, since };
      }
    }
    if (cur.size) sinceBy.set(office, cur);
    else sinceBy.delete(office);
  };
}

// Audit: har javob urinishi JSONL qatori — qachon, qaysi ofis/pane, qaysi variant, natija.
// Pane matni, prompt va label yozilmaydi. Fayl 1 MB dan oshsa .1 ga aylantiriladi.
const AUDIT_FILE = config.PERMISSION_AUDIT_FILE;
const AUDIT_MAX = 1 << 20;
function createAuditWriter(file = AUDIT_FILE, { warn = log.warn } = {}) {
  let failed = false;
  return (rec) => {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      let st = null;
      try { st = fs.lstatSync(file); } catch {}
      // symlink — aylantirilmaydi ham, yozilmaydi ham (S-10)
      if (st && st.isSymbolicLink()) throw Object.assign(new Error("symlink"), { code: "ELOOP" });
      try { if (st && st.size > AUDIT_MAX) fs.renameSync(file, file + ".1"); } catch {}
      appendNoFollow(file, JSON.stringify(rec) + "\n");
      failed = false;
    } catch (err) {
      if (!failed) warn(`permission audit: ${err && err.code || err}`);
      failed = true;
    }
  };
}

const str = (x, n) => (typeof x === "string" && x.length <= n ? x : null);

const word = (x) => (typeof x === "string" && SAFE_WORD_RE.test(x) ? x : "-");

// Adapterga faqat ofis, pane, id va javob boradi; eskirish, variant va pane egaligini adapter o'zi tekshiradi
const runtimeAnswer = (runtime) => (msg, office) => runtime.call("answerPermission", {
  office, pane: msg.pane, id: msg.id, choice: msg.choice, ...(msg.confirm !== undefined ? { confirm: msg.confirm } : {}),
});

// ws `answer_permission` uchun: ({pane, id, choice, confirm?}, {guest, state, kick, office, who}) -> {ok, err?}
// Mehmon (guest belgilanmagan ham) — adapterga bormay rad. Har urinish `log` (natija, pane, type, kind, id — pane matni,
// prompt va label hech qachon) va `audit` ga yoziladi. answer(msg, office) -> {ok, err?, type?, kind?} (testlarda soxtasi)
function createAnswerHandler({ runtime, answer = runtimeAnswer(runtime), log = permLog.warn, audit = null, now = () => new Date() } = {}) {
  const logLine = (msg, r, meta) => {
    const pane = msg && typeof msg.pane === "string" && PANE_RE.test(msg.pane) ? msg.pane : "-";
    const id = msg && typeof msg.id === "string" && ID_RE.test(msg.id) ? msg.id : "-";
    try {
      log(`answer_permission ${r.ok ? "ok" : r.err} pane=${pane} type=${word(meta && meta.type)} kind=${word(meta && meta.kind)} id=${id}`);
    } catch {}
  };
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
    const m = msg && typeof msg === "object" ? msg : {};
    let r;
    if (guest !== false) {
      r = { ok: false, err: "guest" };
      logLine(m, r, null);
    } else {
      try {
        const res = await answer(m, office);
        const ok = !!(res && res.ok === true);
        r = ok ? { ok: true } : { ok: false, err: res && typeof res.err === "string" && res.err ? res.err : ERR_RUNTIME };
        if (ok && typeof kick === "function") {
          try { kick(); } catch {}
        }
        logLine(m, r, res);
      } catch {
        r = { ok: false, err: ERR_RUNTIME };
      }
    }
    record(msg, { state, office, who, r });
    return r;
  };
  // ws darajasida (handler'gacha) rad etilgan urinishlar — holat keshisiz, faqat so'rov maydonlari
  handler.reject = (msg, { err, office = null, guest = false } = {}) =>
    record(msg, { state: null, office, who: guest ? "guest" : "local", r: { ok: false, err } });
  return handler;
}

module.exports = { createPermissionEnricher, createAnswerHandler, createAuditWriter, AUDIT_FILE };
