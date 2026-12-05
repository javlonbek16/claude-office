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
