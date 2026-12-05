"use strict";
// M-16a: ops sxemasi (docs/saas/db-schema.md §9, §9.7 17–23) — operator rollari, definer funksiyalar, hash-zanjirli audit,
// pending action + TOTP step, agent tokenlari, workspace holati. Haqiqiy Postgres kerak (pg-env.js).
const test = require("node:test");
const assert = require("node:assert");
const crypto = require("crypto");
const { SKIP, createTestDb } = require("./pg-env.js");
const { migrate, readMigrations } = require("../../hub/db/migrate.js");

const sha = (s) => crypto.createHash("sha256").update(String(s)).digest();
const tok = (label) => `${label}-${crypto.randomBytes(24).toString("hex")}`;   // ≥ 32 belgi, xom token

test("ops schema (postgres)", { skip: SKIP }, async (t) => {
  const env = await createTestDb(t, "co_ops_test");
  const { mig, db } = env;
  const ops = await env.client("co_ops");
  const q = async (sql, params) => (await ops.query(sql, params)).rows;
  const one = async (sql, params) => Object.values((await q(sql, params))[0])[0];
  const migOne = async (sql, params) => Object.values((await mig.query(sql, params)).rows[0])[0];
  const lastAudit = async () => (await mig.query("SELECT * FROM ops.audit ORDER BY id DESC LIMIT 1")).rows[0];

  await t.test("migrate 0001+0002 applies; second run is a no-op (idempotent)", async () => {
    assert.deepEqual(await migrate({ client: mig }), readMigrations().map((f) => f.file));
    assert.deepEqual(await migrate({ client: mig }), []);
  });

  // ── Fikstura: operatorlar, sessiyalar, tenantlar ──
  const O = {};                                     // operator → { id, email, session }
  const curStep = async () => Number(await migOne("SELECT floor(extract(epoch FROM now()) / 30)::bigint AS s"));
  // har chaqiruv uchun toza step: oyna ±1 bo'lgani uchun test oldingi step'ni tozalaydi (faqat test fiksturasi)
  const freshStep = async (op) => { await mig.query("UPDATE ops.operators SET totp_last_step = NULL, locked_until = NULL WHERE id = $1", [O[op].id]); return curStep(); };
  async function addOperator(key, role) {
    const id = await migOne("INSERT INTO ops.operators (email, role, totp_secret_enc) VALUES ($1, $2, $3) RETURNING id", [`${key}@ops.test`, role, crypto.randomBytes(48)]);
    O[key] = { id, email: `${key}@ops.test` };
  }
  async function directSession(key) {   // login oqimi alohida testda; qolganlarga sessiya to'g'ridan-to'g'ri (step-up bilan)
    const s = tok(`sess-${key}`);
    await mig.query("INSERT INTO ops.sessions (operator_id, token_hash, expires_at, stepup_at) VALUES ($1, $2, now() + interval '8 hours', now())", [O[key].id, sha(s)]);
    O[key].session = s;
  }
  const T = {};
  async function makeTenant(key) {
    const email = `${key}@cust.test`;
    const user = await db.withUser(null, async (tx) => (await tx.query("SELECT auth.upsert_user($1, true, 'email', $1) AS id", [email])).rows[0].id);
    const tenant = await db.withUser(user, async (tx) => (await tx.query("SELECT id FROM auth.user_workspaces()")).rows[0].id);
    await db.withUser(null, (tx) => tx.query("SELECT auth.pairing_start($1, $2, NULL)", [sha(`dev-${key}`), sha(`uc-${key}`)]));
    const device = await db.withUser(user, async (tx) => (await tx.query("SELECT auth.pairing_approve($1, $2) AS d", [sha(`uc-${key}`), tenant])).rows[0].d);
    await db.withUser(null, (tx) => tx.query("SELECT * FROM auth.pairing_poll($1, $2)", [sha(`dev-${key}`), sha(`tok-${key}`)]));
    await db.withTenant(tenant, user, async (tx) => {
      await tx.query("INSERT INTO app.guest_links (tenant_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 day')", [tenant, sha(`guest-${key}`)]);
      const office = (await tx.query("INSERT INTO app.offices (tenant_id, device_id, local_key) VALUES ($1, $2, 'main') RETURNING id", [tenant, device])).rows[0].id;
      await tx.query("INSERT INTO app.agents (tenant_id, office_id, agent_id, role_key, status) VALUES ($1, $2, 'a1', 'coder', 'idle')", [tenant, office]);
    });
    await db.withUser(null, (tx) => tx.query("SELECT auth.create_guest_session($1, $2, NULL, NULL)", [sha(`guest-${key}`), sha(`gs-${key}`)]));
    T[key] = { email, user, tenant, device };
  }

  await t.test("fixture: first owner via ops.bootstrap_owner (co_migrator, once); admin×2/viewer; tenants A/B", async () => {
    const ownerId = await migOne("SELECT ops.bootstrap_owner('Owner@ops.test', 'Bosh', $1) AS id", [crypto.randomBytes(48)]);
    O.owner = { id: ownerId, email: "owner@ops.test" };
    await assert.rejects(mig.query("SELECT ops.bootstrap_owner('x@ops.test', NULL, $1)", [crypto.randomBytes(48)]), /operators already exist/);
    const a = await lastAudit();
    assert.deepEqual([a.action, a.actor_kind, a.target_ref, a.meta.role], ["operator.add", "db", ownerId, "ops-owner"]);
    await addOperator("admin", "ops-admin");
    await addOperator("admin2", "ops-admin");
    await addOperator("viewer", "ops-viewer");
    for (const k of ["admin", "admin2", "viewer"]) await directSession(k);
    await makeTenant("a");
    await makeTenant("b");
  });

  await t.test("login: device-code + TOTP; session token once; wrong step / locked → denied", async () => {
    const dev = tok("dev"), uc = "ABCD-1234", sess = tok("sess-owner");
    assert.ok(await one("SELECT ops.login_start($1, $2, '100.64.0.1', 'laptop') AS id", [dev, uc]));
    assert.deepEqual(await q("SELECT * FROM ops.login_poll($1, $2, 'cli')", [dev, sess]), [{ status: "pending", operator_role: null }]);
    const real = await one("SELECT ops.login_totp_material($1, $2) AS m", [uc, O.owner.email]);
    assert.ok(Buffer.isBuffer(real) && real.length === 48);
    // noma'lum email yoki kod — bir xil shakldagi soxta ciphertext (email borligini aniqlab bo'lmaydi), barqaror
    const fakes = [];
    for (const [c, e] of [["WRONG-0000", O.owner.email], [uc, "nobody@ops.test"], [uc, "nobody@ops.test"]]) {
      fakes.push(await one("SELECT ops.login_totp_material($1, $2) AS m", [c, e]));
    }
    for (const f of fakes) assert.ok(Buffer.isBuffer(f) && f.length === real.length && !f.equals(real));
    assert.ok(fakes[1].equals(fakes[2]));
    const step = await freshStep("owner");
    assert.equal(await one("SELECT ops.login_approve($1, $2, $3, '100.64.0.1') AS r", [uc, O.owner.email, step + 2]), "denied");
    assert.equal(await one("SELECT ops.login_approve($1, $2, $3, '100.64.0.1') AS r", [uc, O.owner.email, step]), "ok");
    // qisqa sessiya tokeni — rad, kod iste'mol qilinmaydi
    assert.deepEqual(await q("SELECT * FROM ops.login_poll($1, 'short', 'cli')", [dev]), []);
    assert.deepEqual(await q("SELECT * FROM ops.login_poll($1, $2, 'cli')", [dev, sess]), [{ status: "consumed", operator_role: "ops-owner" }]);
    assert.deepEqual(await q("SELECT * FROM ops.login_poll($1, $2, 'cli')", [dev, tok("again")]), [{ status: "expired", operator_role: null }]);
    O.owner.session = sess;
    // 5 xato → 15 daqiqa blok
    const dev2 = tok("dev2"), uc2 = "WXYZ-9999";
    await one("SELECT ops.login_start($1, $2, NULL, NULL) AS id", [dev2, uc2]);
    for (let i = 0; i < 5; i++) assert.equal(await one("SELECT ops.login_fail($1, $2) AS r", [uc2, O.viewer.email]), "ok");
    assert.ok(await migOne("SELECT locked_until > now() AS l FROM ops.operators WHERE id = $1", [O.viewer.id]));
    const lockedM = await one("SELECT ops.login_totp_material($1, $2) AS m", [uc2, O.viewer.email]);
    assert.ok(Buffer.isBuffer(lockedM) && lockedM.length === 48);
    assert.equal(await migOne("SELECT totp_secret_enc = $2 AS same FROM ops.operators WHERE id = $1", [O.viewer.id, lockedM]), false);
    assert.equal(await one("SELECT ops.login_approve($1, $2, $3, NULL) AS r", [uc2, O.viewer.email, await curStep()]), "denied");
    await mig.query("UPDATE ops.operators SET locked_until = NULL WHERE id = $1", [O.viewer.id]);
  });

  // ── 17 + SA 1/2 ──
  await t.test("17. catalog: every ops function definer/co_opsdef/search_path; no PUBLIC, co_app (except hub_settings) or co_auth EXECUTE", async () => {
    const { rows: fns } = await mig.query(`
      SELECT p.oid::regprocedure::text AS f, p.proname AS name, p.prosecdef AS definer, pg_get_userbyid(p.proowner) AS owner,
             p.proconfig AS cfg,
             EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS public_exec,
             has_function_privilege('co_app', p.oid, 'EXECUTE') AS app_exec, has_function_privilege('co_auth', p.oid, 'EXECUTE') AS auth_exec,
             has_function_privilege('co_ops', p.oid, 'EXECUTE') AS ops_exec, has_function_privilege('co_maint', p.oid, 'EXECUTE') AS maint_exec,
             has_function_privilege('co_migrator', p.oid, 'EXECUTE') AS mig_exec
        FROM pg_proc p WHERE p.pronamespace = 'ops'::regnamespace`);
    assert.ok(fns.length >= 40, `ops funksiyalari: ${fns.length}`);
    for (const f of fns) {
      assert.equal(f.definer, true, f.f);
      assert.equal(f.owner, "co_opsdef", f.f);
      assert.deepEqual(f.cfg, ["search_path=pg_catalog, ops, pg_temp"], f.f);
      assert.equal(f.public_exec, false, f.f);
      assert.equal(f.auth_exec, false, f.f);
      assert.equal(f.app_exec, f.name === "hub_settings", f.f);
      // co_ops: faqat ommaviy funksiyalar (ichki _*, audit_append va hub_settings — yo'q)
      assert.equal(f.ops_exec, !f.name.startsWith("_") && !["audit_append", "hub_settings", "note_purge_skipped", "bootstrap_owner"].includes(f.name), f.f);
      assert.equal(f.mig_exec, f.name === "bootstrap_owner", f.f);
      // co_maint: faqat legal hold qaydi (audit_append emas)
      assert.equal(f.maint_exec, f.name === "note_purge_skipped", f.f);
    }
    const { rows: [r] } = await mig.query(`SELECT rolsuper, rolbypassrls, rolcanlogin,
        (SELECT count(*)::int FROM pg_class WHERE relowner = 'co_opsdef'::regrole) AS owns,
        (SELECT count(*)::int FROM pg_class WHERE relowner = 'co_ops'::regrole) + (SELECT count(*)::int FROM pg_proc WHERE proowner = 'co_ops'::regrole) AS ops_owns,
        pg_has_role('co_ops', 'co_opsdef', 'MEMBER') AS ops_member, pg_has_role('co_app', 'co_opsdef', 'MEMBER') AS app_member,
        pg_has_role('co_migrator', 'co_opsdef', 'USAGE') AS mig_inherits
        FROM pg_roles WHERE rolname = 'co_opsdef'`);
    assert.deepEqual(r, { rolsuper: false, rolbypassrls: false, rolcanlogin: false, owns: 0, ops_owns: 0, ops_member: false, app_member: false, mig_inherits: false });
    const { rows: tbl } = await mig.query("SELECT c.relname, c.relrowsecurity AND c.relforcerowsecurity AS rls FROM pg_class c WHERE c.relnamespace = 'ops'::regnamespace AND c.relkind = 'r'");
    assert.equal(tbl.length, 13);
    for (const x of tbl) assert.equal(x.rls, true, x.relname);
    // Default privileges: co_opsdef keyin yaratgan funksiya ham PUBLIC'ga ochilmaydi
    assert.equal(await migOne(`SELECT count(*)::int AS n FROM pg_default_acl d WHERE d.defaclrole = 'co_opsdef'::regrole AND d.defaclobjtype = 'f'
                                AND NOT EXISTS (SELECT 1 FROM aclexplode(d.defaclacl) a WHERE a.grantee = 0)`), 1);
  });

  // ── 18 + SA 3/4/6 ──
  await t.test("18. co_ops: no table privileges anywhere, no auth/app function EXECUTE; token hash instead of raw → denied", async () => {
    const { rows: [p] } = await mig.query(`
      SELECT count(*) FILTER (WHERE has_table_privilege('co_ops', c.oid, 'SELECT') OR has_table_privilege('co_ops', c.oid, 'INSERT')
                               OR has_table_privilege('co_ops', c.oid, 'UPDATE') OR has_table_privilege('co_ops', c.oid, 'DELETE')
                               OR has_table_privilege('co_ops', c.oid, 'TRUNCATE') OR has_table_privilege('co_ops', c.oid, 'REFERENCES')
                               OR has_table_privilege('co_ops', c.oid, 'TRIGGER'))::int AS bad,
             count(*)::int AS total
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname IN ('ops', 'app', 'auth', 'billing', 'meta') AND c.relkind IN ('r', 'p', 'v', 'm', 'S')`);
    assert.ok(p.total > 25);
    assert.equal(p.bad, 0);
    assert.equal(await migOne(`SELECT count(*)::int AS n FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                                WHERE n.nspname IN ('auth', 'app', 'billing') AND has_function_privilege('co_ops', p.oid, 'EXECUTE')`), 0);
    await assert.rejects(q("SELECT * FROM ops.audit"), /permission denied/);
    await assert.rejects(q("SELECT ops.audit_append('db', NULL, NULL, 'logout', NULL, NULL, NULL, NULL, 'ok', NULL)"), /permission denied/);
    // xesh xom token o'rniga — 'denied' (pass-the-hash yo'q), rad etilgan chaqiruv audit'da qoladi
    const hashHex = sha(O.admin.session).toString("hex");
    assert.deepEqual(await q("SELECT * FROM ops.tenant_list($1)", [hashHex]), []);
    assert.equal((await lastAudit()).result, "denied");
    assert.equal(await one("SELECT ops.totp_consume($1, $2) AS r", [hashHex, await curStep()]), "denied");
    assert.equal(await one("SELECT ops.set_kill_switch($1, true, false, 'x') AS r", ["\\x" + hashHex]), "denied");
    // log sozlamalari (bootstrap, superuser) — xom token log'ga tushmaydi
    const cfg = await migOne("SELECT setconfig FROM pg_db_role_setting WHERE setrole = 'co_ops'::regrole AND setdatabase = 0");
    for (const kv of ["log_parameter_max_length=0", "log_parameter_max_length_on_error=0", "log_min_duration_statement=-1", "log_statement=none"]) {
      assert.ok(cfg.includes(kv), `${kv}: ${cfg}`);
    }
    assert.ok(cfg.some((x) => /^auto_explain\.log_parameter_max_length=0$/.test(x)), cfg);
    await assert.rejects(q("SET log_parameter_max_length = 100"), /permission denied/);
  });

  // ── 19 + SA 5 ──
  await t.test("19. audit: co_opsdef UPDATE/DELETE/TRUNCATE denied; 2×50 parallel appends keep the chain; owner edit → verify points at that id", async () => {
    for (const sql of ["UPDATE ops.audit SET result = 'ok'", "DELETE FROM ops.audit", "TRUNCATE ops.audit", "UPDATE ops.audit_checkpoints SET exported_at = now()"]) {
      await mig.query("BEGIN; SET LOCAL ROLE co_opsdef");
      await assert.rejects(mig.query(sql), /permission denied/, sql);
      await mig.query("ROLLBACK");
    }
    const c2 = await env.client("co_ops");
    const run = (c, s) => (async () => { for (let i = 0; i < 50; i++) await c.query("SELECT * FROM ops.tenant_list($1, NULL, 1)", [s]); })();
    const before = Number(await migOne("SELECT count(*) AS n FROM ops.audit"));
    await Promise.all([run(ops, O.admin.session), run(c2, O.admin2.session)]);
    assert.equal(Number(await migOne("SELECT count(*) AS n FROM ops.audit")) - before, 100);
    assert.deepEqual(await q("SELECT ok, first_bad_id FROM ops.audit_verify($1)", [O.viewer.session]), [{ ok: true, first_bad_id: null }]);
    const victim = await migOne("SELECT id FROM ops.audit ORDER BY id OFFSET 20 LIMIT 1");
    await mig.query("UPDATE ops.audit SET result = CASE result WHEN 'ok' THEN 'denied' ELSE 'ok' END WHERE id = $1", [victim]);
    const v = await q("SELECT ok, first_bad_id FROM ops.audit_verify($1)", [O.viewer.session]);
    assert.deepEqual(v, [{ ok: false, first_bad_id: victim }]);
    await mig.query("UPDATE ops.audit SET result = CASE result WHEN 'ok' THEN 'denied' ELSE 'ok' END WHERE id = $1", [victim]);
    assert.equal((await q("SELECT ok FROM ops.audit_verify($1)", [O.viewer.session]))[0].ok, true);
    // qator o'chirilsa — keyingi qator topiladi
    const cp = await one("SELECT ops.audit_checkpoint($1) AS c", [O.owner.session]);
    assert.ok(cp);
    assert.equal(await one("SELECT ops.audit_checkpoint($1) AS c", [O.admin.session]), null);
  });

  // ── Agent tokenlari (21 uchun) ──
  const AG = {};
  await t.test("agent tokens: owner+step-up issues; ≤ 2 active per agent_key; rotate", async () => {
    AG.propose = tok("agent-p"); AG.read = tok("agent-r");
    assert.equal(await one("SELECT ops.agent_token_issue($1, 'support', $2, '{ops:read,ops:propose}', 'node-a') AS id", [O.admin.session, AG.propose]), null);
    AG.proposeId = await one("SELECT ops.agent_token_issue($1, 'support', $2, '{ops:read,ops:propose}', 'node-a') AS id", [O.owner.session, AG.propose]);
    AG.readId = await one("SELECT ops.agent_token_issue($1, 'reader', $2, '{ops:read}', 'node-a') AS id", [O.owner.session, AG.read]);
    assert.ok(AG.proposeId && AG.readId);
    // kill-switch / operator huquqini scope'ga yozib bo'lmaydi
    assert.equal(await one("SELECT ops.agent_token_issue($1, 'evil', $2, '{ops:kill}', 'node-a') AS id", [O.owner.session, tok("e")]), null);
    // rotatsiya: yangi token, eskisi 10 daqiqa yashaydi; ikkinchi rotatsiya (2 faol) — rad
    const newRead = tok("agent-r2");
    const rid = await one("SELECT ops.agent_token_rotate($1, 'node-a', $2) AS id", [AG.read, newRead]);
    assert.ok(rid);
    assert.equal(await one("SELECT ops.agent_token_rotate($1, 'node-a', $2) AS id", [newRead, tok("r3")]), null);
    assert.equal(await one("SELECT ops.agent_token_rotate($1, 'node-a', $2) AS id", [AG.read, tok("r4")]), null);
    assert.equal(await migOne("SELECT (revoked_at > now() + interval '9 minutes') AS r FROM ops.agent_tokens WHERE id = $1", [AG.readId]), true);
    AG.read = newRead;
  });

  // ── 20, 21, 22 + SA 6/7/8 ──
  const shownHash = async (id) => migOne("SELECT payload_hash FROM ops.pending_actions WHERE id = $1", [id]);
  const lastStep = async (op) => migOne("SELECT totp_last_step FROM ops.operators WHERE id = $1", [O[op].id]);

  await t.test("21. agent token: expired / revoked / other node / ops:read-only → propose denied", async () => {
    const propose = (token, node) => one("SELECT ops.propose_action($1, $2, 'tenant.revoke_tokens', $3, '{}', 'x', 'T-1') AS id", [token, node, T.b.tenant]);
    assert.equal(await propose(AG.propose, "node-b"), null);
    assert.equal(await propose(AG.read, "node-a"), null);
    assert.equal(await propose(sha(AG.propose).toString("hex"), "node-a"), null);
    const exp = tok("exp"), rev = tok("rev");
    const expId = await one("SELECT ops.agent_token_issue($1, 'exp', $2, '{ops:propose}', 'node-a', 1) AS id", [O.owner.session, exp]);
    await mig.query("UPDATE ops.agent_tokens SET created_at = now() - interval '2 hours', expires_at = now() - interval '1 hour' WHERE id = $1", [expId]);
    assert.equal(await propose(exp, "node-a"), null);
    const revId = await one("SELECT ops.agent_token_issue($1, 'rev', $2, '{ops:propose}', 'node-a') AS id", [O.owner.session, rev]);
    assert.ok(await propose(rev, "node-a"));
    assert.equal(await one("SELECT ops.agent_token_revoke($1, $2) AS r", [O.owner.session, revId]), "ok");
    assert.equal(await propose(rev, "node-a"), null);
    assert.equal(await migOne("SELECT count(*)::int AS n FROM ops.audit WHERE action = 'action.propose' AND actor_kind = 'agent' AND result = 'denied'"), 5);
    // revoke rotatsiya zanjirini to'liq bekor qiladi: X → Y, revoke(X) → Y ham ishlamaydi (security O'rta-1)
    const x = tok("chain-x"), y = tok("chain-y");
    const xId = await one("SELECT ops.agent_token_issue($1, 'chain', $2, '{ops:propose}', 'node-a') AS id", [O.owner.session, x]);
    assert.ok(await one("SELECT ops.agent_token_rotate($1, 'node-a', $2) AS id", [x, y]));
    assert.ok(await propose(y, "node-a"));
    assert.equal(await one("SELECT ops.agent_token_revoke($1, $2) AS r", [O.owner.session, xId]), "ok");
    assert.equal(await propose(y, "node-a"), null);
    assert.equal(await propose(x, "node-a"), null);
    assert.equal(await migOne("SELECT count(*)::int AS n FROM ops.agent_tokens WHERE agent_key = 'chain' AND (revoked_at IS NULL OR revoked_at > now())"), 0);
    // zanjirning mutlaq muddati — 7 kun: undan keyin rotatsiya rad, ops-owner qayta beradi
    const z = tok("chain-z");
    const zId = await one("SELECT ops.agent_token_issue($1, 'old', $2, '{ops:read}', 'node-a') AS id", [O.owner.session, z]);
    await mig.query("UPDATE ops.agent_tokens SET root_issued_at = now() - interval '7 days 1 minute' WHERE id = $1", [zId]);
    assert.equal(await one("SELECT ops.agent_token_rotate($1, 'node-a', $2) AS id", [z, tok("z2")]), null);
    await mig.query("UPDATE ops.agent_tokens SET root_issued_at = now() - interval '6 days 23 hours' WHERE id = $1", [zId]);
    const z2 = await one("SELECT ops.agent_token_rotate($1, 'node-a', $2) AS id", [z, tok("z3")]);
    assert.ok(z2);
    // yangi token zanjir boshini meros oladi va muddati zanjirdan oshmaydi
    assert.equal(await migOne("SELECT (t.root_issued_at = o.root_issued_at AND t.expires_at <= o.root_issued_at + interval '7 days') AS ok FROM ops.agent_tokens t JOIN ops.agent_tokens o ON o.id = t.rotated_from WHERE t.id = $1", [z2]), true);
  });

  await t.test("20. pending: wrong hash / reused / out-of-window step → denied, last_step unchanged; expired; 2 parallel approves → one", async () => {
    const id = await one("SELECT ops.propose_action($1, 'node-a', 'workspace.set_status', $2, $3, 'ishonchsiz matn <b>', 'TICKET-1') AS id",
      [AG.propose, T.a.tenant, { status: "suspended", reason_code: "abuse" }]);
    assert.ok(id);
    // payload_hash klient emas, funksiya hisoblaydi
    assert.deepEqual(await shownHash(id), await migOne("SELECT sha256(convert_to(jsonb_build_array('workspace.set_status', $1::uuid, $2::jsonb)::text, 'UTF8')) AS h",
      [T.a.tenant, { status: "suspended", reason_code: "abuse" }]));
    // noto'g'ri payload (kalitlar / holat-sabab mosligi) — rad
    assert.equal(await one("SELECT ops.propose_action($1, 'node-a', 'workspace.set_status', $2, $3, NULL, 'T-2') AS id", [AG.propose, T.a.tenant, { status: "suspended", reason_code: "billing" }]), null);
    assert.equal(await one("SELECT ops.propose_action($1, 'node-a', 'kill_switch.set', NULL, '{}', NULL, 'T-2') AS id", [AG.propose]), null);
    const good = await shownHash(id);
    const step = await freshStep("admin");
    const approve = (op, h, st, pid = id) => one("SELECT ops.approve_action($1, $2, $3, $4) AS r", [O[op].session, pid, h, st]);
    assert.equal(await approve("admin", sha("other"), step), "denied");
    assert.equal(await lastStep("admin"), null);
    for (const st of [step + 2, step - 2, step + 100]) {
      assert.equal(await approve("admin", good, st), "denied", `step ${st - step}`);
      assert.equal(await lastStep("admin"), null);
    }
    // ishlatilgan step — qayta ishlatib bo'lmaydi
    assert.equal(await one("SELECT ops.totp_consume($1, $2) AS r", [O.admin.session, step]), "ok");
    assert.equal(await approve("admin", good, step), "denied");
    assert.equal(Number(await lastStep("admin")), step);
    // viewer tasdiqlay olmaydi; agent tokeni sessiya o'rnida — rad
    assert.equal(await approve("viewer", good, await freshStep("viewer")), "denied");
    assert.equal(await one("SELECT ops.set_workspace_status($1, $2, 'suspended', 'abuse', 'T') AS r", [AG.propose, T.a.tenant]), "denied");
    assert.equal(await one("SELECT ops.set_kill_switch($1, true, false, 'x') AS r", [AG.propose]), "denied");
    // muddati o'tgan taklif
    const old = await one("SELECT ops.propose_action($1, 'node-a', 'tenant.revoke_tokens', $2, '{}', NULL, 'T-3') AS id", [AG.propose, T.b.tenant]);
    await mig.query("UPDATE ops.pending_actions SET created_at = now() - interval '2 days', expires_at = now() - interval '1 day' WHERE id = $1", [old]);
    assert.equal(await approve("admin", await shownHash(old), await freshStep("admin"), old), "denied");

    // suspended'dan oldin: tasdiqlangan (iste'mol qilinmagan) juftlash va ochiq taklif — suspended ularni bekor qiladi
    await mig.query("UPDATE app.entitlements SET value = 5 WHERE tenant_id = $1 AND key IN ('max_devices', 'seats')", [T.a.tenant]);
    await db.withUser(null, (tx) => tx.query("SELECT auth.pairing_start($1, $2, NULL)", [sha("dev-a2"), sha("uc-a2")]));
    assert.ok(await db.withUser(T.a.user, async (tx) => (await tx.query("SELECT auth.pairing_approve($1, $2) AS d", [sha("uc-a2"), T.a.tenant])).rows[0].d));
    await db.withTenant(T.a.tenant, T.a.user, (tx) => tx.query("INSERT INTO app.invitations (tenant_id, email, role, token_hash) VALUES ($1, 'inv@cust.test', 'viewer', $2)", [T.a.tenant, sha("inv-a")]));
    // SA 7: suspended → NOTIFY ops_tenant_status (commit'dan keyin)
    const listener = await env.client("co_app");
    const notes = [];
    listener.on("notification", (n) => notes.push(n));
    await listener.query("LISTEN ops_tenant_status");
    // ikki parallel tasdiq (ikki admin, har biri o'z step'i bilan) → bittasi
    const [s1, s2] = [await freshStep("admin"), await freshStep("admin2")];
    const c2 = await env.client("co_ops");
    const res = await Promise.all([
      ops.query("SELECT ops.approve_action($1, $2, $3, $4) AS r", [O.admin.session, id, good, s1]),
      c2.query("SELECT ops.approve_action($1, $2, $3, $4) AS r", [O.admin2.session, id, good, s2]),
    ]);
    assert.deepEqual(res.map((r) => r.rows[0].r).sort(), ["denied", "ok"]);
    assert.equal(await migOne("SELECT status FROM ops.pending_actions WHERE id = $1", [id]), "executed");
    await new Promise((r) => setTimeout(r, 300));
    assert.deepEqual(notes.map((n) => [n.channel, n.payload]), [["ops_tenant_status", T.a.tenant]]);
    assert.equal(await migOne("SELECT status || '/' || status_reason || '/' || status_changed_by_kind AS s FROM app.workspaces WHERE id = $1", [T.a.tenant]), "suspended/abuse/operator");
    assert.equal(await migOne("SELECT self_approved FROM ops.pending_actions WHERE id = $1", [id]), false);
  });

  await t.test("22. status: suspended → device/guest resolve empty, tokens revoked, tenant audit 'operator'; owner set_paused rules; co_app cannot write status", async () => {
    const anon = (sql, params) => db.withUser(null, async (tx) => (await tx.query(sql, params)).rows);
    assert.deepEqual(await anon("SELECT * FROM auth.resolve_device($1)", [sha("tok-a")]), []);
    assert.deepEqual(await anon("SELECT * FROM auth.resolve_guest_link($1)", [sha("guest-a")]), []);
    assert.deepEqual(await anon("SELECT * FROM auth.resolve_session($1)", [sha("gs-a")]), []);
    assert.equal(await migOne("SELECT count(*)::int AS n FROM app.devices WHERE tenant_id = $1 AND revoked_at IS NULL", [T.a.tenant]), 0);
    assert.equal(await migOne("SELECT count(*)::int AS n FROM app.audit_log WHERE tenant_id = $1 AND actor_type = 'operator' AND action = 'workspace.status' AND meta->>'status' = 'suspended'", [T.a.tenant]), 1);
    assert.equal(await anon("SELECT auth.create_guest_session($1, $2, NULL, NULL) AS s", [sha("guest-a"), sha("gs-a2")]).then((r) => r[0].s), null);
    // suspended yangi kirishni ham bloklaydi: tasdiqlangan juftlash bekor (token berilmaydi), taklif bekor, yangi juftlash/qabul — rad
    assert.deepEqual(await anon("SELECT status, device_id FROM auth.pairing_poll($1, $2)", [sha("dev-a2"), sha("tok-a2")]), [{ status: "denied", device_id: null }]);
    assert.equal(await migOne("SELECT count(*)::int AS n FROM app.invitations WHERE tenant_id = $1 AND revoked_at IS NULL AND accepted_at IS NULL", [T.a.tenant]), 0);
    await anon("SELECT auth.pairing_start($1, $2, NULL)", [sha("dev-a3"), sha("uc-a3")]);
    await assert.rejects(db.withUser(T.a.user, (tx) => tx.query("SELECT auth.pairing_approve($1, $2)", [sha("uc-a3"), T.a.tenant])), /not allowed/);
    const invUser = await anon("SELECT auth.upsert_user('inv@cust.test', true, 'email', 'inv@cust.test') AS id").then((r) => r[0].id);
    await mig.query("UPDATE app.invitations SET revoked_at = NULL WHERE token_hash = $1", [sha("inv-a")]);   // taklif ochiq bo'lsa ham
    assert.equal(await db.withUser(invUser, async (tx) => (await tx.query("SELECT auth.accept_invitation($1) AS t", [sha("inv-a")])).rows[0].t), null);
    assert.equal(await migOne("SELECT count(*)::int AS n FROM app.memberships WHERE tenant_id = $1 AND user_id = $2", [T.a.tenant, invUser]), 0);
    // foydalanuvchi workspace'ni holat bilan ko'radi
    const ws = await db.withUser(T.a.user, async (tx) => (await tx.query("SELECT id, status FROM auth.user_workspaces()")).rows);
    assert.deepEqual(ws, [{ id: T.a.tenant, status: "suspended" }]);
    // B faol — ta'sir yo'q
    assert.equal((await anon("SELECT * FROM auth.resolve_device($1)", [sha("tok-b")]))[0].workspace_status, "active");
    // suspended tenantda co_app faqat o'qiydi (security O'rta-2)
    const writes = async (tenant, user) => {
      const r = await db.withTenant(tenant, user, async (tx) => ({
        read: Number((await tx.query("SELECT count(*) AS n FROM app.guest_links")).rows[0].n),
        upd: (await tx.query("UPDATE app.guest_links SET revoked_at = revoked_at")).rowCount,
        del: (await tx.query("DELETE FROM app.guest_link_offices")).rowCount,
      }));
      const ins = await db.withTenant(tenant, user, (tx) => tx.query("INSERT INTO app.guest_links (tenant_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 hour')", [tenant, sha(tok("gl"))]))
        .then(() => "ok", (e) => e.message);
      return { ...r, ins };
    };
    const wa = await writes(T.a.tenant, T.a.user);
    assert.match(wa.ins, /row-level security policy "status_no_insert"/);
    assert.deepEqual({ ...wa, ins: null }, { read: 1, upd: 0, del: 0, ins: null });
    // suspended: hub snapshot'i (agents/devices) ham rad; audit esa hech qachon bloklanmaydi
    const hubWrites = (tenant) => db.withTenant(tenant, null, async (tx) => ({
      agents: (await tx.query("UPDATE app.agents SET status = 'busy', updated_at = now()")).rowCount,
      devices: (await tx.query("UPDATE app.devices SET last_seen_at = now(), connector_version = '1.2.3'")).rowCount,
      audit: (await tx.query("INSERT INTO app.audit_log (tenant_id, actor_type, action) VALUES ($1, 'system', 'session.open')", [tenant])).rowCount,
    }));
    assert.deepEqual(await hubWrites(T.a.tenant), { agents: 0, devices: 0, audit: 1 });
    // co_app holat ustunlariga yoza olmaydi
    await assert.rejects(db.withTenant(T.a.tenant, T.a.user, (tx) => tx.query("UPDATE app.workspaces SET status = 'active', status_reason = NULL WHERE id = $1", [T.a.tenant])), /permission denied/);
    // Owner suspended'dan o'zi chiqa olmaydi
    const paused = (tenant, user, v) => db.withTenant(tenant, user, async (tx) => (await tx.query("SELECT app.set_paused($1) AS r", [v])).rows[0].r);
    assert.equal(await paused(T.a.tenant, T.a.user, false), "denied");
    assert.equal(await paused(T.a.tenant, T.a.user, true), "denied");
    assert.equal(await migOne("SELECT status FROM app.workspaces WHERE id = $1", [T.a.tenant]), "suspended");
    // B: Owner pauza qiladi (customer_request) va ochadi; boshqa foydalanuvchi — rad
    assert.equal(await paused(T.b.tenant, T.a.user, true), "denied");
    assert.equal(await paused(T.b.tenant, T.b.user, true), "ok");
    assert.equal(await migOne("SELECT status || '/' || status_reason || '/' || status_changed_by_kind AS s FROM app.workspaces WHERE id = $1", [T.b.tenant]), "paused/customer_request/owner");
    assert.equal((await anon("SELECT * FROM auth.resolve_device($1)", [sha("tok-b")]))[0].workspace_status, "paused");
    // paused: mehmon havolasi (yangi kirish) — rad; connector snapshot'i va audit — o'tadi
    assert.match((await writes(T.b.tenant, T.b.user)).ins, /row-level security/);
    assert.deepEqual(await hubWrites(T.b.tenant), { agents: 1, devices: 1, audit: 1 });
    assert.equal(await paused(T.b.tenant, T.b.user, false), "ok");
    assert.equal(await migOne("SELECT status || coalesce(status_reason, '-') AS s FROM app.workspaces WHERE id = $1", [T.b.tenant]), "active-");
    assert.equal((await writes(T.b.tenant, T.b.user)).ins, "ok");
    // co_opsdef tenant audit'ga faqat actor_type = 'operator' yoza oladi
    await mig.query("BEGIN; SET LOCAL ROLE co_opsdef");
    await assert.rejects(mig.query("INSERT INTO app.audit_log (tenant_id, actor_type, action) VALUES ($1, 'user', 'workspace.status')", [T.b.tenant]), /row-level security/);
    await mig.query("ROLLBACK");
    await mig.query("BEGIN; SET LOCAL ROLE co_opsdef");
    await assert.rejects(mig.query("SELECT name FROM app.devices"), /permission denied/);   // qurilma nomi — yo'q
    await mig.query("ROLLBACK");
    // operator qayta faollashtiradi (to'g'ridan-to'g'ri, admin + step-up)
    assert.equal(await one("SELECT ops.set_workspace_status($1, $2, 'active', NULL, 'T-9') AS r", [O.admin.session, T.a.tenant]), "ok");
    assert.equal(await migOne("SELECT status FROM app.workspaces WHERE id = $1", [T.a.tenant]), "active");
    // step-up eskirgan bo'lsa — rad
    await mig.query("UPDATE ops.sessions SET stepup_at = now() - interval '16 minutes' WHERE token_hash = $1", [sha(O.admin.session)]);
    assert.equal(await one("SELECT ops.set_workspace_status($1, $2, 'suspended', 'legal', 'T-10') AS r", [O.admin.session, T.a.tenant]), "denied");
  });

  await t.test("SA 8. self-approval: admin proposes and approves own with step-up → self_approved; viewer cannot propose", async () => {
    assert.equal(await one("SELECT ops.propose_action($1, NULL, 'tenant.revoke_tokens', $2, '{}', NULL, 'T-11') AS id", [O.viewer.session, T.b.tenant]), null);
    // ticket ixtiyoriy; berilsa formati tekshiriladi; payload'da yo'q kalit — rad (fail-closed)
    assert.ok(await one("SELECT ops.propose_action($1, NULL, 'tenant.revoke_tokens', $2, '{}', NULL, NULL) AS id", [O.admin.session, T.b.tenant]));
    assert.equal(await one("SELECT ops.propose_action($1, NULL, 'tenant.revoke_tokens', $2, '{}', NULL, 'bad ticket!') AS id", [O.admin.session, T.b.tenant]), null);
    assert.equal(await one("SELECT ops.propose_action($1, NULL, 'banner.set', NULL, $2, NULL, NULL) AS id", [O.admin.session, { message: "x" }]), null);
    assert.equal(await one("SELECT ops.propose_action($1, NULL, 'workspace.set_status', $2, $3, NULL, NULL) AS id", [O.admin.session, T.b.tenant, { reason_code: "abuse" }]), null);
    const id = await one("SELECT ops.propose_action($1, NULL, 'banner.set', NULL, $2, NULL, 'T-12') AS id", [O.admin2.session, { level: "warn", message: "Texnik ishlar 22:00" }]);
    assert.ok(id);
    assert.equal(await one("SELECT ops.approve_action($1, $2, $3, $4) AS r", [O.admin2.session, id, await shownHash(id), await freshStep("admin2")]), "ok");
    assert.equal(await migOne("SELECT self_approved FROM ops.pending_actions WHERE id = $1", [id]), true);
    const a = await lastAudit();
    assert.deepEqual([a.action, a.result, a.meta.self_approved], ["action.approve", "ok", true]);
    const hs = await env.appPool.query("SELECT ops.hub_settings() AS s");
    assert.deepEqual(hs.rows[0].s.banners.map((b) => b.message), ["Texnik ishlar 22:00"]);
    // reject
    const rid = await one("SELECT ops.propose_action($1, NULL, 'tenant.revoke_tokens', $2, '{}', NULL, 'T-13') AS id", [O.admin.session, T.b.tenant]);
    assert.equal(await one("SELECT ops.reject_action($1, $2) AS r", [O.viewer.session, rid]), "denied");
    assert.equal(await one("SELECT ops.reject_action($1, $2) AS r", [O.admin.session, rid]), "ok");
    assert.equal(await one("SELECT ops.reject_action($1, $2) AS r", [O.admin.session, rid]), "denied");
  });

  await t.test("23. emergency kill-switch only turns on; viewer cannot find by email; last ops-owner cannot be demoted/disabled", async () => {
    const settings = async () => (await env.appPool.query("SELECT ops.hub_settings() AS s")).rows[0].s;
    const v0 = (await settings()).version;
    assert.equal(await one("SELECT ops.emergency_kill_switch('incident #1') AS r"), "ok");
    let s = await settings();
    assert.equal(s.remote_write_off, true);
    assert.ok(s.version > v0);
    const a = await lastAudit();
    assert.deepEqual([a.action, a.actor_kind, a.target_ref], ["kill_switch.emergency", "db", "co_ops"]);
    assert.equal(await one("SELECT ops.emergency_kill_switch('again') AS r"), "ok");
    assert.equal((await settings()).remote_write_off, true);
    assert.equal(await one("SELECT ops.set_kill_switch($1, false, false, NULL) AS r", [O.admin.session]), "denied");
    assert.equal(await one("SELECT ops.set_kill_switch($1, false, false, NULL) AS r", [O.owner.session]), "ok");
    assert.equal((await settings()).remote_write_off, false);
    // email bo'yicha qidiruv: viewer — rad, admin — workspace id'lari
    assert.deepEqual(await q("SELECT * FROM ops.tenant_find_by_email($1, $2)", [O.viewer.session, T.a.email]), []);
    assert.equal((await lastAudit()).result, "denied");
    assert.deepEqual((await q("SELECT * FROM ops.tenant_find_by_email($1, $2) AS id", [O.admin.session, T.a.email.toUpperCase()])).map((r) => r.id), [T.a.tenant]);
    assert.equal((await lastAudit()).meta.email, undefined);
    // oxirgi ops-owner
    assert.equal(await one("SELECT ops.operator_set_role($1, $2, 'ops-admin') AS r", [O.owner.session, O.owner.id]), "denied");
    assert.equal(await one("SELECT ops.operator_disable($1, $2) AS r", [O.owner.session, O.owner.id]), "denied");
    const o2 = await one("SELECT ops.operator_add($1, 'owner2@ops.test', 'Ikkinchi', 'ops-owner', $2) AS id", [O.owner.session, crypto.randomBytes(32)]);
    assert.ok(o2);
    assert.equal(await one("SELECT ops.operator_add($1, 'x@ops.test', NULL, 'ops-owner', $2) AS id", [O.admin.session, crypto.randomBytes(32)]), null);
    assert.equal(await one("SELECT ops.operator_set_role($1, $2, 'ops-admin') AS r", [O.owner.session, o2]), "ok");
    assert.equal(await one("SELECT ops.operator_set_role($1, $2, 'ops-owner') AS r", [O.owner.session, o2]), "ok");
    assert.equal(await one("SELECT ops.operator_disable($1, $2) AS r", [O.owner.session, O.owner.id]), "ok");
    // o'chirilgan operatorning sessiyasi endi ishlamaydi
    assert.deepEqual(await q("SELECT * FROM ops.tenant_list($1)", [O.owner.session]), []);
  });

  await t.test("reads: tenant_get returns metadata only; tenant_list/version_distribution/pending_list/audit_query audited", async () => {
    const [g] = await q("SELECT * FROM ops.tenant_get($1, $2)", [O.viewer.session, T.b.tenant]);
    assert.equal(g.id, T.b.tenant);
    assert.equal(Number(g.devices), 1);
    assert.equal(Number(g.members), 1);
    assert.ok(!("email" in g) && !("last_ip" in g));
    const n0 = Number(await migOne("SELECT count(*) AS n FROM ops.audit"));
    assert.ok((await q("SELECT * FROM ops.tenant_list($1, 'active')", [O.viewer.session])).length >= 2);
    await q("SELECT * FROM ops.version_distribution($1)", [O.viewer.session]);
    await q("SELECT * FROM ops.pending_list($1)", [O.viewer.session]);
    assert.ok((await q("SELECT * FROM ops.audit_query($1, $2, 10)", [O.viewer.session, T.a.tenant])).length >= 1);
    assert.equal(Number(await migOne("SELECT count(*) AS n FROM ops.audit")) - n0, 4);
    assert.equal(await one("SELECT ops.logout($1) AS r", [O.viewer.session]), "ok");
    assert.deepEqual(await q("SELECT * FROM ops.tenant_list($1)", [O.viewer.session]), []);
    assert.deepEqual(await q("SELECT ok FROM ops.audit_verify($1)", [O.admin.session]), [{ ok: true }]);
  });

  await t.test("legal hold: suspended + deleted workspace is not purged (audit + ops_alert); after unsuspend it is", async () => {
    const B = T.b;
    assert.equal(await one("SELECT ops.set_workspace_status($1, $2, 'suspended', 'legal', 'LEGAL-1') AS r", [O.admin2.session, B.tenant]), "ok");
    // Owner suspended workspace'ni o'chira oladi (30 kun)
    assert.equal(await db.withTenant(B.tenant, B.user, async (tx) => (await tx.query("SELECT app.delete_workspace() AS r")).rows[0].r), true);
    await mig.query("UPDATE app.workspaces SET deleted_at = now() - interval '31 days', purge_after = now() - interval '1 day' WHERE id = $1", [B.tenant]);
    const listener = await env.client("co_app");
    const notes = [];
    listener.on("notification", (n) => notes.push(n));
    await listener.query("LISTEN ops_alert");
    const purge = () => db.withTenant(B.tenant, null, async (tx) => (await tx.query("SELECT app.purge_workspace() AS r")).rows[0].r);
    assert.equal(await purge(), false);
    assert.equal(await migOne("SELECT count(*)::int AS n FROM app.workspaces WHERE id = $1", [B.tenant]), 1);
    const a = await lastAudit();
    assert.deepEqual([a.action, a.actor_kind, a.target_tenant_id, a.result], ["purge.legal_hold", "system", B.tenant, "ok"]);
    await new Promise((r) => setTimeout(r, 300));
    assert.deepEqual(notes.map((n) => [n.channel, JSON.parse(n.payload)]), [["ops_alert", { kind: "purge.legal_hold", tenant_id: B.tenant }]]);
    // co_maint audit_append'ni chaqira olmaydi; note_purge_skipped faol tenant uchun hech narsa yozmaydi
    assert.equal(await migOne("SELECT has_function_privilege('co_maint', 'ops.audit_append(text,uuid,uuid,text,uuid,text,text,text,text,inet,jsonb)', 'EXECUTE') AS x"), false);
    assert.equal(await one("SELECT ops.set_workspace_status($1, $2, 'active', NULL, 'LEGAL-2') AS r", [O.admin2.session, B.tenant]), "ok");
    assert.equal(await purge(), true);
    assert.equal(await migOne("SELECT count(*)::int AS n FROM app.workspaces WHERE id = $1", [B.tenant]), 0);
    assert.deepEqual(await q("SELECT ok FROM ops.audit_verify($1)", [O.admin2.session]), [{ ok: true }]);
  });
});
