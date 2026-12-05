"use strict";
// M-1b: SaaS hub DB — migratsiya runner'i va ikki tenant kesishma testlari (docs/saas/db-schema.md §5, §6 1–10).
// Haqiqiy Postgres kerak: CO_TEST_PG_ADMIN_URL (superuser, masalan postgres://postgres:pw@127.0.0.1:7845/postgres).
// O'zgaruvchi yo'q bo'lsa testlar o'tkazib yuboriladi. Konteyner bilan: npm run test:hub-db (tools/hub-db-test.sh).
// Har yurgizishda co_m1b_test bazasi qaytadan yaratiladi; rollar (klaster darajasi) bootstrap.sql bilan.
const test = require("node:test");
const assert = require("node:assert");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ADMIN_URL = process.env.CO_TEST_PG_ADMIN_URL;
const SKIP = ADMIN_URL ? false : "CO_TEST_PG_ADMIN_URL berilmagan (npm run test:hub-db)";
const DB = "co_m1b_test";

const { migrate, bootstrap, readMigrations, plan, MIGRATIONS_DIR } = require("../../hub/db/migrate.js");
const { createDb } = require("../../hub/db/tenant.js");

const h = (s) => crypto.createHash("sha256").update(String(s)).digest();
const rnd = () => crypto.randomBytes(32);

function urlFor(user, password, db = DB) {
  const u = new URL(ADMIN_URL);
  u.username = user; u.password = password; u.pathname = `/${db}`;
  return u.toString();
}

