-- 0002_ops: operator boshqaruvi (docs/saas/db-schema.md §9, operator.md §5; M-16a). co_migrator bilan, bitta tranzaksiyada.
-- Oldin bootstrap.sql (co_ops, co_opsdef rollari va co_ops log sozlamalari) yuritilgan bo'lishi shart.
-- Tartib: app o'zgarishlari → ops jadvallari → grant/RLS → auth (co_auth) funksiyalari → ops (co_opsdef) funksiyalari.
-- Umumiy qoida (§9.3): ops.* — SECURITY DEFINER, egasi co_opsdef, search_path = pg_catalog, ops, pg_temp; aktor xom token
-- bilan keladi, xesh ichkarida; rad etish RAISE emas — audit + 'denied'; amal savepoint ichida, xatoda audit 'error'.

-- ── app: workspace holati (§9.2 oxiri) ───────────────────────────────────────────────────────────────────────────────
ALTER TABLE app.workspaces
  ADD COLUMN status text NOT NULL DEFAULT 'active',
  ADD COLUMN status_reason text,
  ADD COLUMN status_changed_at timestamptz,
  ADD COLUMN status_changed_by_kind text,
  ADD COLUMN status_changed_by uuid;
ALTER TABLE app.workspaces
  ADD CONSTRAINT workspaces_status_check CHECK (
        (status = 'active' AND status_reason IS NULL)
     OR (status = 'paused' AND status_reason = 'customer_request')
     OR (status = 'suspended' AND status_reason IN ('abuse', 'security', 'legal'))) NOT VALID,
  ADD CONSTRAINT workspaces_status_by_check CHECK (status_changed_by_kind IN ('operator', 'owner')) NOT VALID;
ALTER TABLE app.workspaces VALIDATE CONSTRAINT workspaces_status_check;
ALTER TABLE app.workspaces VALIDATE CONSTRAINT workspaces_status_by_check;
CREATE INDEX workspaces_status_idx ON app.workspaces (status) WHERE status <> 'active';

-- audit_log: operator aktori va holat amallari (CHECK'lar NOT VALID + VALIDATE bilan almashtiriladi)
ALTER TABLE app.audit_log DROP CONSTRAINT audit_log_actor_type_check,
  ADD CONSTRAINT audit_log_actor_type_check CHECK (actor_type IN ('user', 'device', 'guest', 'system', 'operator')) NOT VALID;
ALTER TABLE app.audit_log DROP CONSTRAINT audit_log_action_check,
  ADD CONSTRAINT audit_log_action_check CHECK (action IN (
    'session.open', 'workspace.rename', 'workspace.delete', 'workspace.restore', 'workspace.status', 'tenant.revoke_tokens',
    'member.invite', 'member.join', 'member.role', 'member.remove', 'invite.revoke',
    'device.pair', 'device.revoke', 'device.rotate', 'device.freeze', 'device.unfreeze', 'device.write',
    'office.freeze', 'office.unfreeze', 'guest.create', 'guest.revoke', 'guest.open',
    'permission.answer', 'task.send', 'billing.plan', 'mfa.enable', 'mfa.disable')) NOT VALID;
ALTER TABLE app.audit_log DROP CONSTRAINT audit_log_meta_check,
  ADD CONSTRAINT audit_log_meta_check CHECK (
    jsonb_typeof(meta) = 'object'
    AND octet_length(meta::text) <= 1024
    AND meta - ARRAY['role', 'old_role', 'scopes', 'plan', 'old_plan', 'reason', 'count', 'method', 'status', 'ticket'] = '{}'::jsonb) NOT VALID;
ALTER TABLE app.audit_log VALIDATE CONSTRAINT audit_log_actor_type_check;
ALTER TABLE app.audit_log VALIDATE CONSTRAINT audit_log_action_check;
ALTER TABLE app.audit_log VALIDATE CONSTRAINT audit_log_meta_check;

-- ── ops sxemasi va jadvallari (§9.2) ─────────────────────────────────────────────────────────────────────────────────
CREATE SCHEMA ops;
REVOKE ALL ON SCHEMA ops FROM PUBLIC;
GRANT USAGE ON SCHEMA ops TO co_ops, co_opsdef, co_app;
GRANT USAGE ON SCHEMA app, auth TO co_opsdef;

CREATE TABLE ops.operators (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email           text NOT NULL CHECK (length(email) BETWEEN 3 AND 254 AND email ~ '^[^@[:space:][:cntrl:]]+@[^@[:space:][:cntrl:]]+$'),
  display_name    text CHECK (length(display_name) BETWEEN 1 AND 80 AND display_name !~ '[[:cntrl:]]'),
  role            text NOT NULL CHECK (role IN ('ops-viewer', 'ops-admin', 'ops-owner')),
  totp_secret_enc bytea NOT NULL CHECK (octet_length(totp_secret_enc) BETWEEN 16 AND 256),
  totp_last_step  bigint,
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until    timestamptz,
  created_by      uuid REFERENCES ops.operators,
  created_at      timestamptz NOT NULL DEFAULT now(),
  disabled_at     timestamptz
);
CREATE UNIQUE INDEX operators_email_uq ON ops.operators (lower(email));

CREATE TABLE ops.operator_recovery_codes (
  operator_id uuid NOT NULL REFERENCES ops.operators ON DELETE CASCADE,
  code_hash   bytea NOT NULL CHECK (octet_length(code_hash) = 32),
  used_at     timestamptz,
  PRIMARY KEY (operator_id, code_hash)
);

CREATE TABLE ops.login_codes (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_code_hash bytea NOT NULL UNIQUE CHECK (octet_length(device_code_hash) = 32),
  user_code_hash   bytea NOT NULL CHECK (octet_length(user_code_hash) = 32),
  status           text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'consumed', 'denied', 'expired')),
  requested_ip     inet,
  requested_device text CHECK (length(requested_device) BETWEEN 1 AND 80 AND requested_device !~ '[[:cntrl:]]'),
  created_at       timestamptz NOT NULL DEFAULT now(),
  expires_at       timestamptz NOT NULL DEFAULT now() + interval '5 minutes',
  approved_by      uuid REFERENCES ops.operators,
  approved_ip      inet,
  CHECK (expires_at > created_at AND expires_at <= created_at + interval '5 minutes'),
  CHECK (status NOT IN ('approved', 'consumed') OR approved_by IS NOT NULL)
);
CREATE UNIQUE INDEX login_codes_user_code_uq ON ops.login_codes (user_code_hash) WHERE status = 'pending';

CREATE TABLE ops.sessions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id  uuid NOT NULL REFERENCES ops.operators,
  token_hash   bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  stepup_at    timestamptz,
  ip           inet,
  user_agent   text CHECK (length(user_agent) <= 200 AND user_agent !~ '[[:cntrl:]]'),
  revoked_at   timestamptz,
  CHECK (expires_at > created_at AND expires_at <= created_at + interval '8 hours')
);
CREATE INDEX ops_sessions_operator_idx ON ops.sessions (operator_id);

-- revoked_at kelajakda bo'lishi mumkin: rotatsiyada eski token 10 daqiqadan keyin bekor bo'ladi
CREATE TABLE ops.agent_tokens (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_key     text NOT NULL CHECK (agent_key ~ '^[a-z0-9-]{1,40}$'),
  token_hash    bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  scopes        text[] NOT NULL CHECK (cardinality(scopes) >= 1 AND scopes <@ ARRAY['ops:read', 'ops:propose']),
  node_identity text NOT NULL CHECK (length(node_identity) BETWEEN 1 AND 128 AND node_identity !~ '[[:cntrl:]]'),
  issued_by     uuid REFERENCES ops.operators,
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  last_used_at  timestamptz,
  rotated_from  uuid REFERENCES ops.agent_tokens,
  root_issued_at timestamptz NOT NULL DEFAULT now(),   -- rotatsiya zanjirining boshi: zanjir 7 kundan uzoq yashamaydi
  revoked_at    timestamptz,
  revoked_by    uuid REFERENCES ops.operators,
  CHECK (expires_at > created_at AND expires_at <= created_at + interval '24 hours')
);
CREATE INDEX agent_tokens_key_idx ON ops.agent_tokens (agent_key) WHERE revoked_at IS NULL;

CREATE TABLE ops.pending_actions (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at           timestamptz NOT NULL DEFAULT now(),
  expires_at           timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  proposed_by_token    uuid REFERENCES ops.agent_tokens,
  proposed_by_operator uuid REFERENCES ops.operators,
  action               text NOT NULL CHECK (action IN ('workspace.set_status', 'tenant.revoke_tokens', 'connector.min_version', 'banner.set')),
  target_tenant_id     uuid REFERENCES app.workspaces ON DELETE CASCADE,
  payload              jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(payload) = 'object' AND octet_length(payload::text) <= 2048),
  payload_hash         bytea NOT NULL CHECK (octet_length(payload_hash) = 32),
  reason_untrusted     text CHECK (length(reason_untrusted) <= 500),
  ticket               text CHECK (ticket ~ '^[A-Za-z0-9_.:#/-]{1,64}$'),
  status               text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'executed', 'rejected', 'expired')),
  decided_by           uuid REFERENCES ops.operators,
  decided_at           timestamptz,
  decided_session      uuid REFERENCES ops.sessions,
  self_approved        boolean,
  CHECK ((proposed_by_token IS NULL) <> (proposed_by_operator IS NULL)),
  CHECK (expires_at > created_at AND expires_at <= created_at + interval '24 hours')
);
CREATE INDEX pending_actions_pending_idx ON ops.pending_actions (status, created_at) WHERE status = 'pending';
CREATE INDEX pending_actions_target_idx ON ops.pending_actions (target_tenant_id) WHERE target_tenant_id IS NOT NULL;

-- Append-only, hash-zanjir; target_tenant_id'da FK yo'q (audit tenantdan uzoq yashaydi)
CREATE TABLE ops.audit (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at               timestamptz NOT NULL,
  actor_kind       text NOT NULL CHECK (actor_kind IN ('operator', 'agent', 'db', 'system')),
  actor_id         uuid,
  session_id       uuid,
  action           text NOT NULL CHECK (action IN (
                     'login.start', 'login.approve', 'login.poll', 'login.fail', 'totp.material', 'totp.consume', 'totp.fail',
                     'logout', 'tenant.list', 'tenant.get', 'tenant.find_by_email', 'version.distribution', 'audit.query',
                     'audit.verify', 'audit.checkpoint', 'pending.list', 'action.propose', 'action.approve', 'action.reject',
                     'workspace.set_status', 'tenant.revoke_tokens', 'connector.policy', 'banner.set', 'banner.clear',
                     'kill_switch.set', 'kill_switch.emergency', 'operator.add', 'operator.role', 'operator.disable',
                     'agent_token.issue', 'agent_token.revoke', 'agent_token.rotate', 'purge.legal_hold')),
  target_tenant_id uuid,
  target_ref       text CHECK (length(target_ref) <= 64),
  reason_code      text CHECK (reason_code ~ '^[a-z_]{1,32}$'),
  ticket           text CHECK (length(ticket) <= 64),
  result           text NOT NULL CHECK (result IN ('ok', 'denied', 'error')),
  ip               inet,
  meta             jsonb NOT NULL DEFAULT '{}' CHECK (
                     jsonb_typeof(meta) = 'object' AND octet_length(meta::text) <= 1024
                     AND meta - ARRAY['status', 'reason', 'role', 'scopes', 'channel', 'version', 'count', 'self_approved',
                                      'error', 'action', 'remote_write_off', 'signup_off', 'level', 'agent_key'] = '{}'::jsonb),
  prev_hash        bytea NOT NULL CHECK (octet_length(prev_hash) = 32),
  row_hash         bytea NOT NULL CHECK (octet_length(row_hash) = 32)
);
CREATE INDEX ops_audit_at_idx ON ops.audit (at);
CREATE INDEX ops_audit_target_idx ON ops.audit (target_tenant_id, at) WHERE target_tenant_id IS NOT NULL;
CREATE INDEX ops_audit_actor_idx ON ops.audit (actor_id, at) WHERE actor_id IS NOT NULL;

