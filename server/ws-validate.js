// Kiruvchi WS kadr tekshiruvi (docs/protocol-v2.md §1 "Kiruvchi kadr tekshiruvi"): router.handle'dan oldin bitta joyda.
// v3 (docs/protocol-v3.md §6.3): `pane` o'rniga `agentId`/`serviceId` (RULES_V3); qolgan tartib va sabablar bir xil.
// Tartib: JSON.parse → oddiy obyekt → chuqurlik va kalitlar soni (iterativ, rekursiyasiz; qiymatlarga undan keyin tegiladi)
// → `t` ruxsat ro'yxatida → har maydon turi/chegarasi → noma'lum maydon yo'q.
// Bu yerda faqat tur va uzunlik: oraliq (fit), enum (model), UUID (resume), pane egaligi — ws.js/actions.js'da qoladi.
// Sabab matnida qiymat hech qachon bo'lmaydi — faqat maydon nomi (qisqartirilgan, xavfsiz belgilar).
"use strict";

const MAX_DEPTH = 4;   // yuqori obyekt — 1; haqiqiy klient kadrlari tekis (2 dan oshmaydi)
const MAX_KEYS = 64;   // barcha darajalardagi kalit va massiv elementlari jami
const LIMITS = Object.freeze({ pane: 16, agentId: 64, id: 64, choice: 8, model: 32, sess: 128, resume: 64, helloV: 16 });

const PANE_RE = /^%\d+$/;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/; // v3 agentId/serviceId: shaffof satr, klient parse qilmaydi (§2, §6.1)
const { OFFICE_NAME_RE: OFFICE_RE } = require("./office-name"); // close_office.office (server/office-close.js bilan bir xil)
const isStr = (max, min = 0) => (v) => typeof v === "string" && v.length >= min && v.length <= max;
const anyStr = (v) => typeof v === "string"; // uzunligi faqat kadr chegarasi (MAX_PAYLOAD) bilan — hozirgi xulq
const isBool = (v) => typeof v === "boolean";
const isNum = (v) => typeof v === "number";
const orNull = (f) => (v) => v === null || f(v);
const pane = (v) => typeof v === "string" && v.length <= LIMITS.pane && PANE_RE.test(v);
const id = (v) => isStr(LIMITS.agentId, 1)(v) && ID_RE.test(v);
const idOrEmpty = (v) => v === null || v === "" || id(v); // watch: ikkalasi bo'sh — drawer yopildi

// Maydonlar tartibi muhim: answer_permission'da birinchi buzilgan maydon xato kodini belgilaydi (pane → id → choice)
const RULES = new Map(Object.entries({
  hello: { v: (v) => isNum(v) || isStr(LIMITS.helloV)(v) },
  visibility: { hidden: isBool },
  office: { sess: orNull(isStr(LIMITS.sess)) },
  watch: { pane: (v) => v === null || v === "" || pane(v) },
  // cols/rows/n/x/y: null — klientda NaN/Infinity (o'lcham 0) JSON'da null bo'ladi; oraliq ws.js'da
  fit: { pane, cols: orNull(isNum), rows: orNull(isNum) },
  scroll: { pane, up: isBool, n: orNull(isNum), x: orNull(isNum), y: orNull(isNum) },
  input: { pane, data: anyStr },
  task: { pane, text: anyStr },
  model: { pane, model: isStr(LIMITS.model) },
  convos: { dir: anyStr },
  open: { dir: anyStr, resume: orNull(isStr(LIMITS.resume)) },
  answer_permission: { pane, id: isStr(LIMITS.id, 1), choice: isStr(LIMITS.choice, 1), confirm: (v) => v === "always" },
  // confirm aynan "close" bo'lmasa — kadr tashlanadi (office yoki confirm umuman yo'q bo'lsa ham — ws.js)
  close_office: { office: (v) => typeof v === "string" && OFFICE_RE.test(v), confirm: (v) => v === "close", force: isBool },
}).map(([t, f]) => [t, new Map(Object.entries(f))]));

