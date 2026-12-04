// AgentRuntime porti (docs/architecture-review.md §7.2, §7.6): server agent sessiyalari bilan faqat shu kontrakt
// orqali gaplashadi. Xabar shaklida — keyin xuddi shu chaqiruvlar runner ⇄ server transporti orqali yuradi:
//   call(op, args) -> Promise<natija>: args va natija — faqat JSON obyekt (funksiya, callback, Buffer yo'q);
//   on(event, fn) -> off(): hodisalar oqimi (hozirgi adapter push qilmaydi — nomlar zahirada);
//   capabilities: { mirror, input, permissions, services, branch, terminal, task, model, open, close, convos } — UI qaysi
//   panelni ko'rsatishi uchun (terminal:false — terminalsiz runtime, V6: terminal amallari "unsupported"); v3 `caps`
//   shundan hisoblanadi (server/policy.js, docs/protocol-v3.md §6.5).
// Xato: RuntimeError { code, message } (toJSON shu ikki maydon): unknown_op | bad_args | unsupported | runtime.
// Muayyan adapterni (server/runtime/<nom>/) faqat server/index.js tanlaydi; qolgan modullar faqat shu faylga tayanadi.
// Op'lar v2 klient xabarlariga yaqin. Agent va servis — barqaror shaffof id bilan (docs/protocol-v3.md §6.1): agentId
// `a_<16 hex>`, serviceId `s_<16 hex>`; tmux pane va boshqa joylashuv ma'lumoti port orqali o'tmaydi.
//   listOffices {} -> {offices: string[] | null}           (null — xato, oxirgi ro'yxat saqlanadi)
//   snapshot {offices} -> {offices: {<ofis>: {agents: [{role, agentId, state, ...}], dir,
//                                              services: [{name, serviceId, running, code}]} | null}}
//   resolve {id} -> {office, kind: "agent"|"service"}  (noma'lum id — {office: null, kind: null}; pane berilmaydi)
// id oladigan op'lar chaqiruvchi ofisini ham oladi: adapter id shu ofisga tegishliligini (resolve + ofis tarkibi) o'zi
// tekshiradi, begona/noma'lum id — RuntimeError bad_args (answerPermission — {ok:false, err:"pane"}). Agent op'lari
// (agentStatus..setModel, ruxsat) servis id'sini ham rad etadi:
//   capture {office, id, back, knownRows, urgent} -> {screen, cols, rows, cx, cy, cursor, dead, back}
//   sendInput {office, id, data} -> {}                     (klaviatura baytlari)
//   scroll {office, id, up, n, x, y, back} -> {back}
//   fit {office, id, cols, rows, prev} -> {fitted}  ·  restore {fitted} -> {}
//   agentStatus {office, id} -> {running, launchable}  ·  agentInfo {office, id} -> {role, launch}
//   wake {office, id} -> {}  ·  sendTask {office, id, text} -> {}  ·  setModel {office, id, model, sessionId} -> {ok, err?}
//   openOffice {dir, resume} -> {ok, err, office}  ·  closeOffice {office, force, timeoutMs} -> {ok, err?, busy?}
//   listConversations {dir} -> {list: [{id, when, title}]}
// Ruxsat dialoglari (capabilities.permissions; R2c — parser, eskirish va egalik tekshiruvi adapterda, tugmalar
// chegaradan o'tmaydi — server faqat id va javobni yuboradi):
//   detectPermission {office, agentIds} -> {permissions: {<agentId>: {id, type, prompt, detail, options, truncated?}}}
//     (faqat dialog aniq tanilgan agentlar; ofisga tegishli bo'lmagan id o'qilmaydi)
//   answerPermission {office, agentId, id, choice, confirm?} -> {ok, err?, type, kind}
//     (err — wire kodi: pane | stale | choice | ERR_RUNTIME; type/kind — log uchun xavfsiz so'z yoki "-")
// In-process tmux runtime qo'shimcha `legacyPaneMap` (localRef, idOfPane) beradi — u port kontraktiga kirmaydi, faqat
// v2 wire chekkasi (server/protocol/v2.js) ishlatadi; masofadagi runtime va hub uni implement qilmaydi (§6.4).
"use strict";