CREATE TABLE ops.audit_checkpoints (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  upto_id     bigint NOT NULL,
  head_hash   bytea NOT NULL CHECK (octet_length(head_hash) = 32),
  created_at  timestamptz NOT NULL DEFAULT now(),
  exported_at timestamptz
);

CREATE TABLE ops.settings (
  id                  boolean PRIMARY KEY DEFAULT true CHECK (id),
  remote_write_off    boolean NOT NULL DEFAULT false,
  remote_write_reason text CHECK (length(remote_write_reason) <= 200 AND remote_write_reason !~ '[[:cntrl:]]'),
  signup_off          boolean NOT NULL DEFAULT false,
  version             bigint NOT NULL DEFAULT 1,
  updated_at          timestamptz NOT NULL DEFAULT now(),
  updated_by          uuid REFERENCES ops.operators
);

CREATE TABLE ops.connector_policy (
  channel         text PRIMARY KEY CHECK (channel IN ('stable', 'beta')),
  min_version     text NOT NULL CHECK (min_version ~ '^\d+\.\d+\.\d+$'),
  warn_below      text NOT NULL CHECK (warn_below ~ '^\d+\.\d+\.\d+$'),
  enforce_at      timestamptz,
  security_urgent boolean NOT NULL DEFAULT false,
  updated_at      timestamptz NOT NULL DEFAULT now(),
  updated_by      uuid REFERENCES ops.operators,
  CHECK (security_urgent OR enforce_at IS NULL OR enforce_at >= updated_at + interval '14 days')
);

CREATE TABLE ops.banners (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  level      text NOT NULL CHECK (level IN ('info', 'warn', 'critical')),
  message    text NOT NULL CHECK (length(message) BETWEEN 1 AND 280 AND message !~ '[[:cntrl:]]'),
  starts_at  timestamptz NOT NULL DEFAULT now(),
  ends_at    timestamptz,
  created_by uuid REFERENCES ops.operators,
  created_at timestamptz NOT NULL DEFAULT now(),
  cleared_at timestamptz,
  CHECK (ends_at IS NULL OR ends_at > starts_at)
);
CREATE INDEX banners_active_idx ON ops.banners (starts_at) WHERE cleared_at IS NULL;

CREATE UNLOGGED TABLE ops.rate_limits (
  key          text NOT NULL CHECK (length(key) BETWEEN 1 AND 200),
  window_start timestamptz NOT NULL,
  count        integer NOT NULL DEFAULT 1,
  PRIMARY KEY (key, window_start)
);

