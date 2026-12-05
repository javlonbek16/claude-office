-- Rollar va baza huquqlari (docs/saas/db-schema.md §1). Migratsiya EMAS: bazaga bir marta, provayderning admin roli
-- (superuser yoki CREATEROLE) bilan yuritiladi — `node hub/db/migrate.js --bootstrap` (CO_DB_ADMIN_URL). Qayta yuritish xavfsiz.
-- Parollar bu yerda yo'q: co_migrator va co_app paroli secret manager'dan alohida `ALTER ROLE ... PASSWORD` bilan beriladi.
-- co_breakglass bu yerda yo'q (M-11).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'co_migrator') THEN
    CREATE ROLE co_migrator LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'co_app') THEN
    CREATE ROLE co_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'co_auth') THEN
    CREATE ROLE co_auth NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'co_maint') THEN
    CREATE ROLE co_maint NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
  -- Rol avval boshqa atributlar bilan yaratilgan bo'lsa ham §1 holatiga keltiriladi
  ALTER ROLE co_migrator LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
  ALTER ROLE co_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
  ALTER ROLE co_auth NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
  ALTER ROLE co_maint NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;

  -- co_migrator SECURITY DEFINER funksiyalarini co_auth/co_maint nomidan yaratadi (SET ROLE), lekin ularning
  -- huquqlarini meros qilib olmaydi (INHERIT FALSE). PG16 sintaksisi.
  GRANT co_auth TO co_migrator WITH INHERIT FALSE, SET TRUE;
  GRANT co_maint TO co_migrator WITH INHERIT FALSE, SET TRUE;

  -- Baza: PUBLIC'dan hamma narsa (CONNECT, TEMP) olinadi, faqat bizning login rollarimiz ulanadi; sxemalarni co_migrator yaratadi
  EXECUTE format('REVOKE ALL ON DATABASE %I FROM PUBLIC', current_database());
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO co_app', current_database());
  EXECUTE format('GRANT CONNECT, CREATE ON DATABASE %I TO co_migrator', current_database());
END $$;

-- §1: PUBLIC public sxemada hech narsa yarata olmaydi (PG15+ da sukut, lekin aniq yoziladi)
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

-- ── ops (db-schema §9.1, M-16a) ──────────────────────────────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'co_ops') THEN
    CREATE ROLE co_ops LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'co_opsdef') THEN
    CREATE ROLE co_opsdef NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
  ALTER ROLE co_ops LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
  ALTER ROLE co_opsdef NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
  GRANT co_opsdef TO co_migrator WITH INHERIT FALSE, SET TRUE;
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO co_ops', current_database());
END $$;

-- Xom token log'ga tushmasin (§9.3). SUSET: admin (superuser) qo'yadi, co_ops o'zi o'zgartira olmaydi.
-- auto_explain yuklanmagan bo'lsa ham qiymat placeholder sifatida saqlanadi (katalog testi matn bo'yicha tekshiradi).
ALTER ROLE co_ops SET log_parameter_max_length = 0;
ALTER ROLE co_ops SET log_parameter_max_length_on_error = 0;
ALTER ROLE co_ops SET log_min_duration_statement = -1;
ALTER ROLE co_ops SET log_statement = 'none';
ALTER ROLE co_ops SET auto_explain.log_parameter_max_length = 0;

-- ── billing (db-schema §10, M-9d) ────────────────────────────────────────────────────────────────────────────────────
-- co_billing: faqat billing worker (yangilash navbati) va provayder webhook/callback endpoint'lari. Tenantsiz billing.*
-- funksiyalariga EXECUTE faqat shu rolda — hub so'rov yo'lidagi xato (co_app) barcha tenantlarning tokenlariga yetmaydi.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'co_billing') THEN
    CREATE ROLE co_billing LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
  ALTER ROLE co_billing LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO co_billing', current_database());
END $$;
-- Xato loglarida parametrlar (shifrlangan karta tokeni — save_payment_method co_app'da, claim natijasi co_billing'da) chiqmasin
-- (security M-9d past-ii). SUSET: admin qo'yadi
ALTER ROLE co_billing SET log_parameter_max_length = 0;
ALTER ROLE co_billing SET log_parameter_max_length_on_error = 0;
ALTER ROLE co_app SET log_parameter_max_length = 0;
ALTER ROLE co_app SET log_parameter_max_length_on_error = 0;
