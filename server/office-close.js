// Ofisni yopish (docs/tasks/close-office.md §2): nom va himoyalangan ofis tekshiruvi, keyin AgentRuntime closeOffice.
// Server agent terminallariga o'zi tegmaydi — yopish mantig'i runtime'ning tashqi buyrug'ida. Natija — close-result
// xato kodi; buyruq chiqishi klientga hech qachon uzatilmaydi.
"use strict";

const { OFFICE_NAME_RE: OFFICE_RE, PROTECTED, isProtected } = require("./office-name");

const TIMEOUT_MS = 20000;

// runtime — AgentRuntime (server/runtime/port.js); timeout — yopish buyrug'ini kutish (ms).
// protectedOffices — OFFICE_PROTECTED (shaxsiy ofis): hech qachon yopilmaydi, runtime umuman chaqirilmaydi
// (tashqi yopish buyrug'i ham rad etadi)
function createOfficeCloser({ runtime, timeout = TIMEOUT_MS, protectedOffices = PROTECTED } = {}) {
  return async function closeOffice(office, force = false) {
    if (isProtected(office, protectedOffices)) return { ok: false, err: "personal" };
    if (typeof office !== "string" || !OFFICE_RE.test(office)) return { ok: false, err: "refused" };
    return runtime.call("closeOffice", { office, force: force === true, timeoutMs: timeout });
  };
}

module.exports = { createOfficeCloser, OFFICE_RE, TIMEOUT_MS };
