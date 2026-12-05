"use strict";
// SaaS hub migratsiya runner'i (docs/saas/db-schema.md §5). Faqat oldinga; fayllar hub/db/migrations/NNNN_nom.sql.
//   node hub/db/migrate.js               — CO_DB_URL (co_migrator) bilan kutilayotgan migratsiyalarni qo'llaydi
//   node hub/db/migrate.js --bootstrap   — CO_DB_ADMIN_URL (provayder admini) bilan bootstrap.sql (rollar), bir marta
// Qoidalar: har fayl o'z tranzaksiyasida, boshida lock_timeout 5s / statement_timeout 60s. Birinchi qatori `-- no-transaction`
// bo'lgan fayl tranzaksiyasiz va bitta buyruqdan iborat bo'lishi shart (masalan CREATE INDEX CONCURRENTLY).
// meta.schema_migrations (version, name, sha256, applied_at): qo'llangan fayl o'zgarsa, yo'qolsa yoki yangi fayl eski
// versiya raqami bilan qo'shilsa — runner hech narsa qilmay to'xtaydi. pg_advisory_lock: ikki deploy bir vaqtda yurmaydi.
// Superuser bilan yurmaydi: obyektlar egasi co_migrator bo'lishi shart (§1).
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const MIGRATIONS_DIR = path.join(__dirname, "migrations");
const BOOTSTRAP_FILE = path.join(__dirname, "bootstrap.sql");
const LOCK_KEY = 1129270599; // "COMG"
const FILE_RE = /^(\d{4})_([a-z0-9_]+)\.sql$/;

// Papkadagi migratsiyalar: [{ version, name, file, sql, sha256, noTx }] versiya bo'yicha; nomi qoidaga to'g'ri kelmagan .sql — xato
function readMigrations(dir = MIGRATIONS_DIR) {
  const out = [];
  for (const f of fs.readdirSync(dir).sort()) {
    if (!f.endsWith(".sql")) continue;
    const m = FILE_RE.exec(f);
    if (!m) throw new Error(`migratsiya nomi noto'g'ri: ${f} (NNNN_nom.sql kerak)`);
    const sql = fs.readFileSync(path.join(dir, f), "utf8");
    const version = Number(m[1]);
    if (out.some((x) => x.version === version)) throw new Error(`takroriy versiya: ${m[1]}`);
    out.push({ version, name: m[2], file: f, sql, sha256: crypto.createHash("sha256").update(sql).digest("hex"),
      noTx: /^--\s*no-transaction\s*$/m.test(sql.split("\n", 1)[0]) });
  }
  return out;
}

// Qo'llanganlar fayllar bilan mosmi; mos bo'lsa kutilayotganlar ro'yxati, aks holda xato (hech narsa qo'llanmaydi)
function plan(files, applied) {
  const byVersion = new Map(files.map((f) => [f.version, f]));
  for (const a of applied) {
    const f = byVersion.get(a.version);
    if (!f) throw new Error(`qo'llangan migratsiya fayli yo'q: ${a.version} ${a.name}`);
    if (f.name !== a.name || f.sha256 !== a.sha256) throw new Error(`qo'llangan migratsiya o'zgargan: ${f.file} (sha256 ${a.sha256} → ${f.sha256})`);
  }
  const done = new Set(applied.map((a) => a.version));
  const last = applied.reduce((m, a) => Math.max(m, a.version), 0);
  const pending = files.filter((f) => !done.has(f.version));
  const stale = pending.find((f) => f.version < last);
  if (stale) throw new Error(`yangi migratsiya oxirgi qo'llangandan (${last}) eski raqamli: ${stale.file}`);
  return pending;
}

async function migrate({ client, dir = MIGRATIONS_DIR, log = () => {} }) {
  const files = readMigrations(dir);
  const { rows: [me] } = await client.query("SELECT current_user AS name, rolsuper FROM pg_roles WHERE rolname = current_user");
  if (!me || me.rolsuper) throw new Error(`migratsiya superuser bilan yuritilmaydi (${me ? me.name : "?"}); co_migrator kerak`);
  await client.query("SELECT pg_advisory_lock($1)", [LOCK_KEY]);
  try {
    await client.query(`CREATE SCHEMA IF NOT EXISTS meta;
      CREATE TABLE IF NOT EXISTS meta.schema_migrations (
        version integer PRIMARY KEY, name text NOT NULL, sha256 text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);
    const { rows: applied } = await client.query("SELECT version, name, sha256 FROM meta.schema_migrations ORDER BY version");
    const pending = plan(files, applied);
    for (const f of pending) {
      log(`qo'llanmoqda: ${f.file}${f.noTx ? " (tranzaksiyasiz)" : ""}`);
      const record = ["INSERT INTO meta.schema_migrations (version, name, sha256) VALUES ($1, $2, $3)", [f.version, f.name, f.sha256]];
      if (f.noTx) {
        await client.query("SET lock_timeout = '5s'; SET statement_timeout = '60s'");
        try {
          await client.query(f.sql);
          await client.query(...record);
        } finally {
          await client.query("RESET lock_timeout; RESET statement_timeout; RESET ROLE");
        }
        continue;
      }
      await client.query("BEGIN");
      try {
        await client.query("SET LOCAL lock_timeout = '5s'; SET LOCAL statement_timeout = '60s'");
        await client.query(f.sql);
        await client.query("RESET ROLE"); // fayl SET ROLE ni ochiq qoldirsa — yozuv co_migrator nomidan bo'lsin
        await client.query(...record);
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        err.message = `${f.file}: ${err.message}`;
        throw err;
      }
    }
    return pending.map((f) => f.file);
  } finally {
    await client.query("SELECT pg_advisory_unlock($1)", [LOCK_KEY]).catch(() => {});
  }
}

async function bootstrap({ client }) {
  await client.query(fs.readFileSync(BOOTSTRAP_FILE, "utf8"));
}

module.exports = { migrate, bootstrap, readMigrations, plan, MIGRATIONS_DIR, LOCK_KEY };

if (require.main === module) {
  const isBootstrap = process.argv.includes("--bootstrap");
  const url = process.env[isBootstrap ? "CO_DB_ADMIN_URL" : "CO_DB_URL"];
  if (!url) { console.error(`${isBootstrap ? "CO_DB_ADMIN_URL" : "CO_DB_URL"} berilmagan`); process.exit(2); }
  const { Client } = require("pg");
  const client = new Client({ connectionString: url });
  (async () => {
    await client.connect();
    try {
      if (isBootstrap) { await bootstrap({ client }); console.log("bootstrap: rollar tayyor"); return; }
      const done = await migrate({ client, log: (m) => console.log(m) });
      console.log(done.length ? `qo'llandi: ${done.length} ta` : "yangi migratsiya yo'q");
    } finally {
      await client.end();
    }
  })().catch((err) => { console.error(`XATO: ${err.message}`); process.exit(1); });
}
