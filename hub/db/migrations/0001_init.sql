-- 0001_init: SaaS hub sxemasi (docs/saas/db-schema.md, M-1a → M-1b). co_migrator bilan, bitta tranzaksiyada.
-- Bo'sh bazaga; oldin bootstrap.sql (rollar) yuritilgan bo'lishi shart. co_breakglass yo'q (M-11). usage_daily yo'q (beta, B-7).
-- Tartib: sxemalar → yordamchi funksiyalar → jadvallar → grant'lar → RLS siyosatlari → trigger → definer funksiyalar.

-- ── Sxemalar ─────────────────────────────────────────────────────────────────────────────────────────────────────────
CREATE SCHEMA app;
CREATE SCHEMA auth;
CREATE SCHEMA billing;
REVOKE ALL ON SCHEMA app, auth, billing FROM PUBLIC;
GRANT USAGE ON SCHEMA app, auth, billing TO co_app, co_auth, co_maint;
-- co_migrator yaratgan funksiyalar avtomatik PUBLIC'ga ochilmaydi; jadvallar uchun sukut grant'i umuman yo'q (§1)
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- ── Kontekst funksiyalari (§1): sozlama yo'q yoki bo'sh → NULL → hech qanday qator mos kelmaydi ─────────────────────
-- SET search_path YO'Q — ataylab: SET bandi SQL funksiyani inline qilishni to'xtatadi va siyosat har qatorda funksiya
-- chaqiruviga aylanadi. Buning o'rniga hamma nom pg_catalog bilan to'liq yozilgan (pg_temp funksiyalari qidirilmaydi,
-- co_app/co_auth/co_maint hech qayerda CREATE huquqiga ega emas). Katalog testi shu shaklni tekshiradi.
CREATE FUNCTION app.current_tenant() RETURNS uuid LANGUAGE sql STABLE PARALLEL SAFE
  AS $$ SELECT NULLIF(pg_catalog.current_setting('app.tenant_id', true), '')::pg_catalog.uuid $$;
CREATE FUNCTION app.current_user() RETURNS uuid LANGUAGE sql STABLE PARALLEL SAFE
  AS $$ SELECT NULLIF(pg_catalog.current_setting('app.user_id', true), '')::pg_catalog.uuid $$;
CREATE FUNCTION app.current_guest_link() RETURNS uuid LANGUAGE sql STABLE PARALLEL SAFE
  AS $$ SELECT NULLIF(pg_catalog.current_setting('app.guest_link_id', true), '')::pg_catalog.uuid $$;
GRANT EXECUTE ON FUNCTION app.current_tenant(), app.current_user(), app.current_guest_link() TO co_app, co_auth, co_maint;

-- ── auth: tenantdan oldingi jadvallar (§2.1) ─────────────────────────────────────────────────────────────────────────
-- Token xeshlari: HMAC-SHA256, 32 bayt (§4)
CREATE TABLE auth.users (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email           text NOT NULL CHECK (length(email) BETWEEN 3 AND 254 AND email ~ '^[^@[:space:][:cntrl:]]+@[^@[:space:][:cntrl:]]+$'),
  display_name    text CHECK (length(display_name) BETWEEN 1 AND 80 AND display_name !~ '[[:cntrl:]]'),
  totp_secret_enc bytea CHECK (octet_length(totp_secret_enc) <= 256),
  totp_enabled_at timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz
);
CREATE UNIQUE INDEX users_email_uq ON auth.users (lower(email)) WHERE deleted_at IS NULL;

CREATE TABLE auth.user_identities (
  user_id          uuid NOT NULL REFERENCES auth.users ON DELETE CASCADE,
  provider         text NOT NULL CHECK (provider IN ('github', 'email')),
  provider_subject text NOT NULL CHECK (length(provider_subject) BETWEEN 1 AND 254 AND provider_subject !~ '[[:cntrl:]]'),
  created_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, provider_subject)
);
CREATE INDEX user_identities_user_idx ON auth.user_identities (user_id);

CREATE TABLE auth.recovery_codes (
  user_id   uuid NOT NULL REFERENCES auth.users ON DELETE CASCADE,
  code_hash bytea NOT NULL CHECK (octet_length(code_hash) = 32),
  used_at   timestamptz,
  PRIMARY KEY (user_id, code_hash)
);

CREATE TABLE auth.magic_links (
  token_hash bytea PRIMARY KEY CHECK (octet_length(token_hash) = 32),
  email      text NOT NULL CHECK (length(email) BETWEEN 3 AND 254),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '15 minutes',
  used_at    timestamptz,
  ip         inet
);
CREATE INDEX magic_links_expires_idx ON auth.magic_links (expires_at);

-- ── app: tenant jadvallari (§2.2) ────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE app.workspaces (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL CHECK (length(name) BETWEEN 1 AND 64 AND name !~ '[[:cntrl:]]'),
  region      text NOT NULL DEFAULT 'eu' CHECK (region ~ '^[a-z]{2}$'),
  created_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz,
  purge_after timestamptz,
  CHECK (purge_after IS NULL OR deleted_at IS NOT NULL),
  -- US-7: 30 kunlik kutish DB darajasida — hub bug'i yoki o'g'irlangan sessiya workspace'ni darhol o'chira olmaydi
  CHECK (purge_after IS NULL OR purge_after >= deleted_at + interval '30 days')
);

CREATE TABLE app.memberships (
  tenant_id  uuid NOT NULL REFERENCES app.workspaces ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES auth.users ON DELETE CASCADE,
  role       text NOT NULL CHECK (role IN ('owner', 'admin', 'viewer')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id)
);
CREATE INDEX memberships_user_idx ON app.memberships (user_id);

CREATE TABLE app.invitations (
  tenant_id   uuid NOT NULL REFERENCES app.workspaces ON DELETE CASCADE,
  id          uuid NOT NULL DEFAULT gen_random_uuid(),
  email       text NOT NULL CHECK (length(email) BETWEEN 3 AND 254 AND email ~ '^[^@[:space:][:cntrl:]]+@[^@[:space:][:cntrl:]]+$'),
  role        text NOT NULL CHECK (role IN ('admin', 'viewer')),
  token_hash  bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  invited_by  uuid REFERENCES auth.users ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL DEFAULT now() + interval '7 days',
  accepted_at timestamptz,
  revoked_at  timestamptz,
  PRIMARY KEY (tenant_id, id)
);
CREATE UNIQUE INDEX invitations_open_email_uq ON app.invitations (tenant_id, lower(email))
  WHERE accepted_at IS NULL AND revoked_at IS NULL;