INSERT INTO ops.settings (id) VALUES (true);
-- login_totp_material noma'lum email / kod uchun soxta ciphertext hosil qiladigan maxfiy urug' (co_ops o'qiy olmaydi)
CREATE TABLE ops.secrets (
  id        boolean PRIMARY KEY DEFAULT true CHECK (id),
  fake_seed bytea NOT NULL CHECK (octet_length(fake_seed) = 32)
);
INSERT INTO ops.secrets (fake_seed) VALUES (sha256(convert_to(gen_random_uuid()::text || clock_timestamp()::text || gen_random_uuid()::text, 'UTF8')));
INSERT INTO ops.connector_policy (channel, min_version, warn_below) VALUES ('stable', '0.0.0', '0.0.0'), ('beta', '0.0.0', '0.0.0');

-- ── Grant'lar (§9.4). co_ops'ga jadval huquqi umuman yo'q — faqat funksiyalar ────────────────────────────────────────
GRANT SELECT, INSERT, UPDATE (role, display_name, totp_last_step, failed_attempts, locked_until, disabled_at) ON ops.operators TO co_opsdef;
GRANT SELECT, INSERT, UPDATE (used_at) ON ops.operator_recovery_codes TO co_opsdef;
GRANT SELECT, INSERT, UPDATE (status, approved_by, approved_ip) ON ops.login_codes TO co_opsdef;
GRANT SELECT, INSERT, UPDATE (last_seen_at, stepup_at, revoked_at) ON ops.sessions TO co_opsdef;
GRANT SELECT, INSERT, UPDATE (last_used_at, revoked_at, revoked_by) ON ops.agent_tokens TO co_opsdef;
GRANT SELECT, INSERT, UPDATE (status, decided_by, decided_at, decided_session, self_approved) ON ops.pending_actions TO co_opsdef;
GRANT SELECT, INSERT ON ops.audit, ops.audit_checkpoints TO co_opsdef;
GRANT USAGE ON SEQUENCE ops.audit_id_seq TO co_opsdef;        -- id hash'ga kiradi, shuning uchun insert'dan oldin olinadi
GRANT SELECT, UPDATE (remote_write_off, remote_write_reason, signup_off, version, updated_at, updated_by) ON ops.settings TO co_opsdef;
GRANT SELECT, UPDATE (min_version, warn_below, enforce_at, security_urgent, updated_at, updated_by) ON ops.connector_policy TO co_opsdef;
GRANT SELECT, INSERT, UPDATE (cleared_at) ON ops.banners TO co_opsdef;
GRANT SELECT, INSERT, UPDATE ON ops.rate_limits TO co_opsdef;
GRANT SELECT ON ops.secrets TO co_opsdef;

-- app: faqat metadata ustunlari (ofis/agent nomlari, email, IP, device name/last_ip YO'Q)
GRANT SELECT (id, name, status, status_reason, status_changed_at, status_changed_by_kind, status_changed_by, created_at, deleted_at),
      UPDATE (status, status_reason, status_changed_at, status_changed_by_kind, status_changed_by) ON app.workspaces TO co_opsdef;
GRANT SELECT (tenant_id, plan, status, trial_ends_at, grace_until, current_period_end, seats) ON app.subscriptions TO co_opsdef;
GRANT SELECT (tenant_id, os, connector_version, last_seen_at, revoked_at, frozen_at) ON app.devices TO co_opsdef;
GRANT SELECT (tenant_id, role) ON app.memberships TO co_opsdef;
GRANT SELECT (tenant_id, status) ON app.offices, app.agents TO co_opsdef;
GRANT INSERT ON app.audit_log TO co_opsdef;

-- co_auth: set_paused uchun holat ustunlari, revoke_tenant_tokens uchun (revoked_at allaqachon bor)
GRANT SELECT (status), UPDATE (status, status_reason, status_changed_at, status_changed_by_kind, status_changed_by) ON app.workspaces TO co_auth;

-- ── RLS (§9.4): ops jadvallarida ENABLE + FORCE, co_migrator + co_opsdef buyruq bo'yicha ──────────────────────────────
DO $$
DECLARE t regclass;
BEGIN
  FOR t IN SELECT c.oid::regclass FROM pg_class c WHERE c.relnamespace = 'ops'::regnamespace AND c.relkind = 'r' LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY migrator_all ON %s FOR ALL TO co_migrator USING (true) WITH CHECK (true)', t);
    EXECUTE format('CREATE POLICY opsdef_select ON %s FOR SELECT TO co_opsdef USING (true)', t);
  END LOOP;
END $$;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['operators', 'operator_recovery_codes', 'login_codes', 'sessions', 'agent_tokens', 'pending_actions',
                           'audit', 'audit_checkpoints', 'banners', 'rate_limits'] LOOP
    EXECUTE format('CREATE POLICY opsdef_insert ON ops.%I FOR INSERT TO co_opsdef WITH CHECK (true)', t);
  END LOOP;
  -- audit va audit_checkpoints — UPDATE siyosati yo'q (append-only)
  FOREACH t IN ARRAY ARRAY['operators', 'operator_recovery_codes', 'login_codes', 'sessions', 'agent_tokens', 'pending_actions',
                           'settings', 'connector_policy', 'banners', 'rate_limits'] LOOP
    EXECUTE format('CREATE POLICY opsdef_update ON ops.%I FOR UPDATE TO co_opsdef USING (true) WITH CHECK (true)', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['workspaces', 'subscriptions', 'devices', 'memberships', 'offices', 'agents'] LOOP
    EXECUTE format('CREATE POLICY opsdef_select ON app.%I FOR SELECT TO co_opsdef USING (true)', t);
  END LOOP;
END $$;
CREATE POLICY opsdef_update ON app.workspaces FOR UPDATE TO co_opsdef USING (true) WITH CHECK (status_changed_by_kind = 'operator');
CREATE POLICY opsdef_insert ON app.audit_log FOR INSERT TO co_opsdef WITH CHECK (actor_type = 'operator');
-- co_auth: suspended'ni faqat operator qo'yadi (co_auth yangi qatorda suspended + owner yoza olmaydi). suspended
-- workspace'ni Owner baribir o'chira oladi (delete_workspace holat ustunlariga tegmaydi). Holatdan chiqishni set_paused rad etadi.
DROP POLICY auth_update ON app.workspaces;
CREATE POLICY auth_update ON app.workspaces FOR UPDATE TO co_auth USING (true)
  WITH CHECK (status <> 'suspended' OR status_changed_by_kind = 'operator');

-- ── auth / app funksiyalari (egasi co_auth): holatni hisobga oladigan yangi versiyalar (§9.3 oxiri) ──────────────────
GRANT CREATE ON SCHEMA auth, app TO co_auth;
SET ROLE co_auth;

-- Qaytish turi o'zgaradi (workspace_status) — DROP + CREATE; grant'lar qayta beriladi
DROP FUNCTION auth.resolve_session(bytea);
DROP FUNCTION auth.resolve_device(bytea);
DROP FUNCTION auth.resolve_guest_link(bytea);
DROP FUNCTION auth.user_workspaces();

-- user sessiyasida tenant yo'q (workspace_status — user_workspaces() da); mehmon: suspended → bo'sh, paused → holat bilan
CREATE FUNCTION auth.resolve_session(p_token_hash bytea)
  RETURNS TABLE (session_id uuid, kind text, user_id uuid, tenant_id uuid, guest_link_id uuid, mfa_verified_at timestamptz,
                 workspace_status text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT s.id, s.kind, s.user_id, NULL::uuid, NULL::uuid, s.mfa_verified_at, NULL::text
    FROM auth.sessions s JOIN auth.users u ON u.id = s.user_id
   WHERE s.token_hash = p_token_hash AND s.kind = 'user' AND s.revoked_at IS NULL AND s.expires_at > now()
     AND u.deleted_at IS NULL
  UNION ALL
  SELECT s.id, s.kind, NULL::uuid, gl.tenant_id, gl.id, NULL::timestamptz, w.status
    FROM auth.sessions s
    JOIN app.guest_links gl ON gl.tenant_id = s.guest_tenant_id AND gl.id = s.guest_link_id
    JOIN app.workspaces w ON w.id = gl.tenant_id
   WHERE s.token_hash = p_token_hash AND s.kind = 'guest' AND s.revoked_at IS NULL AND s.expires_at > now()
     AND gl.revoked_at IS NULL AND gl.expires_at > now() AND w.deleted_at IS NULL AND w.status <> 'suspended'
$$;

-- suspended → bo'sh; paused → workspace_status = 'paused' (hub faqat o'qishga qo'yadi)
CREATE FUNCTION auth.resolve_device(p_token_hash bytea)
  RETURNS TABLE (tenant_id uuid, device_id uuid, scopes text[], workspace_status text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT d.tenant_id, d.id, d.scopes, w.status
    FROM app.devices d JOIN app.workspaces w ON w.id = d.tenant_id
   WHERE d.token_hash = p_token_hash AND d.revoked_at IS NULL AND d.frozen_at IS NULL AND w.deleted_at IS NULL
     AND w.status <> 'suspended'
$$;

CREATE FUNCTION auth.resolve_guest_link(p_token_hash bytea)
  RETURNS TABLE (tenant_id uuid, link_id uuid, password_hash text, workspace_status text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT gl.tenant_id, gl.id, gl.password_hash, w.status
    FROM app.guest_links gl JOIN app.workspaces w ON w.id = gl.tenant_id
   WHERE gl.token_hash = p_token_hash AND gl.revoked_at IS NULL AND gl.expires_at > now() AND w.deleted_at IS NULL
     AND w.status <> 'suspended'
$$;

-- suspended workspace ham qaytadi — foydalanuvchi holat sahifasini ko'radi
CREATE FUNCTION auth.user_workspaces()
  RETURNS TABLE (id uuid, name text, role text, status text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT w.id, w.name, m.role, w.status
    FROM app.memberships m JOIN app.workspaces w ON w.id = m.tenant_id
   WHERE m.user_id = app.current_user() AND w.deleted_at IS NULL
   ORDER BY w.created_at, w.id
$$;

-- suspended tenantda mehmon sessiyasi ochilmaydi
CREATE OR REPLACE FUNCTION auth.create_guest_session(p_link_token_hash bytea, p_token_hash bytea, p_ip inet, p_user_agent text)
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
   WHERE gl.token_hash = p_link_token_hash AND gl.revoked_at IS NULL AND gl.expires_at > now() AND w.deleted_at IS NULL
     AND w.status <> 'suspended';
  IF NOT FOUND THEN RETURN NULL; END IF;
  INSERT INTO auth.sessions (id, token_hash, kind, guest_tenant_id, guest_link_id, expires_at, ip, user_agent)
  VALUES (v_id, p_token_hash, 'guest', v_tenant, v_link, least(v_expires, now() + interval '24 hours'), p_ip,
          left(p_user_agent, 200));
  RETURN v_id;
END $$;

-- Yangi kirish faqat faol (active) workspace'ga: juftlash va taklif qabuli workspace lock'i ostida holatni tekshiradi
-- (db-schema §9.7a-2). Tana 0001 dagidek, faqat workspace sharti o'zgargan
CREATE OR REPLACE FUNCTION auth.pairing_approve(p_user_code_hash bytea, p_tenant_id uuid)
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
  PERFORM 1 FROM app.workspaces w WHERE w.id = p_tenant_id AND w.deleted_at IS NULL AND w.status = 'active' FOR UPDATE;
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

CREATE OR REPLACE FUNCTION auth.accept_invitation(p_token_hash bytea)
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

  PERFORM 1 FROM app.workspaces w WHERE w.id = v_inv.tenant_id AND w.deleted_at IS NULL AND w.status = 'active' FOR UPDATE;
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

-- Operator (co_opsdef) uchun tor auth funksiyalari: EXECUTE faqat co_opsdef
-- Email bo'yicha workspace'lar (faqat id) — ops.tenant_find_by_email ichida
CREATE FUNCTION auth.ops_workspaces_by_email(p_email text)
  RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT m.tenant_id FROM auth.users u JOIN app.memberships m ON m.user_id = u.id
   WHERE lower(u.email) = lower(p_email) AND u.deleted_at IS NULL
   ORDER BY m.tenant_id
$$;

-- Tenantning qurilma tokenlari, mehmon sessiyalari, tasdiqlangan (iste'mol qilinmagan) juftlashlari va ochiq takliflarini
-- bekor qilish (suspended / tenant.revoke_tokens). Foydalanuvchi sessiyalari tenantga bog'liq emas — ular qoladi.
CREATE FUNCTION auth.revoke_tenant_tokens(p_tenant_id uuid)
  RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE n1 integer; n2 integer; n3 integer; n4 integer;
BEGIN
  UPDATE app.devices SET revoked_at = now() WHERE tenant_id = p_tenant_id AND revoked_at IS NULL;
  GET DIAGNOSTICS n1 = ROW_COUNT;
  UPDATE auth.sessions SET revoked_at = now() WHERE guest_tenant_id = p_tenant_id AND revoked_at IS NULL;
  GET DIAGNOSTICS n2 = ROW_COUNT;
  UPDATE auth.device_pairings SET status = 'denied' WHERE approved_tenant_id = p_tenant_id AND status = 'approved';
  GET DIAGNOSTICS n3 = ROW_COUNT;
  UPDATE app.invitations SET revoked_at = now() WHERE tenant_id = p_tenant_id AND accepted_at IS NULL AND revoked_at IS NULL;
  GET DIAGNOSTICS n4 = ROW_COUNT;
  RETURN n1 + n2 + n3 + n4;
END $$;

-- Owner o'zi pauza qiladi / ochadi (O-3). suspended bo'lsa rad
CREATE FUNCTION app.set_paused(p_paused boolean)
  RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.current_tenant();
  v_user   uuid := app.current_user();
  v_status text;
  v_new    text := CASE WHEN p_paused THEN 'paused' ELSE 'active' END;
BEGIN
  IF v_tenant IS NULL OR v_user IS NULL OR NOT EXISTS (
       SELECT 1 FROM app.memberships m WHERE m.tenant_id = v_tenant AND m.user_id = v_user AND m.role = 'owner') THEN
    RETURN 'denied';
  END IF;
  SELECT w.status INTO v_status FROM app.workspaces w WHERE w.id = v_tenant AND w.deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR v_status = 'suspended' THEN RETURN 'denied'; END IF;
  IF v_status = v_new THEN RETURN 'ok'; END IF;
  UPDATE app.workspaces SET status = v_new, status_reason = CASE WHEN p_paused THEN 'customer_request' END,
         status_changed_at = now(), status_changed_by_kind = 'owner', status_changed_by = v_user
   WHERE id = v_tenant;
  INSERT INTO app.audit_log (tenant_id, actor_type, actor_id, action, object_type, object_id, meta)
  VALUES (v_tenant, 'user', v_user, 'workspace.status', 'workspace', v_tenant::text, jsonb_build_object('status', v_new));
  RETURN 'ok';
END $$;

-- RLS yordamchilari (definer co_auth — workspaces siyosatlari ichida o'zini qayta chaqirib rekursiyaga tushmasligi uchun);
-- tenant yo'q yoki topilmasa — false (fail-closed). tenant_writable: active; tenant_not_suspended: active yoki paused
CREATE FUNCTION app.tenant_writable()
  RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce((SELECT w.status = 'active' FROM app.workspaces w WHERE w.id = app.current_tenant()), false)
$$;

CREATE FUNCTION app.tenant_not_suspended()
  RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce((SELECT w.status <> 'suspended' FROM app.workspaces w WHERE w.id = app.current_tenant()), false)
$$;

REVOKE ALL ON FUNCTION auth.resolve_session(bytea), auth.resolve_device(bytea), auth.resolve_guest_link(bytea),
  auth.user_workspaces(), auth.ops_workspaces_by_email(text), auth.revoke_tenant_tokens(uuid), app.set_paused(boolean),
  app.tenant_writable(), app.tenant_not_suspended() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth.resolve_session(bytea), auth.resolve_device(bytea), auth.resolve_guest_link(bytea),
  auth.user_workspaces(), app.set_paused(boolean), app.tenant_writable(), app.tenant_not_suspended() TO co_app;
GRANT EXECUTE ON FUNCTION auth.ops_workspaces_by_email(text), auth.revoke_tenant_tokens(uuid) TO co_opsdef;

RESET ROLE;
REVOKE CREATE ON SCHEMA auth, app FROM co_auth;

-- Holat bo'yicha DB himoya qatlami (security M-16a O'rta-2, architect delta): co_app uchun RESTRICTIVE INSERT/UPDATE/DELETE.
-- suspended → yozish yo'q (o'qish bor). paused → connector ulanib turadi, hub oxirgi holatni (agents/offices/notifications,
-- devices.last_seen_at) yozaveradi; foydalanuvchi yozishini paused'da hub bloklaydi. Yangi kirish yo'llari (mehmon havolasi,
-- taklif) esa faqat active'da — INSERT tenant_writable() bilan (juftlash/qabul definer'larda allaqachon active talab qilinadi).
-- audit_log ro'yxatda YO'Q: audit hech qachon bloklanmaydi. Definer funksiyalar boshqa rol nomidan — ta'sir yo'q
DO $$
DECLARE t text; ins text;
BEGIN
  FOREACH t IN ARRAY ARRAY['workspaces', 'memberships', 'invitations', 'devices', 'offices', 'agents', 'notifications',
                           'guest_links', 'guest_link_offices', 'subscriptions', 'entitlements'] LOOP
    ins := CASE WHEN t IN ('invitations', 'guest_links', 'guest_link_offices') THEN 'app.tenant_writable()' ELSE 'app.tenant_not_suspended()' END;
    EXECUTE format('CREATE POLICY status_no_insert ON app.%I AS RESTRICTIVE FOR INSERT TO co_app WITH CHECK (%s)', t, ins);
    EXECUTE format('CREATE POLICY status_no_update ON app.%I AS RESTRICTIVE FOR UPDATE TO co_app
                      USING (app.tenant_not_suspended()) WITH CHECK (app.tenant_not_suspended())', t);
    EXECUTE format('CREATE POLICY status_no_delete ON app.%I AS RESTRICTIVE FOR DELETE TO co_app USING (app.tenant_not_suspended())', t);
  END LOOP;
END $$;

-- ── ops funksiyalari (egasi co_opsdef) ───────────────────────────────────────────────────────────────────────────────
GRANT CREATE ON SCHEMA ops TO co_opsdef;
SET ROLE co_opsdef;
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- Ichki yordamchilar (co_ops'ga EXECUTE yo'q) ───────────────────────────────────────────────────────────────────────
CREATE FUNCTION ops._hash(p_raw text) RETURNS bytea
  LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$ SELECT sha256(convert_to(p_raw, 'UTF8')) $$;

CREATE FUNCTION ops._rank(p_role text) RETURNS integer
  LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$ SELECT CASE p_role WHEN 'ops-viewer' THEN 1 WHEN 'ops-admin' THEN 2 WHEN 'ops-owner' THEN 3 ELSE 0 END $$;

-- Hash-zanjir uchun kanonik qator (vaqt — epoch soniya, TimeZone sozlamasiga bog'liq emas)
CREATE FUNCTION ops._audit_canon(a ops.audit) RETURNS bytea
  LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
  SELECT convert_to(jsonb_build_array(a.id, extract(epoch FROM a.at), a.actor_kind, a.actor_id, a.session_id, a.action,
                                      a.target_tenant_id, a.target_ref, a.reason_code, a.ticket, a.result, a.ip::text, a.meta)::text, 'UTF8')
$$;

-- Yagona yozish yo'li: advisory xact lock commit'gacha turadi → id tartibi = zanjir tartibi
CREATE FUNCTION ops.audit_append(p_kind text, p_actor uuid, p_session uuid, p_action text, p_tenant uuid, p_ref text,
                                 p_reason text, p_ticket text, p_result text, p_ip inet, p_meta jsonb DEFAULT '{}')
  RETURNS bigint
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE
  r ops.audit;
BEGIN
  PERFORM pg_advisory_xact_lock(1330660161);            -- "OPSA"
  SELECT a.row_hash INTO r.prev_hash FROM ops.audit a ORDER BY a.id DESC LIMIT 1;
  IF NOT FOUND THEN r.prev_hash := decode(repeat('00', 32), 'hex'); END IF;
  r.id := nextval('ops.audit_id_seq');
  r.at := clock_timestamp();
  r.actor_kind := p_kind; r.actor_id := p_actor; r.session_id := p_session; r.action := p_action;
  r.target_tenant_id := p_tenant; r.target_ref := left(p_ref, 64); r.reason_code := p_reason; r.ticket := left(p_ticket, 64);
  r.result := p_result; r.ip := p_ip; r.meta := coalesce(p_meta, '{}');
  r.row_hash := sha256(r.prev_hash || ops._audit_canon(r));
  INSERT INTO ops.audit OVERRIDING SYSTEM VALUE SELECT (r).*;
  RETURN r.id;
END $$;

-- Zanjirni tekshiradi: birinchi buzilgan qator id'si (butun bo'lsa NULL)
CREATE FUNCTION ops._audit_verify(OUT first_bad_id bigint, OUT checked bigint)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE
  r      ops.audit;
  v_prev bytea := decode(repeat('00', 32), 'hex');
BEGIN
  checked := 0;
  FOR r IN SELECT * FROM ops.audit ORDER BY id LOOP
    checked := checked + 1;
    IF r.prev_hash <> v_prev OR r.row_hash <> sha256(v_prev || ops._audit_canon(r)) THEN
      first_bad_id := r.id;
      RETURN;
    END IF;
    v_prev := r.row_hash;
  END LOOP;
END $$;

-- Operator sessiyasi: xom token → (ok, operator, sessiya, rol, ip). Rol yetmasa yoki step-up kerak bo'lib eskirgan bo'lsa ok=false
CREATE FUNCTION ops._session(p_token text, p_min_role text, p_stepup boolean,
                             OUT o_ok boolean, OUT o_operator uuid, OUT o_session uuid, OUT o_role text, OUT o_ip inet)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE v_stepup timestamptz;
BEGIN
  o_ok := false;
  SELECT s.operator_id, s.id, o.role, s.ip, s.stepup_at INTO o_operator, o_session, o_role, o_ip, v_stepup
    FROM ops.sessions s JOIN ops.operators o ON o.id = s.operator_id
   WHERE s.token_hash = ops._hash(p_token) AND s.revoked_at IS NULL AND s.expires_at > now() AND o.disabled_at IS NULL;
  IF NOT FOUND THEN RETURN; END IF;
  UPDATE ops.sessions SET last_seen_at = now() WHERE id = o_session;
  o_ok := ops._rank(o_role) >= ops._rank(p_min_role)
          AND (p_stepup IS NOT TRUE OR (v_stepup IS NOT NULL AND v_stepup >= now() - interval '15 minutes'));
END $$;

-- Agent tokeni: xom token + peer node identity + kerakli scope
CREATE FUNCTION ops._agent(p_token text, p_node text, p_scope text, OUT o_ok boolean, OUT o_id uuid, OUT o_key text)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE v_node text; v_scopes text[];
BEGIN
  o_ok := false;
  SELECT t.id, t.agent_key, t.node_identity, t.scopes INTO o_id, o_key, v_node, v_scopes
    FROM ops.agent_tokens t
   WHERE t.token_hash = ops._hash(p_token) AND (t.revoked_at IS NULL OR t.revoked_at > now()) AND t.expires_at > now();
  IF NOT FOUND THEN o_id := NULL; RETURN; END IF;
  IF v_node IS DISTINCT FROM p_node OR NOT (p_scope = ANY (v_scopes)) THEN RETURN; END IF;
  UPDATE ops.agent_tokens SET last_used_at = now() WHERE id = o_id;
  o_ok := true;
END $$;

-- TOTP step iste'moli: faqat now ± 1 oyna, qayta ishlatish taqiq, bloklangan/o'chirilgan operator — rad
CREATE FUNCTION ops._consume_step(p_operator uuid, p_step bigint) RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE v_now bigint := floor(extract(epoch FROM now()) / 30)::bigint;
BEGIN
  IF p_step IS NULL OR p_step < v_now - 1 OR p_step > v_now + 1 THEN RETURN false; END IF;
  UPDATE ops.operators SET totp_last_step = p_step, failed_attempts = 0
   WHERE id = p_operator AND disabled_at IS NULL AND (locked_until IS NULL OR locked_until <= now())
     AND (totp_last_step IS NULL OR totp_last_step < p_step);
  RETURN FOUND;
END $$;

CREATE FUNCTION ops._fail(p_operator uuid) RETURNS void
  LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
  UPDATE ops.operators
     SET failed_attempts = CASE WHEN failed_attempts + 1 >= 5 THEN 0 ELSE failed_attempts + 1 END,
         locked_until = CASE WHEN failed_attempts + 1 >= 5 THEN now() + interval '15 minutes' ELSE locked_until END
   WHERE id = p_operator
$$;

CREATE FUNCTION ops._rate_hit(p_key text, p_window_seconds integer) RETURNS integer
  LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
  INSERT INTO ops.rate_limits AS r (key, window_start, count)
  VALUES (p_key, to_timestamp(floor(extract(epoch FROM now()) / p_window_seconds) * p_window_seconds), 1)
  ON CONFLICT (key, window_start) DO UPDATE SET count = r.count + 1
  RETURNING count
$$;

CREATE FUNCTION ops._payload_hash(p_action text, p_target uuid, p_payload jsonb) RETURNS bytea
  LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$ SELECT sha256(convert_to(jsonb_build_array(p_action, p_target, p_payload)::text, 'UTF8')) $$;

-- Taklif payload'i amalga mosmi (kalitlar aniq, qiymatlar to'g'ri)
CREATE FUNCTION ops._valid_payload(p_action text, p_target uuid, p_payload jsonb) RETURNS boolean
  LANGUAGE plpgsql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE p jsonb := coalesce(p_payload, '{}');
BEGIN
  IF jsonb_typeof(p) <> 'object' OR octet_length(p::text) > 2048 THEN RETURN false; END IF;
  CASE p_action
    WHEN 'workspace.set_status' THEN
      RETURN coalesce(p_target IS NOT NULL AND p - ARRAY['status', 'reason_code'] = '{}'::jsonb
         AND ((p->>'status' = 'active' AND p->'reason_code' IS NULL)
           OR (p->>'status' = 'paused' AND p->>'reason_code' = 'customer_request')
           OR (p->>'status' = 'suspended' AND p->>'reason_code' IN ('abuse', 'security', 'legal'))), false);
    WHEN 'tenant.revoke_tokens' THEN
      RETURN coalesce(p_target IS NOT NULL AND p = '{}'::jsonb, false);
    WHEN 'connector.min_version' THEN
      RETURN coalesce(p_target IS NULL AND p - ARRAY['channel', 'min_version', 'warn_below', 'enforce_at', 'security_urgent'] = '{}'::jsonb
         AND p->>'channel' IN ('stable', 'beta') AND p->>'min_version' ~ '^\d+\.\d+\.\d+$' AND p->>'warn_below' ~ '^\d+\.\d+\.\d+$'
         AND coalesce(jsonb_typeof(p->'security_urgent'), 'boolean') = 'boolean'
         AND (p->'enforce_at' IS NULL OR (p->>'enforce_at')::timestamptz IS NOT NULL), false);
    WHEN 'banner.set' THEN
      RETURN coalesce(p_target IS NULL AND p - ARRAY['level', 'message', 'starts_at', 'ends_at'] = '{}'::jsonb
         AND p->>'level' IN ('info', 'warn', 'critical') AND length(p->>'message') BETWEEN 1 AND 280
         AND (p->'starts_at' IS NULL OR (p->>'starts_at')::timestamptz IS NOT NULL)
         AND (p->'ends_at' IS NULL OR (p->>'ends_at')::timestamptz IS NOT NULL), false);
    ELSE RETURN false;
  END CASE;
EXCEPTION WHEN others THEN
  RETURN false;     -- noto'g'ri vaqt formati va h.k.
END $$;

-- Amallar (ichki): to'g'ridan-to'g'ri chaqiruv va approve_action shulardan foydalanadi
CREATE FUNCTION ops._do_set_status(p_tenant uuid, p_status text, p_reason text, p_operator uuid, p_ticket text) RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
BEGIN
  UPDATE app.workspaces SET status = p_status, status_reason = p_reason, status_changed_at = now(),
         status_changed_by_kind = 'operator', status_changed_by = p_operator
   WHERE id = p_tenant;
  IF NOT FOUND THEN RAISE EXCEPTION 'workspace not found' USING ERRCODE = 'no_data_found'; END IF;
  INSERT INTO app.audit_log (tenant_id, actor_type, actor_id, action, object_type, object_id, meta)
  VALUES (p_tenant, 'operator', p_operator, 'workspace.status', 'workspace', p_tenant::text,
          jsonb_strip_nulls(jsonb_build_object('status', p_status, 'reason', p_reason, 'ticket', p_ticket)));
  IF p_status = 'suspended' THEN
    PERFORM auth.revoke_tenant_tokens(p_tenant);
  END IF;
  PERFORM pg_notify('ops_tenant_status', p_tenant::text);   -- hub ochiq WS'larni darhol uzadi (P0-b)
END $$;

CREATE FUNCTION ops._do_revoke_tokens(p_tenant uuid, p_operator uuid, p_ticket text) RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE n integer;
BEGIN
  PERFORM 1 FROM app.workspaces WHERE id = p_tenant;
  IF NOT FOUND THEN RAISE EXCEPTION 'workspace not found' USING ERRCODE = 'no_data_found'; END IF;
  n := auth.revoke_tenant_tokens(p_tenant);
  INSERT INTO app.audit_log (tenant_id, actor_type, actor_id, action, object_type, object_id, meta)
  VALUES (p_tenant, 'operator', p_operator, 'tenant.revoke_tokens', 'workspace', p_tenant::text,
          jsonb_strip_nulls(jsonb_build_object('count', n, 'ticket', p_ticket)));
  PERFORM pg_notify('ops_tenant_status', p_tenant::text);
END $$;

CREATE FUNCTION ops._do_connector_policy(p_channel text, p_min text, p_warn text, p_enforce_at timestamptz,
                                         p_urgent boolean, p_operator uuid) RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE v bigint;
BEGIN
  UPDATE ops.connector_policy SET min_version = p_min, warn_below = p_warn, enforce_at = p_enforce_at,
         security_urgent = coalesce(p_urgent, false), updated_at = now(), updated_by = p_operator
   WHERE channel = p_channel;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown channel' USING ERRCODE = 'no_data_found'; END IF;
  UPDATE ops.settings SET version = version + 1, updated_at = now(), updated_by = p_operator WHERE id RETURNING version INTO v;
  PERFORM pg_notify('ops_settings', v::text);
END $$;

CREATE FUNCTION ops._do_banner(p_level text, p_message text, p_starts timestamptz, p_ends timestamptz, p_operator uuid) RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE v_id uuid := gen_random_uuid(); v bigint;
BEGIN
  INSERT INTO ops.banners (id, level, message, starts_at, ends_at, created_by)
  VALUES (v_id, p_level, p_message, coalesce(p_starts, now()), p_ends, p_operator);
  UPDATE ops.settings SET version = version + 1, updated_at = now(), updated_by = p_operator WHERE id RETURNING version INTO v;
  PERFORM pg_notify('ops_settings', v::text);
  RETURN v_id;
END $$;

CREATE FUNCTION ops._execute(p_action text, p_target uuid, p_payload jsonb, p_operator uuid, p_ticket text) RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
BEGIN
  CASE p_action
    WHEN 'workspace.set_status' THEN
      PERFORM ops._do_set_status(p_target, p_payload->>'status', p_payload->>'reason_code', p_operator, p_ticket);
    WHEN 'tenant.revoke_tokens' THEN
      PERFORM ops._do_revoke_tokens(p_target, p_operator, p_ticket);
    WHEN 'connector.min_version' THEN
      PERFORM ops._do_connector_policy(p_payload->>'channel', p_payload->>'min_version', p_payload->>'warn_below',
        (p_payload->>'enforce_at')::timestamptz, (p_payload->>'security_urgent')::boolean, p_operator);
    WHEN 'banner.set' THEN
      PERFORM ops._do_banner(p_payload->>'level', p_payload->>'message', (p_payload->>'starts_at')::timestamptz,
        (p_payload->>'ends_at')::timestamptz, p_operator);
    ELSE RAISE EXCEPTION 'unknown action' USING ERRCODE = 'invalid_parameter_value';
  END CASE;
END $$;

-- Kirish (device-code + TOTP, §5.2) ─────────────────────────────────────────────────────────────────────────────────
CREATE FUNCTION ops.login_start(p_device_code text, p_user_code text, p_ip inet, p_device text) RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE v_id uuid := gen_random_uuid();
BEGIN
  UPDATE ops.login_codes SET status = 'expired'
   WHERE user_code_hash = ops._hash(p_user_code) AND status = 'pending' AND expires_at <= now();
  INSERT INTO ops.login_codes (id, device_code_hash, user_code_hash, requested_ip, requested_device)
  VALUES (v_id, ops._hash(p_device_code), ops._hash(p_user_code), p_ip, left(p_device, 80));
  PERFORM ops.audit_append('system', NULL, NULL, 'login.start', NULL, v_id::text, NULL, NULL, 'ok', p_ip);
  RETURN v_id;
END $$;

-- Ochiq login kodi bo'lsagina shifrlangan TOTP siri beriladi (kalit ops-server'da). Aks holda (noma'lum email, kod yo'q,
-- blok) — bir xil shakldagi soxta ciphertext: email (seed'ga bog'liq, barqaror) va uzunligi bo'yicha farqlab bo'lmaydi
-- (db-schema §9.7a-1). Soxta qiymat ops-server'da shifrdan ochilmaydi → login baribir o'tmaydi.
CREATE FUNCTION ops.login_totp_material(p_user_code text, p_email text) RETURNS bytea
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE v_op uuid; v_secret bytea; v_seed bytea; v_len integer; v_fake bytea := '';
BEGIN
  SELECT o.id, o.totp_secret_enc INTO v_op, v_secret FROM ops.operators o
   WHERE lower(o.email) = lower(p_email) AND o.disabled_at IS NULL AND (o.locked_until IS NULL OR o.locked_until <= now());
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM ops.login_codes c WHERE c.user_code_hash = ops._hash(p_user_code)
                                AND c.status = 'pending' AND c.expires_at > now()) THEN
    PERFORM ops.audit_append('system', v_op, NULL, 'totp.material', NULL, NULL, NULL, NULL, 'denied', NULL);
    SELECT fake_seed INTO v_seed FROM ops.secrets;
    SELECT coalesce(mode() WITHIN GROUP (ORDER BY octet_length(o.totp_secret_enc)), 48) INTO v_len FROM ops.operators o;
    FOR i IN 0 .. (v_len - 1) / 32 LOOP
      v_fake := v_fake || sha256(v_seed || convert_to(lower(coalesce(p_email, '')) || ':' || i, 'UTF8'));
    END LOOP;
    RETURN substring(v_fake FROM 1 FOR v_len);
  END IF;
  PERFORM ops.audit_append('operator', v_op, NULL, 'totp.material', NULL, NULL, NULL, NULL, 'ok', NULL);
  RETURN v_secret;
END $$;

CREATE FUNCTION ops.login_approve(p_user_code text, p_email text, p_step bigint, p_ip inet) RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE v_op uuid; v_code uuid;
BEGIN
  SELECT o.id INTO v_op FROM ops.operators o WHERE lower(o.email) = lower(p_email) AND o.disabled_at IS NULL;
  SELECT c.id INTO v_code FROM ops.login_codes c
   WHERE c.user_code_hash = ops._hash(p_user_code) AND c.status = 'pending' AND c.expires_at > now() FOR UPDATE;
  IF v_op IS NULL OR v_code IS NULL OR NOT ops._consume_step(v_op, p_step) THEN
    PERFORM ops.audit_append('operator', v_op, NULL, 'login.approve', NULL, v_code::text, NULL, NULL, 'denied', p_ip);
    RETURN 'denied';
  END IF;
  UPDATE ops.login_codes SET status = 'approved', approved_by = v_op, approved_ip = p_ip WHERE id = v_code;
  PERFORM ops.audit_append('operator', v_op, NULL, 'login.approve', NULL, v_code::text, NULL, NULL, 'ok', p_ip);
  RETURN 'ok';
END $$;

CREATE FUNCTION ops.login_fail(p_user_code text, p_email text) RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE v_op uuid;
BEGIN
  SELECT o.id INTO v_op FROM ops.operators o WHERE lower(o.email) = lower(p_email) AND o.disabled_at IS NULL;
  IF v_op IS NULL OR NOT EXISTS (SELECT 1 FROM ops.login_codes c WHERE c.user_code_hash = ops._hash(p_user_code)
                                   AND c.status = 'pending' AND c.expires_at > now()) THEN
    RETURN 'denied';
  END IF;
  PERFORM ops._fail(v_op);
  PERFORM ops.audit_append('operator', v_op, NULL, 'login.fail', NULL, NULL, NULL, NULL, 'ok', NULL);
  RETURN 'ok';
END $$;

-- approved → consumed atomik; sessiya tokeni (ops-server yaratgan, xom) bir marta. status: consumed/pending/denied/expired
CREATE FUNCTION ops.login_poll(p_device_code text, p_session_token text, p_user_agent text)
  RETURNS TABLE (status text, operator_role text)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE v_op uuid; v_ip inet; v_code uuid; v_status text; v_sess uuid := gen_random_uuid();
BEGIN
  IF coalesce(length(p_session_token), 0) < 32 THEN RETURN; END IF;   -- sessiya tokeni ≥ 256 bit (kod iste'mol qilinmaydi)
  UPDATE ops.login_codes c SET status = 'consumed'
   WHERE c.device_code_hash = ops._hash(p_device_code) AND c.status = 'approved' AND c.expires_at > now()
  RETURNING c.id, c.approved_by, c.requested_ip INTO v_code, v_op, v_ip;
  IF FOUND THEN
    INSERT INTO ops.sessions (id, operator_id, token_hash, expires_at, stepup_at, ip, user_agent)
    VALUES (v_sess, v_op, ops._hash(p_session_token), now() + interval '8 hours', now(), v_ip, left(p_user_agent, 200));
    PERFORM ops.audit_append('operator', v_op, v_sess, 'login.poll', NULL, v_code::text, NULL, NULL, 'ok', v_ip);
    RETURN QUERY SELECT 'consumed'::text, o.role FROM ops.operators o WHERE o.id = v_op;
    RETURN;
  END IF;
  SELECT CASE WHEN c.status IN ('pending', 'approved') AND c.expires_at <= now() THEN 'expired'
              WHEN c.status = 'consumed' THEN 'expired' ELSE c.status END
    INTO v_status FROM ops.login_codes c WHERE c.device_code_hash = ops._hash(p_device_code);
  IF FOUND THEN RETURN QUERY SELECT v_status, NULL::text; END IF;
END $$;

CREATE FUNCTION ops.totp_material(p_session text) RETURNS bytea
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE s record; v bytea;
BEGIN
  s := ops._session(p_session, 'ops-viewer', false);
  IF NOT s.o_ok THEN
    PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'totp.material', NULL, NULL, NULL, NULL, 'denied', s.o_ip);
    RETURN NULL;
  END IF;
  SELECT o.totp_secret_enc INTO v FROM ops.operators o WHERE o.id = s.o_operator;
  PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'totp.material', NULL, NULL, NULL, NULL, 'ok', s.o_ip);
  RETURN v;
END $$;

-- Step-up: TOTP step'ni iste'mol qiladi va sessiyaga stepup_at qo'yadi
CREATE FUNCTION ops.totp_consume(p_session text, p_step bigint) RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE s record;
BEGIN
  s := ops._session(p_session, 'ops-viewer', false);
  IF NOT s.o_ok OR NOT ops._consume_step(s.o_operator, p_step) THEN
    PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'totp.consume', NULL, NULL, NULL, NULL, 'denied', s.o_ip);
    RETURN 'denied';
  END IF;
  UPDATE ops.sessions SET stepup_at = now() WHERE id = s.o_session;
  PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'totp.consume', NULL, NULL, NULL, NULL, 'ok', s.o_ip);
  RETURN 'ok';
END $$;

CREATE FUNCTION ops.totp_fail(p_session text) RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE s record;
BEGIN
  s := ops._session(p_session, 'ops-viewer', false);
  IF NOT s.o_ok THEN RETURN 'denied'; END IF;
  PERFORM ops._fail(s.o_operator);
  PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'totp.fail', NULL, NULL, NULL, NULL, 'ok', s.o_ip);
  RETURN 'ok';
END $$;

CREATE FUNCTION ops.logout(p_session text) RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE s record;
BEGIN
  s := ops._session(p_session, 'ops-viewer', false);
  IF NOT s.o_ok THEN RETURN 'denied'; END IF;
  UPDATE ops.sessions SET revoked_at = now() WHERE id = s.o_session;
  PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'logout', NULL, NULL, NULL, NULL, 'ok', s.o_ip);
  RETURN 'ok';