const OPS = Object.freeze([
  "listOffices", "snapshot", "resolve",
  "capture", "sendInput", "scroll", "fit", "restore",
  "agentStatus", "agentInfo", "wake", "sendTask", "setModel",
  "openOffice", "closeOffice", "listConversations",
  "detectPermission", "answerPermission",
]);
// Terminal (ekran va klaviatura) op'lari — capabilities.terminal false bo'lsa qo'llab-quvvatlanmaydi
const TERMINAL_OPS = Object.freeze(["capture", "sendInput", "scroll", "fit", "restore"]);
// Ruxsat op'lari — capabilities.permissions false bo'lsa qo'llab-quvvatlanmaydi
const PERMISSION_OPS = Object.freeze(["detectPermission", "answerPermission"]);
// §7.6 hodisalar oqimi (zahira: hozirgi adapter holatni poll orqali beradi)
const EVENTS = Object.freeze(["snapshot", "screen", "permission", "notif"]);
const CAPABILITIES = Object.freeze(["mirror", "input", "permissions", "services", "branch", "terminal", "task", "model", "open", "close", "convos"]);
// Wire protokol v2 xato kodi (ws.js, permission-wire.js, adapterlarning answerPermission): agent terminaliga amal bajarilmadi.
// Qiymat tarixiy, protokolning bir qismi — o'zgarmaydi (ADR-0025)
const ERR_RUNTIME = "tmux";

class RuntimeError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = "RuntimeError";
    this.code = code;
  }

  toJSON() {
    return { code: this.code, message: this.message };
  }
}

// args: oddiy obyekt, ichida faqat JSON qiymatlar (undefined maydon — yo'q deb hisoblanadi, JSON ham tashlaydi)
function isJsonValue(v, depth = 0) {
  if (v === null || v === undefined) return true;
  const t = typeof v;
  if (t === "string" || t === "number" || t === "boolean") return true;
  if (t !== "object" || depth > 16) return false;
  if (Array.isArray(v)) return v.every((x) => isJsonValue(x, depth + 1));
  const proto = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) return false;
  return Object.values(v).every((x) => isJsonValue(x, depth + 1));
}
const isArgs = (a) => a !== null && typeof a === "object" && !Array.isArray(a) && isJsonValue(a);

// Adapter yordamchisi: ops — { <op>: async (args) => JSON }; berilmagan op — "unsupported".
// Natija: { runtime: {call, on, capabilities}, emit } — emit faqat adapterda qoladi
function createRuntime({ capabilities = {}, ops = {} }) {
  for (const k of Object.keys(ops)) if (!OPS.includes(k)) throw new TypeError(`AgentRuntime: noma'lum op ${k}`);
  const caps = Object.freeze(Object.fromEntries(CAPABILITIES.map((k) => [k, capabilities[k] === true])));
  const listeners = new Map(EVENTS.map((e) => [e, new Set()]));

  async function call(op, args = {}) {
    if (typeof op !== "string" || !OPS.includes(op)) throw new RuntimeError("unknown_op", `noma'lum op: ${String(op)}`);
    if (!isArgs(args)) throw new RuntimeError("bad_args", `${op}: args faqat JSON obyekt`);
    const fn = Object.prototype.hasOwnProperty.call(ops, op) ? ops[op] : null;
    if (!fn || (!caps.terminal && TERMINAL_OPS.includes(op)) || (!caps.permissions && PERMISSION_OPS.includes(op))) throw new RuntimeError("unsupported", `${op}: bu runtime'da yo'q`);
    try {
      return await fn(args);
    } catch (err) {
      throw err instanceof RuntimeError ? err : new RuntimeError("runtime", (err && err.message) || String(err));
    }
  }

  function on(event, fn) {
    const set = listeners.get(event);
    if (!set || typeof fn !== "function") throw new TypeError(`AgentRuntime.on: noma'lum hodisa ${String(event)}`);
    set.add(fn);
    return () => set.delete(fn);
  }

  function emit(event, payload) {
    for (const fn of listeners.get(event) || []) {
      try { fn(payload); } catch {}
    }
  }

  return { runtime: { call, on, capabilities: caps }, emit };
}

module.exports = { createRuntime, RuntimeError, OPS, TERMINAL_OPS, PERMISSION_OPS, EVENTS, CAPABILITIES, ERR_RUNTIME, isJsonValue };