-- name/os/connector_version connector hello'sidan keyin to'ladi; token_hash pairing_poll'gacha NULL (hech narsaga mos kelmaydi)
CREATE TABLE app.devices (
  tenant_id           uuid NOT NULL REFERENCES app.workspaces ON DELETE CASCADE,
  id                  uuid NOT NULL DEFAULT gen_random_uuid(),
  name                text CHECK (length(name) BETWEEN 1 AND 64 AND name !~ '[[:cntrl:]]'),
  os                  text CHECK (os ~ '^[A-Za-z0-9._ -]{1,32}$'),
  connector_version   text CHECK (connector_version ~ '^[A-Za-z0-9.+-]{1,32}$'),
  token_hash          bytea UNIQUE CHECK (octet_length(token_hash) = 32),
  scopes              text[] NOT NULL DEFAULT '{read}' CHECK (scopes IN ('{read}', '{read,write}')),
  write_enabled_local boolean NOT NULL DEFAULT false,
  paired_by           uuid REFERENCES auth.users ON DELETE SET NULL,
  paired_at           timestamptz NOT NULL DEFAULT now(),
  last_seen_at        timestamptz,
  last_ip             inet,
  rotated_at          timestamptz,
  revoked_at          timestamptz,
  frozen_at           timestamptz,
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE app.offices (
  tenant_id    uuid NOT NULL,
  id           uuid NOT NULL DEFAULT gen_random_uuid(),
  device_id    uuid NOT NULL,
  local_key    text NOT NULL CHECK (local_key ~ '^[A-Za-z0-9_-]{1,64}$'),
  display_name text CHECK (length(display_name) BETWEEN 1 AND 64 AND display_name !~ '[[:cntrl:]]'),
  status       text NOT NULL DEFAULT 'offline' CHECK (status IN ('online', 'offline')),
  agent_count  integer NOT NULL DEFAULT 0 CHECK (agent_count BETWEEN 0 AND 1000),
  frozen_at    timestamptz,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, device_id, local_key),
  FOREIGN KEY (tenant_id, device_id) REFERENCES app.devices (tenant_id, id) ON DELETE CASCADE
);

-- Faqat oxirgi holat, erkin matn ustuni yo'q. status — klient holatlari (idle/busy/waiting/talk/error/off/suspended)
CREATE TABLE app.agents (
  tenant_id    uuid NOT NULL,
  office_id    uuid NOT NULL,
  agent_id     text NOT NULL CHECK (agent_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  role_key     text NOT NULL CHECK (role_key ~ '^[a-z0-9-]{1,40}$'),
  model        text CHECK (model ~ '^[A-Za-z0-9._:\[\]-]{1,40}$'),
  status       text NOT NULL CHECK (status IN ('idle', 'busy', 'waiting', 'talk', 'error', 'off', 'suspended')),
  context_pct  smallint CHECK (context_pct BETWEEN 0 AND 100),
  tokens_today bigint NOT NULL DEFAULT 0 CHECK (tokens_today >= 0),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, office_id, agent_id),
  FOREIGN KEY (tenant_id, office_id) REFERENCES app.offices (tenant_id, id) ON DELETE CASCADE
) WITH (fillfactor = 70);