END $$;

-- O'qish (har chaqiruv audit'ga; ofis/agent nomlari, email, IP qaytmaydi) ───────────────────────────────────────────
CREATE FUNCTION ops.tenant_list(p_session text, p_status text DEFAULT NULL, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL)
  RETURNS TABLE (id uuid, name text, plan text, subscription_status text, status text, status_reason text,
                 created_at timestamptz, deleted_at timestamptz)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE s record;
BEGIN
  s := ops._session(p_session, 'ops-viewer', false);
  PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'tenant.list', NULL, NULL, NULL, NULL,
                           CASE WHEN s.o_ok THEN 'ok' ELSE 'denied' END, s.o_ip, jsonb_strip_nulls(jsonb_build_object('status', p_status)));
  IF NOT s.o_ok THEN RETURN; END IF;
  RETURN QUERY
    SELECT w.id, w.name, sb.plan, sb.status, w.status, w.status_reason, w.created_at, w.deleted_at
      FROM app.workspaces w LEFT JOIN app.subscriptions sb ON sb.tenant_id = w.id
     WHERE (p_status IS NULL OR w.status = p_status) AND (p_after IS NULL OR w.id > p_after)
     ORDER BY w.id LIMIT least(greatest(coalesce(p_limit, 50), 1), 500);
