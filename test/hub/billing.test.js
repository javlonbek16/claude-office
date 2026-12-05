"use strict";
// M-9d: billing ko'p provayder (docs/saas/db-schema.md §10, §10.6 24–28) — apply_subscription (yagona yozuvchi), Payme/Click
// tranzaksiya holat mashinasi, saqlangan karta, yangilash navbati, co_billing roli. Haqiqiy Postgres kerak (pg-env.js).
const test = require("node:test");
const assert = require("node:assert");
const crypto = require("crypto");
const { SKIP, createTestDb } = require("./pg-env.js");
const { migrate } = require("../../hub/db/migrate.js");

const DAY = 24 * 3600 * 1000;

test("billing (postgres)", { skip: SKIP }, async (t) => {
  const env = await createTestDb(t, "co_billing_test");
  const { mig, db } = env;
  const bill = await env.client("co_billing");
  const rows = async (c, sql, params) => (await c.query(sql, params)).rows;
  const one = async (sql, params) => Object.values((await rows(bill, sql, params))[0])[0];
  const m = (sql, params) => rows(mig, sql, params);

  await t.test("migrate 0001–0003 applies", async () => {
    await migrate({ client: mig });
    assert.equal((await m("SELECT max(version)::int AS v FROM meta.schema_migrations"))[0].v, 3);
  });

  const T = {};
  async function makeTenant(key) {
    const email = `${key}@bill.test`;
    const user = await db.withUser(null, async (tx) => (await tx.query("SELECT auth.upsert_user($1, true, 'email', $1) AS id", [email])).rows[0].id);
    const tenant = await db.withUser(user, async (tx) => (await tx.query("SELECT id FROM auth.user_workspaces()")).rows[0].id);
    T[key] = { user, tenant };
  }
  const asUser = (k, sql, params, user) => db.withTenant(T[k].tenant, user || T[k].user, async (tx) => (await tx.query(sql, params)).rows);
  const createInvoice = async (k, provider, { currency = "UZS", plan = "pro", seats = 1 } = {}) =>
    (await asUser(k, "SELECT billing.create_invoice($1, $2, $3, 'month', $4) AS id", [provider, plan, seats, currency]))[0].id;
  const sub = async (k) => (await m("SELECT * FROM app.subscriptions WHERE tenant_id = $1", [T[k].tenant]))[0];
  const ent = async (k) => Object.fromEntries((await m("SELECT key, value FROM app.entitlements WHERE tenant_id = $1", [T[k].tenant]))
    .map((r) => [r.key, r.value === null ? null : Number(r.value)]));
  const inv = async (id) => (await m("SELECT * FROM billing.invoices WHERE id = $1", [id]))[0];
  const renewals = (k) => m("SELECT * FROM billing.invoices WHERE tenant_id = $1 AND kind = 'renewal' ORDER BY created_at", [T[k].tenant]);
  const apply = (ev, at, invoiceId, subId, plan, status, grace = null, seats = plan === "team" ? 3 : 1) => one(
    `SELECT billing.apply_subscription('paddle', $1, 'subscription.updated', $2, $3, 'ctm_1', $4, $5, $6, $8, 'month',
                                       now() + interval '30 days', NULL, $7, false) AS r`, [ev, at, invoiceId, subId, plan, status, grace, seats]);
  const txn = async (fn, ...args) => (await rows(bill, `SELECT * FROM billing.${fn}(${args.map((_, i) => `$${i + 1}`).join(", ")})`, args))[0];
  const saveCard = (k, provider = "payme") => asUser(k, "SELECT billing.save_payment_method($1, $2, 'k1', '1234', 'uzcard', NULL) AS id",
    [provider, crypto.randomBytes(40)]).then((r) => r[0].id);
  // Payme obunasi: checkout invoice → CreateTransaction → PerformTransaction
  async function paymeSubscribe(k) {
    const id = await createInvoice(k, "payme");
    assert.equal((await txn("txn_create", "payme", `${k}-first`, id, 12000000, new Date())).o_result, "created");
    assert.equal((await txn("txn_perform", "payme", `${k}-first`)).o_result, "performed");
    return id;
  }
  const claim = (c = bill) => rows(c, "SELECT * FROM billing.claim_renewals(10, interval '5 minutes')");
  const makeDue = (k) => m("UPDATE billing.invoices SET due_at = now() - interval '1 minute' WHERE tenant_id = $1 AND kind = 'renewal' AND status = 'scheduled'", [T[k].tenant]);

  await t.test("fixture: tenants A, B, D, E; viewer C in A", async () => {
    for (const k of ["a", "b", "c", "d", "e"]) await makeTenant(k);
    await m("INSERT INTO app.memberships (tenant_id, user_id, role) VALUES ($1, $2, 'viewer')", [T.a.tenant, T.c.user]);
    // UZS narx (Payme/Click) 0003 seed'ida yo'q — test qo'shadi (co_migrator)
    await m("INSERT INTO billing.prices (plan, period, currency, unit_amount_minor) VALUES ('pro', 'month', 'UZS', 12000000), ('team', 'month', 'UZS', 20000000)");
    await m("UPDATE billing.prices SET min_seats = 3, max_seats = 500 WHERE plan = 'team' AND currency = 'UZS'");
    assert.deepEqual(await ent("a"), { max_devices: 1, max_offices: 1, max_agents: 5, max_guest_links: 0, history_days: 1, seats: 1, audit_export: 0 });
  });

  // ── §10.6 28 ──
  await t.test("28. privileges: no direct table access, no DELETE anywhere, co_auth cannot move tenant_id, EXECUTE split co_app/co_billing", async () => {
    const tables = ["billing.invoices", "billing.transactions", "billing.payment_methods"];
    for (const tbl of tables) {
      for (const role of ["co_app", "co_billing", "co_ops", "co_maint"]) {
        for (const priv of ["SELECT", "INSERT", "UPDATE", "DELETE"]) {
          assert.equal((await m("SELECT has_table_privilege($1, $2, $3) AS p", [role, tbl, priv]))[0].p, false, `${role} ${priv} ${tbl}`);
        }
      }
      assert.equal((await m("SELECT has_table_privilege('co_auth', $1, 'DELETE') AS p", [tbl]))[0].p, false, `co_auth DELETE ${tbl}`);
    }
    const col = async (c, priv) => (await m("SELECT has_column_privilege('co_auth', 'app.subscriptions', $1, $2) AS p", [c, priv]))[0].p;
    assert.equal(await col("tenant_id", "UPDATE"), false);
    assert.equal(await col("plan", "UPDATE"), true);
    assert.equal((await m("SELECT has_column_privilege('co_auth', 'app.entitlements', 'tenant_id', 'UPDATE') AS p"))[0].p, false);
    const ex = async (role, fn) => (await m("SELECT has_function_privilege($1, $2, 'EXECUTE') AS p", [role, fn]))[0].p;
    const TENANTLESS = ["billing.apply_subscription(text,text,text,timestamptz,uuid,text,text,text,text,integer,text,timestamptz,timestamptz,timestamptz,boolean)",
      "billing.txn_check(text,uuid,bigint)", "billing.txn_create(text,text,uuid,bigint,timestamptz)", "billing.renewal_begin(uuid,text)",
      "billing.txn_perform(text,text)", "billing.txn_cancel(text,text,integer)", "billing.txn_get(text,text)",
      "billing.txn_statement(text,timestamptz,timestamptz)", "billing.claim_renewals(integer,interval)",
      "billing.renewal_failed(uuid,text,timestamptz)", "billing.record_event(text,text,text)"];
    const TENANT = ["billing.create_invoice(text,text,integer,text,text)", "billing.list_prices()", "billing.save_payment_method(text,bytea,text,text,text,date)",
      "billing.revoke_payment_method(uuid)", "billing.cancel_subscription(boolean)"];
    for (const f of TENANTLESS) { assert.equal(await ex("co_app", f), false, `co_app ${f}`); assert.equal(await ex("co_billing", f), true, `co_billing ${f}`); }
    for (const f of TENANT) { assert.equal(await ex("co_app", f), true, `co_app ${f}`); assert.equal(await ex("co_billing", f), false, `co_billing ${f}`); }
    // ichki funksiyalar hech kimga ochiq emas
    const { rows: internal } = await mig.query(`SELECT p.oid::regprocedure::text AS f FROM pg_proc p
       WHERE p.pronamespace = 'billing'::regnamespace AND p.proname LIKE '\\_%'`);
    assert.ok(internal.length >= 4);
    for (const { f } of internal) for (const role of ["co_app", "co_billing", "co_ops"]) assert.equal(await ex(role, f), false, `${role} ${f}`);
    await assert.rejects(db.withUser(null, (tx) => tx.query("SELECT * FROM billing.claim_renewals(10, interval '5 minutes')")), /permission denied/);
    // co_billing: oddiy login roli, hech narsa egasi emas, tenant jadvallariga huquq yo'q
    const [cfg] = await m("SELECT array_to_string(setconfig, ',') AS c FROM pg_db_role_setting WHERE setrole = 'co_billing'::regrole");
    assert.match(cfg.c, /log_parameter_max_length=0/);
    const [r] = await m("SELECT rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolcanlogin FROM pg_roles WHERE rolname = 'co_billing'");
    assert.deepEqual(r, { rolsuper: false, rolbypassrls: false, rolcreaterole: false, rolcreatedb: false, rolcanlogin: true });
    const [own] = await m(`SELECT (SELECT count(*) FROM pg_class WHERE relowner = 'co_billing'::regrole)::int
      + (SELECT count(*) FROM pg_proc WHERE proowner = 'co_billing'::regrole)::int AS n`);
    assert.equal(own.n, 0);
    await assert.rejects(bill.query("SELECT 1 FROM app.subscriptions"), /permission denied/);
    // viewer → rad; A da saqlangan karta faqat A ga
    await assert.rejects(asUser("a", "SELECT billing.create_invoice('payme', 'pro', 1, 'month', 'UZS')", [], T.c.user), /not allowed/);
    await assert.rejects(asUser("a", "SELECT billing.save_payment_method('payme', $1, 'k1', NULL, NULL, NULL)", [crypto.randomBytes(40)], T.c.user), /not allowed/);
    await assert.rejects(db.withTenant(T.b.tenant, T.a.user, (tx) => tx.query("SELECT billing.create_invoice('payme', 'pro', 1, 'month', 'UZS')")), /not allowed/);
  });

  await t.test("prices: amount from billing.prices × seats; no price / bad seats rejected; list_prices only active; no direct access", async () => {
    const lp = await asUser("a", "SELECT * FROM billing.list_prices()");
    assert.deepEqual(lp.map((r) => [r.plan, r.period, r.currency, Number(r.unit_amount_minor)]),
      [["pro", "month", "USD", 1200], ["pro", "month", "UZS", 12000000], ["team", "month", "USD", 2000], ["team", "month", "UZS", 20000000]]);
    await m("UPDATE billing.prices SET active = false WHERE plan = 'team' AND currency = 'UZS'");
    await m("INSERT INTO billing.prices (plan, period, currency, unit_amount_minor, min_seats, max_seats) VALUES ('team', 'month', 'UZS', 25000000, 3, 500)");
    assert.equal(Number((await asUser("a", "SELECT * FROM billing.list_prices() WHERE plan = 'team' AND currency = 'UZS'"))[0].unit_amount_minor), 25000000);
    await assert.rejects(m("INSERT INTO billing.prices (plan, period, currency, unit_amount_minor, min_seats, max_seats) VALUES ('team', 'month', 'UZS', 1, 3, 500)"), /prices_active_idx/);
    await assert.rejects(m("INSERT INTO billing.prices (plan, period, currency, unit_amount_minor, min_seats, max_seats) VALUES ('team', 'year', 'UZS', 1, 5, 3)"), /prices_seats_check/);
    assert.deepEqual((await asUser("a", "SELECT min_seats, max_seats FROM billing.list_prices() WHERE plan = 'team' AND currency = 'USD'"))[0], { min_seats: 3, max_seats: 500 });
    for (const role of ["co_app", "co_billing"]) {
      assert.equal((await m("SELECT has_table_privilege($1, 'billing.prices', 'SELECT') AS p", [role]))[0].p, false, role);
    }
    await assert.rejects(createInvoice("a", "payme", { plan: "pro", seats: 2 }), /invalid seats/);   // pro: seats ≤ 1
    await assert.rejects(createInvoice("a", "payme", { plan: "team", seats: 2 }), /invalid seats/);  // team: min 3 o'rin
    await assert.rejects(createInvoice("a", "payme", { plan: "team", seats: 501 }), /invalid seats/);
    await assert.rejects(asUser("a", "SELECT billing.create_invoice('payme', 'pro', 1, 'year', 'UZS')"), /no price/);
    const it = await createInvoice("a", "payme", { plan: "team", seats: 3 });
    assert.equal(Number((await inv(it)).amount_minor), 75000000);
    await m("UPDATE billing.invoices SET status = 'void' WHERE id = $1", [it]);
  });

  // ── §10.6 24 ──
  await t.test("24. cross-tenant: B's subscription id never touches A; foreign / other-provider / reused invoice → rejected", async () => {
    const ib = await createInvoice("b", "paddle", { currency: "USD", plan: "team", seats: 3 });
    const a0 = await ent("a");
    assert.equal(await apply("evt_b1", new Date(), ib, "sub_B", "team", "active"), "applied");
    assert.equal((await sub("b")).plan, "team");
    assert.equal((await ent("b")).max_devices, 50);
    assert.equal((await ent("b")).seats, 3);                        // o'rin limiti sotib olingan seats'dan
    assert.equal(await apply("evt_b1s", new Date(), null, "sub_B", "team", "active", null, 7), "applied");
    assert.equal((await ent("b")).seats, 7);
    assert.equal(await apply("evt_b1n", new Date(), null, "sub_B", "team", "active", null, null), "applied");
    assert.equal((await ent("b")).seats, 3);                        // seats kelmasa — tarif qiymati (DB-arch m1)
    assert.deepEqual(await inv(ib).then((x) => [x.status, x.provider_subscription_id]), ["paid", "sub_B"]);
    // A invoice'i + B obunasi → rejected, ikkalasi o'zgarmaydi
    const ia = await createInvoice("a", "paddle", { currency: "USD" });
    assert.equal(await apply("evt_x1", new Date(), ia, "sub_B", "pro", "active"), "rejected");
    assert.deepEqual(await ent("a"), a0);
    assert.equal((await sub("b")).plan, "team");
    assert.equal((await inv(ia)).status, "open");
    // boshqa provayder invoice'i (payme) bilan paddle obunasi → rejected
    const iap = await createInvoice("a", "payme");
    assert.equal(await apply("evt_x2", new Date(), iap, "sub_new", "pro", "active"), "rejected");
    // B4: to'langan invoice boshqa obuna bilan qayta ishlatilsa → rejected
    assert.equal(await apply("evt_x3", new Date(), ib, "sub_B2", "pro", "active"), "rejected");
    // invoice'siz noma'lum obuna → rejected
    assert.equal(await apply("evt_x4", new Date(), null, "sub_unknown", "pro", "active"), "rejected");
    const ev = await m("SELECT event_id, tenant_id, result FROM billing.events WHERE event_id LIKE 'evt_x%' ORDER BY 1");
    assert.deepEqual(ev.map((e) => [e.event_id, e.tenant_id, e.result]),
      [["evt_x1", null, "error"], ["evt_x2", null, "error"], ["evt_x3", null, "error"], ["evt_x4", null, "error"]]);
    assert.deepEqual(await sub("a").then((s) => [s.plan, s.status, s.provider]), ["free", "free", null]);
    // B da tirik obuna bor: yangi checkout rad
    await assert.rejects(createInvoice("b", "paddle", { currency: "USD" }), /subscription already active/);
    await assert.rejects(createInvoice("b", "payme"), /subscription already active/);
    // payload tenant'iga emas, invoice'ga ishonamiz: shifrlangan token va tenant_id parametri umuman yo'q (imzo tekshiruvi)
  });

  // ── §10.6 25 ──
  await t.test("25. idempotency: duplicate event, stale event, txn_* retries; parallel perform extends once", async () => {
    const audits = async (k) => Number((await m("SELECT count(*) AS n FROM app.audit_log WHERE tenant_id = $1 AND action = 'billing.plan'", [T[k].tenant]))[0].n);
    const n0 = await audits("b");
    assert.equal(await apply("evt_b1", new Date(), null, "sub_B", "pro", "active"), "duplicate");
    assert.equal(await apply("evt_b0", new Date(Date.now() - 3600e3), null, "sub_B", "pro", "active"), "stale");
    assert.equal((await sub("b")).plan, "team");
    assert.equal(await audits("b"), n0);
    assert.equal(await apply("evt_b2", new Date(), null, "sub_B", "team", "grace", new Date(Date.now() + 7 * DAY)), "applied");
    assert.equal((await sub("b")).status, "grace");
    assert.equal((await ent("b")).max_devices, 50);
    assert.equal(await audits("b"), n0 + 1);
    await assert.rejects(apply("evt_future", new Date(Date.now() + DAY), null, "sub_B", "team", "active"), /invalid billing event/);

    // Payme: check / create / perform takrorlari
    const i1 = await createInvoice("a", "payme");
    assert.equal(await one("SELECT billing.txn_check('payme', $1, 12000000) AS r", [i1]), "ok");
    assert.equal(await one("SELECT billing.txn_check('payme', $1, 100) AS r", [i1]), "amount_mismatch");
    assert.equal(await one("SELECT billing.txn_check('click', $1, 12000000) AS r", [i1]), "invoice_not_found");
    assert.equal((await txn("txn_create", "payme", "p1", i1, 12000000, new Date())).o_result, "created");
    const again = await txn("txn_create", "payme", "p1", i1, 12000000, new Date());
    assert.deepEqual([again.o_result, again.o_state], ["exists", "created"]);
    assert.equal((await txn("txn_create", "payme", "p1", i1, 999, new Date())).o_result, "mismatch");
    assert.equal((await txn("txn_create", "payme", "p2", i1, 12000000, new Date())).o_result, "busy");
    assert.equal((await txn("txn_perform", "payme", "p1")).o_result, "performed");
    assert.equal((await txn("txn_perform", "payme", "p1")).o_result, "already");
    assert.equal((await txn("txn_perform", "payme", "nope")).o_result, "not_found");
    assert.equal((await txn("txn_get", "payme", "p1")).o_state, "performed");
    assert.equal(await one("SELECT billing.txn_check('payme', $1, 12000000) AS r", [i1]), "invoice_closed");
    assert.equal((await txn("txn_create", "payme", "p3", i1, 12000000, new Date())).o_result, "invoice_closed");
    const s1 = await sub("a");
    assert.deepEqual([s1.provider, s1.status, s1.plan, s1.period], ["payme", "active", "pro", "month"]);
    assert.equal((await ent("a")).max_devices, 3);
    assert.equal((await inv(i1)).status, "paid");
    const st = await rows(bill, "SELECT * FROM billing.txn_statement('payme', now() - interval '1 hour', now() + interval '1 hour')");
    assert.ok(st.some((x) => x.o_ext_id === "p1"));
    await assert.rejects(bill.query("SELECT * FROM billing.txn_statement('payme', now() - interval '40 days', now())"), /invalid range/);

    // qo'lda uzaytirish (shu Payme obunasi) ruxsat; ikki parallel perform → bitta davr
    const i2 = await createInvoice("a", "payme");
    assert.equal((await txn("txn_create", "payme", "p4", i2, 12000000, new Date())).o_result, "created");
    const c2 = await env.client("co_billing");
    const both = await Promise.all([bill, c2].map((c) => rows(c, "SELECT * FROM billing.txn_perform('payme', 'p4')")));
    assert.deepEqual(both.map((r) => r[0].o_result).sort(), ["already", "performed"]);
    const s2 = await sub("a");
    const [{ d }] = await m("SELECT ($1::timestamptz + interval '1 month') = $2::timestamptz AS d", [s1.current_period_end, s2.current_period_end]);
    assert.equal(d, true, `${s1.current_period_end} → ${s2.current_period_end}`);
    // refund: davr orqaga, invoice refunded; takror — already
    assert.equal((await txn("txn_cancel", "payme", "p4", 5)).o_result, "canceled");
    assert.equal((await txn("txn_get", "payme", "p4")).o_state, "canceled_after_perform");
    assert.equal((await txn("txn_cancel", "payme", "p4", 5)).o_result, "already");
    assert.equal((await inv(i2)).status, "refunded");
    assert.equal((await sub("a")).current_period_end.getTime(), s1.current_period_end.getTime());
    // refund'dan keyin avtomatik yechish yo'q (SA fbd91e7); Owner qayta yoqadi
    assert.equal((await sub("a")).cancel_at_period_end, true);
    assert.equal((await asUser("a", "SELECT billing.cancel_subscription(false) AS r"))[0].r, "applied");
    assert.equal((await sub("a")).cancel_at_period_end, false);
  });

  // ── §10.6 26 ──
  await t.test("26. state machine: illegal transitions and immutable columns rejected; one live txn per invoice", async () => {
    const i3 = await createInvoice("a", "payme");
    await txn("txn_create", "payme", "p5", i3, 12000000, new Date());
    assert.equal((await txn("txn_cancel", "payme", "p5", 4)).o_result, "canceled");
    assert.equal((await inv(i3)).status, "open");                  // bekor qilingan urinishdan keyin qayta to'lash mumkin
    assert.equal((await txn("txn_perform", "payme", "p5")).o_result, "canceled");
    await assert.rejects(m("UPDATE billing.transactions SET state = 'performed', performed_at = now(), canceled_at = NULL, cancel_reason = NULL WHERE ext_id = 'p5'"), /not allowed|immutable/);
    assert.equal((await txn("txn_create", "payme", "p6", i3, 12000000, new Date())).o_result, "created");
    await assert.rejects(m("UPDATE billing.transactions SET state = 'canceled_after_perform', performed_at = now(), canceled_at = now(), cancel_reason = 1 WHERE ext_id = 'p6'"), /not allowed/);
    await assert.rejects(m("UPDATE billing.transactions SET ext_id = 'p6x' WHERE ext_id = 'p6'"), /immutable/);
    await assert.rejects(m("UPDATE billing.transactions SET amount_minor = 1 WHERE ext_id = 'p6'"), /immutable/);
    const [t6] = await m("SELECT tenant_id, invoice_id FROM billing.transactions WHERE ext_id = 'p6'");
    await assert.rejects(m("INSERT INTO billing.transactions (tenant_id, invoice_id, provider, ext_id, amount_minor, currency) VALUES ($1, $2, 'payme', 'p7', 12000000, 'UZS')",
      [t6.tenant_id, t6.invoice_id]), /transactions_one_live_idx/);
    // tranzaksiya boshqa tenant nomidan invoice'ga bog'lanmaydi (kompozit FK)
    const i4 = await createInvoice("a", "payme");
    await assert.rejects(m("INSERT INTO billing.transactions (tenant_id, invoice_id, provider, ext_id, amount_minor, currency) VALUES ($1, $2, 'payme', 'p8', 12000000, 'UZS')",
      [T.b.tenant, i4]), /foreign key/);
    await assert.rejects(m("UPDATE billing.invoices SET status = 'open', paid_at = NULL WHERE id = (SELECT id FROM billing.invoices WHERE status = 'paid' LIMIT 1)"), /not allowed/);
    await assert.rejects(m("UPDATE billing.invoices SET amount_minor = 1 WHERE id = $1", [i3]), /immutable/);
    assert.equal((await txn("txn_cancel", "payme", "p6", 4)).o_result, "canceled");
  });

  // ── §10.6 27 ──
  await t.test("27. renewal queue: card schedules renewal; SKIP LOCKED; crash after charge → pending ext_id, no new charge; retry/grace; poison → failed; void cases", async () => {
    const card = await saveCard("a");
    assert.equal((await sub("a")).payment_method_id, card);
    let [r1] = await renewals("a");
    assert.equal(r1.status, "scheduled");
    assert.equal(r1.due_at.getTime(), (await sub("a")).current_period_end.getTime());
    assert.equal(r1.amount_minor, "12000000");
    await makeDue("a");

    // ikki parallel claim: bittasi oladi
    const c2 = await env.client("co_billing");
    await bill.query("BEGIN"); await c2.query("BEGIN");
    const g1 = await claim(bill), g2 = await claim(c2);
    await bill.query("COMMIT"); await c2.query("COMMIT");
    assert.deepEqual([g1.length, g2.length], [1, 0]);
    assert.equal(g1[0].o_invoice_id, r1.id);
    assert.equal(g1[0].o_attempt, 1);
    assert.ok(Buffer.isBuffer(g1[0].o_token_enc) && g1[0].o_key_id === "k1" && g1[0].o_pending_ext_id === null);
    assert.equal((await claim()).length, 0);                        // lease tugamagan

    // yechishdan oldin renewal_begin; worker yiqildi, lease tugadi → pending ext_id, karta qaytmaydi, urinish sanalmaydi
    assert.equal((await txn("renewal_begin", r1.id, "rcpt_1")).o_result, "created");
    assert.equal((await txn("txn_create", "payme", "merchant_x", r1.id, 12000000, new Date())).o_result, "invoice_closed");
    await m("UPDATE billing.invoices SET locked_until = now() - interval '1 second' WHERE id = $1", [r1.id]);
    const g3 = await claim();
    assert.equal(g3.length, 1);
    assert.deepEqual([g3[0].o_pending_ext_id, g3[0].o_token_enc, g3[0].o_attempt], ["rcpt_1", null, 1]);
    assert.equal(await one("SELECT billing.renewal_failed($1, 'card_declined', now() + interval '1 hour') AS r", [r1.id]), "pending");
    // provayder: to'langan → txn_perform; davr uzayadi, keyingi renewal rejalashtiriladi
    const cpe0 = (await sub("a")).current_period_end;
    assert.equal((await txn("txn_perform", "payme", "rcpt_1")).o_result, "performed");
    assert.equal((await inv(r1.id)).status, "paid");
    const cpe1 = (await sub("a")).current_period_end;
    assert.ok(cpe1 > cpe0);
    let rs = await renewals("a");
    assert.deepEqual(rs.map((x) => x.status), ["paid", "scheduled"]);
    assert.equal(rs[1].due_at.getTime(), cpe1.getTime());

    // xato yo'li: begin → cancel → renewal_failed → retry, obuna grace
    await makeDue("a");
    const [g4] = await claim();
    assert.equal((await txn("renewal_begin", g4.o_invoice_id, "rcpt_2")).o_result, "created");
    assert.equal((await txn("txn_cancel", "payme", "rcpt_2", -1)).o_result, "canceled");
    assert.equal(await one("SELECT billing.renewal_failed($1, 'card_declined', now() + interval '1 hour') AS r", [g4.o_invoice_id]), "retry");
    const sg = await sub("a");
    assert.equal(sg.status, "grace");
    assert.equal(sg.grace_until.getTime(), cpe1.getTime() + 7 * DAY);
    assert.equal((await ent("a")).max_devices, 3);                  // grace'da tarif limitlari saqlanadi
    assert.equal((await inv(g4.o_invoice_id)).last_error, "card_declined");

    // zaharli qator: attempts = 10 → failed, partiya to'xtamaydi
    await m("UPDATE billing.invoices SET attempts = 10, due_at = now() - interval '1 minute' WHERE id = $1", [g4.o_invoice_id]);
    assert.equal((await claim()).length, 0);
    assert.equal((await inv(g4.o_invoice_id)).status, "failed");

    // cancel_subscription: davr oxirida to'xtatish → kutilayotgan renewal void
    await paymeSubscribe("d");
    await saveCard("d");
    assert.deepEqual((await renewals("d")).map((x) => x.status), ["scheduled"]);
    assert.equal((await asUser("d", "SELECT billing.cancel_subscription(true) AS r"))[0].r, "applied");
    assert.deepEqual((await renewals("d")).map((x) => x.status), ["void"]);
    assert.equal((await sub("d")).cancel_at_period_end, true);
    assert.equal((await asUser("d", "SELECT billing.cancel_subscription(false) AS r"))[0].r, "applied");
    assert.deepEqual((await renewals("d")).map((x) => x.status), ["void", "scheduled"]);
    assert.equal((await asUser("b", "SELECT billing.cancel_subscription(true) AS r"))[0].r, "provider_managed");
    // yangilash processing paytida bekor qilindi → to'lov o'tsa ham cancel_at_period_end saqlanadi, keyingi renewal yo'q (security past-i)
    await makeDue("d");
    const [gd] = await claim();
    assert.equal((await txn("renewal_begin", gd.o_invoice_id, "rcpt_d1")).o_result, "created");
    assert.equal((await asUser("d", "SELECT billing.cancel_subscription(true) AS r"))[0].r, "applied");
    assert.equal((await txn("txn_perform", "payme", "rcpt_d1")).o_result, "performed");
    assert.equal((await sub("d")).cancel_at_period_end, true);
    assert.deepEqual((await renewals("d")).map((x) => x.status), ["void", "paid"]);
    assert.equal((await asUser("d", "SELECT billing.cancel_subscription(false) AS r"))[0].r, "applied");
    assert.deepEqual((await renewals("d")).map((x) => x.status), ["void", "paid", "scheduled"]);
    // suspended workspace → claim void qiladi, yechmaydi
    await m("UPDATE app.workspaces SET status = 'suspended', status_reason = 'abuse', status_changed_by_kind = 'operator' WHERE id = $1", [T.d.tenant]);
    await makeDue("d");
    assert.equal((await claim()).length, 0);
    assert.deepEqual((await renewals("d")).map((x) => x.status), ["void", "paid", "void"]);

    // delete_workspace: karta bekor, renewal void
    await paymeSubscribe("e");
    await saveCard("e");
    assert.equal((await asUser("e", "SELECT app.delete_workspace() AS r"))[0].r, true);
    assert.deepEqual((await renewals("e")).map((x) => x.status), ["void"]);
    assert.equal((await m("SELECT count(*)::int AS n FROM billing.payment_methods WHERE tenant_id = $1 AND revoked_at IS NULL", [T.e.tenant]))[0].n, 0);
    assert.equal((await sub("e")).payment_method_id, null);

    // QA BUG-2: o'chirilgan workspace — ochiq checkout void, Merchant check/perform rad, renewal'da olingan pul obunaga qo'llanmaydi
    await makeTenant("f");
    const fi = await createInvoice("f", "payme");
    assert.equal((await txn("txn_create", "payme", "f-1", fi, 12000000, new Date())).o_result, "created");
    assert.equal((await asUser("f", "SELECT app.delete_workspace() AS r"))[0].r, true);
    assert.equal((await inv(fi)).status, "void");
    assert.equal(await one("SELECT billing.txn_check('payme', $1, 12000000) AS r", [fi]), "invoice_closed");
    assert.equal((await txn("txn_create", "payme", "f-2", fi, 12000000, new Date())).o_result, "invoice_closed");
    const fp = await txn("txn_perform", "payme", "f-1");
    assert.deepEqual([fp.o_result, fp.o_state], ["invoice_closed", "created"]);
    assert.equal((await txn("txn_cancel", "payme", "f-1", 3)).o_result, "canceled");
    assert.deepEqual(await sub("f").then((x) => [x.status, x.plan]), ["free", "free"]);
    // renewal: begin'dan keyin workspace o'chirildi → perform qilinmaydi (invoice_closed), hub bekor qiladi
    await makeTenant("g");
    await paymeSubscribe("g");
    await saveCard("g");
    await makeDue("g");
    const [gg] = await claim();
    assert.equal((await txn("renewal_begin", gg.o_invoice_id, "rcpt_g1")).o_result, "created");
    const gEnd = (await sub("g")).current_period_end;
    assert.equal((await asUser("g", "SELECT app.delete_workspace() AS r"))[0].r, true);
    const gp = await txn("txn_perform", "payme", "rcpt_g1");
    assert.deepEqual([gp.o_result, gp.o_state], ["invoice_closed", "created"]);
    assert.equal((await sub("g")).current_period_end.getTime(), gEnd.getTime());
    assert.equal((await txn("txn_cancel", "payme", "rcpt_g1", 3)).o_result, "canceled");
    // claim'dan keyin o'chirildi → renewal_begin void qiladi, tranzaksiya yaratilmaydi
    await makeTenant("i");
    await paymeSubscribe("i");
    await saveCard("i");
    await makeDue("i");
    const [gi] = await claim();
    assert.equal((await asUser("i", "SELECT app.delete_workspace() AS r"))[0].r, true);
    assert.equal((await txn("renewal_begin", gi.o_invoice_id, "rcpt_i1")).o_result, "invoice_closed");
    assert.equal((await inv(gi.o_invoice_id)).status, "void");
    assert.equal((await txn("txn_get", "payme", "rcpt_i1")).o_result, "not_found");
    // MoR: o'chirilgan tenant obunasi hodisasi → event yoziladi, rejected
    await makeTenant("j");
    const ji = await createInvoice("j", "paddle", { currency: "USD" });
    assert.equal(await apply("evt_j1", new Date(), ji, "sub_J", "pro", "active"), "applied");
    assert.equal((await asUser("j", "SELECT app.delete_workspace() AS r"))[0].r, true);
    assert.equal(await apply("evt_j2", new Date(), null, "sub_J", "team", "active"), "rejected");
    assert.deepEqual((await m("SELECT tenant_id, result FROM billing.events WHERE event_id = 'evt_j2'"))[0], { tenant_id: T.j.tenant, result: "error" });
    assert.equal((await sub("j")).plan, "pro");

    // QA BUG-1: renewal refund'i — davr orqaga, scheduled renewal void, cancel_at_period_end (avtomatik yechish yo'q)
    await makeTenant("h");
    await paymeSubscribe("h");
    await saveCard("h");
    const hEnd0 = (await sub("h")).current_period_end;
    await makeDue("h");
    const [gh] = await claim();
    assert.equal((await txn("renewal_begin", gh.o_invoice_id, "rcpt_h1")).o_result, "created");
    assert.equal((await txn("txn_perform", "payme", "rcpt_h1")).o_result, "performed");
    assert.equal((await txn("txn_cancel", "payme", "rcpt_h1", 5)).o_result, "canceled");
    const sh = await sub("h");
    assert.equal(sh.status, "active");
    assert.equal(sh.current_period_end.getTime(), hEnd0.getTime());
    assert.equal(sh.cancel_at_period_end, true);
    assert.deepEqual((await renewals("h")).map((x) => x.status), ["refunded", "void"]);

    // DB-arch H1: retry kutib turganda qo'lda checkout to'landi → eski renewal void, yangi oxirga yangisi
    await makeTenant("k");
    await paymeSubscribe("k");
    await saveCard("k");
    await makeDue("k");
    const [gk] = await claim();
    await txn("renewal_begin", gk.o_invoice_id, "rcpt_k1");
    await txn("txn_cancel", "payme", "rcpt_k1", -1);
    assert.equal(await one("SELECT billing.renewal_failed($1, 'card_declined', now() + interval '1 hour') AS r", [gk.o_invoice_id]), "retry");
    assert.equal((await sub("k")).status, "grace");
    const km = await createInvoice("k", "payme");
    await txn("txn_create", "payme", "k-manual", km, 12000000, new Date());
    assert.equal((await txn("txn_perform", "payme", "k-manual")).o_result, "performed");
    const sk = await sub("k");
    assert.equal(sk.status, "active");
    const rk = await renewals("k");
    assert.deepEqual(rk.map((x) => x.status), ["void", "scheduled"]);
    assert.equal(rk[1].due_at.getTime(), sk.current_period_end.getTime());

    // DB-arch H2: claim'dan keyin karta bekor / obuna to'xtatildi / suspend → renewal_begin invoice_closed, void
    for (const [key, act] of [["l1", null],                             // karta bekor (pmId bilan, pastda)
      ["l2", (k) => asUser(k, "SELECT billing.cancel_subscription(true)")],
      ["l3", (k) => m("UPDATE app.workspaces SET status = 'suspended', status_reason = 'abuse', status_changed_by_kind = 'operator' WHERE id = $1", [T[k].tenant])]]) {
      await makeTenant(key);
      await paymeSubscribe(key);
      const pmId = await saveCard(key);
      const open = await createInvoice(key, "payme");                  // H3: suspended'da ochiq checkout to'lanmaydi
      await makeDue(key);
      const [gl] = await claim();
      if (key === "l1") await asUser(key, "SELECT billing.revoke_payment_method($1)", [pmId]);
      else await act(key);
      const rb = await txn("renewal_begin", gl.o_invoice_id, `rcpt_${key}`);
      assert.equal(rb.o_result, "invoice_closed", key);
      assert.equal((await inv(gl.o_invoice_id)).status, "void", key);
      assert.equal((await txn("txn_get", "payme", `rcpt_${key}`)).o_result, "not_found", key);
      if (key === "l3") {
        assert.equal(await one("SELECT billing.txn_check('payme', $1, 12000000) AS r", [open]), "invoice_closed");
        assert.equal((await txn("txn_create", "payme", "l3-co", open, 12000000, new Date())).o_result, "invoice_closed");
      }
    }

    // DB-arch I1: renewal_begin → suspend → txn_perform → invoice_closed va ops_alert (pul yechilgan bo'lishi mumkin)
    const listener = await env.client("co_billing");
    const alerts = [];
    listener.on("notification", (n) => { if (n.channel === "ops_alert") alerts.push(JSON.parse(n.payload)); });
    await listener.query("LISTEN ops_alert");
    await makeTenant("o");
    await paymeSubscribe("o");
    await saveCard("o");
    await makeDue("o");
    const [go] = await claim();
    assert.equal((await txn("renewal_begin", go.o_invoice_id, "rcpt_o1")).o_result, "created");
    await m("UPDATE app.workspaces SET status = 'suspended', status_reason = 'abuse', status_changed_by_kind = 'operator' WHERE id = $1", [T.o.tenant]);
    const po = await txn("txn_perform", "payme", "rcpt_o1");
    assert.deepEqual([po.o_result, po.o_state], ["invoice_closed", "created"]);
    for (let i = 0; i < 50 && !alerts.some((a) => a.ext_id === "rcpt_o1"); i++) await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(alerts.find((a) => a.ext_id === "rcpt_o1"),
      { kind: "billing.charged_closed", provider: "payme", ext_id: "rcpt_o1", tenant_id: T.o.tenant });
    // revoke tirik tranzaksiyali processing renewal'ni void qilmaydi (pul yo'lda)
    const pmO = (await m("SELECT id FROM billing.payment_methods WHERE tenant_id = $1 AND revoked_at IS NULL", [T.o.tenant]))[0].id;
    await m("UPDATE app.workspaces SET status = 'active', status_reason = NULL WHERE id = $1", [T.o.tenant]);
    await asUser("o", "SELECT billing.revoke_payment_method($1)", [pmO]);
    assert.equal((await inv(go.o_invoice_id)).status, "processing");

    // DB-arch M4: birinchi bog'lanish faqat active/trial'da — canceled hodisa invoice'ni yopmaydi
    await makeTenant("n");
    const ni = await createInvoice("n", "paddle", { currency: "USD" });
    assert.equal(await apply("evt_n1", new Date(), ni, "sub_N", "pro", "canceled"), "applied");
    assert.equal((await inv(ni)).status, "open");

    // karta faqat A ga yozilgan; revoke → renewal void
    assert.equal((await m("SELECT count(*)::int AS n FROM billing.payment_methods WHERE tenant_id = $1", [T.b.tenant]))[0].n, 0);
    assert.equal((await asUser("a", "SELECT billing.revoke_payment_method($1) AS r", [card]))[0].r, true);
    assert.equal((await sub("a")).payment_method_id, null);
  });
});