CREATE TABLE app.notifications (
  tenant_id  uuid NOT NULL,
  id         bigint GENERATED ALWAYS AS IDENTITY,
  office_id  uuid NOT NULL,
  kind       text NOT NULL CHECK (kind IN ('permission', 'question', 'plan', 'done', 'stopped', 'error', 'context')),
  role_key   text CHECK (role_key ~ '^[a-z0-9-]{1,40}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, office_id) REFERENCES app.offices (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX notifications_tenant_created_idx ON app.notifications (tenant_id, created_at DESC);
CREATE INDEX notifications_office_idx ON app.notifications (tenant_id, office_id);

CREATE TABLE app.guest_links (
  tenant_id      uuid NOT NULL REFERENCES app.workspaces ON DELETE CASCADE,
  id             uuid NOT NULL DEFAULT gen_random_uuid(),
  token_hash     bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  password_hash  text CHECK (password_hash ~ '^\$argon2id\$' AND length(password_hash) <= 200),
  created_by     uuid REFERENCES auth.users ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  expires_at     timestamptz NOT NULL,
  revoked_at     timestamptz,
  last_opened_at timestamptz,
  PRIMARY KEY (tenant_id, id),
  CHECK (expires_at > created_at AND expires_at <= created_at + interval '30 days')
);

CREATE TABLE app.guest_link_offices (
  tenant_id     uuid NOT NULL,
  guest_link_id uuid NOT NULL,
  office_id     uuid NOT NULL,
  PRIMARY KEY (tenant_id, guest_link_id, office_id),
  FOREIGN KEY (tenant_id, guest_link_id) REFERENCES app.guest_links (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, office_id) REFERENCES app.offices (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX guest_link_offices_office_idx ON app.guest_link_offices (tenant_id, office_id);

CREATE TABLE app.subscriptions (
  tenant_id                uuid PRIMARY KEY REFERENCES app.workspaces ON DELETE CASCADE,
  provider                 text CHECK (provider ~ '^[a-z][a-z0-9_]{0,19}$'),
  provider_customer_id     text CHECK (provider_customer_id ~ '^[A-Za-z0-9_.:-]{1,100}$'),
  provider_subscription_id text CHECK (provider_subscription_id ~ '^[A-Za-z0-9_.:-]{1,100}$'),
  plan                     text NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'pro', 'team')),
  status                   text NOT NULL DEFAULT 'free' CHECK (status IN ('trial', 'active', 'grace', 'free', 'canceled')),
  trial_ends_at            timestamptz,
  grace_until              timestamptz,
  current_period_end       timestamptz,
  seats                    integer NOT NULL DEFAULT 1 CHECK (seats BETWEEN 1 AND 10000),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_subscription_id)
);

CREATE TABLE app.entitlements (
  tenant_id   uuid NOT NULL REFERENCES app.workspaces ON DELETE CASCADE,
  key         text NOT NULL CHECK (key IN ('max_devices', 'max_offices', 'max_agents', 'max_guest_links', 'history_days', 'seats', 'audit_export')),
  value       bigint CHECK (value >= 0),            -- NULL = cheksiz
  source      text NOT NULL CHECK (source IN ('plan', 'override', 'trial')),
  valid_until timestamptz,
  PRIMARY KEY (tenant_id, key)
);

CREATE TABLE app.audit_log (
  tenant_id   uuid NOT NULL REFERENCES app.workspaces ON DELETE CASCADE,
  id          bigint GENERATED ALWAYS AS IDENTITY,
  at          timestamptz NOT NULL DEFAULT now(),
  actor_type  text NOT NULL CHECK (actor_type IN ('user', 'device', 'guest', 'system')),
  actor_id    uuid,
  action      text NOT NULL CHECK (action IN (
                'session.open', 'workspace.rename', 'workspace.delete', 'workspace.restore',
                'member.invite', 'member.join', 'member.role', 'member.remove', 'invite.revoke',
                'device.pair', 'device.revoke', 'device.rotate', 'device.freeze', 'device.unfreeze', 'device.write',
                'office.freeze', 'office.unfreeze', 'guest.create', 'guest.revoke', 'guest.open',
                'permission.answer', 'task.send', 'billing.plan', 'mfa.enable', 'mfa.disable')),
  object_type text CHECK (object_type ~ '^[a-z_]{1,32}$'),
  object_id   text CHECK (object_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  ip          inet,
  meta        jsonb NOT NULL DEFAULT '{}' CHECK (
                jsonb_typeof(meta) = 'object'
                AND octet_length(meta::text) <= 1024
                AND meta - ARRAY['role', 'old_role', 'scopes', 'plan', 'old_plan', 'reason', 'count', 'method'] = '{}'::jsonb),
  PRIMARY KEY (tenant_id, id)
);
CREATE INDEX audit_log_tenant_at_idx ON app.audit_log (tenant_id, at DESC);

-- Global ma'lumotnoma: RLS'siz, tenant ustuni yo'q (§2.2 oxiri). value NULL = cheksiz
CREATE TABLE app.plan_limits (
  plan  text NOT NULL CHECK (plan IN ('free', 'pro', 'team')),
  key   text NOT NULL CHECK (key IN ('max_devices', 'max_offices', 'max_agents', 'max_guest_links', 'history_days', 'seats', 'audit_export')),
  value bigint CHECK (value >= 0),
  PRIMARY KEY (plan, key)
);
-- product.md §4 jadvali. Team "cheksiz (adolatli limit)" mashina — 50 (taklif, BA tasdiqlaydi)
INSERT INTO app.plan_limits (plan, key, value) VALUES
  ('free', 'max_devices', 1), ('free', 'max_offices', 1), ('free', 'max_agents', 5), ('free', 'max_guest_links', 0),
  ('free', 'history_days', 1), ('free', 'seats', 1), ('free', 'audit_export', 0),
  ('pro', 'max_devices', 3), ('pro', 'max_offices', NULL), ('pro', 'max_agents', NULL), ('pro', 'max_guest_links', 3),
  ('pro', 'history_days', 30), ('pro', 'seats', 1), ('pro', 'audit_export', 0),
  ('team', 'max_devices', 50), ('team', 'max_offices', NULL), ('team', 'max_agents', NULL), ('team', 'max_guest_links', NULL),
  ('team', 'history_days', 90), ('team', 'seats', 3), ('team', 'audit_export', 1);

-- ── auth: tenantga havola qiluvchi jadvallar ─────────────────────────────────────────────────────────────────────────
CREATE TABLE auth.sessions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash      bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  kind            text NOT NULL CHECK (kind IN ('user', 'guest')),
  user_id         uuid REFERENCES auth.users ON DELETE CASCADE,
  guest_tenant_id uuid,
  guest_link_id   uuid,
  created_at      timestamptz NOT NULL DEFAULT now(),
  last_seen_at    timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz NOT NULL,
  mfa_verified_at timestamptz,
  ip              inet,
  user_agent      text CHECK (length(user_agent) <= 200 AND user_agent !~ '[[:cntrl:]]'),
  revoked_at      timestamptz,
  CHECK ((kind = 'user' AND user_id IS NOT NULL AND guest_tenant_id IS NULL AND guest_link_id IS NULL)
      OR (kind = 'guest' AND user_id IS NULL AND guest_tenant_id IS NOT NULL AND guest_link_id IS NOT NULL)),
  FOREIGN KEY (guest_tenant_id, guest_link_id) REFERENCES app.guest_links (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX sessions_user_idx ON auth.sessions (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX sessions_guest_idx ON auth.sessions (guest_tenant_id, guest_link_id) WHERE guest_link_id IS NOT NULL;
CREATE INDEX sessions_expires_idx ON auth.sessions (expires_at);

CREATE TABLE auth.device_pairings (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_code_hash   bytea NOT NULL UNIQUE CHECK (octet_length(device_code_hash) = 32),
  user_code_hash     bytea NOT NULL CHECK (octet_length(user_code_hash) = 32),
  created_at         timestamptz NOT NULL DEFAULT now(),
  expires_at         timestamptz NOT NULL DEFAULT now() + interval '10 minutes',
  status             text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'consumed', 'denied', 'expired')),
  approved_tenant_id uuid,
  approved_by        uuid REFERENCES auth.users ON DELETE SET NULL,
  device_id          uuid,
  requested_ip       inet,
  CHECK (status NOT IN ('approved', 'consumed') OR (approved_tenant_id IS NOT NULL AND device_id IS NOT NULL)),
  FOREIGN KEY (approved_tenant_id, device_id) REFERENCES app.devices (tenant_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX device_pairings_user_code_uq ON auth.device_pairings (user_code_hash) WHERE status = 'pending';
CREATE INDEX device_pairings_device_idx ON auth.device_pairings (approved_tenant_id, device_id) WHERE device_id IS NOT NULL;
CREATE INDEX device_pairings_expires_idx ON auth.device_pairings (expires_at);

CREATE TABLE auth.auth_events (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at         timestamptz NOT NULL DEFAULT now(),
  user_id    uuid REFERENCES auth.users ON DELETE SET NULL,
  email_hash bytea CHECK (octet_length(email_hash) = 32),
  ip         inet,
  event      text NOT NULL CHECK (event IN ('login_ok', 'login_fail', 'magic_sent', 'logout_all', 'mfa_ok', 'mfa_fail')),
  method     text CHECK (method IN ('email', 'github', 'totp', 'recovery'))
);
CREATE INDEX auth_events_user_at_idx ON auth.auth_events (user_id, at);
CREATE INDEX auth_events_at_idx ON auth.auth_events (at);

CREATE UNLOGGED TABLE auth.rate_limits (
  key          text NOT NULL CHECK (length(key) BETWEEN 1 AND 200),
  window_start timestamptz NOT NULL,
  count        integer NOT NULL DEFAULT 1,
  PRIMARY KEY (key, window_start)
);

-- ── billing (§2.2 oxiri) ─────────────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE billing.events (
  provider     text NOT NULL CHECK (provider ~ '^[a-z][a-z0-9_]{0,19}$'),
  event_id     text NOT NULL CHECK (event_id ~ '^[A-Za-z0-9_.:-]{1,200}$'),
  type         text NOT NULL CHECK (type ~ '^[A-Za-z0-9_.:-]{1,100}$'),
  received_at  timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  tenant_id    uuid,
  result       text CHECK (result IN ('ok', 'ignored', 'error')),
  PRIMARY KEY (provider, event_id)
);

CREATE TABLE billing.archive (
  id                       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id                uuid NOT NULL,
  provider                 text,
  provider_customer_id     text,
  provider_subscription_id text,
  plan                     text NOT NULL,
  status                   text NOT NULL,
  seats                    integer NOT NULL,
  current_period_end       timestamptz,
  archived_at              timestamptz NOT NULL DEFAULT now()
);

-- ── Grant'lar (§1, §3). Hech qanday sukut grant'i yo'q — har biri shu yerda aniq ─────────────────────────────────────
-- co_app: faqat app jadvallari; auth/billing jadvallariga huquq yo'q
-- deleted_at/purge_after co_app'ga berilmaydi: o'chirish va tiklash faqat app.delete_workspace/restore_workspace orqali
-- (vaqtni DB qo'yadi, 30 kunlik kutishni aylanib o'tib bo'lmaydi — security O'rta-2)
GRANT SELECT, UPDATE (name) ON app.workspaces TO co_app;
GRANT SELECT, UPDATE (role), DELETE ON app.memberships TO co_app;
GRANT SELECT, INSERT, UPDATE (revoked_at) ON app.invitations TO co_app;
GRANT SELECT (tenant_id, id, name, os, connector_version, scopes, write_enabled_local, paired_by, paired_at, last_seen_at,
              last_ip, rotated_at, revoked_at, frozen_at),
      UPDATE (name, os, connector_version, token_hash, scopes, write_enabled_local, last_seen_at, last_ip, rotated_at,
              revoked_at, frozen_at),
      DELETE ON app.devices TO co_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON app.offices, app.agents, app.guest_link_offices TO co_app;
GRANT SELECT, INSERT ON app.notifications TO co_app;
GRANT SELECT (tenant_id, id, created_by, created_at, expires_at, revoked_at, last_opened_at), INSERT,
      UPDATE (revoked_at), DELETE ON app.guest_links TO co_app;
-- Tarif va limitlar co_app uchun faqat o'qish: yozish M-9 da billing definer funksiyalari orqali (security O'rta-3)
GRANT SELECT ON app.subscriptions, app.entitlements TO co_app;
GRANT SELECT, INSERT ON app.audit_log TO co_app;          -- append-only: UPDATE/DELETE yo'q (§6 9)
GRANT SELECT ON app.plan_limits TO co_app, co_auth;

-- co_auth: auth.* va billing.events — o'qish/yozish (DELETE yo'q); app — §3 ro'yxati, ustun darajasida
GRANT SELECT, INSERT, UPDATE ON auth.users, auth.user_identities, auth.recovery_codes, auth.magic_links, auth.sessions,
      auth.device_pairings, auth.auth_events, auth.rate_limits, billing.events TO co_auth;
GRANT SELECT (tenant_id, id, token_hash, scopes, revoked_at, frozen_at), INSERT, UPDATE (token_hash, revoked_at) ON app.devices TO co_auth;
GRANT SELECT (tenant_id, id, token_hash, password_hash, expires_at, revoked_at), UPDATE (last_opened_at, revoked_at) ON app.guest_links TO co_auth;
GRANT SELECT (tenant_id, id, email, role, token_hash, expires_at, accepted_at, revoked_at), UPDATE (accepted_at, revoked_at) ON app.invitations TO co_auth;
GRANT SELECT, INSERT ON app.memberships TO co_auth;
-- workspaces UPDATE(deleted_at, purge_after): delete/restore_workspace va limit tekshiruvlaridagi FOR UPDATE lock'i uchun
GRANT SELECT (id, name, created_at, deleted_at, purge_after), INSERT, UPDATE (deleted_at, purge_after) ON app.workspaces TO co_auth;
GRANT SELECT (tenant_id, provider, provider_subscription_id), INSERT ON app.subscriptions TO co_auth;
GRANT SELECT (tenant_id, key, value, valid_until), INSERT ON app.entitlements TO co_auth;
GRANT INSERT ON app.audit_log TO co_auth;

-- co_maint: saqlash muddati bo'yicha tozalash (§3, §4)
GRANT SELECT (tenant_id, id, created_at), DELETE ON app.notifications TO co_maint;
GRANT SELECT (tenant_id, id, at, ip), UPDATE (ip), DELETE ON app.audit_log TO co_maint;
GRANT SELECT (id, deleted_at, purge_after), DELETE ON app.workspaces TO co_maint;
GRANT SELECT ON app.subscriptions TO co_maint;
GRANT SELECT (tenant_id, key, value, valid_until) ON app.entitlements TO co_maint;
GRANT INSERT ON billing.archive TO co_maint;
GRANT SELECT (token_hash, expires_at), DELETE ON auth.magic_links TO co_maint;
GRANT SELECT (id, expires_at), DELETE ON auth.device_pairings, auth.sessions TO co_maint;
GRANT SELECT (id, at), DELETE ON auth.auth_events TO co_maint;
GRANT SELECT (key, window_start), DELETE ON auth.rate_limits TO co_maint;

-- ── RLS (§3): ENABLE + FORCE har jadvalda (plan_limits'dan tashqari) ──────────────────────────────────────────────────
DO $$
DECLARE t regclass;
BEGIN
  FOR t IN SELECT c.oid::regclass FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname IN ('app', 'auth', 'billing') AND c.relkind = 'r' AND c.oid <> 'app.plan_limits'::regclass
  LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', t);
    -- co_migrator — egasi; FORCE unga ham ta'sir qiladi, backfill jimgina 0 qatorga tegmasin (§1)
    EXECUTE format('CREATE POLICY migrator_all ON %s FOR ALL TO co_migrator USING (true) WITH CHECK (true)', t);
  END LOOP;
END $$;

-- co_app: tenant siyosati (FOR ALL, USING + WITH CHECK)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['memberships', 'invitations', 'devices', 'offices', 'agents', 'notifications', 'guest_links',
                           'guest_link_offices', 'subscriptions', 'entitlements', 'audit_log']
  LOOP
    EXECUTE format('CREATE POLICY app_tenant ON app.%I FOR ALL TO co_app
                      USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant())', t);
  END LOOP;
END $$;
CREATE POLICY app_tenant ON app.workspaces FOR ALL TO co_app
  USING (id = app.current_tenant()) WITH CHECK (id = app.current_tenant());

-- Mehmon (app.guest_link_id o'rnatilgan): RESTRICTIVE — yozish yo'q; ko'rish faqat havoladagi ofislar va ularning xodimlari,
-- workspace qatori (nom) va o'z havolasining guest_link_offices qatorlari. Qolgan jadvallar → hech narsa (§3)
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('workspaces', 'true'),
      ('offices', 'id IN (SELECT g.office_id FROM app.guest_link_offices g
                           WHERE g.tenant_id = offices.tenant_id AND g.guest_link_id = app.current_guest_link())'),
      ('agents', 'office_id IN (SELECT g.office_id FROM app.guest_link_offices g
                                 WHERE g.tenant_id = agents.tenant_id AND g.guest_link_id = app.current_guest_link())'),
      ('guest_link_offices', 'guest_link_id = app.current_guest_link()'),
      ('memberships', 'false'), ('invitations', 'false'), ('devices', 'false'), ('notifications', 'false'),
      ('guest_links', 'false'), ('subscriptions', 'false'), ('entitlements', 'false'), ('audit_log', 'false')
    ) AS v(tbl, vis)
  LOOP
    EXECUTE format('CREATE POLICY guest_read ON app.%I AS RESTRICTIVE FOR SELECT TO co_app
                      USING (app.current_guest_link() IS NULL OR (%s))', r.tbl, r.vis);
    EXECUTE format('CREATE POLICY guest_no_insert ON app.%I AS RESTRICTIVE FOR INSERT TO co_app
                      WITH CHECK (app.current_guest_link() IS NULL)', r.tbl);
    EXECUTE format('CREATE POLICY guest_no_update ON app.%I AS RESTRICTIVE FOR UPDATE TO co_app
                      USING (app.current_guest_link() IS NULL) WITH CHECK (app.current_guest_link() IS NULL)', r.tbl);
    EXECUTE format('CREATE POLICY guest_no_delete ON app.%I AS RESTRICTIVE FOR DELETE TO co_app
                      USING (app.current_guest_link() IS NULL)', r.tbl);
  END LOOP;
END $$;

-- co_auth: buyruq bo'yicha tor siyosatlar. Funksiyalar tenantni tokendan topadi, shuning uchun tenant cheklovi yo'q —
-- cheklov grant'lar (ustunlar) va funksiya ichidagi tekshiruvlarda. co_auth login qila olmaydi.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['auth.users', 'auth.user_identities', 'auth.recovery_codes', 'auth.magic_links', 'auth.sessions',
                           'auth.device_pairings', 'auth.auth_events', 'auth.rate_limits', 'billing.events']
  LOOP
    EXECUTE format('CREATE POLICY auth_select ON %s FOR SELECT TO co_auth USING (true)', t);
    EXECUTE format('CREATE POLICY auth_insert ON %s FOR INSERT TO co_auth WITH CHECK (true)', t);
    EXECUTE format('CREATE POLICY auth_update ON %s FOR UPDATE TO co_auth USING (true) WITH CHECK (true)', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['devices', 'guest_links', 'invitations', 'memberships', 'workspaces', 'subscriptions', 'entitlements']
  LOOP
    EXECUTE format('CREATE POLICY auth_select ON app.%I FOR SELECT TO co_auth USING (true)', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['devices', 'memberships', 'workspaces', 'entitlements', 'subscriptions', 'audit_log']
  LOOP
    EXECUTE format('CREATE POLICY auth_insert ON app.%I FOR INSERT TO co_auth WITH CHECK (true)', t);
  END LOOP;
END $$;
CREATE POLICY auth_update ON app.invitations FOR UPDATE TO co_auth USING (true) WITH CHECK (true);
CREATE POLICY auth_update ON app.devices FOR UPDATE TO co_auth USING (true) WITH CHECK (true);
CREATE POLICY auth_update ON app.guest_links FOR UPDATE TO co_auth USING (true) WITH CHECK (true);
CREATE POLICY auth_update ON app.workspaces FOR UPDATE TO co_auth USING (true) WITH CHECK (true);

-- co_maint: tenant ichidagi tozalash (joriy tenant bilan cheklangan) va auth jadvallarini muddat bo'yicha tozalash
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['notifications', 'audit_log'] LOOP
    EXECUTE format('CREATE POLICY maint_select ON app.%I FOR SELECT TO co_maint USING (tenant_id = app.current_tenant())', t);
    EXECUTE format('CREATE POLICY maint_delete ON app.%I FOR DELETE TO co_maint USING (tenant_id = app.current_tenant())', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['subscriptions', 'entitlements'] LOOP
    EXECUTE format('CREATE POLICY maint_select ON app.%I FOR SELECT TO co_maint USING (tenant_id = app.current_tenant())', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['auth.magic_links', 'auth.device_pairings', 'auth.sessions', 'auth.auth_events', 'auth.rate_limits'] LOOP
    EXECUTE format('CREATE POLICY maint_select ON %s FOR SELECT TO co_maint USING (true)', t);
    EXECUTE format('CREATE POLICY maint_delete ON %s FOR DELETE TO co_maint USING (true)', t);
  END LOOP;
END $$;
CREATE POLICY maint_update ON app.audit_log FOR UPDATE TO co_maint
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY maint_select ON app.workspaces FOR SELECT TO co_maint USING (id = app.current_tenant());
CREATE POLICY maint_delete ON app.workspaces FOR DELETE TO co_maint USING (id = app.current_tenant());
CREATE POLICY maint_insert ON billing.archive FOR INSERT TO co_maint WITH CHECK (true);

-- ── Oxirgi Owner himoyasi (QM-4.2, §2.2) ─────────────────────────────────────────────────────────────────────────────
-- DEFERRABLE constraint trigger, SECURITY INVOKER: commit paytida workspace qatorini FOR UPDATE bilan bloklaydi, keyin
-- ALOHIDA so'rov bilan owner'larni sanaydi (READ COMMITTED'da yangi snapshot) — ikki parallel pasaytirishdan biri rad.
-- Workspace yo'q yoki deleted_at qo'yilgan — tekshirilmaydi (purge va US-7 bloklanmasin).
CREATE FUNCTION app.check_last_owner() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_deleted timestamptz;
  v_owners  bigint;
BEGIN
  IF OLD.role <> 'owner' THEN RETURN NULL; END IF;
  SELECT w.deleted_at INTO v_deleted FROM app.workspaces w WHERE w.id = OLD.tenant_id FOR UPDATE;
  IF NOT FOUND OR v_deleted IS NOT NULL THEN RETURN NULL; END IF;
  SELECT count(*) INTO v_owners FROM app.memberships m WHERE m.tenant_id = OLD.tenant_id AND m.role = 'owner';
  IF v_owners = 0 THEN
    RAISE EXCEPTION 'workspace must keep at least one owner' USING ERRCODE = 'check_violation', CONSTRAINT = 'memberships_last_owner';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER memberships_last_owner
  AFTER UPDATE OF role OR DELETE ON app.memberships
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION app.check_last_owner();

-- tenant_id/user_id o'zgarmaydi (kompozit kalitlar ko'chmasin)
CREATE FUNCTION app.forbid_key_change() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION '%.% key columns are immutable', TG_TABLE_SCHEMA, TG_TABLE_NAME USING ERRCODE = 'check_violation';
END $$;
CREATE TRIGGER memberships_keys_immutable BEFORE UPDATE OF tenant_id, user_id ON app.memberships
  FOR EACH ROW EXECUTE FUNCTION app.forbid_key_change();

-- ── SECURITY DEFINER funksiyalari (§2.3). Egasi co_auth / co_maint: vaqtincha CREATE beriladi, keyin olinadi ──────────
GRANT CREATE ON SCHEMA auth, billing, app TO co_auth;
GRANT CREATE ON SCHEMA auth, app TO co_maint;

SET ROLE co_auth;

-- O'qish: tokendan tenantga
CREATE FUNCTION auth.resolve_session(p_token_hash bytea)
  RETURNS TABLE (session_id uuid, kind text, user_id uuid, tenant_id uuid, guest_link_id uuid, mfa_verified_at timestamptz)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT s.id, s.kind, s.user_id, NULL::uuid, NULL::uuid, s.mfa_verified_at
    FROM auth.sessions s JOIN auth.users u ON u.id = s.user_id
   WHERE s.token_hash = p_token_hash AND s.kind = 'user' AND s.revoked_at IS NULL AND s.expires_at > now()
     AND u.deleted_at IS NULL
  UNION ALL
  SELECT s.id, s.kind, NULL::uuid, gl.tenant_id, gl.id, NULL::timestamptz
    FROM auth.sessions s
    JOIN app.guest_links gl ON gl.tenant_id = s.guest_tenant_id AND gl.id = s.guest_link_id
    JOIN app.workspaces w ON w.id = gl.tenant_id
   WHERE s.token_hash = p_token_hash AND s.kind = 'guest' AND s.revoked_at IS NULL AND s.expires_at > now()
     AND gl.revoked_at IS NULL AND gl.expires_at > now() AND w.deleted_at IS NULL
$$;

CREATE FUNCTION auth.resolve_device(p_token_hash bytea)
  RETURNS TABLE (tenant_id uuid, device_id uuid, scopes text[])
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT d.tenant_id, d.id, d.scopes
    FROM app.devices d JOIN app.workspaces w ON w.id = d.tenant_id
   WHERE d.token_hash = p_token_hash AND d.revoked_at IS NULL AND d.frozen_at IS NULL AND w.deleted_at IS NULL
$$;

-- password_hash hub'ga argon2id tekshiruvi uchun qaytadi (xesh, parol emas)
CREATE FUNCTION auth.resolve_guest_link(p_token_hash bytea)
  RETURNS TABLE (tenant_id uuid, link_id uuid, password_hash text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT gl.tenant_id, gl.id, gl.password_hash
    FROM app.guest_links gl JOIN app.workspaces w ON w.id = gl.tenant_id
   WHERE gl.token_hash = p_token_hash AND gl.revoked_at IS NULL AND gl.expires_at > now() AND w.deleted_at IS NULL
$$;

CREATE FUNCTION auth.resolve_subscription(p_provider text, p_subscription_id text)
  RETURNS uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT s.tenant_id FROM app.subscriptions s
   WHERE s.provider = p_provider AND s.provider_subscription_id = p_subscription_id
$$;

CREATE FUNCTION auth.user_workspaces()
  RETURNS TABLE (id uuid, name text, role text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT w.id, w.name, m.role
    FROM app.memberships m JOIN app.workspaces w ON w.id = m.tenant_id
   WHERE m.user_id = app.current_user() AND w.deleted_at IS NULL
   ORDER BY w.created_at, w.id
$$;

-- Yozish: magic-link
CREATE FUNCTION auth.create_magic_link(p_token_hash bytea, p_email text, p_ip inet)
  RETURNS void
  LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  INSERT INTO auth.magic_links (token_hash, email, ip) VALUES (p_token_hash, lower(p_email), p_ip)
$$;

-- Bir martalik: parallel ikki chaqiruvdan faqat bittasi email oladi
CREATE FUNCTION auth.consume_magic_link(p_token_hash bytea)
  RETURNS text
  LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  UPDATE auth.magic_links SET used_at = now()
   WHERE token_hash = p_token_hash AND used_at IS NULL AND expires_at > now()
  RETURNING email
$$;

-- Identity → user; bo'lmasa email bo'yicha bog'lash (QM-1.2); bo'lmasa yangi user + Free workspace + Owner (QM-1.3).
-- p_email_verified = false (masalan GitHub'da tasdiqlanmagan email): faqat mavjud identity topiladi — email bo'yicha
-- bog'lash va yangi user yaratish rad etiladi (begona akkauntni egallab olish yo'q, security O'rta-1)
CREATE FUNCTION auth.upsert_user(p_email text, p_email_verified boolean, p_provider text, p_subject text)
  RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_email text := lower(p_email);
  v_user  uuid;
  v_ws    uuid;
BEGIN
  SELECT i.user_id INTO v_user FROM auth.user_identities i JOIN auth.users u ON u.id = i.user_id
   WHERE i.provider = p_provider AND i.provider_subject = p_subject AND u.deleted_at IS NULL;
  IF FOUND THEN RETURN v_user; END IF;
  IF p_email_verified IS NOT TRUE THEN
    RAISE EXCEPTION 'email not verified' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT u.id INTO v_user FROM auth.users u WHERE lower(u.email) = v_email AND u.deleted_at IS NULL;
  IF NOT FOUND THEN
    v_user := gen_random_uuid();
    INSERT INTO auth.users (id, email) VALUES (v_user, v_email)
      ON CONFLICT ((lower(email))) WHERE deleted_at IS NULL DO NOTHING;
    IF NOT FOUND THEN   -- parallel birinchi kirish: boshqa tranzaksiya yaratdi
      SELECT u.id INTO STRICT v_user FROM auth.users u WHERE lower(u.email) = v_email AND u.deleted_at IS NULL;
    ELSE
      v_ws := gen_random_uuid();
      INSERT INTO app.workspaces (id, name) VALUES (v_ws, 'Mening ofisim');
      INSERT INTO app.memberships (tenant_id, user_id, role) VALUES (v_ws, v_user, 'owner');
      INSERT INTO app.subscriptions (tenant_id, plan, status) VALUES (v_ws, 'free', 'free');
      INSERT INTO app.entitlements (tenant_id, key, value, source)
        SELECT v_ws, pl.key, pl.value, 'plan' FROM app.plan_limits pl WHERE pl.plan = 'free';
    END IF;
  END IF;
  INSERT INTO auth.user_identities (user_id, provider, provider_subject) VALUES (v_user, p_provider, p_subject)
    ON CONFLICT DO NOTHING;
  RETURN v_user;
END $$;

-- Sessiyalar (token hub'da yaratiladi, bu yerga faqat xeshi keladi)
CREATE FUNCTION auth.create_session(p_user_id uuid, p_token_hash bytea, p_ip inet, p_user_agent text)
  RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_id uuid := gen_random_uuid();
BEGIN
  INSERT INTO auth.sessions (id, token_hash, kind, user_id, expires_at, ip, user_agent)
  VALUES (v_id, p_token_hash, 'user', p_user_id, now() + interval '30 days', p_ip, left(p_user_agent, 200));
  RETURN v_id;
END $$;

-- Mehmon sessiyasi: havola tokeni (xeshi) bo'yicha, havola amal qilsa; muddati havoladan va 24 soatdan oshmaydi.
-- Havola id emas, token — sessiyani faqat havolani bilgan ochadi (parolni hub resolve_guest_link'dan keyin tekshiradi)
CREATE FUNCTION auth.create_guest_session(p_link_token_hash bytea, p_token_hash bytea, p_ip inet, p_user_agent text)
  RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_id      uuid := gen_random_uuid();
  v_tenant  uuid;
  v_link    uuid;
  v_expires timestamptz;
BEGIN
  SELECT gl.tenant_id, gl.id, gl.expires_at INTO v_tenant, v_link, v_expires
    FROM app.guest_links gl JOIN app.workspaces w ON w.id = gl.tenant_id
   WHERE gl.token_hash = p_link_token_hash AND gl.revoked_at IS NULL AND gl.expires_at > now() AND w.deleted_at IS NULL;
  IF NOT FOUND THEN RETURN NULL; END IF;
  INSERT INTO auth.sessions (id, token_hash, kind, guest_tenant_id, guest_link_id, expires_at, ip, user_agent)
  VALUES (v_id, p_token_hash, 'guest', v_tenant, v_link, least(v_expires, now() + interval '24 hours'), p_ip,
          left(p_user_agent, 200));
  RETURN v_id;
END $$;

CREATE FUNCTION auth.touch_session(p_session_id uuid)
  RETURNS void
  LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  UPDATE auth.sessions SET last_seen_at = now() WHERE id = p_session_id AND revoked_at IS NULL
$$;

-- Joriy foydalanuvchi faqat o'z sessiyasini belgilaydi / bekor qiladi
CREATE FUNCTION auth.mark_mfa(p_session_id uuid)
  RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  UPDATE auth.sessions SET mfa_verified_at = now()
   WHERE id = p_session_id AND user_id = app.current_user() AND revoked_at IS NULL AND expires_at > now();
  RETURN FOUND;
END $$;

CREATE FUNCTION auth.revoke_session(p_session_id uuid)
  RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  UPDATE auth.sessions SET revoked_at = now()
   WHERE id = p_session_id AND user_id = app.current_user() AND revoked_at IS NULL;
  RETURN FOUND;
END $$;

-- QM-1.5: "hamma joydan chiqish" — foydalanuvchi app.current_user() dan (parametr emas)
CREATE FUNCTION auth.revoke_user_sessions()
  RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE n integer;
BEGIN
  UPDATE auth.sessions SET revoked_at = now() WHERE user_id = app.current_user() AND revoked_at IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

CREATE FUNCTION auth.log_event(p_user_id uuid, p_email_hash bytea, p_ip inet, p_event text, p_method text)
  RETURNS void
  LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  INSERT INTO auth.auth_events (user_id, email_hash, ip, event, method) VALUES (p_user_id, p_email_hash, p_ip, p_event, p_method)
$$;

-- Atomik limit hisoblagichi (QM-1.4): oyna boshidan beri urinishlar soni
CREATE FUNCTION auth.rate_hit(p_key text, p_window_seconds integer)
  RETURNS integer
  LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  INSERT INTO auth.rate_limits AS r (key, window_start, count)
  VALUES (p_key, to_timestamp(floor(extract(epoch FROM now()) / p_window_seconds) * p_window_seconds), 1)
  ON CONFLICT (key, window_start) DO UPDATE SET count = r.count + 1
  RETURNING count
$$;

-- Qurilma juftlash (RFC 8628)
CREATE FUNCTION auth.pairing_start(p_device_code_hash bytea, p_user_code_hash bytea, p_ip inet)
  RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_id uuid := gen_random_uuid();
BEGIN
  -- muddati o'tgan pending kod unikal indeksni band qilmasin
  UPDATE auth.device_pairings SET status = 'expired'
   WHERE user_code_hash = p_user_code_hash AND status = 'pending' AND expires_at <= now();
  INSERT INTO auth.device_pairings (id, device_code_hash, user_code_hash, requested_ip)
  VALUES (v_id, p_device_code_hash, p_user_code_hash, p_ip);
  RETURN v_id;
END $$;

-- Joriy foydalanuvchi p_tenant_id da Owner/Admin bo'lishi shart; max_devices workspace lock ostida sanaladi (QM-2.6)
CREATE FUNCTION auth.pairing_approve(p_user_code_hash bytea, p_tenant_id uuid)
  RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user    uuid := app.current_user();
  v_pairing uuid;
  v_device  uuid := gen_random_uuid();
  v_limit   bigint;
  v_count   bigint;
BEGIN
  IF v_user IS NULL OR NOT EXISTS (
       SELECT 1 FROM app.memberships m
        WHERE m.tenant_id = p_tenant_id AND m.user_id = v_user AND m.role IN ('owner', 'admin')) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM 1 FROM app.workspaces w WHERE w.id = p_tenant_id AND w.deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = 'insufficient_privilege'; END IF;

  SELECT p.id INTO v_pairing FROM auth.device_pairings p
   WHERE p.user_code_hash = p_user_code_hash AND p.status = 'pending' AND p.expires_at > now()
   FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;

  SELECT e.value INTO v_limit FROM app.entitlements e
   WHERE e.tenant_id = p_tenant_id AND e.key = 'max_devices' AND (e.valid_until IS NULL OR e.valid_until > now());
  IF NOT FOUND THEN v_limit := 0; END IF;      -- entitlement yo'q → fail-closed
  SELECT count(*) INTO v_count FROM app.devices d WHERE d.tenant_id = p_tenant_id AND d.revoked_at IS NULL;
  IF v_limit IS NOT NULL AND v_count >= v_limit THEN
    RAISE EXCEPTION 'device limit reached' USING ERRCODE = 'check_violation', HINT = 'plan_limit';
  END IF;

  INSERT INTO app.devices (tenant_id, id, paired_by) VALUES (p_tenant_id, v_device, v_user);
  UPDATE auth.device_pairings SET status = 'approved', approved_tenant_id = p_tenant_id, approved_by = v_user, device_id = v_device
   WHERE id = v_pairing;
  RETURN v_device;
END $$;

-- approved → consumed atomik; token xeshi qurilmaga yoziladi. Ikkinchi chaqiruv tokenni olmaydi.
-- status: 'consumed' (tokenni connector'ga bering), 'pending', 'denied', 'expired'; kod topilmasa — bo'sh
CREATE FUNCTION auth.pairing_poll(p_device_code_hash bytea, p_token_hash bytea)
  RETURNS TABLE (status text, tenant_id uuid, device_id uuid)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid;
  v_device uuid;
  v_status text;
BEGIN
  UPDATE auth.device_pairings p SET status = 'consumed'
   WHERE p.device_code_hash = p_device_code_hash AND p.status = 'approved' AND p.expires_at > now()
  RETURNING p.approved_tenant_id, p.device_id INTO v_tenant, v_device;
  IF FOUND THEN
    UPDATE app.devices d SET token_hash = p_token_hash WHERE d.tenant_id = v_tenant AND d.id = v_device;
    RETURN QUERY SELECT 'consumed'::text, v_tenant, v_device;
    RETURN;
  END IF;
  SELECT CASE WHEN p.status IN ('pending', 'approved') AND p.expires_at <= now() THEN 'expired'
              WHEN p.status = 'consumed' THEN 'expired' ELSE p.status END
    INTO v_status FROM auth.device_pairings p WHERE p.device_code_hash = p_device_code_hash;
  IF FOUND THEN RETURN QUERY SELECT v_status, NULL::uuid, NULL::uuid; END IF;
END $$;

-- QM-4.1: atomik qabul, email mosligi, o'rin limiti workspace lock ostida, keyin a'zolik
CREATE FUNCTION auth.accept_invitation(p_token_hash bytea)
  RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user   uuid := app.current_user();
  v_email  text;
  v_inv    record;
  v_role   text;
  v_limit  bigint;
  v_count  bigint;
BEGIN
  SELECT lower(u.email) INTO v_email FROM auth.users u WHERE u.id = v_user AND u.deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = 'insufficient_privilege'; END IF;

  SELECT i.tenant_id, i.id, lower(i.email) AS email INTO v_inv FROM app.invitations i
   WHERE i.token_hash = p_token_hash AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now();
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF v_inv.email <> v_email THEN RAISE EXCEPTION 'invitation is for another account' USING ERRCODE = 'insufficient_privilege'; END IF;

  PERFORM 1 FROM app.workspaces w WHERE w.id = v_inv.tenant_id AND w.deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;

  -- Atomik: parallel qabuldan faqat bittasi o'tadi (ikkinchisi qator lock'idan keyin 0 qator ko'radi)
  UPDATE app.invitations i SET accepted_at = now()
   WHERE i.tenant_id = v_inv.tenant_id AND i.id = v_inv.id AND i.accepted_at IS NULL AND i.revoked_at IS NULL
     AND i.expires_at > now()
  RETURNING i.role INTO v_role;
  IF NOT FOUND THEN RETURN NULL; END IF;

  IF NOT EXISTS (SELECT 1 FROM app.memberships m WHERE m.tenant_id = v_inv.tenant_id AND m.user_id = v_user) THEN
    SELECT e.value INTO v_limit FROM app.entitlements e
     WHERE e.tenant_id = v_inv.tenant_id AND e.key = 'seats' AND (e.valid_until IS NULL OR e.valid_until > now());
    IF NOT FOUND THEN v_limit := 0; END IF;
    SELECT count(*) INTO v_count FROM app.memberships m WHERE m.tenant_id = v_inv.tenant_id;
    IF v_limit IS NOT NULL AND v_count >= v_limit THEN
      RAISE EXCEPTION 'seat limit reached' USING ERRCODE = 'check_violation', HINT = 'plan_limit';
    END IF;
    INSERT INTO app.memberships (tenant_id, user_id, role) VALUES (v_inv.tenant_id, v_user, v_role);
    INSERT INTO app.audit_log (tenant_id, actor_type, actor_id, action, object_type, object_id, meta)
    VALUES (v_inv.tenant_id, 'user', v_user, 'member.join', 'invitation', v_inv.id::text, jsonb_build_object('role', v_role));
  END IF;
  RETURN v_inv.tenant_id;
END $$;

-- Mehmon ochilishi auditi (§3): joriy tenant va havola (withTenant + guest_link_id) bo'yicha
CREATE FUNCTION app.log_guest_open(p_ip inet)
  RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.current_tenant();
  v_link   uuid := app.current_guest_link();
BEGIN
  IF v_tenant IS NULL OR v_link IS NULL THEN RAISE EXCEPTION 'guest context required' USING ERRCODE = 'insufficient_privilege'; END IF;
  UPDATE app.guest_links SET last_opened_at = now() WHERE tenant_id = v_tenant AND id = v_link;
  IF NOT FOUND THEN RAISE EXCEPTION 'guest context required' USING ERRCODE = 'insufficient_privilege'; END IF;
  INSERT INTO app.audit_log (tenant_id, actor_type, actor_id, action, object_type, object_id, ip)
  VALUES (v_tenant, 'guest', v_link, 'guest.open', 'guest_link', v_link::text, p_ip);
END $$;

-- Workspace'ni o'chirish / tiklash (US-7, §4, db-schema §5.1): faqat joriy tenantning Owner'i; vaqtni DB qo'yadi
-- (purge — 30 kundan keyin). O'chirishda o'sha tranzaksiyada qurilma tokenlari, mehmon havolalari va sessiyalari, ochiq
-- takliflar bekor qilinadi; tiklashda ular qaytmaydi.
CREATE FUNCTION app.delete_workspace()
  RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.current_tenant();
  v_user   uuid := app.current_user();
BEGIN
  IF v_tenant IS NULL OR v_user IS NULL OR NOT EXISTS (
       SELECT 1 FROM app.memberships m WHERE m.tenant_id = v_tenant AND m.user_id = v_user AND m.role = 'owner') THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = 'insufficient_privilege';
  END IF;
  UPDATE app.workspaces SET deleted_at = now(), purge_after = now() + interval '30 days'
   WHERE id = v_tenant AND deleted_at IS NULL;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE app.devices SET revoked_at = now() WHERE tenant_id = v_tenant AND revoked_at IS NULL;
  UPDATE app.guest_links SET revoked_at = now() WHERE tenant_id = v_tenant AND revoked_at IS NULL;
  UPDATE auth.sessions SET revoked_at = now() WHERE guest_tenant_id = v_tenant AND revoked_at IS NULL;
  UPDATE app.invitations SET revoked_at = now() WHERE tenant_id = v_tenant AND accepted_at IS NULL AND revoked_at IS NULL;
  INSERT INTO app.audit_log (tenant_id, actor_type, actor_id, action, object_type, object_id)
  VALUES (v_tenant, 'user', v_user, 'workspace.delete', 'workspace', v_tenant::text);
  RETURN true;
END $$;

CREATE FUNCTION app.restore_workspace()
  RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.current_tenant();
  v_user   uuid := app.current_user();
BEGIN
  IF v_tenant IS NULL OR v_user IS NULL OR NOT EXISTS (
       SELECT 1 FROM app.memberships m WHERE m.tenant_id = v_tenant AND m.user_id = v_user AND m.role = 'owner') THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = 'insufficient_privilege';
  END IF;
  UPDATE app.workspaces SET deleted_at = NULL, purge_after = NULL
   WHERE id = v_tenant AND deleted_at IS NOT NULL AND purge_after > now();
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO app.audit_log (tenant_id, actor_type, actor_id, action, object_type, object_id)
  VALUES (v_tenant, 'user', v_user, 'workspace.restore', 'workspace', v_tenant::text);
  RETURN true;
END $$;

-- Webhook idempotentligi: yangi hodisa → true
CREATE FUNCTION billing.record_event(p_provider text, p_event_id text, p_type text)
  RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO billing.events (provider, event_id, type) VALUES (p_provider, p_event_id, p_type) ON CONFLICT DO NOTHING;
  RETURN FOUND;
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA auth, billing FROM PUBLIC;
REVOKE ALL ON FUNCTION app.log_guest_open(inet), app.delete_workspace(), app.restore_workspace() FROM PUBLIC;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth, billing TO co_app;
GRANT EXECUTE ON FUNCTION app.log_guest_open(inet), app.delete_workspace(), app.restore_workspace() TO co_app;

RESET ROLE;
SET ROLE co_maint;

-- Tozalash (§4): hammasi joriy tenant bo'yicha, partiyalab; o'chirilgan qatorlar soni qaytadi
CREATE FUNCTION app.purge_notifications(p_limit integer DEFAULT 5000)
  RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.current_tenant();
  v_days   bigint;
  n        integer;
BEGIN
  SELECT e.value INTO v_days FROM app.entitlements e WHERE e.tenant_id = v_tenant AND e.key = 'history_days';
  IF NOT FOUND THEN v_days := 1; END IF;       -- entitlement yo'q → eng qisqa (Free)
  IF v_days IS NULL THEN RETURN 0; END IF;     -- cheksiz
  DELETE FROM app.notifications n0 WHERE (n0.tenant_id, n0.id) IN (
    SELECT n1.tenant_id, n1.id FROM app.notifications n1
     WHERE n1.tenant_id = v_tenant AND n1.created_at < now() - make_interval(days => v_days::int) LIMIT p_limit);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

-- audit_log: 90 kundan keyin IP NULL, 365 kundan keyin yozuv o'chadi
CREATE FUNCTION app.purge_audit(p_limit integer DEFAULT 5000)
  RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.current_tenant();
  n1 integer;
  n2 integer;
BEGIN
  UPDATE app.audit_log a SET ip = NULL WHERE (a.tenant_id, a.id) IN (
    SELECT b.tenant_id, b.id FROM app.audit_log b
     WHERE b.tenant_id = v_tenant AND b.ip IS NOT NULL AND b.at < now() - interval '90 days' LIMIT p_limit);
  GET DIAGNOSTICS n1 = ROW_COUNT;
  DELETE FROM app.audit_log a WHERE (a.tenant_id, a.id) IN (
    SELECT b.tenant_id, b.id FROM app.audit_log b
     WHERE b.tenant_id = v_tenant AND b.at < now() - interval '365 days' LIMIT p_limit);
  GET DIAGNOSTICS n2 = ROW_COUNT;
  RETURN n1 + n2;
END $$;

-- Workspace'ni yakuniy o'chirish (US-7): faqat deleted_at qo'yilgan va purge_after o'tgan bo'lsa.
-- Avval obuna billing.archive ga, keyin workspace qatori — qolgan tenant qatorlari CASCADE bilan ketadi.
CREATE FUNCTION app.purge_workspace()
  RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_tenant uuid := app.current_tenant();
BEGIN
  PERFORM 1 FROM app.workspaces w
   WHERE w.id = v_tenant AND w.deleted_at IS NOT NULL AND w.purge_after IS NOT NULL AND w.purge_after <= now();
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO billing.archive (tenant_id, provider, provider_customer_id, provider_subscription_id, plan, status, seats,
                               current_period_end)
  SELECT s.tenant_id, s.provider, s.provider_customer_id, s.provider_subscription_id, s.plan, s.status, s.seats,
         s.current_period_end
    FROM app.subscriptions s WHERE s.tenant_id = v_tenant;
  DELETE FROM app.workspaces w WHERE w.id = v_tenant;
  RETURN FOUND;
END $$;

-- auth jadvallari (tenantdan tashqari): magic-link/juftlash 24 soat, sessiya muddatidan 30 kun, auth_events 90 kun
CREATE FUNCTION auth.purge_expired(p_limit integer DEFAULT 5000)
  RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  total integer := 0;
  n     integer;
BEGIN
  DELETE FROM auth.magic_links m WHERE m.token_hash IN (
    SELECT token_hash FROM auth.magic_links WHERE expires_at < now() - interval '24 hours' LIMIT p_limit);
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  DELETE FROM auth.device_pairings p WHERE p.id IN (
    SELECT id FROM auth.device_pairings WHERE expires_at < now() - interval '24 hours' LIMIT p_limit);
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  DELETE FROM auth.sessions s WHERE s.id IN (
    SELECT id FROM auth.sessions WHERE expires_at < now() - interval '30 days' LIMIT p_limit);
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  DELETE FROM auth.auth_events e WHERE e.id IN (
    SELECT id FROM auth.auth_events WHERE at < now() - interval '90 days' LIMIT p_limit);
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  DELETE FROM auth.rate_limits r WHERE (r.key, r.window_start) IN (
    SELECT key, window_start FROM auth.rate_limits WHERE window_start < now() - interval '1 day' LIMIT p_limit);
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  RETURN total;
END $$;

REVOKE ALL ON FUNCTION app.purge_notifications(integer), app.purge_audit(integer), app.purge_workspace(),
                       auth.purge_expired(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.purge_notifications(integer), app.purge_audit(integer), app.purge_workspace(),
                          auth.purge_expired(integer) TO co_app;

RESET ROLE;
REVOKE CREATE ON SCHEMA auth, billing, app FROM co_auth;
REVOKE CREATE ON SCHEMA auth, app FROM co_maint;
-- trigger funksiyalari hech kimga EXECUTE kerak emas
REVOKE ALL ON FUNCTION app.check_last_owner(), app.forbid_key_change() FROM PUBLIC;