END $$;

CREATE FUNCTION ops.tenant_get(p_session text, p_tenant uuid)
  RETURNS TABLE (id uuid, name text, plan text, subscription_status text, seats integer, trial_ends_at timestamptz,
                 grace_until timestamptz, status text, status_reason text, status_changed_at timestamptz,
                 members bigint, devices bigint, active_devices bigint, offices bigint, agents bigint,
                 connector_versions text[], last_seen_at timestamptz, created_at timestamptz, deleted_at timestamptz)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE s record;
BEGIN
  s := ops._session(p_session, 'ops-viewer', false);
  PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'tenant.get', p_tenant, NULL, NULL, NULL,
                           CASE WHEN s.o_ok THEN 'ok' ELSE 'denied' END, s.o_ip);
  IF NOT s.o_ok THEN RETURN; END IF;
  RETURN QUERY
    SELECT w.id, w.name, sb.plan, sb.status, sb.seats, sb.trial_ends_at, sb.grace_until, w.status, w.status_reason,
           w.status_changed_at,
           (SELECT count(*) FROM app.memberships m WHERE m.tenant_id = w.id),
           (SELECT count(*) FROM app.devices d WHERE d.tenant_id = w.id),
           (SELECT count(*) FROM app.devices d WHERE d.tenant_id = w.id AND d.revoked_at IS NULL AND d.frozen_at IS NULL),
           (SELECT count(*) FROM app.offices o WHERE o.tenant_id = w.id),
           (SELECT count(*) FROM app.agents a WHERE a.tenant_id = w.id),
           (SELECT array_agg(DISTINCT d.connector_version ORDER BY d.connector_version) FROM app.devices d
             WHERE d.tenant_id = w.id AND d.connector_version IS NOT NULL),
           (SELECT max(d.last_seen_at) FROM app.devices d WHERE d.tenant_id = w.id),
           w.created_at, w.deleted_at
      FROM app.workspaces w LEFT JOIN app.subscriptions sb ON sb.tenant_id = w.id
     WHERE w.id = p_tenant;
