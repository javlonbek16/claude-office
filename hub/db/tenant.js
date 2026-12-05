"use strict";
// Bazaga yagona kirish yo'li (docs/saas/db-schema.md §1). Har chaqiruv — bitta tranzaksiya:
// BEGIN → set_config('app.tenant_id' / 'app.user_id' / 'app.guest_link_id', …, true) → fn(tx) → COMMIT (xatoda ROLLBACK).
// set_config(..., true) = SET LOCAL: sozlama tranzaksiya bilan tugaydi, pool'dagi keyingi so'rovga oqmaydi.
// Sessiya darajasidagi SET/RESET va tranzaksiyani boshqarish fn ichida taqiqlanadi.
// Ko'p buyruqli matn taqiqlanadi: ';' bor har qanday matn (literal ichidagisi ham) rad etiladi — ';' kerak bo'lsa qiymat
// parametr ($1) sifatida beriladi. Kontekst nomlari (app.tenant_id …) va set_config ham fn ichida taqiqlangan. tenant_id faqat sessiya, qurilma tokeni
// yoki mehmon havolasidan (auth.* natijasi) olinadi — klient yuborgan qiymat bu yerga berilmaydi (security P0-2).
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FORBIDDEN_RE = /^\s*(begin|start|commit|end|rollback|abort|savepoint|release|prepare|set|reset|discard)\b/i;
// fn ichida kontekstni almashtirish (SET LOCAL / set_config('app.…')) va ko'p buyruqli matn taqiqlanadi (security past-a)
const CONTEXT_RE = /\bapp\.(tenant_id|user_id|guest_link_id)\b|\bset_config\b/i;

function uuidOrEmpty(v, what, required) {
  if (v === null || v === undefined) {
    if (required) throw new TypeError(`${what} majburiy`);
    return "";
  }
  if (typeof v !== "string" || !UUID_RE.test(v)) throw new TypeError(`${what} uuid emas`);
  return v;
}

// pool — pg.Pool (co_app). Qaytaradi: { withTenant, withUser }
function createDb(pool) {
  async function run(tenantId, userId, guestLinkId, fn) {
    const client = await pool.connect();
    let open = true, broken = false;
    const tx = {
      query(text, params) {
        if (!open) return Promise.reject(new Error("tranzaksiya yopilgan: tx fn tashqarisida ishlatildi"));
        const sql = typeof text === "string" ? text : text && text.text;
        if (typeof sql !== "string" || FORBIDDEN_RE.test(sql) || CONTEXT_RE.test(sql) || sql.includes(";")) {
          return Promise.reject(new Error("withTenant ichida tranzaksiya/sessiya buyrug'i taqiqlangan"));
        }
        return client.query(text, params);
      },
    };
    try {
      await client.query("BEGIN");
      await client.query(
        "SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true), set_config('app.guest_link_id', $3, true)",
        [tenantId, userId, guestLinkId]);
      const result = await fn(tx);
      open = false;
      await client.query("COMMIT");
      return result;
    } catch (err) {
      open = false;
      await client.query("ROLLBACK").catch(() => { broken = true; });
      throw err;
    } finally {
      open = false;
      client.release(broken || undefined); // ROLLBACK ham o'tmagan ulanish pool'ga qaytmaydi
    }
  }

  return {
    // Tenant konteksti: RLS shu tenant bilan. Mehmon so'rovi uchun { guestLinkId } (userId null)
    async withTenant(tenantId, userId, fn, { guestLinkId = null } = {}) {
      return run(uuidOrEmpty(tenantId, "tenantId", true), uuidOrEmpty(userId, "userId", false),
        uuidOrEmpty(guestLinkId, "guestLinkId", false), fn);
    },
    // Tenant tanlanmagan: faqat auth.* funksiyalari uchun (resolve_*, user_workspaces, pairing_*, accept_invitation).
    // app jadvallari bu kontekstda 0 qator qaytaradi (fail-closed)
    async withUser(userId, fn) {
      return run("", uuidOrEmpty(userId, "userId", false), "", fn);
    },
  };
}

module.exports = { createDb };
