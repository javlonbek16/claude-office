// Ofisni yopish (docs/tasks/close-office.md §2): `cpanel-office close <sess> [--force]` chaqiruvi va natijani
// close-result xato kodiga aylantirish. Server tmux'ga o'zi tegmaydi — yopish mantig'i faqat cpanel-office'da.
// Buyruqning stdout/stderr'i klientga hech qachon uzatilmaydi: faqat kod va (busy bo'lsa) tekshirilgan rollar.
"use strict";

const exec = require("./exec");
const config = require("./config");
const { OFFICE_NAME_RE: OFFICE_RE, PROTECTED, isProtected } = require("./office-name");

const TIMEOUT_MS = 20000;
const MAX_ROLES = 32;
const ROLE_MAX = 64;

// cpanel-office stdout'ga bitta JSON qator chiqaradi; chiqish kodlari: 0 — yopildi, 2 — topilmadi, 3 — rad etildi
// ({"err":"personal"} yoki {"err":"busy","busy":[rollar]}), 1 — xato ({"err":"usage"|"failed"}).
// Kod 3: busy (rollar: satr 1–64, ko'pi bilan 32), personal — personal, boshqa har qanday holat (buzilgan JSON) — refused
function parseRefusal(stdout) {
  for (const line of String(stdout || "").split("\n").reverse()) {
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    if (!o || typeof o !== "object" || Array.isArray(o)) continue;
    if (o.err === "busy" && Array.isArray(o.busy)) {
      const busy = o.busy.filter((r) => typeof r === "string" && r.length > 0 && r.length <= ROLE_MAX).slice(0, MAX_ROLES);
      return { ok: false, err: "busy", busy };
    }
    if (o.err === "personal") return { ok: false, err: "personal" };
    break;
  }
  return { ok: false, err: "refused" };
}

// runFull — exec.runFull (testda soxta buyruq yoki o'rinbosar), cmd — config.runtime.commands.close (OFFICE_CMD_CLOSE / OFFICE_CLOSE_CMD).
// Bolaga env o'zgarmaydi, faqat CPANEL_CLOSE_BY=ui qo'shiladi (cpanel-office audit'idagi `by`).
// protectedOffices — OFFICE_PROTECTED (shaxsiy ofis): hech qachon yopilmaydi, buyruq umuman chaqirilmaydi (cpanel-office ham rad etadi)
function createOfficeCloser({
  runFull = exec.runFull, cmd = config.runtime.commands.close, timeout = TIMEOUT_MS, env = process.env, protectedOffices = PROTECTED,
} = {}) {
  return async function closeOffice(office, force = false) {
    if (isProtected(office, protectedOffices)) return { ok: false, err: "personal" };
    if (typeof office !== "string" || !OFFICE_RE.test(office)) return { ok: false, err: "refused" };
    const args = ["close", office, ...(force === true ? ["--force"] : [])];
    const r = await runFull(cmd, args, {
      timeout, unlimited: true, keepOutput: true, env: { ...env, CPANEL_CLOSE_BY: "ui" },
    });
    if (r.ok) return { ok: true };
    if (r.timedOut) return { ok: false, err: "timeout" };
    if (r.exit === 2) return { ok: false, err: "unknown" };
    if (r.exit === 3) return parseRefusal(r.stdout);
    return { ok: false, err: "failed" };
  };
}

module.exports = { createOfficeCloser, parseRefusal, OFFICE_RE, TIMEOUT_MS };