END $$;

CREATE FUNCTION ops.version_distribution(p_session text) RETURNS TABLE (connector_version text, devices bigint)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE s record;
BEGIN
  s := ops._session(p_session, 'ops-viewer', false);
  PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'version.distribution', NULL, NULL, NULL, NULL,
                           CASE WHEN s.o_ok THEN 'ok' ELSE 'denied' END, s.o_ip);
  IF NOT s.o_ok THEN RETURN; END IF;
  RETURN QUERY SELECT d.connector_version, count(*) FROM app.devices d WHERE d.revoked_at IS NULL
                GROUP BY d.connector_version ORDER BY 2 DESC, 1;
END $$;

CREATE FUNCTION ops.audit_query(p_session text, p_tenant uuid DEFAULT NULL, p_limit integer DEFAULT 100, p_before bigint DEFAULT NULL)
  RETURNS TABLE (id bigint, at timestamptz, actor_kind text, actor_id uuid, action text, target_tenant_id uuid, target_ref text,
                 reason_code text, ticket text, result text, meta jsonb)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE s record;
BEGIN
  s := ops._session(p_session, 'ops-viewer', false);
  PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'audit.query', p_tenant, NULL, NULL, NULL,
                           CASE WHEN s.o_ok THEN 'ok' ELSE 'denied' END, s.o_ip);
  IF NOT s.o_ok THEN RETURN; END IF;
  RETURN QUERY SELECT a.id, a.at, a.actor_kind, a.actor_id, a.action, a.target_tenant_id, a.target_ref, a.reason_code,
                      a.ticket, a.result, a.meta
                 FROM ops.audit a
                WHERE (p_tenant IS NULL OR a.target_tenant_id = p_tenant) AND (p_before IS NULL OR a.id < p_before)
                ORDER BY a.id DESC LIMIT least(greatest(coalesce(p_limit, 100), 1), 1000);
END $$;

CREATE FUNCTION ops.audit_verify(p_session text) RETURNS TABLE (ok boolean, first_bad_id bigint, checked bigint)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE s record; v record;
BEGIN
  s := ops._session(p_session, 'ops-viewer', false);
  IF NOT s.o_ok THEN
    PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'audit.verify', NULL, NULL, NULL, NULL, 'denied', s.o_ip);
    RETURN;
  END IF;
  v := ops._audit_verify();
  PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'audit.verify', NULL, v.first_bad_id::text, NULL, NULL,
                           'ok', s.o_ip, jsonb_build_object('count', v.checked));
  RETURN QUERY SELECT v.first_bad_id IS NULL, v.first_bad_id, v.checked;
END $$;

-- Kunlik bosh xesh (off-box eksport uchun, §9.5)
CREATE FUNCTION ops.audit_checkpoint(p_session text) RETURNS bigint
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE s record; v_id bigint; v_head bytea; v_cp bigint;
BEGIN
  s := ops._session(p_session, 'ops-owner', false);
  IF NOT s.o_ok THEN
    PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'audit.checkpoint', NULL, NULL, NULL, NULL, 'denied', s.o_ip);
    RETURN NULL;
  END IF;
  PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'audit.checkpoint', NULL, NULL, NULL, NULL, 'ok', s.o_ip);
  SELECT a.id, a.row_hash INTO v_id, v_head FROM ops.audit a ORDER BY a.id DESC LIMIT 1;
  INSERT INTO ops.audit_checkpoints (upto_id, head_hash) VALUES (v_id, v_head) RETURNING id INTO v_cp;
  RETURN v_cp;
END $$;

CREATE FUNCTION ops.pending_list(p_session text)
  RETURNS TABLE (id uuid, created_at timestamptz, expires_at timestamptz, action text, target_tenant_id uuid, payload jsonb,
                 payload_hash bytea, reason_untrusted text, ticket text, proposed_by_token uuid, proposed_by_operator uuid)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE s record;
BEGIN
  s := ops._session(p_session, 'ops-viewer', false);
  PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'pending.list', NULL, NULL, NULL, NULL,
                           CASE WHEN s.o_ok THEN 'ok' ELSE 'denied' END, s.o_ip);
  IF NOT s.o_ok THEN RETURN; END IF;
  RETURN QUERY SELECT p.id, p.created_at, p.expires_at, p.action, p.target_tenant_id, p.payload, p.payload_hash,
                      p.reason_untrusted, p.ticket, p.proposed_by_token, p.proposed_by_operator
                 FROM ops.pending_actions p WHERE p.status = 'pending' AND p.expires_at > now() ORDER BY p.created_at;
END $$;

-- Faqat ops-admin/ops-owner; natija — workspace id'lari. Email audit'ga yozilmaydi (PII)
CREATE FUNCTION ops.tenant_find_by_email(p_session text, p_email text) RETURNS SETOF uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE s record;
BEGIN
  s := ops._session(p_session, 'ops-admin', false);
  PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'tenant.find_by_email', NULL, NULL, NULL, NULL,
                           CASE WHEN s.o_ok THEN 'ok' ELSE 'denied' END, s.o_ip);
  IF NOT s.o_ok THEN RETURN; END IF;
  RETURN QUERY SELECT auth.ops_workspaces_by_email(p_email);
END $$;

-- Taklif (agent: p_node berilgan, ops:propose, ≤ 10/soat; operator: p_node NULL, ops-admin+) ─────────────────────────
CREATE FUNCTION ops.propose_action(p_token text, p_node text, p_action text, p_target uuid, p_payload jsonb,
                                   p_reason text, p_ticket text) RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE
  a      record;
  s      record;
  v_kind text;
  v_actor uuid;
  v_id   uuid := gen_random_uuid();
  v_ok   boolean;
  v_ip   inet;
  v_sess uuid;
  p      jsonb := coalesce(p_payload, '{}');
BEGIN
  IF p_node IS NOT NULL THEN
    a := ops._agent(p_token, p_node, 'ops:propose');
    v_kind := 'agent'; v_actor := a.o_id;
    v_ok := a.o_ok AND ops._rate_hit('propose:' || a.o_id::text, 3600) <= 10;
  ELSE
    s := ops._session(p_token, 'ops-admin', false);
    v_kind := 'operator'; v_actor := s.o_operator; v_ok := s.o_ok; v_ip := s.o_ip; v_sess := s.o_session;
  END IF;
  -- fail-closed: har shart IS TRUE bilan (NULL o'tib ketmaydi); ticket ixtiyoriy, berilsa formati tekshiriladi
  v_ok := v_ok IS TRUE AND ops._valid_payload(p_action, p_target, p) IS TRUE AND coalesce(length(p_reason), 0) <= 500
          AND (p_ticket IS NULL OR p_ticket ~ '^[A-Za-z0-9_.:#/-]{1,64}$')
          AND (p_target IS NULL OR EXISTS (SELECT 1 FROM app.workspaces w WHERE w.id = p_target));
  IF NOT v_ok THEN
    PERFORM ops.audit_append(v_kind, v_actor, v_sess, 'action.propose', p_target, NULL, NULL, left(p_ticket, 64), 'denied', v_ip,
                             jsonb_build_object('action', left(p_action, 40)));
    RETURN NULL;
  END IF;
  INSERT INTO ops.pending_actions (id, proposed_by_token, proposed_by_operator, action, target_tenant_id, payload, payload_hash,
                                   reason_untrusted, ticket)
  VALUES (v_id, CASE WHEN v_kind = 'agent' THEN v_actor END, CASE WHEN v_kind = 'operator' THEN v_actor END, p_action, p_target,
          p, ops._payload_hash(p_action, p_target, p), p_reason, p_ticket);
  PERFORM ops.audit_append(v_kind, v_actor, v_sess, 'action.propose', p_target, v_id::text, NULL, p_ticket, 'ok', v_ip,
                           jsonb_build_object('action', p_action));
  RETURN v_id;
END $$;

-- Tasdiq: har tasdiq yangi TOTP step bilan; step iste'moli, xesh mosligi, pending → executed va amal — bitta tranzaksiyada.
-- O'z taklifini tasdiqlash (self_approved) mumkin: ops-admin+ va shu step-up bilan, audit meta'da belgi (§9.8-2)
CREATE FUNCTION ops.approve_action(p_session text, p_id uuid, p_shown_hash bytea, p_step bigint) RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE s record; pa record; v_self boolean; v_ok boolean;
BEGIN
  s := ops._session(p_session, 'ops-admin', false);
  IF NOT s.o_ok THEN
    PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'action.approve', NULL, p_id::text, NULL, NULL, 'denied', s.o_ip);
    RETURN 'denied';
  END IF;
  -- Avval taklif (lock ostida) va xesh, keyin step: rad etilgan tasdiq TOTP step'ni sarflamaydi (§9.7-20)
  SELECT * INTO pa FROM ops.pending_actions p WHERE p.id = p_id FOR UPDATE;
  v_ok := FOUND AND pa.status = 'pending' AND pa.expires_at > now() AND p_shown_hash IS NOT DISTINCT FROM pa.payload_hash;
  IF v_ok THEN v_ok := ops._consume_step(s.o_operator, p_step); END IF;
  IF NOT v_ok THEN
    PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'action.approve', pa.target_tenant_id, p_id::text, NULL,
                             pa.ticket, 'denied', s.o_ip);
    RETURN 'denied';
  END IF;
  UPDATE ops.sessions SET stepup_at = now() WHERE id = s.o_session;
  v_self := pa.proposed_by_operator IS NOT DISTINCT FROM s.o_operator;
  BEGIN
    UPDATE ops.pending_actions SET status = 'executed', decided_by = s.o_operator, decided_at = now(),
           decided_session = s.o_session, self_approved = v_self
     WHERE id = p_id AND status = 'pending';
    PERFORM ops._execute(pa.action, pa.target_tenant_id, pa.payload, s.o_operator, pa.ticket);
  EXCEPTION WHEN others THEN
    PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'action.approve', pa.target_tenant_id, p_id::text, NULL,
                             pa.ticket, 'error', s.o_ip, jsonb_build_object('action', pa.action, 'error', SQLSTATE));
    RETURN 'error';
  END;
  PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'action.approve', pa.target_tenant_id, p_id::text, NULL,
                           pa.ticket, 'ok', s.o_ip, jsonb_build_object('action', pa.action, 'self_approved', v_self));
  RETURN 'ok';
