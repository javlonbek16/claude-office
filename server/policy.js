// Ulanish imkoniyatlari (`caps`, docs/protocol-v3.md §4, §6.5): caps = runtime imkoniyatlari ∩ AccessPolicy ruxsati.
// Sof modul, I/O yo'q. Server `hello` yasalganda bir marta hisoblaydi (`client.caps`), har xabarda validatordan keyin
// `CAP_OF[t]` shu ro'yxatda bo'lmasa — xabar bajarilmaydi. caps — UI uchun ishora; himoya baribir serverda.
// principal — AccessPolicy `who(req)` shakli (docs/architecture-review.md §7.2): `{role: "owner" | "guest"}`.
// Noma'lum yoki yo'q principal — mehmon deb hisoblanadi (yopiq standart).
"use strict";

// §4 jadvali tartibida; view — doim bor
const CAPS = Object.freeze(["view", "watch", "input", "task", "model", "permit", "open", "close", "convos"]);

// Klient xabari turi -> uni ruxsat beradigan cap (§4). Prototipsiz: "toString" kabi kalit cap bermaydi
const CAP_OF = Object.freeze(Object.assign(Object.create(null), {
  hello: "view", visibility: "view", office: "view",
  watch: "watch", fit: "watch", scroll: "watch",
  input: "input",
  task: "task",
  model: "model",
  answer_permission: "permit",
  open: "open",
  close_office: "close",
  convos: "convos",
}));

// cap -> AgentRuntime `capabilities` kaliti (server/runtime/port.js). view runtime'ga bog'liq emas
const RUNTIME_CAP = Object.freeze(Object.assign(Object.create(null), {
  watch: "mirror", input: "input", permit: "permissions",
  task: "task", model: "model", open: "open", close: "close", convos: "convos",
}));

// AccessPolicy (hozir: egasi — hammasi, mehmon — faqat view; ws.js GUEST_OK shu qoidaning xususiy holi).
// office — zahira (ofis turlari bo'yicha farq keyin, §6.5)
function can(principal, cap, office) {
  if (cap === "view") return true;
  return !!principal && Object.prototype.hasOwnProperty.call(principal, "role") && principal.role === "owner" && CAPS.includes(cap);
}

/**
 * @param {{runtimeCaps?: object, principal?: {role: string}, office?: string|null}} opts
 * @returns {string[]} CAPS tartibida; "view" doim bor
 */
function capsFor({ runtimeCaps, principal, office } = {}) {
  const rt = runtimeCaps && typeof runtimeCaps === "object" ? runtimeCaps : {};
  const runtimeHas = (c) => c === "view" || (Object.prototype.hasOwnProperty.call(rt, RUNTIME_CAP[c]) && rt[RUNTIME_CAP[c]] === true);
  return CAPS.filter((c) => runtimeHas(c) && can(principal, c, office));
}

module.exports = { CAPS, CAP_OF, RUNTIME_CAP, can, capsFor };