// v3: `pane` yo'q (v3 kadrida `pane` → unknown_field:pane, v2 kadrida `agentId` → unknown_field:agentId).
// agentId xor serviceId va id egaligi — ws.js'da; bu yerda faqat tur va uzunlik. Qolgan turlar v2 bilan bir xil
const RULES_V3 = new Map([...RULES, ...Object.entries({
  watch: { agentId: idOrEmpty, serviceId: idOrEmpty },
  fit: { agentId: id, serviceId: id, cols: orNull(isNum), rows: orNull(isNum) },
  scroll: { agentId: id, serviceId: id, up: isBool, n: orNull(isNum), x: orNull(isNum), y: orNull(isNum) },
  input: { agentId: id, serviceId: id, data: anyStr },
  task: { agentId: id, text: anyStr },
  model: { agentId: id, model: isStr(LIMITS.model) },
  // tartib agentId → id → choice (PERM_FIELD_ERR)
  answer_permission: { agentId: id, id: isStr(LIMITS.id, 1), choice: isStr(LIMITS.choice, 1), confirm: (v) => v === "always" },
}).map(([t, f]) => [t, new Map(Object.entries(f))])]);

// answer_permission maydoni tekshiruvdan o'tmasa — permission-result xato kodi (v3; v2 pane — ws.js'da authorizePane bilan)
const PERM_FIELD_ERR = new Map([["agentId", "agent"], ["id", "stale"], ["choice", "choice"], ["confirm", "choice"]]);

// Logga maydon nomi: faqat [A-Za-z0-9_$.-], 32 belgigacha
const safeName = (k) => k.slice(0, 32).replace(/[^\w$.-]/g, "?") + (k.length > 32 ? "…" : "");

// Chuqurlik va kalitlar sonini stek bilan tekshiradi; chegaradan oshgan zahoti to'xtaydi
function shapeError(root) {
  const stack = [root, 1];
  let keys = 0;
  while (stack.length) {
    const depth = stack.pop(), v = stack.pop();
    const kids = Array.isArray(v) ? v : Object.keys(v);
    keys += kids.length;
    if (keys > MAX_KEYS) return "too_many_keys";
    for (let i = 0; i < kids.length; i++) {
      const x = Array.isArray(v) ? v[i] : v[kids[i]];
      if (x === null || typeof x !== "object") continue;
      if (depth + 1 > MAX_DEPTH) return "too_deep";
      stack.push(x, depth + 1);
    }
  }
  return null;
}

/**
 * @param {string|Buffer} raw
 * @param {number} [v] klient protokol versiyasi: 3 — RULES_V3, aks holda (2, 1, berilmagan) — v2 RULES
 * @returns {{ok:true, msg:object} | {ok:false, reason:string, t?:string, field?:string, msg?:object}}
 *   t va msg — tuzilma to'g'ri va `t` ma'lum bo'lib, maydon rad etilganda (answer_permission javobi uchun)
 */
function validateClientFrame(raw, v) {
  let m;
  try {
    m = JSON.parse(raw);
  } catch {
    return { ok: false, reason: "json" };
  }
  if (m === null || typeof m !== "object" || Array.isArray(m) || Object.getPrototypeOf(m) !== Object.prototype) {
    return { ok: false, reason: "not_object" };
  }
  const shape = shapeError(m);
  if (shape) return { ok: false, reason: shape };
  if (!Object.prototype.hasOwnProperty.call(m, "t") || typeof m.t !== "string") return { ok: false, reason: "bad_t" };
  const rules = (v === 3 ? RULES_V3 : RULES).get(m.t);
  if (!rules) return { ok: false, reason: "unknown_t" };
  const t = m.t;
  for (const [k, ok] of rules) {
    if (Object.prototype.hasOwnProperty.call(m, k) && !ok(m[k])) return { ok: false, reason: `bad_field:${k}`, t, field: k, msg: m };
  }
  for (const k of Object.keys(m)) {
    if (k !== "t" && !rules.has(k)) return { ok: false, reason: `unknown_field:${safeName(k)}`, t, msg: m };
  }
  return { ok: true, msg: m };
}

module.exports = { validateClientFrame, MAX_DEPTH, MAX_KEYS, LIMITS, ID_RE, RULES_V3, PERM_FIELD_ERR, CLIENT_TYPES: [...RULES.keys()] };