END $$;

CREATE FUNCTION ops.reject_action(p_session text, p_id uuid) RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE s record; v_target uuid;
BEGIN
  s := ops._session(p_session, 'ops-admin', false);
  IF s.o_ok THEN
    UPDATE ops.pending_actions SET status = 'rejected', decided_by = s.o_operator, decided_at = now(), decided_session = s.o_session
     WHERE id = p_id AND status = 'pending'
    RETURNING target_tenant_id INTO v_target;
  END IF;
  IF NOT s.o_ok OR NOT FOUND THEN
    PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'action.reject', NULL, p_id::text, NULL, NULL, 'denied', s.o_ip);
    RETURN 'denied';
  END IF;
  PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'action.reject', v_target, p_id::text, NULL, NULL, 'ok', s.o_ip);
  RETURN 'ok';
END $$;

-- To'g'ridan-to'g'ri amallar (ops-admin + step-up) ──────────────────────────────────────────────────────────────────
CREATE FUNCTION ops.set_workspace_status(p_session text, p_tenant uuid, p_status text, p_reason text, p_ticket text) RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE s record; v_payload jsonb := jsonb_strip_nulls(jsonb_build_object('status', p_status, 'reason_code', p_reason));
BEGIN
  s := ops._session(p_session, 'ops-admin', true);
  IF NOT s.o_ok OR ops._valid_payload('workspace.set_status', p_tenant, v_payload) IS NOT TRUE THEN
    PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'workspace.set_status', p_tenant, NULL, p_reason,
                             left(p_ticket, 64), 'denied', s.o_ip, jsonb_build_object('status', left(p_status, 20)));
    RETURN 'denied';
  END IF;
  BEGIN
    PERFORM ops._do_set_status(p_tenant, p_status, p_reason, s.o_operator, p_ticket);
  EXCEPTION WHEN others THEN
    PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'workspace.set_status', p_tenant, NULL, p_reason,
                             left(p_ticket, 64), 'error', s.o_ip, jsonb_build_object('status', p_status, 'error', SQLSTATE));
    RETURN 'error';
  END;
  PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'workspace.set_status', p_tenant, NULL, p_reason,
                           left(p_ticket, 64), 'ok', s.o_ip, jsonb_build_object('status', p_status));
  RETURN 'ok';
END $$;

CREATE FUNCTION ops.set_connector_policy(p_session text, p_channel text, p_min text, p_warn text, p_enforce_at timestamptz,
                                         p_urgent boolean) RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE s record;
BEGIN
  s := ops._session(p_session, 'ops-admin', true);
  IF NOT s.o_ok THEN
    PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'connector.policy', NULL, left(p_channel, 64), NULL, NULL,
                             'denied', s.o_ip);
    RETURN 'denied';
  END IF;
  BEGIN
    PERFORM ops._do_connector_policy(p_channel, p_min, p_warn, p_enforce_at, p_urgent, s.o_operator);
  EXCEPTION WHEN others THEN
    PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'connector.policy', NULL, left(p_channel, 64), NULL, NULL,
                             'error', s.o_ip, jsonb_build_object('error', SQLSTATE));
    RETURN 'error';
  END;
  PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'connector.policy', NULL, p_channel, NULL, NULL, 'ok', s.o_ip,
                           jsonb_build_object('channel', p_channel, 'version', p_min));
  RETURN 'ok';
END $$;

CREATE FUNCTION ops.set_banner(p_session text, p_level text, p_message text, p_starts timestamptz, p_ends timestamptz) RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE s record; v_id uuid;
BEGIN
  s := ops._session(p_session, 'ops-admin', true);
  IF NOT s.o_ok THEN
    PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'banner.set', NULL, NULL, NULL, NULL, 'denied', s.o_ip);
    RETURN NULL;
  END IF;
  BEGIN
    v_id := ops._do_banner(p_level, p_message, p_starts, p_ends, s.o_operator);
  EXCEPTION WHEN others THEN
    PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'banner.set', NULL, NULL, NULL, NULL, 'error', s.o_ip,
                             jsonb_build_object('error', SQLSTATE));
    RETURN NULL;
  END;
  PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'banner.set', NULL, v_id::text, NULL, NULL, 'ok', s.o_ip,
                           jsonb_build_object('level', p_level));
  RETURN v_id;
END $$;

CREATE FUNCTION ops.clear_banner(p_session text, p_id uuid) RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE s record; v bigint;
BEGIN
  s := ops._session(p_session, 'ops-admin', true);
  IF s.o_ok THEN
    UPDATE ops.banners SET cleared_at = now() WHERE id = p_id AND cleared_at IS NULL;
  END IF;
  IF NOT s.o_ok OR NOT FOUND THEN
    PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'banner.clear', NULL, p_id::text, NULL, NULL, 'denied', s.o_ip);
    RETURN 'denied';
  END IF;
  UPDATE ops.settings SET version = version + 1, updated_at = now(), updated_by = s.o_operator WHERE id RETURNING version INTO v;
  PERFORM pg_notify('ops_settings', v::text);
  PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'banner.clear', NULL, p_id::text, NULL, NULL, 'ok', s.o_ip);
  RETURN 'ok';
END $$;

-- Faqat ops-owner + step-up ─────────────────────────────────────────────────────────────────────────────────────────
CREATE FUNCTION ops.set_kill_switch(p_session text, p_remote_write_off boolean, p_signup_off boolean, p_reason text) RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE s record; v bigint;
BEGIN
  s := ops._session(p_session, 'ops-owner', true);
  IF NOT s.o_ok OR p_remote_write_off IS NULL OR p_signup_off IS NULL OR coalesce(length(p_reason), 0) > 200 THEN
    PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'kill_switch.set', NULL, NULL, NULL, NULL, 'denied', s.o_ip);
    RETURN 'denied';
  END IF;
  UPDATE ops.settings SET remote_write_off = p_remote_write_off, remote_write_reason = p_reason, signup_off = p_signup_off,
         version = version + 1, updated_at = now(), updated_by = s.o_operator
   WHERE id RETURNING version INTO v;
  PERFORM pg_notify('ops_settings', v::text);
  PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'kill_switch.set', NULL, NULL, NULL, NULL, 'ok', s.o_ip,
                           jsonb_build_object('remote_write_off', p_remote_write_off, 'signup_off', p_signup_off, 'version', v));
  RETURN 'ok';
END $$;

-- Runbook: sessiyasiz, co_ops bilan psql'dan. Faqat YOQADI (o'chirish — set_kill_switch, ops-owner + step-up)
CREATE FUNCTION ops.emergency_kill_switch(p_reason text) RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE v bigint;
BEGIN
  UPDATE ops.settings SET remote_write_off = true, remote_write_reason = left(p_reason, 200), version = version + 1,
         updated_at = now(), updated_by = NULL
   WHERE id RETURNING version INTO v;
  PERFORM pg_notify('ops_settings', v::text);
  PERFORM ops.audit_append('db', NULL, NULL, 'kill_switch.emergency', NULL, left(session_user::text, 64), NULL, NULL, 'ok',
                           inet_client_addr(), jsonb_build_object('remote_write_off', true, 'version', v));
  RETURN 'ok';
END $$;

-- Operatorlar: kamida bitta faol ops-owner qoladi (settings qatori mutex sifatida bloklanadi)
CREATE FUNCTION ops._owner_guard(p_target uuid) RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
BEGIN
  PERFORM 1 FROM ops.settings WHERE id FOR UPDATE;
  RETURN EXISTS (SELECT 1 FROM ops.operators o WHERE o.role = 'ops-owner' AND o.disabled_at IS NULL AND o.id <> p_target);
END $$;

CREATE FUNCTION ops.operator_add(p_session text, p_email text, p_display_name text, p_role text, p_totp_secret_enc bytea) RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE s record; v_id uuid := gen_random_uuid();
BEGIN
  s := ops._session(p_session, 'ops-owner', true);
  IF NOT s.o_ok THEN
    PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'operator.add', NULL, NULL, NULL, NULL, 'denied', s.o_ip);
    RETURN NULL;
  END IF;
  BEGIN
    INSERT INTO ops.operators (id, email, display_name, role, totp_secret_enc, created_by)
    VALUES (v_id, lower(p_email), p_display_name, p_role, p_totp_secret_enc, s.o_operator);
  EXCEPTION WHEN others THEN
    PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'operator.add', NULL, NULL, NULL, NULL, 'error', s.o_ip,
                             jsonb_build_object('error', SQLSTATE));
    RETURN NULL;
  END;
  PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'operator.add', NULL, v_id::text, NULL, NULL, 'ok', s.o_ip,
                           jsonb_build_object('role', p_role));
  RETURN v_id;
END $$;

CREATE FUNCTION ops.operator_set_role(p_session text, p_operator uuid, p_role text) RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE s record;
BEGIN
  s := ops._session(p_session, 'ops-owner', true);
  IF NOT s.o_ok OR coalesce(p_role IN ('ops-viewer', 'ops-admin', 'ops-owner'), false) IS NOT TRUE
     OR (p_role <> 'ops-owner' AND NOT ops._owner_guard(p_operator)) THEN
    PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'operator.role', NULL, p_operator::text, NULL, NULL, 'denied',
                             s.o_ip, jsonb_build_object('role', left(p_role, 20)));
    RETURN 'denied';
  END IF;
  UPDATE ops.operators SET role = p_role WHERE id = p_operator AND disabled_at IS NULL;
  IF NOT FOUND THEN
    PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'operator.role', NULL, p_operator::text, NULL, NULL, 'denied', s.o_ip);
    RETURN 'denied';
  END IF;
  PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'operator.role', NULL, p_operator::text, NULL, NULL, 'ok', s.o_ip,
                           jsonb_build_object('role', p_role));
  RETURN 'ok';
END $$;

CREATE FUNCTION ops.operator_disable(p_session text, p_operator uuid) RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE s record;
BEGIN
  s := ops._session(p_session, 'ops-owner', true);
  IF NOT s.o_ok OR NOT ops._owner_guard(p_operator) THEN
    PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'operator.disable', NULL, p_operator::text, NULL, NULL, 'denied', s.o_ip);
    RETURN 'denied';
  END IF;
  UPDATE ops.operators SET disabled_at = now() WHERE id = p_operator AND disabled_at IS NULL;
  IF NOT FOUND THEN
    PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'operator.disable', NULL, p_operator::text, NULL, NULL, 'denied', s.o_ip);
    RETURN 'denied';
  END IF;
  UPDATE ops.sessions SET revoked_at = now() WHERE operator_id = p_operator AND revoked_at IS NULL;
  PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'operator.disable', NULL, p_operator::text, NULL, NULL, 'ok', s.o_ip);
  RETURN 'ok';