// ── runner: DB'siz birlik testlari ───────────────────────────────────────────────────────────────────────────────────
test("plan: applied file changed / missing / out-of-order → error; otherwise pending list", () => {
  const files = readMigrations(MIGRATIONS_DIR);
  assert.ok(files.length >= 1 && files[0].file === "0001_init.sql");
  const f = files[0];
  assert.deepEqual(plan(files, []).map((x) => x.file), files.map((x) => x.file));
  assert.deepEqual(plan(files, files.map(({ version, name, sha256 }) => ({ version, name, sha256 }))), []);
  assert.throws(() => plan(files, [{ version: f.version, name: f.name, sha256: "0".repeat(64) }]), /o'zgargan/);
  assert.throws(() => plan(files, [{ version: 9999, name: "x", sha256: "0" }]), /fayli yo'q/);
  const extra = [...files, { version: 1, name: "late", file: "0000_late.sql", sha256: "x" }];
  extra[extra.length - 1].version = 0;
  assert.throws(() => plan(extra, [{ version: f.version, name: f.name, sha256: f.sha256 }]), /eski raqamli/);
});

test("withTenant: rejects non-uuid tenant/user and missing tenant before touching the pool", async () => {
  const pool = { connect() { throw new Error("pool'ga tegmasligi kerak"); } };
  const db = createDb(pool);
  await assert.rejects(db.withTenant("x' OR 1=1", null, async () => {}), /uuid emas/);
  await assert.rejects(db.withTenant(null, null, async () => {}), /majburiy/);
  await assert.rejects(db.withUser("not-a-uuid", async () => {}), /uuid emas/);
});

// ── DB testlari ──────────────────────────────────────────────────────────────────────────────────────────────────────
test("hub DB (postgres)", { skip: SKIP }, async (t) => {
  const { Client, Pool } = require("pg");
  const admin = new Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${DB}`);
  await admin.end();

  const adminDb = new Client({ connectionString: urlFor(new URL(ADMIN_URL).username, decodeURIComponent(new URL(ADMIN_URL).password)) });
  await adminDb.connect();
  const migPw = crypto.randomBytes(12).toString("hex"), appPw = crypto.randomBytes(12).toString("hex");
  await bootstrap({ client: adminDb });
  await bootstrap({ client: adminDb }); // qayta yuritish xavfsiz
  await adminDb.query(`ALTER ROLE co_migrator PASSWORD '${migPw}'; ALTER ROLE co_app PASSWORD '${appPw}'`);

  const mig = new Client({ connectionString: urlFor("co_migrator", migPw) });
  await mig.connect();
  const appPool = new Pool({ connectionString: urlFor("co_app", appPw), max: 6 });
  const db = createDb(appPool);
  const clients = [];
  const rawApp = async () => { const c = new Client({ connectionString: urlFor("co_app", appPw) }); await c.connect(); clients.push(c); return c; };
  t.after(async () => {
    for (const c of clients) await c.end().catch(() => {});
    await appPool.end(); await mig.end(); await adminDb.end();
  });

  // ── 0. Migratsiya: toza o'tadi, ikkinchi marta hech narsa qilmaydi ──
  await t.test("migrate: applies on empty DB, second run is a no-op; superuser refused; changed file stops runner", async () => {
    assert.deepEqual(await migrate({ client: mig }), ["0001_init.sql"]);
    assert.deepEqual(await migrate({ client: mig }), []);
    const { rows } = await mig.query("SELECT version, name, length(sha256) AS l FROM meta.schema_migrations");
    assert.deepEqual(rows, [{ version: 1, name: "init", l: 64 }]);
    await assert.rejects(migrate({ client: adminDb }), /superuser/);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "co-mig-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.writeFileSync(path.join(dir, "0001_init.sql"), fs.readFileSync(path.join(MIGRATIONS_DIR, "0001_init.sql"), "utf8") + "\n-- o'zgardi\n");
    fs.writeFileSync(path.join(dir, "0002_next.sql"), "CREATE TABLE app.should_not_exist (x int);");
    await assert.rejects(migrate({ client: mig, dir }), /o'zgargan/);
    const { rows: [r] } = await mig.query("SELECT to_regclass('app.should_not_exist') AS t");
    assert.equal(r.t, null);
  });

  // ── Fikstura: ikki tenant, bir xil local_key / agent_id ──
  const fx = {};
  const anon = (fn) => db.withUser(null, fn);
  async function makeTenant(key) {
    const email = `${key}@x.test`;
    const user = await anon(async (tx) => (await tx.query("SELECT auth.upsert_user($1, true, 'email', $1) AS id", [email])).rows[0].id);
    const ws = await db.withUser(user, async (tx) => (await tx.query("SELECT * FROM auth.user_workspaces()")).rows);
    assert.equal(ws.length, 1);
    assert.equal(ws[0].role, "owner");
    const tenant = ws[0].id;
    await anon((tx) => tx.query("SELECT auth.pairing_start($1, $2, '10.0.0.1')", [h(`dev-${key}`), h(`uc-${key}`)]));
    const device = await db.withUser(user, async (tx) => (await tx.query("SELECT auth.pairing_approve($1, $2) AS d", [h(`uc-${key}`), tenant])).rows[0].d);
    assert.ok(device);
    const poll = await anon(async (tx) => (await tx.query("SELECT * FROM auth.pairing_poll($1, $2)", [h(`dev-${key}`), h(`tok-${key}`)])).rows);
    assert.deepEqual(poll, [{ status: "consumed", tenant_id: tenant, device_id: device }]);
    const r = await db.withTenant(tenant, user, async (tx) => {
      const office = (await tx.query("INSERT INTO app.offices (tenant_id, device_id, local_key, status) VALUES ($1, $2, 'main', 'online') RETURNING id", [tenant, device])).rows[0].id;
      const office2 = (await tx.query("INSERT INTO app.offices (tenant_id, device_id, local_key) VALUES ($1, $2, 'second') RETURNING id", [tenant, device])).rows[0].id;
      for (const o of [office, office2]) {
        await tx.query("INSERT INTO app.agents (tenant_id, office_id, agent_id, role_key, status, tokens_today) VALUES ($1, $2, 'a1b2c3', 'coder', 'busy', 10)", [tenant, o]);
        await tx.query("INSERT INTO app.notifications (tenant_id, office_id, kind, role_key) VALUES ($1, $2, 'done', 'coder')", [tenant, o]);
      }
      const link = (await tx.query("INSERT INTO app.guest_links (tenant_id, token_hash, expires_at, created_by) VALUES ($1, $2, now() + interval '1 day', $3) RETURNING id", [tenant, h(`guest-${key}`), user])).rows[0].id;
      await tx.query("INSERT INTO app.guest_link_offices (tenant_id, guest_link_id, office_id) VALUES ($1, $2, $3)", [tenant, link, office]);
      const inv = (await tx.query("INSERT INTO app.invitations (tenant_id, email, role, token_hash, invited_by) VALUES ($1, 'someone@x.test', 'viewer', $2, $3) RETURNING id", [tenant, h(`inv-${key}`), user])).rows[0].id;
      await tx.query("INSERT INTO app.audit_log (tenant_id, actor_type, actor_id, action, object_type, object_id, ip) VALUES ($1, 'user', $2, 'device.pair', 'device', $3, '10.0.0.1')", [tenant, user, device]);
      return { office, office2, link, inv };
    });
    return { key, email, user, tenant, device, ...r };
  }

  await t.test("fixture: tenants A and B via auth functions (upsert_user, pairing) and co_app inserts", async () => {
    fx.A = await makeTenant("a");
    fx.B = await makeTenant("b");
    assert.notEqual(fx.A.tenant, fx.B.tenant);
  });

  const APP_TABLES = ["workspaces", "memberships", "invitations", "devices", "offices", "agents", "notifications",
    "guest_links", "guest_link_offices", "subscriptions", "entitlements", "audit_log"];
  // co_app INSERT grant'i bor jadvallar: X tenantining haqiqiy id'lari bilan to'g'ri qator (faqat RLS uni to'xtatishi kerak)
  const inserts = (X) => [
    ["invitations", "INSERT INTO app.invitations (tenant_id, email, role, token_hash) VALUES ($1, 'n@x.test', 'viewer', $2)", [X.tenant, rnd()]],
    ["offices", "INSERT INTO app.offices (tenant_id, device_id, local_key) VALUES ($1, $2, 'k1')", [X.tenant, X.device]],
    ["agents", "INSERT INTO app.agents (tenant_id, office_id, agent_id, role_key, status) VALUES ($1, $2, 'zz', 'coder', 'idle')", [X.tenant, X.office]],
    ["notifications", "INSERT INTO app.notifications (tenant_id, office_id, kind) VALUES ($1, $2, 'done')", [X.tenant, X.office]],
    ["guest_links", "INSERT INTO app.guest_links (tenant_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 day')", [X.tenant, rnd()]],
    ["guest_link_offices", "INSERT INTO app.guest_link_offices (tenant_id, guest_link_id, office_id) VALUES ($1, $2, $3)", [X.tenant, X.link, X.office2]],
    ["audit_log", "INSERT INTO app.audit_log (tenant_id, actor_type, action) VALUES ($1, 'system', 'workspace.rename')", [X.tenant]],
  ];
  const RLS_ERR = /row-level security/;
  // Har buyruq o'z tranzaksiyasida (xato tranzaksiyani buzadi)
  const expectReject = (tenant, user, sql, params, re, opts) =>
    assert.rejects(tenant ? db.withTenant(tenant, user, (tx) => tx.query(sql, params), opts) : db.withUser(user, (tx) => tx.query(sql, params)), re, sql);
  const count = async (sql, params) => Number((await mig.query(sql, params)).rows[0].n);

  // ── §6 1 ──
  await t.test("1. app.tenant_id not set: every app table SELECT → 0 rows, INSERT → RLS error", async () => {
    for (const tbl of APP_TABLES) {
      const n = await anon(async (tx) => Number((await tx.query(`SELECT count(*) AS n FROM app.${tbl}`)).rows[0].n));
      assert.equal(n, 0, tbl);
      assert.ok(await count(`SELECT count(*) AS n FROM app.${tbl}`) > 0, `${tbl}: fikstura bo'sh`);
    }
    for (const [tbl, sql, params] of inserts(fx.A)) await expectReject(null, fx.A.user, sql, params, RLS_ERR, tbl);
  });

  // ── §6 2 ──
  await t.test("2. tenant A set: B rows by id — SELECT/UPDATE/DELETE affect 0 rows", async () => {
    const B = fx.B;
    const cases = [
      ["workspaces", "id = $1", [B.tenant], "name = 'x'"],
      ["memberships", "tenant_id = $1 AND user_id = $2", [B.tenant, B.user], "role = 'viewer'"],
      ["invitations", "id = $1", [B.inv], "revoked_at = now()"],
      ["devices", "id = $1", [B.device], "name = 'x'"],
      ["offices", "id = $1", [B.office], "display_name = 'x'"],
      ["agents", "office_id = $1", [B.office], "status = 'off'"],
      ["notifications", "office_id = $1", [B.office], null],
      ["guest_links", "id = $1", [B.link], "revoked_at = now()"],
      ["guest_link_offices", "guest_link_id = $1", [B.link], "office_id = office_id"],
      ["subscriptions", "tenant_id = $1", [B.tenant], null],
      ["entitlements", "tenant_id = $1", [B.tenant], null],
      ["audit_log", "tenant_id = $1", [B.tenant], null],
    ];
    const before = {};
    for (const [tbl] of cases) before[tbl] = (await mig.query(`SELECT * FROM app.${tbl} WHERE ${tbl === "workspaces" ? "id" : "tenant_id"} = $1 ORDER BY 1, 2`, [B.tenant])).rows;
    const canDelete = new Set((await mig.query("SELECT c.relname FROM pg_class c WHERE c.relnamespace = 'app'::regnamespace AND c.relkind = 'r' AND has_table_privilege('co_app', c.oid, 'DELETE')")).rows.map((r) => r.relname));
    assert.deepEqual([...canDelete].sort(), ["agents", "devices", "guest_link_offices", "guest_links", "memberships", "offices"]);
    await db.withTenant(fx.A.tenant, fx.A.user, async (tx) => {
      for (const [tbl, where, params, set] of cases) {
        assert.equal((await tx.query(`SELECT 1 FROM app.${tbl} WHERE ${where}`, params)).rowCount, 0, `SELECT ${tbl}`);
        if (set) assert.equal((await tx.query(`UPDATE app.${tbl} SET ${set} WHERE ${where}`, params)).rowCount, 0, `UPDATE ${tbl}`);
        if (canDelete.has(tbl)) {
          assert.equal((await tx.query(`DELETE FROM app.${tbl} WHERE ${where}`, params)).rowCount, 0, `DELETE ${tbl}`);
        }
      }
    });
    for (const [tbl] of cases) {
      assert.deepEqual((await mig.query(`SELECT * FROM app.${tbl} WHERE ${tbl === "workspaces" ? "id" : "tenant_id"} = $1 ORDER BY 1, 2`, [B.tenant])).rows, before[tbl], tbl);
    }
  });

  // ── §6 3 ──
  await t.test("3. tenant A set: INSERT with tenant_id = B or UPDATE own row to B → WITH CHECK error", async () => {
    for (const [tbl, sql, params] of inserts(fx.B)) await expectReject(fx.A.tenant, fx.A.user, sql, params, RLS_ERR, tbl);
    const moves = [
      ["UPDATE app.offices SET tenant_id = $1 WHERE id = $2", [fx.B.tenant, fx.A.office]],
      ["UPDATE app.agents SET tenant_id = $1 WHERE office_id = $2", [fx.B.tenant, fx.A.office]],
      ["UPDATE app.guest_link_offices SET tenant_id = $1 WHERE guest_link_id = $2", [fx.B.tenant, fx.A.link]],
      ["UPDATE app.workspaces SET name = name WHERE id = $1 AND $2::uuid IS NOT NULL", [fx.A.tenant, fx.B.tenant]], // nazorat: o'zgarmaydi
    ];
    for (const [sql, params] of moves.slice(0, 3)) await expectReject(fx.A.tenant, fx.A.user, sql, params, RLS_ERR);
    // ruxsat berilmagan ustunlar: tenant_id ni co_app umuman o'zgartira olmaydi
    await expectReject(fx.A.tenant, fx.A.user, "UPDATE app.devices SET tenant_id = $1 WHERE id = $2", [fx.B.tenant, fx.A.device], /permission denied/);
    await expectReject(fx.A.tenant, fx.A.user, "UPDATE app.workspaces SET id = $1 WHERE id = $2", [fx.B.tenant, fx.A.tenant], /permission denied/);
    // workspaces: co_app UPDATE faqat ustun darajasida, faqat name (db-schema §9.6-1; deleted_at/purge_after — security O'rta-2)
    for (const set of ["region = 'us'", "created_at = now()", "deleted_at = '2000-01-01'", "purge_after = '2000-01-31'"]) {
      await expectReject(fx.A.tenant, fx.A.user, `UPDATE app.workspaces SET ${set} WHERE id = $1`, [fx.A.tenant], /permission denied/, set);
    }
    const { rows: [wp] } = await mig.query(`SELECT has_table_privilege('co_app', 'app.workspaces', 'UPDATE') AS tbl,
        array(SELECT a.attname::text FROM pg_attribute a WHERE a.attrelid = 'app.workspaces'::regclass AND a.attnum > 0
                AND NOT a.attisdropped AND has_column_privilege('co_app', 'app.workspaces', a.attname, 'UPDATE') ORDER BY 1) AS cols`);
    assert.deepEqual(wp, { tbl: false, cols: ["name"] });
    const ok = await db.withTenant(fx.A.tenant, fx.A.user, (tx) => tx.query(...moves[3]));
    // tarif va limitlar co_app uchun faqat o'qish (security O'rta-3)
    for (const sql of ["UPDATE app.subscriptions SET plan = 'team' WHERE tenant_id = $1", "UPDATE app.entitlements SET value = 99 WHERE tenant_id = $1",
      "DELETE FROM app.entitlements WHERE tenant_id = $1", "INSERT INTO app.entitlements (tenant_id, key, value, source) VALUES ($1, 'max_agents', 9, 'override')"]) {
      await expectReject(fx.A.tenant, fx.A.user, sql, [fx.A.tenant], /permission denied/, sql);
    }
    assert.equal(ok.rowCount, 1);
  });

  // ── §6 4 ──
  await t.test("4. composite FK: office on B's device, link/agent on B's office from tenant A → FK error", async () => {
    const A = fx.A, B = fx.B, FK = /foreign key/;
    await expectReject(A.tenant, A.user, "INSERT INTO app.offices (tenant_id, device_id, local_key) VALUES ($1, $2, 'x')", [A.tenant, B.device], FK);
    await expectReject(A.tenant, A.user, "INSERT INTO app.guest_link_offices (tenant_id, guest_link_id, office_id) VALUES ($1, $2, $3)", [A.tenant, A.link, B.office], FK);
    await expectReject(A.tenant, A.user, "INSERT INTO app.agents (tenant_id, office_id, agent_id, role_key, status) VALUES ($1, $2, 'q', 'coder', 'idle')", [A.tenant, B.office], FK);
    await expectReject(A.tenant, A.user, "INSERT INTO app.notifications (tenant_id, office_id, kind) VALUES ($1, $2, 'done')", [A.tenant, B.office], FK);
  });

  // ── §6 5 ──
  await t.test("5. catalog: RLS ENABLE+FORCE+policy everywhere; tenant policy USING+WITH CHECK; definer functions locked down", async () => {
    const ALLOW_NO_RLS = ["app.plan_limits", "meta.schema_migrations"];
    const { rows: tables } = await mig.query(`
      SELECT c.oid::regclass::text AS t, c.relrowsecurity AS rls, c.relforcerowsecurity AS force,
             (SELECT count(*) FROM pg_policy p WHERE p.polrelid = c.oid)::int AS policies,
             EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname IN ('tenant_id', 'guest_tenant_id', 'approved_tenant_id') AND NOT a.attisdropped) AS has_tenant
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE c.relkind IN ('r', 'p') AND n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg_toast%'`);
    assert.ok(tables.length >= 20, `jadvallar: ${tables.length}`);
    for (const r of tables) {
      if (ALLOW_NO_RLS.includes(r.t)) { assert.equal(r.has_tenant, false, r.t); continue; }
      assert.ok(r.rls && r.force && r.policies >= 1, `${r.t}: rls=${r.rls} force=${r.force} policies=${r.policies}`);
    }
    // co_app tenant siyosati: har tenant_id'li app jadvalida USING va WITH CHECK app.current_tenant() bilan
    const { rows: pol } = await mig.query(`
      SELECT c.relname AS t, p.polcmd, pg_get_expr(p.polqual, p.polrelid) AS q, pg_get_expr(p.polwithcheck, p.polrelid) AS w
        FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'app' AND p.polpermissive AND 'co_app'::regrole = ANY (p.polroles)`);
    for (const tbl of APP_TABLES) {
      const p = pol.filter((x) => x.t === tbl);
      assert.equal(p.length, 1, `${tbl}: co_app permissive siyosatlari ${p.length}`);
      assert.equal(p[0].polcmd, "*", tbl);
      const col = tbl === "workspaces" ? "id" : "tenant_id";
      assert.equal(p[0].q, `(${col} = app.current_tenant())`, tbl);
      assert.equal(p[0].w, `(${col} = app.current_tenant())`, tbl);
    }
    // Siyosatdagi app.current_tenant() inline bo'ladi (har qatorda funksiya chaqiruvi emas, indeks shartiga tushadi)
    const pc = await rawApp();
    await pc.query("BEGIN");
    await pc.query("SELECT set_config('app.tenant_id', $1, true)", [fx.A.tenant]);
    await pc.query("SET LOCAL enable_seqscan = off");
    const plan1 = (await pc.query("EXPLAIN SELECT 1 FROM app.audit_log")).rows.map((r) => r["QUERY PLAN"]).join("\n");
    await pc.query("ROLLBACK");
    assert.match(plan1, /Index Cond: \(tenant_id = \(NULLIF\(current_setting\('app\.tenant_id'::text, true\), ''::text\)\)::uuid\)/, plan1);
    assert.doesNotMatch(plan1, /current_tenant/, plan1);
    // Mehmon RESTRICTIVE siyosatlari ro'yxat bo'yicha emas: tenant_id'li har app jadvalida (va workspaces'da) to'rttasi bor
    const { rows: gp } = await mig.query(`
      SELECT c.relname AS t, array(SELECT p.polname::text FROM pg_policy p WHERE p.polrelid = c.oid AND NOT p.polpermissive
                                    AND 'co_app'::regrole = ANY (p.polroles) ORDER BY 1) AS pols
        FROM pg_class c WHERE c.relnamespace = 'app'::regnamespace AND c.relkind = 'r'
         AND (c.relname = 'workspaces' OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id'))`);
    assert.ok(gp.length >= APP_TABLES.length);
    for (const r of gp) assert.deepEqual(r.pols, ["guest_no_delete", "guest_no_insert", "guest_no_update", "guest_read"], r.t);
    // Ko'rinishlar (view) RLS'ni chetlab o'tadi — bizning sxemalarda bo'lmasin
    const { rows: views } = await mig.query("SELECT c.oid::regclass::text AS v FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind IN ('v', 'm') AND n.nspname IN ('app', 'auth', 'billing', 'meta')");
    assert.deepEqual(views, []);
    const { rows: fns } = await mig.query(`
      SELECT p.oid::regprocedure::text AS f, p.prosecdef AS definer, pg_get_userbyid(p.proowner) AS owner, p.proconfig AS cfg, p.prosrc AS src,
             EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS public_exec
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname IN ('app', 'auth', 'billing')`);
    assert.ok(fns.filter((f) => f.definer).length >= 20);
    const INLINE_HELPERS = ["app.current_tenant()", "app.\"current_user\"()", "app.current_guest_link()"];
    assert.equal(fns.filter((f) => INLINE_HELPERS.includes(f.f)).length, 3);
    for (const f of fns) {
      assert.equal(f.public_exec, false, `${f.f}: PUBLIC EXECUTE`);
      if (INLINE_HELPERS.includes(f.f)) {
        // inline qilinadigan kontekst funksiyalari: SET yo'q, nomlar pg_catalog bilan to'liq, definer emas
        assert.ok(!f.definer && !f.cfg && /^ SELECT NULLIF\(pg_catalog\.current_setting\('app\.[a-z_]+', true\), ''\)::pg_catalog\.uuid $/.test(f.src), `${f.f}: ${f.src}`);
        continue;
      }
      assert.ok((f.cfg || []).includes("search_path=pg_catalog, pg_temp"), `${f.f}: search_path ${f.cfg}`);
      if (f.definer) assert.ok(["co_auth", "co_maint"].includes(f.owner), `${f.f}: egasi ${f.owner}`);
    }
  });

  // ── §6 6 ──
  await t.test("6. roles: co_app NOSUPERUSER NOBYPASSRLS owns nothing; co_auth/co_maint NOLOGIN; PUBLIC cannot CREATE", async () => {
    const { rows } = await mig.query("SELECT rolname, rolsuper, rolbypassrls, rolcanlogin, rolcreaterole, rolcreatedb FROM pg_roles WHERE rolname LIKE 'co\\_%' ORDER BY 1");
    const r = Object.fromEntries(rows.map((x) => [x.rolname, x]));
    assert.deepEqual(Object.keys(r), ["co_app", "co_auth", "co_maint", "co_migrator"]);
    for (const x of rows) assert.ok(!x.rolsuper && !x.rolbypassrls && !x.rolcreaterole && !x.rolcreatedb, x.rolname);
    assert.equal(r.co_app.rolcanlogin, true);
    assert.equal(r.co_auth.rolcanlogin, false);
    assert.equal(r.co_maint.rolcanlogin, false);
    const { rows: [own] } = await mig.query(`SELECT
        (SELECT count(*) FROM pg_class WHERE relowner = 'co_app'::regrole)::int
      + (SELECT count(*) FROM pg_proc WHERE proowner = 'co_app'::regrole)::int
      + (SELECT count(*) FROM pg_namespace WHERE nspowner = 'co_app'::regrole)::int
      + (SELECT count(*) FROM pg_type WHERE typowner = 'co_app'::regrole)::int AS n`);
    assert.equal(own.n, 0);
    const { rows: [own2] } = await mig.query("SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname IN ('app', 'auth', 'billing') AND c.relowner <> 'co_migrator'::regrole");
    assert.equal(own2.n, 0);
    const { rows: [p] } = await mig.query(`SELECT has_schema_privilege('co_app', 'public', 'CREATE') AS pub_create,
        has_database_privilege('co_app', current_database(), 'CREATE') AS db_create,
        has_database_privilege('co_app', current_database(), 'TEMP') AS db_temp,
        has_schema_privilege('co_app', 'app', 'CREATE') AS app_create,
        has_schema_privilege('co_auth', 'auth', 'CREATE') AS auth_create,
        has_schema_privilege('co_maint', 'app', 'CREATE') AS maint_create,
        pg_has_role('co_migrator', 'co_auth', 'USAGE') AS mig_inherits_auth`);
    assert.deepEqual(p, { pub_create: false, db_create: false, db_temp: false, app_create: false, auth_create: false, maint_create: false, mig_inherits_auth: false });
  });

  // ── §6 7 ──
  await t.test("7. pool leak: after a tenant-A transaction the same connection without settings sees 0 rows", async () => {
    const pool1 = new Pool({ connectionString: urlFor("co_app", appPw), max: 1 });
    const db1 = createDb(pool1);
    try {
      const pids = [];
      const a = await db1.withTenant(fx.A.tenant, fx.A.user, async (tx) => {
        pids.push((await tx.query("SELECT pg_backend_pid() AS p")).rows[0].p);
        return Number((await tx.query("SELECT count(*) AS n FROM app.offices")).rows[0].n);
      });
      assert.equal(a, 2);
      const after = await db1.withUser(null, async (tx) => {
        pids.push((await tx.query("SELECT pg_backend_pid() AS p")).rows[0].p);
        return (await tx.query("SELECT (SELECT count(*) FROM app.offices)::int AS n, app.current_tenant() AS t, app.current_user() AS u")).rows[0];
      });
      assert.equal(pids[0], pids[1], "bitta ulanish");
      assert.deepEqual(after, { n: 0, t: null, u: null });
      // xato bilan tugagan tranzaksiyadan keyin ham
      await assert.rejects(db1.withTenant(fx.A.tenant, null, async (tx) => { await tx.query("SELECT 1"); throw new Error("x"); }), /x/);
      assert.equal(await db1.withUser(null, async (tx) => (await tx.query("SELECT count(*)::int AS n FROM app.agents")).rows[0].n), 0);
      // sessiya darajasidagi SET va tranzaksiya buyruqlari taqiqlangan
      await assert.rejects(db1.withTenant(fx.A.tenant, null, (tx) => tx.query("SET app.tenant_id = 'x'")), /taqiqlangan/);
      await assert.rejects(db1.withTenant(fx.A.tenant, null, (tx) => tx.query("COMMIT")), /taqiqlangan/);
      // fn ichida tenantni almashtirish va ko'p buyruqli matn taqiqlangan (security past-a)
      for (const sql of ["SET LOCAL app.tenant_id = '00000000-0000-0000-0000-000000000000'", `SELECT set_config('app.tenant_id', '${fx.B.tenant}', true)`,
        "select 1 from app.offices; select 2", "SELECT set_config($1, $2, true)"]) {
        await assert.rejects(db1.withTenant(fx.A.tenant, null, (tx) => tx.query(sql)), /taqiqlangan/, sql);
      }
    } finally {
      await pool1.end();
    }
  });

  // ── §6 8 ──
  await t.test("8. functions: resolve_device per tenant, revoked → empty; no direct auth/billing access; cross-tenant approve rejected", async () => {
    const dev = await anon(async (tx) => (await tx.query("SELECT * FROM auth.resolve_device($1)", [h("tok-b")])).rows);
    assert.deepEqual(dev, [{ tenant_id: fx.B.tenant, device_id: fx.B.device, scopes: ["read"] }]);
    await db.withTenant(fx.B.tenant, fx.B.user, (tx) => tx.query("UPDATE app.devices SET revoked_at = now() WHERE id = $1", [fx.B.device]));
    assert.deepEqual(await anon(async (tx) => (await tx.query("SELECT * FROM auth.resolve_device($1)", [h("tok-b")])).rows), []);
    await db.withTenant(fx.B.tenant, fx.B.user, (tx) => tx.query("UPDATE app.devices SET revoked_at = NULL WHERE id = $1", [fx.B.device]));
    assert.equal(await anon(async (tx) => (await tx.query("SELECT * FROM auth.resolve_device($1)", [h("nope")])).rowCount), 0);
    // co_app: auth/billing jadvallariga to'g'ridan-to'g'ri huquq yo'q
    for (const tbl of ["auth.users", "auth.sessions", "auth.magic_links", "auth.device_pairings", "auth.user_identities", "auth.rate_limits", "billing.events", "billing.archive"]) {
      await expectReject(null, null, `SELECT * FROM ${tbl}`, [], /permission denied/, tbl);
    }
    // A foydalanuvchisi B tenantiga qurilma tasdiqlay olmaydi
    await anon((tx) => tx.query("SELECT auth.pairing_start($1, $2, NULL)", [h("dev-x"), h("uc-x")]));
    await expectReject(null, fx.A.user, "SELECT auth.pairing_approve($1, $2)", [h("uc-x"), fx.B.tenant], /not allowed/);
    await expectReject(null, null, "SELECT auth.pairing_approve($1, $2)", [h("uc-x"), fx.B.tenant], /not allowed/);
    // user_workspaces — faqat joriy foydalanuvchiniki
    const wsA = await db.withUser(fx.A.user, async (tx) => (await tx.query("SELECT id FROM auth.user_workspaces()")).rows.map((r) => r.id));
    assert.deepEqual(wsA, [fx.A.tenant]);
    assert.deepEqual(await anon(async (tx) => (await tx.query("SELECT * FROM auth.user_workspaces()")).rows), []);
    // sessiya: user sessiyasida tenant yo'q; mehmon sessiyasida tenant havoladan
    const sid = await anon(async (tx) => (await tx.query("SELECT auth.create_session($1, $2, '10.0.0.2', 'ua') AS s", [fx.A.user, h("sess-a")])).rows[0].s);
    const s = await anon(async (tx) => (await tx.query("SELECT * FROM auth.resolve_session($1)", [h("sess-a")])).rows);
    assert.deepEqual(s.map((x) => [x.session_id, x.kind, x.user_id, x.tenant_id]), [[sid, "user", fx.A.user, null]]);
    // boshqa foydalanuvchi bu sessiyani bekor qila olmaydi; egasi qila oladi
    assert.equal(await db.withUser(fx.B.user, async (tx) => (await tx.query("SELECT auth.revoke_session($1) AS r", [sid])).rows[0].r), false);
    assert.equal(await db.withUser(fx.A.user, async (tx) => (await tx.query("SELECT auth.revoke_session($1) AS r", [sid])).rows[0].r), true);
    assert.equal(await anon(async (tx) => (await tx.query("SELECT * FROM auth.resolve_session($1)", [h("sess-a")])).rowCount), 0);
    // mehmon sessiyasi havola id'si bilan emas, havola tokeni bilan ochiladi
    assert.equal(await anon(async (tx) => (await tx.query("SELECT auth.create_guest_session($1, $2, NULL, NULL) AS s", [h("no-such-link"), h("gsess-x")])).rows[0].s), null);
    await anon((tx) => tx.query("SELECT auth.create_guest_session($1, $2, NULL, NULL)", [h("guest-a"), h("gsess-a")]));
    // tasdiqlanmagan email: mavjud identity topiladi, email bo'yicha bog'lash va yangi user — rad (security O'rta-1)
    assert.equal(await anon(async (tx) => (await tx.query("SELECT auth.upsert_user('a@x.test', false, 'email', 'a@x.test') AS id")).rows[0].id), fx.A.user);
    await expectReject(null, null, "SELECT auth.upsert_user('a@x.test', false, 'github', '12345')", [], /email not verified/);
    await expectReject(null, null, "SELECT auth.upsert_user('new@x.test', false, 'github', '777')", [], /email not verified/);
    assert.equal(await count("SELECT count(*) AS n FROM auth.user_identities WHERE provider = 'github'"), 0);
    const g = await anon(async (tx) => (await tx.query("SELECT * FROM auth.resolve_session($1)", [h("gsess-a")])).rows);
    assert.deepEqual(g.map((x) => [x.kind, x.user_id, x.tenant_id, x.guest_link_id]), [["guest", null, fx.A.tenant, fx.A.link]]);
    const gl = await anon(async (tx) => (await tx.query("SELECT * FROM auth.resolve_guest_link($1)", [h("guest-b")])).rows);
    assert.deepEqual(gl, [{ tenant_id: fx.B.tenant, link_id: fx.B.link, password_hash: null }]);
    // webhook idempotentligi
    assert.equal(await anon(async (tx) => (await tx.query("SELECT billing.record_event('paddle', 'evt_1', 'subscription.updated') AS r")).rows[0].r), true);
    assert.equal(await anon(async (tx) => (await tx.query("SELECT billing.record_event('paddle', 'evt_1', 'subscription.updated') AS r")).rows[0].r), false);
    // rate limit hisoblagichi atomik o'sadi
    const hits = [];
    for (let i = 0; i < 3; i++) hits.push(await anon(async (tx) => (await tx.query("SELECT auth.rate_hit('ip:1', 900) AS n")).rows[0].n));
    assert.deepEqual(hits, [1, 2, 3]);
  });

  // Ikki parallel tranzaksiya: birinchisi lock'ni ushlab turadi, ikkinchisi kutadi, birinchisi commit — ikkinchisi natijasi
  async function race(setup, sql, params) {
    const c1 = await rawApp(), c2 = await rawApp();
    for (const c of [c1, c2]) { await c.query("BEGIN"); if (setup) await c.query(setup.sql, setup.params); }
    const r1 = await c1.query(sql, params);
    const p2 = c2.query(sql, params).then((r) => ({ ok: r }), (e) => ({ err: e }));
    await new Promise((res) => setTimeout(res, 200));
    await c1.query("COMMIT");
    const r2 = await p2;
    await c2.query(r2.err ? "ROLLBACK" : "COMMIT");
    return { r1, r2 };
  }
  const asUser = (u) => ({ sql: "SELECT set_config('app.user_id', $1, true)", params: [u] });

  await t.test("8a. one-time: magic-link, invitation, pairing_poll succeed in only one of two parallel transactions", async () => {
    await anon((tx) => tx.query("SELECT auth.create_magic_link($1, 'A@X.test', '10.0.0.3')", [h("ml-1")]));
    let { r1, r2 } = await race(null, "SELECT auth.consume_magic_link($1) AS e", [h("ml-1")]);
    assert.equal(r1.rows[0].e, "a@x.test");
    assert.equal(r2.ok.rows[0].e, null);

    // Taklif: o'rin limiti (Free 1) oshiriladi; C ikki parallel tranzaksiyada qabul qiladi
    const userC = await anon(async (tx) => (await tx.query("SELECT auth.upsert_user('c@x.test', true, 'email', 'c@x.test') AS id")).rows[0].id);
    await mig.query("UPDATE app.entitlements SET value = 10, source = 'override' WHERE tenant_id = $1 AND key IN ('seats', 'max_devices')", [fx.A.tenant]);
    await db.withTenant(fx.A.tenant, fx.A.user, async (tx) => {
      await tx.query("INSERT INTO app.invitations (tenant_id, email, role, token_hash) VALUES ($1, 'C@x.test', 'viewer', $2), ($1, 'd@x.test', 'admin', $3)", [fx.A.tenant, h("inv-c"), h("inv-d")]);
    });
    ({ r1, r2 } = await race(asUser(userC), "SELECT auth.accept_invitation($1) AS t", [h("inv-c")]));
    assert.equal(r1.rows[0].t, fx.A.tenant);
    assert.equal(r2.ok.rows[0].t, null);
    assert.equal(await count("SELECT count(*) AS n FROM app.memberships WHERE tenant_id = $1 AND user_id = $2 AND role = 'viewer'", [fx.A.tenant, userC]), 1);
    // boshqa email uchun taklif → rad
    await expectReject(null, userC, "SELECT auth.accept_invitation($1)", [h("inv-d")], /another account/);
    assert.equal(await count("SELECT count(*) AS n FROM app.invitations WHERE token_hash = $1 AND accepted_at IS NULL", [h("inv-d")]), 1);

    // Juftlash: tasdiqlangan kodni ikki parallel poll — token faqat bittasiga
    await anon((tx) => tx.query("SELECT auth.pairing_start($1, $2, NULL)", [h("dev-a2"), h("uc-a2")]));
    const dev2 = await db.withUser(fx.A.user, async (tx) => (await tx.query("SELECT auth.pairing_approve($1, $2) AS d", [h("uc-a2"), fx.A.tenant])).rows[0].d);
    ({ r1, r2 } = await race(null, "SELECT * FROM auth.pairing_poll($1, $2)", [h("dev-a2"), h("tok-a2")]));
    assert.deepEqual(r1.rows, [{ status: "consumed", tenant_id: fx.A.tenant, device_id: dev2 }]);
    assert.equal(r2.ok.rows.length, 1);
    assert.notEqual(r2.ok.rows[0].status, "consumed");
    assert.equal(r2.ok.rows[0].device_id, null);
    // Limit: B Free (1 mashina) — ikkinchi qurilma rad
    await anon((tx) => tx.query("SELECT auth.pairing_start($1, $2, NULL)", [h("dev-b2"), h("uc-b2")]));
    await expectReject(null, fx.B.user, "SELECT auth.pairing_approve($1, $2)", [h("uc-b2"), fx.B.tenant], /device limit/);
  });

  // ── §6 8b ──
  await t.test("8b. guest (app.guest_link_id set): only linked office and its agents; devices/audit/invitations → 0; no writes", async () => {
    const A = fx.A, opts = { guestLinkId: A.link };
    const seen = await db.withTenant(A.tenant, null, async (tx) => {
      const out = {};
      for (const tbl of APP_TABLES) out[tbl] = Number((await tx.query(`SELECT count(*) AS n FROM app.${tbl}`)).rows[0].n);
      out.officeIds = (await tx.query("SELECT id FROM app.offices")).rows.map((r) => r.id);
      out.agentOffices = (await tx.query("SELECT DISTINCT office_id FROM app.agents")).rows.map((r) => r.office_id);
      out.upd = (await tx.query("UPDATE app.offices SET display_name = 'hacked'")).rowCount;
      out.del = (await tx.query("DELETE FROM app.agents")).rowCount;
      out.delWs = (await tx.query("DELETE FROM app.guest_link_offices")).rowCount;
      return out;
    }, opts);
    assert.deepEqual(seen.officeIds, [A.office]);
    assert.deepEqual(seen.agentOffices, [A.office]);
    for (const tbl of ["memberships", "invitations", "devices", "notifications", "guest_links", "subscriptions", "entitlements", "audit_log"]) {
      assert.equal(seen[tbl], 0, tbl);
    }
    assert.equal(seen.workspaces, 1);
    assert.equal(seen.guest_link_offices, 1);
    assert.deepEqual([seen.upd, seen.del, seen.delWs], [0, 0, 0]);
    await expectReject(A.tenant, null, "INSERT INTO app.agents (tenant_id, office_id, agent_id, role_key, status) VALUES ($1, $2, 'g', 'coder', 'idle')", [A.tenant, A.office], RLS_ERR, opts);
    // havola boshqa tenantniki bo'lsa — ofislar ham ko'rinmaydi
    const cross = await db.withTenant(A.tenant, null, async (tx) => Number((await tx.query("SELECT count(*) AS n FROM app.offices")).rows[0].n), { guestLinkId: fx.B.link });
    assert.equal(cross, 0);
    // ochilish auditi definer funksiya orqali yoziladi
    await db.withTenant(A.tenant, null, (tx) => tx.query("SELECT app.log_guest_open('10.0.0.9')"), opts);
    assert.equal(await count("SELECT count(*) AS n FROM app.audit_log WHERE tenant_id = $1 AND action = 'guest.open' AND actor_id = $2", [A.tenant, A.link]), 1);
    assert.equal(await count("SELECT count(*) AS n FROM app.offices WHERE display_name = 'hacked'"), 0);
  });

  // ── §6 8c ──
  await t.test("8c. last owner: two parallel demotions → exactly one rejected; single last-owner delete rejected", async () => {
    const userE = await anon(async (tx) => (await tx.query("SELECT auth.upsert_user('e@x.test', true, 'email', 'e@x.test') AS id")).rows[0].id);
    await mig.query("INSERT INTO app.memberships (tenant_id, user_id, role) VALUES ($1, $2, 'owner')", [fx.A.tenant, userE]);
    const ctx = { sql: "SELECT set_config('app.tenant_id', $1, true)", params: [fx.A.tenant] };
    const c1 = await rawApp(), c2 = await rawApp();
    for (const c of [c1, c2]) { await c.query("BEGIN"); await c.query(ctx.sql, ctx.params); }
    await c1.query("UPDATE app.memberships SET role = 'viewer' WHERE tenant_id = $1 AND user_id = $2", [fx.A.tenant, fx.A.user]);
    await c2.query("UPDATE app.memberships SET role = 'viewer' WHERE tenant_id = $1 AND user_id = $2", [fx.A.tenant, userE]);
    const res = await Promise.allSettled([c1.query("COMMIT"), c2.query("COMMIT")]);
    const failed = res.filter((r) => r.status === "rejected");
    assert.equal(failed.length, 1, JSON.stringify(res.map((r) => r.status)));
    assert.match(failed[0].reason.message, /at least one owner/);
    assert.equal(failed[0].reason.code, "23514");
    assert.equal(await count("SELECT count(*) AS n FROM app.memberships WHERE tenant_id = $1 AND role = 'owner'", [fx.A.tenant]), 1);
    // A ni yana owner qilamiz, E ni olib tashlaymiz
    await db.withTenant(fx.A.tenant, fx.A.user, (tx) => tx.query("UPDATE app.memberships SET role = 'owner' WHERE tenant_id = $1 AND user_id = $2", [fx.A.tenant, fx.A.user]));
    await db.withTenant(fx.A.tenant, fx.A.user, (tx) => tx.query("DELETE FROM app.memberships WHERE tenant_id = $1 AND user_id = $2", [fx.A.tenant, userE]));
    await expectReject(fx.A.tenant, fx.A.user, "DELETE FROM app.memberships WHERE tenant_id = $1 AND user_id = $2", [fx.A.tenant, fx.A.user], /at least one owner/);
    await expectReject(fx.A.tenant, fx.A.user, "UPDATE app.memberships SET user_id = $2 WHERE tenant_id = $1 AND user_id = $2", [fx.A.tenant, fx.A.user], /permission denied/);
  });

  // ── §6 9 ──
  await t.test("9. audit_log append-only for co_app: UPDATE/DELETE → permission denied", async () => {
    await expectReject(fx.A.tenant, fx.A.user, "UPDATE app.audit_log SET ip = NULL", [], /permission denied/);
    await expectReject(fx.A.tenant, fx.A.user, "DELETE FROM app.audit_log", [], /permission denied/);
    await expectReject(fx.A.tenant, fx.A.user, "TRUNCATE app.audit_log", [], /permission denied/);
  });

  // ── §6 10 ──
  await t.test("10. purge: A's workspace purge leaves B untouched and A has no rows left; migrator backfill works under FORCE RLS", async () => {
    const TENANT_TABLES = [...APP_TABLES.filter((x) => x !== "workspaces").map((x) => [`app.${x}`, "tenant_id"]),
      ["app.workspaces", "id"], ["auth.sessions", "guest_tenant_id"], ["auth.device_pairings", "approved_tenant_id"]];
    const counts = async (tenant) => {
      const out = {};
      for (const [tbl, col] of TENANT_TABLES) out[tbl] = await count(`SELECT count(*) AS n FROM ${tbl} WHERE ${col} = $1`, [tenant]);
      return out;
    };
    // B o'chirilmagan — purge hech narsa qilmaydi; A hali deleted_at'siz — ham
    assert.equal(await db.withTenant(fx.B.tenant, null, async (tx) => (await tx.query("SELECT app.purge_workspace() AS r")).rows[0].r), false);
    assert.equal(await db.withTenant(fx.A.tenant, null, async (tx) => (await tx.query("SELECT app.purge_workspace() AS r")).rows[0].r), false);
    const b0 = await counts(fx.B.tenant), a0 = await counts(fx.A.tenant);
    assert.ok(a0["app.agents"] > 0 && a0["auth.sessions"] > 0 && a0["auth.device_pairings"] > 0, JSON.stringify(a0));
    // eski bildirishnoma va audit tozalash (tenant bo'yicha)
    await mig.query("UPDATE app.notifications SET created_at = now() - interval '3 days' WHERE tenant_id IN ($1, $2)", [fx.A.tenant, fx.B.tenant]);
    const pn = await db.withTenant(fx.A.tenant, null, async (tx) => (await tx.query("SELECT app.purge_notifications() AS n")).rows[0].n);
    assert.equal(pn, a0["app.notifications"]);
    assert.equal(await count("SELECT count(*) AS n FROM app.notifications WHERE tenant_id = $1", [fx.B.tenant]), b0["app.notifications"]);
    await mig.query("UPDATE app.audit_log SET at = now() - interval '100 days' WHERE tenant_id IN ($1, $2)", [fx.A.tenant, fx.B.tenant]);
    await db.withTenant(fx.A.tenant, null, (tx) => tx.query("SELECT app.purge_audit()"));
    assert.equal(await count("SELECT count(*) AS n FROM app.audit_log WHERE tenant_id = $1 AND ip IS NOT NULL", [fx.A.tenant]), 0);
    assert.ok(await count("SELECT count(*) AS n FROM app.audit_log WHERE tenant_id = $1 AND ip IS NOT NULL", [fx.B.tenant]) > 0);

    // 30 kunlik kutishni hech kim qisqartira olmaydi (security O'rta-2): co_app vaqt ustunlariga yoza olmaydi, CHECK ham bor
    await expectReject(fx.A.tenant, fx.A.user, "UPDATE app.workspaces SET deleted_at = '2000-01-01', purge_after = '2000-01-31' WHERE id = $1", [fx.A.tenant], /permission denied/);
    await assert.rejects(mig.query("UPDATE app.workspaces SET deleted_at = now(), purge_after = now() WHERE id = $1", [fx.A.tenant]), /violates check constraint/);
    // o'chirish faqat Owner; viewer (C) — rad
    const viewerC = (await mig.query("SELECT user_id FROM app.memberships WHERE tenant_id = $1 AND role = 'viewer'", [fx.A.tenant])).rows[0].user_id;
    await expectReject(fx.A.tenant, viewerC, "SELECT app.delete_workspace()", [], /not allowed/);
    await expectReject(fx.B.tenant, fx.A.user, "SELECT app.delete_workspace()", [], /not allowed/);
    const del = async () => db.withTenant(fx.A.tenant, fx.A.user, async (tx) => (await tx.query("SELECT app.delete_workspace() AS r")).rows[0].r);
    assert.equal(await del(), true);
    assert.equal(await count("SELECT count(*) AS n FROM app.workspaces WHERE id = $1 AND purge_after BETWEEN now() + interval '29 days 23 hours' AND now() + interval '30 days 1 minute'", [fx.A.tenant]), 1);
    assert.equal(await db.withTenant(fx.A.tenant, null, async (tx) => (await tx.query("SELECT app.purge_workspace() AS r")).rows[0].r), false);
    // o'chirishda tokenlar va takliflar bekor qilinadi
    for (const [sql, n] of [["SELECT count(*) AS n FROM app.devices WHERE tenant_id = $1 AND revoked_at IS NULL", 0],
      ["SELECT count(*) AS n FROM app.guest_links WHERE tenant_id = $1 AND revoked_at IS NULL", 0],
      ["SELECT count(*) AS n FROM auth.sessions WHERE guest_tenant_id = $1 AND revoked_at IS NULL", 0],
      ["SELECT count(*) AS n FROM app.invitations WHERE tenant_id = $1 AND accepted_at IS NULL AND revoked_at IS NULL", 0]]) {
      assert.equal(await count(sql, [fx.A.tenant]), n, sql);
    }
    assert.equal(await db.withTenant(fx.A.tenant, fx.A.user, async (tx) => (await tx.query("SELECT app.restore_workspace() AS r")).rows[0].r), true);
    assert.equal(await count("SELECT count(*) AS n FROM app.workspaces WHERE id = $1 AND deleted_at IS NULL", [fx.A.tenant]), 1);
    // tiklashda bekor qilingan tokenlar qaytmaydi
    assert.equal(await count("SELECT count(*) AS n FROM app.devices WHERE tenant_id = $1 AND revoked_at IS NULL", [fx.A.tenant]), 0);
    assert.equal(await del(), true);
    // purge_after o'tgach tiklash rad etiladi
    await mig.query("UPDATE app.workspaces SET deleted_at = now() - interval '31 days', purge_after = now() - interval '1 day' WHERE id = $1", [fx.A.tenant]);
    assert.equal(await db.withTenant(fx.A.tenant, fx.A.user, async (tx) => (await tx.query("SELECT app.restore_workspace() AS r")).rows[0].r), false);
    await mig.query("UPDATE app.workspaces SET deleted_at = now() - interval '31 days', purge_after = now() - interval '1 day' WHERE id = $1", [fx.A.tenant]);
    assert.equal(await db.withTenant(fx.A.tenant, null, async (tx) => (await tx.query("SELECT app.purge_workspace() AS r")).rows[0].r), true);
    const a1 = await counts(fx.A.tenant);
    for (const [tbl, n] of Object.entries(a1)) assert.equal(n, 0, `A ${tbl}`);
    assert.deepEqual(await counts(fx.B.tenant), { ...b0, "app.notifications": b0["app.notifications"] });
    assert.equal(await count("SELECT count(*) AS n FROM billing.archive WHERE tenant_id = $1 AND plan = 'free'", [fx.A.tenant]), 1);
    // A foydalanuvchisi (akkaunt) qoladi, workspace'siz
    assert.deepEqual(await db.withUser(fx.A.user, async (tx) => (await tx.query("SELECT * FROM auth.user_workspaces()")).rows), []);

    // co_migrator backfill: FORCE RLS ostida haqiqatan qatorlarni yangilaydi
    const total = await count("SELECT count(*) AS n FROM app.agents");
    assert.ok(total > 0);
    const upd = await mig.query("UPDATE app.agents SET tokens_today = tokens_today + 1");
    assert.equal(upd.rowCount, total);
  });
});
