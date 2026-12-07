"use strict";
// Audit log: JSON qatorlar. Token, kod, cookie va URL hech qachon yozilmaydi — chaqiruvchi faqat ruxsat etilgan maydonlarni beradi.
const { appendLine } = require("./files");

function createAudit(file, { now = Date.now, warn = () => {} } = {}) {
  return function audit(event, fields = {}) {
    const line = JSON.stringify({ ts: new Date(now()).toISOString(), event, ...fields }) + "\n";
    try { appendLine(file, line); } catch (e) { warn(`fleet audit: yozilmadi (${e.code || e.message})`); }
  };
}

module.exports = { createAudit };