END $$;

-- Agent tokenlari: har agent_key'da ≤ 2 faol (rotatsiya oynasi uchun)
CREATE FUNCTION ops._agent_active(p_key text) RETURNS bigint
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
  SELECT count(*) FROM ops.agent_tokens t
   WHERE t.agent_key = p_key AND (t.revoked_at IS NULL OR t.revoked_at > now()) AND t.expires_at > now()
$$;

CREATE FUNCTION ops.agent_token_issue(p_session text, p_agent_key text, p_token text, p_scopes text[], p_node text,
                                      p_ttl_hours integer DEFAULT 24) RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE s record; v_id uuid := gen_random_uuid();
BEGIN
  s := ops._session(p_session, 'ops-owner', true);
  IF NOT s.o_ok OR coalesce(length(p_token), 0) < 32 OR coalesce(p_ttl_hours BETWEEN 1 AND 24, false) IS NOT TRUE THEN
    PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'agent_token.issue', NULL, NULL, NULL, NULL, 'denied', s.o_ip);
    RETURN NULL;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('ops.agent:' || p_agent_key));
  IF ops._agent_active(p_agent_key) >= 2 THEN
    PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'agent_token.issue', NULL, NULL, NULL, NULL, 'denied', s.o_ip,
                             jsonb_build_object('agent_key', left(p_agent_key, 40)));
    RETURN NULL;
  END IF;
  BEGIN
    INSERT INTO ops.agent_tokens (id, agent_key, token_hash, scopes, node_identity, issued_by, expires_at, root_issued_at)
    VALUES (v_id, p_agent_key, ops._hash(p_token), p_scopes, p_node, s.o_operator, now() + make_interval(hours => p_ttl_hours), now());
  EXCEPTION WHEN others THEN
    PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'agent_token.issue', NULL, NULL, NULL, NULL, 'error', s.o_ip,
                             jsonb_build_object('error', SQLSTATE));
    RETURN NULL;
  END;
  PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'agent_token.issue', NULL, v_id::text, NULL, NULL, 'ok', s.o_ip,
                           jsonb_build_object('agent_key', p_agent_key, 'scopes', to_jsonb(p_scopes)));
  RETURN v_id;
END $$;

-- Hodisa paytida: id bo'yicha topilgan agentning (agent_key) BARCHA faol tokenlari bekor qilinadi — rotatsiya qilingan
-- yangi token ham (security M-16a O'rta-1)
CREATE FUNCTION ops.agent_token_revoke(p_session text, p_id uuid) RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE s record; v_key text; n integer := 0;
BEGIN
  s := ops._session(p_session, 'ops-owner', true);
  IF s.o_ok THEN
    SELECT t.agent_key INTO v_key FROM ops.agent_tokens t WHERE t.id = p_id;
    IF v_key IS NOT NULL THEN
      PERFORM pg_advisory_xact_lock(hashtext('ops.agent:' || v_key));
      UPDATE ops.agent_tokens SET revoked_at = now(), revoked_by = s.o_operator
       WHERE agent_key = v_key AND (revoked_at IS NULL OR revoked_at > now());
      GET DIAGNOSTICS n = ROW_COUNT;
    END IF;
  END IF;
  IF NOT s.o_ok OR n = 0 THEN
    PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'agent_token.revoke', NULL, p_id::text, NULL, NULL, 'denied', s.o_ip);
    RETURN 'denied';
  END IF;
  PERFORM ops.audit_append('operator', s.o_operator, s.o_session, 'agent_token.revoke', NULL, p_id::text, NULL, NULL, 'ok', s.o_ip,
                           jsonb_build_object('agent_key', v_key, 'count', n));
  RETURN 'ok';
END $$;

-- Agent o'zi: yangi token (o'sha scope/node, ≤ 24 soat), eskisi 10 daqiqadan keyin bekor
CREATE FUNCTION ops.agent_token_rotate(p_token text, p_node text, p_new_token text) RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE a record; t record; v_id uuid := gen_random_uuid();
BEGIN
  a := ops._agent(p_token, p_node, 'ops:read');
  IF NOT a.o_ok THEN
    a := ops._agent(p_token, p_node, 'ops:propose');
  END IF;
  IF a.o_ok THEN
    PERFORM pg_advisory_xact_lock(hashtext('ops.agent:' || a.o_key));
    SELECT * INTO t FROM ops.agent_tokens WHERE id = a.o_id FOR UPDATE;
    -- rotatsiya qilingan (revoked_at kelajakda) token qayta rotatsiya qilinmaydi
    IF t.revoked_at IS NOT NULL OR coalesce(length(p_new_token), 0) < 32 OR ops._agent_active(a.o_key) >= 2
       OR t.root_issued_at <= now() - interval '7 days' THEN   -- zanjir muddati: ops-owner qayta beradi
      a.o_ok := false;
    END IF;
  END IF;
  IF NOT a.o_ok THEN
    PERFORM ops.audit_append('agent', a.o_id, NULL, 'agent_token.rotate', NULL, NULL, NULL, NULL, 'denied', NULL);
    RETURN NULL;
  END IF;
  INSERT INTO ops.agent_tokens (id, agent_key, token_hash, scopes, node_identity, issued_by, expires_at, rotated_from, root_issued_at)
  VALUES (v_id, t.agent_key, ops._hash(p_new_token), t.scopes, t.node_identity, t.issued_by,
          least(now() + interval '24 hours', t.root_issued_at + interval '7 days'), t.id, t.root_issued_at);
  UPDATE ops.agent_tokens SET revoked_at = now() + interval '10 minutes' WHERE id = t.id;
  PERFORM ops.audit_append('agent', a.o_id, NULL, 'agent_token.rotate', NULL, v_id::text, NULL, NULL, 'ok', NULL,
                           jsonb_build_object('agent_key', t.agent_key));
  RETURN v_id;
END $$;

-- Birinchi ops-owner (runbook, db-schema §9.7a-4): EXECUTE faqat co_migrator; operator mavjud bo'lsa rad (exception)
CREATE FUNCTION ops.bootstrap_owner(p_email text, p_display_name text, p_totp_secret_enc bytea) RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
DECLARE v_id uuid := gen_random_uuid();
BEGIN
  PERFORM 1 FROM ops.settings WHERE id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM ops.operators) THEN
    RAISE EXCEPTION 'operators already exist' USING ERRCODE = 'insufficient_privilege';
  END IF;
  INSERT INTO ops.operators (id, email, display_name, role, totp_secret_enc)
  VALUES (v_id, lower(p_email), p_display_name, 'ops-owner', p_totp_secret_enc);
  PERFORM ops.audit_append('db', NULL, NULL, 'operator.add', NULL, v_id::text, NULL, NULL, 'ok', inet_client_addr(),
                           jsonb_build_object('role', 'ops-owner'));
  RETURN v_id;
END $$;

-- Legal hold (SA qarori 7f549ab): purge_workspace (co_maint) suspended workspace'ni o'chirmaydi va shu funksiya bilan
-- qayd etadi. Tor: faqat tenant id, matn yo'q; EXECUTE faqat co_maint (audit_append co_maint'ga ochilmaydi)
CREATE FUNCTION ops.note_purge_skipped(p_tenant uuid) RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
BEGIN
  PERFORM 1 FROM app.workspaces w WHERE w.id = p_tenant AND w.status = 'suspended' AND w.deleted_at IS NOT NULL;
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM ops.audit_append('system', NULL, NULL, 'purge.legal_hold', p_tenant, NULL, NULL, NULL, 'ok', NULL);
  PERFORM pg_notify('ops_alert', jsonb_build_object('kind', 'purge.legal_hold', 'tenant_id', p_tenant)::text);
END $$;

-- Hub uchun yagona istisno: sozlamalar, connector siyosati va faol bannerlar (EXECUTE faqat co_app)
CREATE FUNCTION ops.hub_settings() RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, ops, pg_temp
AS $$
  SELECT jsonb_build_object(
    'version', s.version, 'remote_write_off', s.remote_write_off, 'remote_write_reason', s.remote_write_reason,
    'signup_off', s.signup_off,
    'connector_policy', (SELECT coalesce(jsonb_agg(jsonb_build_object('channel', c.channel, 'min_version', c.min_version,
                           'warn_below', c.warn_below, 'enforce_at', c.enforce_at, 'security_urgent', c.security_urgent)
                           ORDER BY c.channel), '[]') FROM ops.connector_policy c),
    'banners', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'level', b.level, 'message', b.message,
                  'starts_at', b.starts_at, 'ends_at', b.ends_at) ORDER BY b.starts_at), '[]')
                  FROM ops.banners b WHERE b.cleared_at IS NULL AND b.starts_at <= now() AND (b.ends_at IS NULL OR b.ends_at > now())))
  FROM ops.settings s WHERE s.id
$$;

-- EXECUTE: hammasi PUBLIC'dan olinadi; co_ops'ga faqat ommaviy (ops.<nom>, "_" bilan boshlanmaydigan) funksiyalar,
-- audit_append ham ichki (yagona yozish yo'li funksiyalar orqali); hub_settings — faqat co_app
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA ops FROM PUBLIC;
DO $$
DECLARE f regprocedure;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace = 'ops'::regnamespace
             AND p.proname !~ '^_' AND p.proname NOT IN ('audit_append', 'hub_settings', 'note_purge_skipped', 'bootstrap_owner') LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO co_ops', f);
  END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION ops.hub_settings() TO co_app;
GRANT EXECUTE ON FUNCTION ops.note_purge_skipped(uuid) TO co_maint;
GRANT EXECUTE ON FUNCTION ops.bootstrap_owner(text, text, bytea) TO co_migrator;

RESET ROLE;
REVOKE CREATE ON SCHEMA ops FROM co_opsdef;

-- ── Legal hold: purge_workspace (egasi co_maint) suspended workspace'ni o'tkazib yuboradi ─────────────────────────────
GRANT USAGE ON SCHEMA ops TO co_maint;
GRANT SELECT (status) ON app.workspaces TO co_maint;
GRANT CREATE ON SCHEMA app TO co_maint;
SET ROLE co_maint;
-- suspended (abuse/security/legal) — dalillar saqlanadi: o'chirmaydi, xato bermaydi, ops.audit + ops_alert. Holat olib
-- tashlangach keyingi kunlik ishda o'chadi
CREATE OR REPLACE FUNCTION app.purge_workspace()
  RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_tenant uuid := app.current_tenant(); v_status text;
BEGIN
  SELECT w.status INTO v_status FROM app.workspaces w
   WHERE w.id = v_tenant AND w.deleted_at IS NOT NULL AND w.purge_after IS NOT NULL AND w.purge_after <= now();
  IF NOT FOUND THEN RETURN false; END IF;
  IF v_status = 'suspended' THEN
    PERFORM ops.note_purge_skipped(v_tenant);
    RETURN false;
  END IF;
  INSERT INTO billing.archive (tenant_id, provider, provider_customer_id, provider_subscription_id, plan, status, seats,
                               current_period_end)
  SELECT s.tenant_id, s.provider, s.provider_customer_id, s.provider_subscription_id, s.plan, s.status, s.seats,
         s.current_period_end
    FROM app.subscriptions s WHERE s.tenant_id = v_tenant;
  DELETE FROM app.workspaces w WHERE w.id = v_tenant;
  RETURN FOUND;
END $$;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM co_maint;
