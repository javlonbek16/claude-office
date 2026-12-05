"use strict";
// Hub DB testlari uchun umumiy muhit: CO_TEST_PG_ADMIN_URL (superuser) dagi klasterda bo'sh baza, bootstrap.sql (ikki marta —
// qayta yuritish xavfsizligi), login rollarga tasodifiy parollar. Migratsiyani test o'zi yuritadi.
// Rollar klaster darajasida — test fayllari ketma-ket yuradi (tools/hub-db-test.sh: --test-concurrency=1).
const crypto = require("crypto");
const { bootstrap } = require("../../hub/db/migrate.js");
const { createDb } = require("../../hub/db/tenant.js");

const ADMIN_URL = process.env.CO_TEST_PG_ADMIN_URL;
const SKIP = ADMIN_URL ? false : "CO_TEST_PG_ADMIN_URL berilmagan (npm run test:hub-db)";
const LOGIN_ROLES = ["co_migrator", "co_app", "co_ops", "co_billing"];

function urlFor(user, password, db) {
  const u = new URL(ADMIN_URL);
  u.username = user; u.password = password; u.pathname = `/${db}`;
  return u.toString();
}

// t — node:test konteksti (t.after bilan yopiladi). Qaytaradi: { adminDb, mig, appPool, db, client(role), url(role) }
async function createTestDb(t, dbName) {
  const { Client, Pool } = require("pg");
  const admin = new Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  const a = new URL(ADMIN_URL);
  const adminDb = new Client({ connectionString: urlFor(a.username, decodeURIComponent(a.password), dbName) });
  await adminDb.connect();
  await bootstrap({ client: adminDb });
  await bootstrap({ client: adminDb });
  const pw = Object.fromEntries(LOGIN_ROLES.map((r) => [r, crypto.randomBytes(12).toString("hex")]));
  for (const r of LOGIN_ROLES) await adminDb.query(`ALTER ROLE ${r} PASSWORD '${pw[r]}'`);

  const url = (role) => urlFor(role, pw[role], dbName);
  const mig = new Client({ connectionString: url("co_migrator") });
  await mig.connect();
  const appPool = new Pool({ connectionString: url("co_app"), max: 6 });
  const clients = [];
  const client = async (role) => { const c = new Client({ connectionString: url(role) }); await c.connect(); clients.push(c); return c; };
  t.after(async () => {
    for (const c of clients) await c.end().catch(() => {});
    await appPool.end(); await mig.end(); await adminDb.end();
  });
  return { adminDb, mig, appPool, db: createDb(appPool), client, url };
}

module.exports = { SKIP, createTestDb };
