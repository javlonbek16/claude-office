-- 0003_billing: billing ko'p provayder (docs/saas/db-schema.md §10, M-9d). co_migrator bilan, bitta tranzaksiyada.
-- Oldin bootstrap.sql (co_billing roli) yuritilgan bo'lishi shart.
-- Tartib: CHECK/ustunlar → jadvallar → triggerlar → grant/RLS → funksiyalar (egasi co_auth) → EXECUTE.
-- Provayderlar: MoR — paddle (davrni provayder boshqaradi, webhook qo'llanadi); to'g'ridan-to'g'ri — payme, click
-- (tranzaksiya, karta tokeni va yangilash navbati bizda). Yangi provayder = CHECK'larni almashtiruvchi migratsiya.
-- EXECUTE: tenant kontekstli funksiyalar → co_app; tenantsiz (webhook, callback, navbat) → faqat co_billing (SA, 05.12).

-- ── app.subscriptions va billing.events (§10.2) ──────────────────────────────────────────────────────────────────────
ALTER TABLE app.subscriptions DROP CONSTRAINT subscriptions_provider_check,
  ADD CONSTRAINT subscriptions_provider_check CHECK (provider IN ('paddle', 'payme', 'click')) NOT VALID;
ALTER TABLE billing.events DROP CONSTRAINT events_provider_check,
  ADD CONSTRAINT events_provider_check CHECK (provider IN ('paddle', 'payme', 'click')) NOT VALID;
ALTER TABLE app.subscriptions
  ADD COLUMN provider_updated_at timestamptz,                  -- oxirgi qo'llangan hodisa vaqti (eski webhook → stale)
  ADD COLUMN cancel_at_period_end boolean NOT NULL DEFAULT false,
  ADD COLUMN period text,
  ADD COLUMN payment_method_id uuid;
ALTER TABLE app.subscriptions
  ADD CONSTRAINT subscriptions_period_check CHECK (period IN ('month', 'year')) NOT VALID,
  ADD CONSTRAINT subscriptions_paid_check CHECK (status NOT IN ('active', 'grace') OR (provider IS NOT NULL AND period IS NOT NULL)) NOT VALID,
  ADD CONSTRAINT subscriptions_grace_check CHECK (status <> 'grace' OR grace_until IS NOT NULL) NOT VALID,
  ADD CONSTRAINT subscriptions_trial_check CHECK (status <> 'trial' OR trial_ends_at IS NOT NULL) NOT VALID;
ALTER TABLE app.subscriptions VALIDATE CONSTRAINT subscriptions_provider_check;
ALTER TABLE app.subscriptions VALIDATE CONSTRAINT subscriptions_period_check;
ALTER TABLE app.subscriptions VALIDATE CONSTRAINT subscriptions_paid_check;
ALTER TABLE app.subscriptions VALIDATE CONSTRAINT subscriptions_grace_check;
ALTER TABLE app.subscriptions VALIDATE CONSTRAINT subscriptions_trial_check;
ALTER TABLE billing.events VALIDATE CONSTRAINT events_provider_check;

-- ── Saqlangan to'lov usuli: faqat hub shifrlagan provayder tokeni (AES-256-GCM, kalit DB'da yo'q) ────────────────────
CREATE TABLE billing.payment_methods (
  tenant_id  uuid NOT NULL REFERENCES app.workspaces ON DELETE CASCADE,
  id         uuid NOT NULL DEFAULT gen_random_uuid(),
  provider   text NOT NULL CHECK (provider IN ('payme', 'click')),
  token_enc  bytea NOT NULL CHECK (octet_length(token_enc) BETWEEN 29 AND 2048),   -- nonce 12 + tag 16 + ≥ 1
  key_id     text NOT NULL CHECK (key_id ~ '^[a-z0-9-]{1,32}$'),
  last4      text CHECK (last4 ~ '^[0-9]{4}$'),
  brand      text CHECK (brand IN ('uzcard', 'humo', 'visa', 'mastercard', 'other')),
  expires_on date,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  revoked_at timestamptz,
  PRIMARY KEY (tenant_id, id)
);
CREATE UNIQUE INDEX payment_methods_one_active_idx ON billing.payment_methods (tenant_id) WHERE revoked_at IS NULL;

ALTER TABLE app.subscriptions ADD CONSTRAINT subscriptions_payment_method_fk
  FOREIGN KEY (tenant_id, payment_method_id) REFERENCES billing.payment_methods (tenant_id, id) ON DELETE SET NULL (payment_method_id);

-- ── Narx katalogi (SA, decisions.md 38a914c): global ma'lumotnoma, plan_limits kabi RLS'siz, tenant ustuni yo'q. Yozish
-- faqat co_migrator (migratsiya); eski narx o'chirilmaydi, active = false. Checkout summasi = unit × seats (create_invoice) ──
CREATE TABLE billing.prices (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  plan              text NOT NULL CHECK (plan IN ('pro', 'team')),
  period            text NOT NULL CHECK (period IN ('month', 'year')),
  currency          text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  unit_amount_minor bigint NOT NULL CHECK (unit_amount_minor > 0),
  min_seats         integer NOT NULL DEFAULT 1,
  max_seats         integer NOT NULL DEFAULT 1,              -- xato/overflow'ga qarshi to'siq; ko'proq kerak bo'lsa ops narx qatorini almashtiradi
  active            boolean NOT NULL DEFAULT true,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT prices_seats_check CHECK (min_seats >= 1 AND min_seats <= max_seats AND max_seats <= 10000)
);
CREATE UNIQUE INDEX prices_active_idx ON billing.prices (plan, period, currency) WHERE active;
-- MVP narxlari (Q6, product.md: Pro $12; Team $20/o'rin/oy, min 3 o'rin). Yillik va UZS narxlar hal bo'lgach alohida migratsiya bilan
INSERT INTO billing.prices (plan, period, currency, unit_amount_minor, min_seats, max_seats) VALUES
  ('pro', 'month', 'USD', 1200, 1, 1), ('team', 'month', 'USD', 2000, 3, 500);

-- ── Invoice: checkout buyurtmasi va yangilash navbati (§10.2). FK'siz tenant_id — purge'dan keyin ham buxgalteriya ───
CREATE TABLE billing.invoices (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                uuid NOT NULL,
  kind                     text NOT NULL CHECK (kind IN ('checkout', 'renewal')),
  provider                 text NOT NULL CHECK (provider IN ('paddle', 'payme', 'click')),
  plan                     text NOT NULL CHECK (plan IN ('pro', 'team')),
  seats                    integer NOT NULL DEFAULT 1 CHECK (seats BETWEEN 1 AND 10000),
  period                   text NOT NULL CHECK (period IN ('month', 'year')),
  amount_minor             bigint NOT NULL CHECK (amount_minor > 0),
  currency                 text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  status                   text NOT NULL CHECK (status IN ('open', 'scheduled', 'processing', 'paid', 'refunded', 'failed', 'void')),
  provider_subscription_id text CHECK (provider_subscription_id ~ '^[A-Za-z0-9_.:-]{1,100}$'),   -- MoR: birinchi bog'lanish
  due_at                   timestamptz,
  attempts                 integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 10),
  locked_until             timestamptz,
  last_error               text CHECK (last_error ~ '^[a-z0-9_.-]{1,64}$'),                          -- kod, matn emas
  created_at               timestamptz NOT NULL DEFAULT now(),
  paid_at                  timestamptz,
  UNIQUE (id, tenant_id, provider),
  CONSTRAINT invoices_kind_status_check CHECK (
       (kind = 'checkout' AND status IN ('open', 'paid', 'refunded', 'void'))
    OR (kind = 'renewal' AND status <> 'open' AND due_at IS NOT NULL AND provider IN ('payme', 'click'))),
  CONSTRAINT invoices_paid_check CHECK ((status IN ('paid', 'refunded')) = (paid_at IS NOT NULL)),
  CONSTRAINT invoices_uzs_check CHECK (provider NOT IN ('payme', 'click') OR currency = 'UZS'),
  CONSTRAINT invoices_mor_bind_check CHECK (provider_subscription_id IS NULL OR provider = 'paddle')
);
-- navbat: scheduled (muddati kelgan) va lease'i tugagan processing (§10 DB-arch o'rta-3)
CREATE INDEX invoices_queue_idx ON billing.invoices (due_at) WHERE status IN ('scheduled', 'processing');
CREATE INDEX invoices_tenant_idx ON billing.invoices (tenant_id, created_at DESC);
CREATE UNIQUE INDEX invoices_one_open_renewal_idx ON billing.invoices (tenant_id) WHERE kind = 'renewal' AND status IN ('scheduled', 'processing');
CREATE UNIQUE INDEX invoices_mor_sub_idx ON billing.invoices (provider, provider_subscription_id) WHERE provider_subscription_id IS NOT NULL;

-- ── Payme/Click tranzaksiyalari: holat mashinasi, (provider, ext_id) bo'yicha idempotent ─────────────────────────────
CREATE TABLE billing.transactions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL,
  invoice_id    uuid NOT NULL,
  provider      text NOT NULL CHECK (provider IN ('payme', 'click')),
  ext_id        text NOT NULL CHECK (ext_id ~ '^[A-Za-z0-9_.:-]{1,100}$'),
  state         text NOT NULL DEFAULT 'created' CHECK (state IN ('created', 'performed', 'canceled', 'canceled_after_perform')),
  amount_minor  bigint NOT NULL CHECK (amount_minor > 0),
  currency      text NOT NULL CHECK (currency = 'UZS'),
  provider_time timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  performed_at  timestamptz,
  canceled_at   timestamptz,
  cancel_reason integer CHECK (cancel_reason BETWEEN -100000 AND 100000),
  UNIQUE (provider, ext_id),
  FOREIGN KEY (invoice_id, tenant_id, provider) REFERENCES billing.invoices (id, tenant_id, provider),
  CONSTRAINT transactions_state_times_check CHECK (
       (state = 'created'   AND performed_at IS NULL     AND canceled_at IS NULL     AND cancel_reason IS NULL)
    OR (state = 'performed' AND performed_at IS NOT NULL AND canceled_at IS NULL     AND cancel_reason IS NULL)
    OR (state = 'canceled'  AND performed_at IS NULL     AND canceled_at IS NOT NULL AND cancel_reason IS NOT NULL)
    OR (state = 'canceled_after_perform' AND performed_at IS NOT NULL AND canceled_at IS NOT NULL AND cancel_reason IS NOT NULL))
);
-- bitta invoice'da bir vaqtda bitta tirik tranzaksiya
CREATE UNIQUE INDEX transactions_one_live_idx ON billing.transactions (invoice_id) WHERE state IN ('created', 'performed');
CREATE INDEX transactions_tenant_idx ON billing.transactions (tenant_id, created_at DESC);
CREATE INDEX transactions_statement_idx ON billing.transactions (provider, provider_time);     -- Payme GetStatement

-- ── Triggerlar: o'tishlar va o'zgarmas ustunlar (SECURITY INVOKER, egasi co_migrator) ────────────────────────────────
CREATE FUNCTION billing.check_transaction_update() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id OR NEW.invoice_id <> OLD.invoice_id OR NEW.provider <> OLD.provider
     OR NEW.ext_id <> OLD.ext_id OR NEW.amount_minor <> OLD.amount_minor OR NEW.currency <> OLD.currency
     OR NEW.created_at <> OLD.created_at OR NEW.provider_time IS DISTINCT FROM OLD.provider_time
     OR (OLD.performed_at IS NOT NULL AND NEW.performed_at IS DISTINCT FROM OLD.performed_at)
     OR (OLD.canceled_at IS NOT NULL AND (NEW.canceled_at IS DISTINCT FROM OLD.canceled_at
                                          OR NEW.cancel_reason IS DISTINCT FROM OLD.cancel_reason)) THEN
    RAISE EXCEPTION 'billing.transactions: immutable column changed' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.state <> OLD.state AND (OLD.state, NEW.state) NOT IN (
       ('created', 'performed'), ('created', 'canceled'), ('performed', 'canceled_after_perform')) THEN
    RAISE EXCEPTION 'billing.transactions: % -> % not allowed', OLD.state, NEW.state
      USING ERRCODE = 'check_violation', CONSTRAINT = 'transactions_transition';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER transactions_update BEFORE UPDATE ON billing.transactions
  FOR EACH ROW EXECUTE FUNCTION billing.check_transaction_update();

CREATE FUNCTION billing.check_invoice_update() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id OR NEW.kind <> OLD.kind OR NEW.provider <> OLD.provider
     OR NEW.plan <> OLD.plan OR NEW.seats <> OLD.seats OR NEW.period <> OLD.period OR NEW.amount_minor <> OLD.amount_minor
     OR NEW.currency <> OLD.currency OR NEW.created_at <> OLD.created_at
     OR (OLD.provider_subscription_id IS NOT NULL AND NEW.provider_subscription_id IS DISTINCT FROM OLD.provider_subscription_id) THEN
    RAISE EXCEPTION 'billing.invoices: immutable column changed' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status <> OLD.status AND (OLD.status, NEW.status) NOT IN (
       ('open', 'paid'), ('open', 'void'),
       ('scheduled', 'processing'), ('scheduled', 'void'), ('scheduled', 'failed'),
       ('processing', 'paid'), ('processing', 'scheduled'), ('processing', 'failed'), ('processing', 'void'),
       ('paid', 'refunded')) THEN
    RAISE EXCEPTION 'billing.invoices: % -> % not allowed', OLD.status, NEW.status
      USING ERRCODE = 'check_violation', CONSTRAINT = 'invoices_transition';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER invoices_update BEFORE UPDATE ON billing.invoices
  FOR EACH ROW EXECUTE FUNCTION billing.check_invoice_update();

CREATE TRIGGER payment_methods_keys_immutable BEFORE UPDATE OF tenant_id, id, provider, token_enc, key_id ON billing.payment_methods
  FOR EACH ROW EXECUTE FUNCTION app.forbid_key_change();

-- ── Grant'lar (§10.4). co_app / co_billing / co_maint'ga yangi jadvallarda huquq yo'q — faqat funksiyalar ──────────────
GRANT USAGE ON SCHEMA billing TO co_billing;
GRANT SELECT ON billing.prices TO co_auth;                 -- co_app'ga to'g'ridan-to'g'ri emas: billing.list_prices()
GRANT SELECT, INSERT, UPDATE (status, provider_subscription_id, due_at, attempts, locked_until, last_error, paid_at)
  ON billing.invoices TO co_auth;
GRANT SELECT, INSERT, UPDATE (state, performed_at, canceled_at, cancel_reason) ON billing.transactions TO co_auth;
GRANT SELECT, INSERT, UPDATE (revoked_at) ON billing.payment_methods TO co_auth;
-- §5.1 oxirgi bandi: co_auth'ga subscriptions/entitlements'da tor UPDATE (tenant_id yo'q)
GRANT SELECT, UPDATE (provider, provider_customer_id, provider_subscription_id, plan, status, trial_ends_at, grace_until,
                      current_period_end, seats, period, cancel_at_period_end, payment_method_id, provider_updated_at, updated_at)
  ON app.subscriptions TO co_auth;
GRANT SELECT (source), UPDATE (value, source, valid_until) ON app.entitlements TO co_auth;

-- ── RLS: ENABLE + FORCE, co_migrator, co_auth buyruq bo'yicha (DELETE hech kimda yo'q) ──────────────────────────────
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['billing.payment_methods', 'billing.invoices', 'billing.transactions'] LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY migrator_all ON %s FOR ALL TO co_migrator USING (true) WITH CHECK (true)', t);
    EXECUTE format('CREATE POLICY auth_select ON %s FOR SELECT TO co_auth USING (true)', t);
    EXECUTE format('CREATE POLICY auth_insert ON %s FOR INSERT TO co_auth WITH CHECK (true)', t);
    EXECUTE format('CREATE POLICY auth_update ON %s FOR UPDATE TO co_auth USING (true) WITH CHECK (true)', t);
  END LOOP;
END $$;
CREATE POLICY auth_update ON app.subscriptions FOR UPDATE TO co_auth USING (true) WITH CHECK (true);
CREATE POLICY auth_update ON app.entitlements FOR UPDATE TO co_auth USING (true) WITH CHECK (true);

-- ── Funksiyalar (§10.3). Egasi co_auth, search_path = pg_catalog, pg_temp, nomlar sxema bilan to'liq ─────────────────
GRANT CREATE ON SCHEMA billing, app TO co_auth;
SET ROLE co_auth;

-- Tenantning kutilayotgan yangilashlari void: scheduled va tirik tranzaksiyasiz processing (worker claim qilgan, lekin hali
-- yechmagan — renewal_begin keyin invoice_closed oladi). Tirik tranzaksiyali processing'ga tegilmaydi (pul yo'lda).
-- Ikki qadam (DB-arch I1): avval qatorlar FOR UPDATE bilan olinadi (renewal_begin tugashini kutadi), keyin ALOHIDA buyruq
-- yangi snapshot bilan NOT EXISTS'ni tekshiradi — bitta UPDATE'da EPQ subquery'ni eski snapshot bilan o'qib, endigina
-- yaratilgan tirik tranzaksiyani ko'rmay void qilishi mumkin edi
CREATE FUNCTION billing._void_renewals(p_tenant uuid)
  RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM 1 FROM billing.invoices i
   WHERE i.tenant_id = p_tenant AND i.kind = 'renewal' AND i.status IN ('scheduled', 'processing')
   ORDER BY i.id FOR UPDATE;
  UPDATE billing.invoices i SET status = 'void', locked_until = NULL
   WHERE i.tenant_id = p_tenant AND i.kind = 'renewal' AND i.status IN ('scheduled', 'processing')
     AND NOT EXISTS (SELECT 1 FROM billing.transactions x WHERE x.invoice_id = i.id AND x.state IN ('created', 'performed'));
END $$;

-- Workspace tirik (qatori bor va o'chirilmagan) — MoR webhook uchun (suspended'da ham obuna qayd etiladi)
CREATE FUNCTION billing._ws_live(p_tenant uuid)
  RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$ SELECT EXISTS (SELECT 1 FROM app.workspaces w WHERE w.id = p_tenant AND w.deleted_at IS NULL) $$;

-- To'lov qabul qilinadimi: workspace tirik va suspended emas (SA fbd91e7, DB-arch H3). Payme/Click yo'llari shu bilan
CREATE FUNCTION billing._ws_payable(p_tenant uuid)
  RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$ SELECT EXISTS (SELECT 1 FROM app.workspaces w WHERE w.id = p_tenant AND w.deleted_at IS NULL AND w.status <> 'suspended') $$;

-- Yangilashdan pul yechish mumkinmi (claim va renewal_begin'da, invoice lock ostida — DB-arch H2): faol karta shu provayderda,
-- workspace to'lov qabul qiladi, obuna shu provayderda active/grace va cancel_at_period_end yo'q
CREATE FUNCTION billing._renewal_ok(p_tenant uuid, p_provider text)
  RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT billing._ws_payable(p_tenant)
     AND EXISTS (SELECT 1 FROM billing.payment_methods m WHERE m.tenant_id = p_tenant AND m.provider = p_provider AND m.revoked_at IS NULL)
     AND EXISTS (SELECT 1 FROM app.subscriptions s WHERE s.tenant_id = p_tenant AND s.provider = p_provider
                    AND s.status IN ('active', 'grace') AND NOT s.cancel_at_period_end)
$$;

-- Yagona yozuvchi: subscriptions + entitlements + audit. Tenantni chaqiruvchi aniqlaydi (apply_subscription / txn_perform /
-- renewal_failed / cancel_subscription). Qatorni FOR UPDATE bilan oladi, keyin stale tekshiruvi (webhook ⇄ txn_perform poygasi).
-- Natija: applied | stale | rejected (rejected — boshqa tirik obuna; hub alert + refund).
CREATE FUNCTION billing._apply(p_tenant uuid, p_provider text, p_event_at timestamptz, p_customer_id text, p_subscription_id text,
                               p_plan text, p_status text, p_seats integer, p_period text, p_current_period_end timestamptz,
                               p_trial_ends_at timestamptz, p_grace_until timestamptz, p_cancel_at_period_end boolean)
  RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  s         app.subscriptions%ROWTYPE;
  v_same    boolean;
  v_old_eff text;
  v_eff     text;
  -- seats kelmasa (Paddle quantity yo'q) — tarif qiymati (Team 3), aks holda 1 (DB-arch m1)
  v_seats   integer := coalesce(p_seats, (SELECT pl.value::integer FROM app.plan_limits pl WHERE pl.plan = p_plan AND pl.key = 'seats'), 1);
BEGIN
  SELECT * INTO s FROM app.subscriptions x WHERE x.tenant_id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN RETURN 'rejected'; END IF;              -- workspace purge qilingan
  v_same := s.provider = p_provider AND s.provider_subscription_id IS NOT DISTINCT FROM p_subscription_id;
  -- boshqa tirik obuna (MoR + Payme bir vaqtda yo'q, SA 05.12)
  IF s.provider IS NOT NULL AND NOT v_same
     AND (s.status IN ('active', 'grace') OR (s.status = 'trial' AND s.provider_subscription_id IS NOT NULL)) THEN
    RETURN 'rejected';
  END IF;
  IF v_same AND s.provider_updated_at IS NOT NULL AND p_event_at < s.provider_updated_at THEN
    RETURN 'stale';
  END IF;
  v_old_eff := CASE WHEN s.status IN ('trial', 'active', 'grace') THEN s.plan ELSE 'free' END;
  v_eff     := CASE WHEN p_status IN ('trial', 'active', 'grace') THEN p_plan ELSE 'free' END;

  UPDATE app.subscriptions x SET
    provider                 = p_provider,
    provider_customer_id     = CASE WHEN v_same THEN coalesce(p_customer_id, s.provider_customer_id) ELSE p_customer_id END,
    provider_subscription_id = p_subscription_id,
    plan                     = p_plan,
    status                   = p_status,
    seats                    = v_seats,
    period                   = p_period,
    current_period_end       = p_current_period_end,
    trial_ends_at            = p_trial_ends_at,
    grace_until              = p_grace_until,
    cancel_at_period_end     = coalesce(p_cancel_at_period_end, false),
    payment_method_id        = CASE WHEN p_provider IN ('payme', 'click') THEN s.payment_method_id END,
    provider_updated_at      = CASE WHEN v_same THEN greatest(s.provider_updated_at, p_event_at) ELSE p_event_at END,
    updated_at               = now()
   WHERE x.tenant_id = p_tenant;

  -- limitlar tarifdan; override qatorlari tegilmaydi; o'rin limiti — sotib olingan seats (active/grace), free/trial'da tarif
  -- qiymati (SA, 05.12)
  INSERT INTO app.entitlements AS e (tenant_id, key, value, source)
  SELECT p_tenant, pl.key,
         CASE WHEN pl.key = 'seats' AND p_status IN ('active', 'grace') THEN v_seats ELSE pl.value END, 'plan'
    FROM app.plan_limits pl WHERE pl.plan = v_eff
  ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value, source = 'plan', valid_until = NULL
   WHERE e.source <> 'override';

  -- o'z-o'zidan boshqariladigan obuna to'xtasa yoki provayder almashsa — kutilayotgan yangilash bekor
  IF p_status NOT IN ('active', 'grace') OR coalesce(p_cancel_at_period_end, false) OR p_provider NOT IN ('payme', 'click') THEN
    PERFORM billing._void_renewals(p_tenant);
  END IF;

  IF v_old_eff <> v_eff OR s.status <> p_status THEN
    INSERT INTO app.audit_log (tenant_id, actor_type, action, object_type, meta)
    VALUES (p_tenant, 'system', 'billing.plan', 'subscription',
            jsonb_build_object('plan', v_eff, 'old_plan', v_old_eff, 'status', p_status));
  END IF;
  RETURN 'applied';
END $$;

-- Payme/Click: oxirgi to'langan invoice narxi bilan keyingi yangilashni rejalashtiradi (narx qulfi). Shartlar: obuna active,
-- shu provayder, cancel_at_period_end yo'q, faol karta bor, workspace o'chirilmagan va suspended emas. Eski kutilayotgan
-- yangilash (retry yoki eski sana) avval void — qo'lda to'lovdan keyin eski due_at bilan qayta yechilmaydi (DB-arch H1).
CREATE FUNCTION billing._schedule_next(p_tenant uuid)
  RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  s    app.subscriptions%ROWTYPE;
  i    billing.invoices%ROWTYPE;
  v_id uuid;
BEGIN
  SELECT * INTO s FROM app.subscriptions x
   WHERE x.tenant_id = p_tenant AND x.status = 'active' AND x.provider IN ('payme', 'click') AND NOT x.cancel_at_period_end
     AND x.current_period_end IS NOT NULL;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF NOT EXISTS (SELECT 1 FROM billing.payment_methods m
                  WHERE m.tenant_id = p_tenant AND m.provider = s.provider AND m.revoked_at IS NULL)
     OR NOT EXISTS (SELECT 1 FROM app.workspaces w WHERE w.id = p_tenant AND w.deleted_at IS NULL AND w.status <> 'suspended') THEN
    RETURN NULL;
  END IF;
  SELECT * INTO i FROM billing.invoices x
   WHERE x.tenant_id = p_tenant AND x.provider = s.provider AND x.status = 'paid' ORDER BY x.paid_at DESC LIMIT 1;
  IF NOT FOUND THEN RETURN NULL; END IF;
  PERFORM billing._void_renewals(p_tenant);
  INSERT INTO billing.invoices (tenant_id, kind, provider, plan, seats, period, amount_minor, currency, status, due_at)
  VALUES (p_tenant, 'renewal', i.provider, i.plan, i.seats, i.period, i.amount_minor, i.currency, 'scheduled', s.current_period_end)
  ON CONFLICT DO NOTHING
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- Joriy foydalanuvchi joriy tenantda Owner/Admin (tenant kontekstli funksiyalar uchun)
CREATE FUNCTION billing._require_admin()
  RETURNS uuid
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_tenant uuid := app.current_tenant(); v_user uuid := app.current_user();
BEGIN
  IF v_tenant IS NULL OR v_user IS NULL OR NOT EXISTS (
       SELECT 1 FROM app.memberships m WHERE m.tenant_id = v_tenant AND m.user_id = v_user AND m.role IN ('owner', 'admin')) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN v_tenant;
END $$;

-- ── Tenant kontekstli (co_app, withTenant + foydalanuvchi) ───────────────────────────────────────────────────────────
-- Checkout buyurtmasi. Summa = faol narx (billing.prices) × seats, so'rovdan kelmaydi (SA 38a914c); invoice uni qotiradi.
-- seats narx qatoridagi min_seats..max_seats oralig'ida (HINT invalid_seats); narx yo'q → xato (HINT no_price).
-- Yangi kirish: workspace active.
-- Tirik obuna bor bo'lsa rad; istisno — o'sha Payme/Click obunasini qo'lda uzaytirish (kartasiz mijoz).
CREATE FUNCTION billing.create_invoice(p_provider text, p_plan text, p_seats integer, p_period text, p_currency text)
  RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := billing._require_admin();
  s        app.subscriptions%ROWTYPE;
  v_seats  integer := p_seats;
  pr       billing.prices%ROWTYPE;
  v_id     uuid;
BEGIN
  SELECT * INTO pr FROM billing.prices x
   WHERE x.plan = p_plan AND x.period = p_period AND x.currency = p_currency AND x.active;
  IF NOT FOUND THEN RAISE EXCEPTION 'no price' USING ERRCODE = 'invalid_parameter_value', HINT = 'no_price'; END IF;
  IF v_seats IS NULL OR v_seats < pr.min_seats OR v_seats > pr.max_seats THEN
    RAISE EXCEPTION 'invalid seats' USING ERRCODE = 'invalid_parameter_value', HINT = 'invalid_seats';
  END IF;
  PERFORM 1 FROM app.workspaces w WHERE w.id = v_tenant AND w.deleted_at IS NULL AND w.status = 'active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = 'insufficient_privilege'; END IF;
  SELECT * INTO s FROM app.subscriptions x WHERE x.tenant_id = v_tenant FOR UPDATE;
  IF s.provider IS NOT NULL
     AND (s.status IN ('active', 'grace') OR (s.status = 'trial' AND s.provider_subscription_id IS NOT NULL))
     AND NOT (s.provider = p_provider AND p_provider IN ('payme', 'click')) THEN
    RAISE EXCEPTION 'subscription already active' USING ERRCODE = 'check_violation', HINT = 'subscription_conflict';
  END IF;
  INSERT INTO billing.invoices (tenant_id, kind, provider, plan, seats, period, amount_minor, currency, status)
  VALUES (v_tenant, 'checkout', p_provider, p_plan, v_seats, p_period, pr.unit_amount_minor * v_seats, p_currency, 'open')
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- Ommaviy narxlar (tarif sahifasi login'siz ochiladi, SA): faqat faol qatorlar
CREATE FUNCTION billing.list_prices()
  RETURNS TABLE (plan text, period text, currency text, unit_amount_minor bigint, min_seats integer, max_seats integer)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT pr.plan, pr.period, pr.currency, pr.unit_amount_minor, pr.min_seats, pr.max_seats FROM billing.prices pr WHERE pr.active
   ORDER BY pr.plan, pr.period, pr.currency
$$;

-- Karta tokeni (hub shifrlagan). Eski faol usul bekor qilinadi, obunaga bog'lanadi, kerak bo'lsa yangilash rejalashtiriladi
CREATE FUNCTION billing.save_payment_method(p_provider text, p_token_enc bytea, p_key_id text, p_last4 text, p_brand text,
                                            p_expires_on date)
  RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := billing._require_admin();
  v_id     uuid;
BEGIN
  PERFORM 1 FROM app.workspaces w WHERE w.id = v_tenant AND w.deleted_at IS NULL AND w.status = 'active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = 'insufficient_privilege'; END IF;
  UPDATE billing.payment_methods m SET revoked_at = now() WHERE m.tenant_id = v_tenant AND m.revoked_at IS NULL;
  INSERT INTO billing.payment_methods (tenant_id, provider, token_enc, key_id, last4, brand, expires_on, created_by)
  VALUES (v_tenant, p_provider, p_token_enc, p_key_id, p_last4, p_brand, p_expires_on, app.current_user())
  RETURNING id INTO v_id;
  UPDATE app.subscriptions x SET payment_method_id = v_id, updated_at = now() WHERE x.tenant_id = v_tenant;
  -- boshqa provayderdagi kutilayotgan yangilash eski kartaga tegishli — void; keyin qayta reja
  IF EXISTS (SELECT 1 FROM billing.invoices i WHERE i.tenant_id = v_tenant AND i.kind = 'renewal'
                AND i.status IN ('scheduled', 'processing') AND i.provider <> p_provider) THEN
    PERFORM billing._void_renewals(v_tenant);
  END IF;
  PERFORM billing._schedule_next(v_tenant);
  RETURN v_id;
END $$;

CREATE FUNCTION billing.revoke_payment_method(p_id uuid)
  RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_tenant uuid := billing._require_admin();
BEGIN
  UPDATE billing.payment_methods m SET revoked_at = now() WHERE m.tenant_id = v_tenant AND m.id = p_id AND m.revoked_at IS NULL;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE app.subscriptions x SET payment_method_id = NULL, updated_at = now() WHERE x.tenant_id = v_tenant AND x.payment_method_id = p_id;
  PERFORM billing._void_renewals(v_tenant);
  RETURN true;
END $$;

-- Payme/Click obunasini davr oxirida to'xtatish yoki qaytarish (MoR'da bekor qilish provayder API + webhook orqali).
-- Davr tugagach Free'ga tushirish — M-9a (billing.expire_due).
CREATE FUNCTION billing.cancel_subscription(p_cancel boolean)
  RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := billing._require_admin();
  s        app.subscriptions%ROWTYPE;
  v_r      text;
BEGIN
  SELECT * INTO s FROM app.subscriptions x WHERE x.tenant_id = v_tenant FOR UPDATE;
  IF s.status NOT IN ('active', 'grace') THEN RETURN 'not_active'; END IF;
  IF s.provider NOT IN ('payme', 'click') THEN RETURN 'provider_managed'; END IF;
  v_r := billing._apply(v_tenant, s.provider, now(), s.provider_customer_id, s.provider_subscription_id, s.plan, s.status,
                        s.seats, s.period, s.current_period_end, s.trial_ends_at, s.grace_until, p_cancel);
  IF v_r = 'applied' AND NOT p_cancel THEN PERFORM billing._schedule_next(v_tenant); END IF;
  RETURN v_r;
END $$;

-- ── Tenantsiz (faqat co_billing: webhook, Payme/Click callback, yangilash worker'i) ──────────────────────────────────
-- MoR webhook (imzoni hub tekshirgan, qiymatlar normallashtirilgan). Idempotent (billing.events). Tenant: avval
-- (provider, subscription_id); topilmasa faqat hub yaratgan ochiq checkout invoice — birinchi bog'lanishda invoice 'paid'
-- va subscription_id unga yoziladi (bitta invoice — bitta obuna). Payload'dagi tenant_id ishlatilmaydi.
-- Natija: applied | duplicate | stale | rejected.
CREATE FUNCTION billing.apply_subscription(p_provider text, p_event_id text, p_event_type text, p_event_at timestamptz,
                                           p_invoice_id uuid, p_customer_id text, p_subscription_id text, p_plan text,
                                           p_status text, p_seats integer, p_period text, p_current_period_end timestamptz,
                                           p_trial_ends_at timestamptz, p_grace_until timestamptz, p_cancel_at_period_end boolean)
  RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid;
  inv      billing.invoices%ROWTYPE;
  v_r      text;
BEGIN
  IF p_provider <> 'paddle' OR p_subscription_id IS NULL OR p_event_at IS NULL OR p_event_at > now() + interval '5 minutes' THEN
    RAISE EXCEPTION 'invalid billing event' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  INSERT INTO billing.events (provider, event_id, type) VALUES (p_provider, p_event_id, p_event_type) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN 'duplicate'; END IF;

  SELECT s.tenant_id INTO v_tenant FROM app.subscriptions s
   WHERE s.provider = p_provider AND s.provider_subscription_id = p_subscription_id;
  IF NOT FOUND THEN
    SELECT * INTO inv FROM billing.invoices i
     WHERE i.id = p_invoice_id AND i.provider = p_provider AND i.kind = 'checkout' FOR UPDATE;
    IF FOUND AND inv.status = 'open' THEN
      v_tenant := inv.tenant_id;
    ELSIF FOUND AND inv.provider_subscription_id = p_subscription_id THEN
      v_tenant := inv.tenant_id;           -- shu obuna, lekin qator boshqa obunaga o'tgan — _apply hal qiladi
    END IF;
  ELSIF p_invoice_id IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM billing.invoices i WHERE i.id = p_invoice_id AND i.tenant_id = v_tenant AND i.provider = p_provider) THEN
    v_tenant := NULL;                      -- boshqa tenantning invoice'i bilan kelgan obuna
  END IF;

  IF v_tenant IS NULL OR NOT billing._ws_live(v_tenant) THEN
    v_r := 'rejected';
  ELSE
    v_r := billing._apply(v_tenant, p_provider, p_event_at, p_customer_id, p_subscription_id, p_plan, p_status, p_seats,
                          p_period, p_current_period_end, p_trial_ends_at, p_grace_until, p_cancel_at_period_end);
    -- birinchi bog'lanish faqat obuna active/trial bo'lganda (DB-arch M4)
    IF v_r = 'applied' AND inv.id IS NOT NULL AND inv.status = 'open' AND p_status IN ('active', 'trial') THEN
      UPDATE billing.invoices i SET status = 'paid', paid_at = now(), provider_subscription_id = p_subscription_id
       WHERE i.id = inv.id;
    END IF;
  END IF;
  UPDATE billing.events e SET tenant_id = v_tenant, processed_at = now(),
         result = CASE v_r WHEN 'applied' THEN 'ok' WHEN 'stale' THEN 'ignored' ELSE 'error' END
   WHERE e.provider = p_provider AND e.event_id = p_event_id;
  IF v_r = 'rejected' THEN
    PERFORM pg_notify('ops_alert', jsonb_build_object('kind', 'billing.rejected', 'provider', p_provider,
                                                      'event_id', p_event_id, 'tenant_id', v_tenant)::text);
  END IF;
  RETURN v_r;
END $$;

-- Payme CheckPerformTransaction / Click Prepare tekshiruvi. Faqat ochiq checkout invoice (yangilash Merchant API orqali emas).
-- Natija: ok | invoice_not_found | invoice_closed | amount_mismatch
CREATE FUNCTION billing.txn_check(p_provider text, p_invoice_id uuid, p_amount_minor bigint)
  RETURNS text
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE inv billing.invoices%ROWTYPE;
BEGIN
  SELECT * INTO inv FROM billing.invoices i WHERE i.id = p_invoice_id AND i.provider = p_provider;
  IF NOT FOUND THEN RETURN 'invoice_not_found'; END IF;
  IF inv.status <> 'open' OR NOT billing._ws_payable(inv.tenant_id) THEN RETURN 'invoice_closed'; END IF;
  IF inv.amount_minor <> p_amount_minor THEN RETURN 'amount_mismatch'; END IF;
  RETURN 'ok';
END $$;

-- Tranzaksiya natijasining umumiy shakli: o_result + qator maydonlari
CREATE FUNCTION billing._txn_out(p_result text, t billing.transactions,
  OUT o_result text, OUT o_id uuid, OUT o_invoice_id uuid, OUT o_state text, OUT o_created_at timestamptz,
  OUT o_performed_at timestamptz, OUT o_canceled_at timestamptz, OUT o_reason integer)
  LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$ SELECT p_result, t.id, t.invoice_id, t.state, t.created_at, t.performed_at, t.canceled_at, t.cancel_reason $$;

-- Ichki: tranzaksiya yaratish (invoice lock ostida). p_renewal: faqat processing renewal, aks holda faqat ochiq checkout.
CREATE FUNCTION billing._txn_create(p_provider text, p_ext_id text, p_invoice_id uuid, p_amount_minor bigint,
                                    p_provider_time timestamptz, p_renewal boolean,
  OUT o_result text, OUT o_id uuid, OUT o_invoice_id uuid, OUT o_state text, OUT o_created_at timestamptz,
  OUT o_performed_at timestamptz, OUT o_canceled_at timestamptz, OUT o_reason integer)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  inv billing.invoices%ROWTYPE;
  t   billing.transactions%ROWTYPE;
BEGIN
  SELECT * INTO inv FROM billing.invoices i WHERE i.id = p_invoice_id AND i.provider = p_provider FOR UPDATE;
  IF NOT FOUND THEN o_result := 'invoice_not_found'; RETURN; END IF;
  SELECT * INTO t FROM billing.transactions x WHERE x.provider = p_provider AND x.ext_id = p_ext_id;
  IF FOUND THEN
    IF t.invoice_id <> p_invoice_id OR t.amount_minor <> p_amount_minor THEN o_result := 'mismatch'; RETURN; END IF;
    SELECT * INTO o_result, o_id, o_invoice_id, o_state, o_created_at, o_performed_at, o_canceled_at, o_reason
      FROM billing._txn_out('exists', t);
    RETURN;
  END IF;
  IF (p_renewal AND (inv.kind <> 'renewal' OR inv.status <> 'processing'))
     OR (NOT p_renewal AND inv.status <> 'open') OR NOT billing._ws_payable(inv.tenant_id) THEN
    o_result := 'invoice_closed'; RETURN;
  END IF;
  IF inv.amount_minor <> p_amount_minor THEN o_result := 'amount_mismatch'; RETURN; END IF;
  IF EXISTS (SELECT 1 FROM billing.transactions x WHERE x.invoice_id = p_invoice_id AND x.state IN ('created', 'performed')) THEN
    o_result := 'busy'; RETURN;                                    -- Payme -31099 / Click -4
  END IF;
  INSERT INTO billing.transactions (tenant_id, invoice_id, provider, ext_id, amount_minor, currency, provider_time)
  VALUES (inv.tenant_id, inv.id, p_provider, p_ext_id, p_amount_minor, inv.currency, p_provider_time)
  RETURNING * INTO t;
  SELECT * INTO o_result, o_id, o_invoice_id, o_state, o_created_at, o_performed_at, o_canceled_at, o_reason
    FROM billing._txn_out('created', t);
END $$;

-- Payme CreateTransaction / Click Prepare. Natija: created | exists | mismatch | busy | invoice_not_found | invoice_closed | amount_mismatch
CREATE FUNCTION billing.txn_create(p_provider text, p_ext_id text, p_invoice_id uuid, p_amount_minor bigint,
                                   p_provider_time timestamptz,
  OUT o_result text, OUT o_id uuid, OUT o_invoice_id uuid, OUT o_state text, OUT o_created_at timestamptz,
  OUT o_performed_at timestamptz, OUT o_canceled_at timestamptz, OUT o_reason integer)
  LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$ SELECT * FROM billing._txn_create(p_provider, p_ext_id, p_invoice_id, p_amount_minor, p_provider_time, false) $$;

-- Yangilash: kartadan yechishdan OLDIN (ext_id = Payme receipt id / Click merchant_trans_id — chaqiruvdan oldin ma'lum).
-- Worker yiqilsa claim_renewals shu ext_id'ni qaytaradi va hub qayta yechmaydi, provayderdan holatni tekshiradi.
CREATE FUNCTION billing.renewal_begin(p_invoice_id uuid, p_ext_id text,
  OUT o_result text, OUT o_id uuid, OUT o_invoice_id uuid, OUT o_state text, OUT o_created_at timestamptz,
  OUT o_performed_at timestamptz, OUT o_canceled_at timestamptz, OUT o_reason integer)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE inv billing.invoices%ROWTYPE;
BEGIN
  SELECT * INTO inv FROM billing.invoices i WHERE i.id = p_invoice_id FOR UPDATE;
  IF NOT FOUND THEN o_result := 'invoice_not_found'; RETURN; END IF;
  -- claim'dan keyin (lease ichida) o'chirildi/suspend/karta bekor/obuna to'xtatildi → yechilmaydi (DB-arch H2)
  IF inv.kind <> 'renewal' OR NOT billing._renewal_ok(inv.tenant_id, inv.provider) THEN
    UPDATE billing.invoices i SET status = 'void', locked_until = NULL
     WHERE i.id = inv.id AND i.kind = 'renewal' AND i.status IN ('scheduled', 'processing')
       AND NOT EXISTS (SELECT 1 FROM billing.transactions x WHERE x.invoice_id = i.id AND x.state IN ('created', 'performed'));
    o_result := 'invoice_closed'; RETURN;
  END IF;
  SELECT * INTO o_result, o_id, o_invoice_id, o_state, o_created_at, o_performed_at, o_canceled_at, o_reason
    FROM billing._txn_create(inv.provider, p_ext_id, inv.id, inv.amount_minor, now(), true);
END $$;

-- Payme PerformTransaction / Click Complete / yangilash muvaffaqiyati. Idempotent. Invoice 'paid', davr uzayadi
-- (greatest(current_period_end, now()) + period), keyingi yangilash rejalashtiriladi.
-- Natija: performed | already | canceled | not_found; obunaga qo'llanmasa (boshqa tirik obuna) — performed_unapplied (alert + refund)
CREATE FUNCTION billing.txn_perform(p_provider text, p_ext_id text,
  OUT o_result text, OUT o_id uuid, OUT o_invoice_id uuid, OUT o_state text, OUT o_created_at timestamptz,
  OUT o_performed_at timestamptz, OUT o_canceled_at timestamptz, OUT o_reason integer)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  t     billing.transactions%ROWTYPE;
  inv   billing.invoices%ROWTYPE;
  s     app.subscriptions%ROWTYPE;
  v_end timestamptz;
  v_r   text;
BEGIN
  SELECT * INTO t FROM billing.transactions x WHERE x.provider = p_provider AND x.ext_id = p_ext_id;
  IF NOT FOUND THEN o_result := 'not_found'; RETURN; END IF;
  -- lock tartibi hamma joyda: invoice → transaction → subscription
  SELECT * INTO inv FROM billing.invoices i WHERE i.id = t.invoice_id FOR UPDATE;
  SELECT * INTO t FROM billing.transactions x WHERE x.id = t.id FOR UPDATE;
  IF t.state <> 'created' THEN
    SELECT * INTO o_result, o_id, o_invoice_id, o_state, o_created_at, o_performed_at, o_canceled_at, o_reason
      FROM billing._txn_out(CASE WHEN t.state = 'performed' THEN 'already' ELSE 'canceled' END, t);
    RETURN;
  END IF;
  -- invoice yopilgan yoki workspace o'chirilgan/suspended → bajarilmaydi (state 'created' qoladi); hub/provayder bekor qiladi
  IF inv.status NOT IN ('open', 'scheduled', 'processing') OR NOT billing._ws_payable(inv.tenant_id) THEN
    -- renewal'da pul kartadan allaqachon yechilgan bo'lishi mumkin (receipts.pay → txn_perform) — hub refund yoki qo'lda
    -- ko'rish navbatiga qo'yadi (DB-arch I1)
    IF inv.kind = 'renewal' THEN
      PERFORM pg_notify('ops_alert', jsonb_build_object('kind', 'billing.charged_closed', 'provider', p_provider,
                                                        'ext_id', p_ext_id, 'tenant_id', inv.tenant_id)::text);
    END IF;
    SELECT * INTO o_result, o_id, o_invoice_id, o_state, o_created_at, o_performed_at, o_canceled_at, o_reason
      FROM billing._txn_out('invoice_closed', t);
    RETURN;
  END IF;
  UPDATE billing.transactions x SET state = 'performed', performed_at = now() WHERE x.id = t.id RETURNING * INTO t;
  UPDATE billing.invoices i SET status = 'paid', paid_at = now(), locked_until = NULL WHERE i.id = inv.id;

  SELECT * INTO s FROM app.subscriptions x WHERE x.tenant_id = inv.tenant_id FOR UPDATE;
  v_end := greatest(CASE WHEN s.provider = inv.provider THEN s.current_period_end END, now())
           + CASE inv.period WHEN 'month' THEN interval '1 month' ELSE interval '1 year' END;
  -- mijoz yangilash paytida bekor qilgan bo'lsa (cancel_at_period_end) — saqlanadi, keyingi yangilash rejalashtirilmaydi
  v_r := billing._apply(inv.tenant_id, inv.provider, now(), NULL, NULL, inv.plan, 'active', inv.seats, inv.period, v_end,
                        NULL, NULL, s.provider = inv.provider AND s.cancel_at_period_end);
  IF v_r = 'applied' THEN
    PERFORM billing._schedule_next(inv.tenant_id);
  ELSE
    PERFORM pg_notify('ops_alert', jsonb_build_object('kind', 'billing.performed_unapplied', 'provider', p_provider,
                                                      'ext_id', p_ext_id, 'tenant_id', inv.tenant_id)::text);
  END IF;
  SELECT * INTO o_result, o_id, o_invoice_id, o_state, o_created_at, o_performed_at, o_canceled_at, o_reason
    FROM billing._txn_out(CASE WHEN v_r = 'applied' THEN 'performed' ELSE 'performed_unapplied' END, t);
END $$;

-- Payme CancelTransaction / Click xato. Idempotent. created → canceled (invoice ochiq qoladi, yangi urinish mumkin);
-- performed → canceled_after_perform (refund): invoice 'refunded', davr orqaga (current_period_end − period),
-- cancel_at_period_end = true (keyin avtomatik yechish yo'q); yangi oxir o'tib ketgan bo'lsa obuna 'canceled'.
-- Natija: canceled | already | not_found
CREATE FUNCTION billing.txn_cancel(p_provider text, p_ext_id text, p_reason integer,
  OUT o_result text, OUT o_id uuid, OUT o_invoice_id uuid, OUT o_state text, OUT o_created_at timestamptz,
  OUT o_performed_at timestamptz, OUT o_canceled_at timestamptz, OUT o_reason integer)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  t     billing.transactions%ROWTYPE;
  inv   billing.invoices%ROWTYPE;
  s     app.subscriptions%ROWTYPE;
  v_end timestamptz;
BEGIN
  IF p_reason IS NULL THEN RAISE EXCEPTION 'reason required' USING ERRCODE = 'invalid_parameter_value'; END IF;
  SELECT * INTO t FROM billing.transactions x WHERE x.provider = p_provider AND x.ext_id = p_ext_id;
  IF NOT FOUND THEN o_result := 'not_found'; RETURN; END IF;
  SELECT * INTO inv FROM billing.invoices i WHERE i.id = t.invoice_id FOR UPDATE;
  SELECT * INTO t FROM billing.transactions x WHERE x.id = t.id FOR UPDATE;
  IF t.state IN ('canceled', 'canceled_after_perform') THEN
    SELECT * INTO o_result, o_id, o_invoice_id, o_state, o_created_at, o_performed_at, o_canceled_at, o_reason
      FROM billing._txn_out('already', t);
    RETURN;
  END IF;
  IF t.state = 'created' THEN
    UPDATE billing.transactions x SET state = 'canceled', canceled_at = now(), cancel_reason = p_reason
     WHERE x.id = t.id RETURNING * INTO t;
  ELSE
    UPDATE billing.transactions x SET state = 'canceled_after_perform', canceled_at = now(), cancel_reason = p_reason
     WHERE x.id = t.id RETURNING * INTO t;
    UPDATE billing.invoices i SET status = 'refunded' WHERE i.id = inv.id AND i.status = 'paid';
    SELECT * INTO s FROM app.subscriptions x WHERE x.tenant_id = inv.tenant_id FOR UPDATE;
    IF s.provider = inv.provider AND s.current_period_end IS NOT NULL THEN
      v_end := s.current_period_end - CASE inv.period WHEN 'month' THEN interval '1 month' ELSE interval '1 year' END;
      PERFORM billing._apply(inv.tenant_id, inv.provider, now(), s.provider_customer_id, s.provider_subscription_id, s.plan,
                             CASE WHEN v_end > now() THEN s.status ELSE 'canceled' END, s.seats, s.period, v_end,
                             s.trial_ends_at, CASE WHEN v_end > now() THEN s.grace_until END, true);
      -- refund'dan keyin avtomatik yechish yo'q: cancel_at_period_end = true, _apply scheduled renewal'ni void qiladi
      -- (SA, decisions.md fbd91e7; QA BUG-1)
    END IF;
  END IF;
  SELECT * INTO o_result, o_id, o_invoice_id, o_state, o_created_at, o_performed_at, o_canceled_at, o_reason
    FROM billing._txn_out('canceled', t);
END $$;

-- Payme CheckTransaction
CREATE FUNCTION billing.txn_get(p_provider text, p_ext_id text,
  OUT o_result text, OUT o_id uuid, OUT o_invoice_id uuid, OUT o_state text, OUT o_created_at timestamptz,
  OUT o_performed_at timestamptz, OUT o_canceled_at timestamptz, OUT o_reason integer)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t billing.transactions%ROWTYPE;
BEGIN
  SELECT * INTO t FROM billing.transactions x WHERE x.provider = p_provider AND x.ext_id = p_ext_id;
  IF NOT FOUND THEN o_result := 'not_found'; RETURN; END IF;
  SELECT * INTO o_result, o_id, o_invoice_id, o_state, o_created_at, o_performed_at, o_canceled_at, o_reason
    FROM billing._txn_out('ok', t);
END $$;

-- Payme GetStatement (provider_time oralig'i, ≤ 31 kun)
CREATE FUNCTION billing.txn_statement(p_provider text, p_from timestamptz, p_to timestamptz)
  RETURNS TABLE (o_ext_id text, o_invoice_id uuid, o_amount_minor bigint, o_state text, o_provider_time timestamptz,
                 o_created_at timestamptz, o_performed_at timestamptz, o_canceled_at timestamptz, o_reason integer)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > interval '31 days' THEN
    RAISE EXCEPTION 'invalid range' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  RETURN QUERY
    SELECT x.ext_id, x.invoice_id, x.amount_minor, x.state, x.provider_time, x.created_at, x.performed_at, x.canceled_at,
           x.cancel_reason
      FROM billing.transactions x
     WHERE x.provider = p_provider AND x.provider_time >= p_from AND x.provider_time <= p_to
     ORDER BY x.provider_time, x.id;
END $$;

-- Navbat: muddati kelgan scheduled va lease'i tugagan processing. SKIP LOCKED — ikki worker bir invoice'ni olmaydi.
-- Yaroqsiz (karta yo'q, workspace o'chirilgan/suspended, obuna active/grace emas yoki cancel_at_period_end) → void.
-- attempts ≥ 10 → failed (oshirilmaydi — zaharli qator partiyani to'xtatmaydi). Tirik 'created' tranzaksiya bo'lsa
-- (oldingi worker yechib, natijani yozmay yiqilgan) — o_pending_ext_id bilan qaytadi: hub YANGI to'lov qilmaydi,
-- provayderdan holatni tekshirib txn_perform yoki txn_cancel + renewal_failed chaqiradi.
CREATE FUNCTION billing.claim_renewals(p_limit integer, p_lease interval)
  RETURNS TABLE (o_invoice_id uuid, o_tenant_id uuid, o_provider text, o_amount_minor bigint, o_currency text, o_attempt integer,
                 o_token_enc bytea, o_key_id text, o_pending_ext_id text)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  inv billing.invoices%ROWTYPE;
  pm  billing.payment_methods%ROWTYPE;
BEGIN
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 OR p_lease IS NULL
     OR p_lease < interval '1 minute' OR p_lease > interval '30 minutes' THEN
    RAISE EXCEPTION 'invalid claim parameters' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  FOR inv IN
    SELECT * FROM billing.invoices i
     WHERE i.status IN ('scheduled', 'processing') AND i.due_at <= now()
       AND (i.status = 'scheduled' OR i.locked_until < now())
     ORDER BY i.due_at
     LIMIT p_limit
     FOR UPDATE SKIP LOCKED
  LOOP
    o_pending_ext_id := (SELECT x.ext_id FROM billing.transactions x WHERE x.invoice_id = inv.id AND x.state = 'created');
    IF o_pending_ext_id IS NULL THEN
      IF NOT billing._renewal_ok(inv.tenant_id, inv.provider) THEN
        UPDATE billing.invoices i SET status = 'void', locked_until = NULL WHERE i.id = inv.id;
        CONTINUE;
      END IF;
      IF inv.attempts >= 10 THEN
        UPDATE billing.invoices i SET status = 'failed', locked_until = NULL WHERE i.id = inv.id;
        CONTINUE;
      END IF;
      UPDATE billing.invoices i SET status = 'processing', attempts = i.attempts + 1, locked_until = now() + p_lease
       WHERE i.id = inv.id RETURNING * INTO inv;
      SELECT * INTO pm FROM billing.payment_methods m
       WHERE m.tenant_id = inv.tenant_id AND m.provider = inv.provider AND m.revoked_at IS NULL;
      o_token_enc := pm.token_enc; o_key_id := pm.key_id;
    ELSE
      -- tekshiruv uchun: urinish sanalmaydi, karta kerak emas
      UPDATE billing.invoices i SET status = 'processing', locked_until = now() + p_lease WHERE i.id = inv.id RETURNING * INTO inv;
      o_token_enc := NULL; o_key_id := NULL;
    END IF;
    o_invoice_id := inv.id; o_tenant_id := inv.tenant_id; o_provider := inv.provider; o_amount_minor := inv.amount_minor;
    o_currency := inv.currency; o_attempt := inv.attempts;
    RETURN NEXT;
  END LOOP;
END $$;

-- Yechib bo'lmadi (tirik 'created' tranzaksiya avval txn_cancel bilan yopilishi shart). attempts < 10 va retry_at berilgan
-- → scheduled, aks holda failed. Birinchi xatoda obuna grace (grace_until = current_period_end + 7 kun, M-9a).
-- Natija: retry | failed | pending | not_found
CREATE FUNCTION billing.renewal_failed(p_invoice_id uuid, p_error text, p_retry_at timestamptz)
  RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  inv billing.invoices%ROWTYPE;
  s   app.subscriptions%ROWTYPE;
  v_r text;
BEGIN
  IF p_retry_at IS NOT NULL AND (p_retry_at < now() OR p_retry_at > now() + interval '30 days') THEN
    RAISE EXCEPTION 'invalid retry_at' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  SELECT * INTO inv FROM billing.invoices i WHERE i.id = p_invoice_id AND i.kind = 'renewal' AND i.status = 'processing' FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF EXISTS (SELECT 1 FROM billing.transactions x WHERE x.invoice_id = inv.id AND x.state IN ('created', 'performed')) THEN
    RETURN 'pending';
  END IF;
  IF inv.attempts < 10 AND p_retry_at IS NOT NULL THEN
    UPDATE billing.invoices i SET status = 'scheduled', due_at = p_retry_at, locked_until = NULL, last_error = p_error WHERE i.id = inv.id;
    v_r := 'retry';
  ELSE
    UPDATE billing.invoices i SET status = 'failed', locked_until = NULL, last_error = p_error WHERE i.id = inv.id;
    v_r := 'failed';
  END IF;
  SELECT * INTO s FROM app.subscriptions x WHERE x.tenant_id = inv.tenant_id FOR UPDATE;
  IF s.status = 'active' AND s.provider = inv.provider THEN
    PERFORM billing._apply(inv.tenant_id, s.provider, now(), s.provider_customer_id, s.provider_subscription_id, s.plan, 'grace',
                           s.seats, s.period, s.current_period_end, s.trial_ends_at,
                           coalesce(s.current_period_end, now()) + interval '7 days', s.cancel_at_period_end);
  END IF;
  RETURN v_r;
END $$;

-- ── delete_workspace: o'chirishda karta bekor, kutilayotgan yangilash void (DB-arch B3). MoR obunani provayderda bekor
-- qilish — hub (M-9a). Qolgani 0001 bilan bir xil ──────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION app.delete_workspace()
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
  UPDATE billing.payment_methods SET revoked_at = now() WHERE tenant_id = v_tenant AND revoked_at IS NULL;
  UPDATE app.subscriptions SET payment_method_id = NULL WHERE tenant_id = v_tenant AND payment_method_id IS NOT NULL;
  -- kutilayotgan yangilash va ochiq checkout'lar void — o'chirilgan workspace'ga to'lov qabul qilinmaydi (QA BUG-2)
  PERFORM billing._void_renewals(v_tenant);
  UPDATE billing.invoices SET status = 'void' WHERE tenant_id = v_tenant AND kind = 'checkout' AND status = 'open';
  INSERT INTO app.audit_log (tenant_id, actor_type, actor_id, action, object_type, object_id)
  VALUES (v_tenant, 'user', v_user, 'workspace.delete', 'workspace', v_tenant::text);
  RETURN true;
END $$;

-- ── EXECUTE ──────────────────────────────────────────────────────────────────────────────────────────────────────────
-- PUBLIC'dan olinadi: co_auth'niki bo'lgan barcha billing funksiyalari (trigger funksiyalari co_migrator'niki — pastda)
DO $$
DECLARE f regprocedure;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
            WHERE p.pronamespace = 'billing'::regnamespace AND p.proowner = 'co_auth'::regrole LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION app.delete_workspace() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.delete_workspace() TO co_app;
GRANT EXECUTE ON FUNCTION billing.create_invoice(text, text, integer, text, text),
                          billing.list_prices(),
                          billing.save_payment_method(text, bytea, text, text, text, date),
                          billing.revoke_payment_method(uuid),
                          billing.cancel_subscription(boolean) TO co_app;
-- tenantsiz: faqat co_billing. record_event (0001) ham co_app'dan olinadi
REVOKE EXECUTE ON FUNCTION billing.record_event(text, text, text) FROM co_app;
GRANT EXECUTE ON FUNCTION billing.record_event(text, text, text),
                          billing.apply_subscription(text, text, text, timestamptz, uuid, text, text, text, text, integer, text,
                                                     timestamptz, timestamptz, timestamptz, boolean),
                          billing.txn_check(text, uuid, bigint),
                          billing.txn_create(text, text, uuid, bigint, timestamptz),
                          billing.renewal_begin(uuid, text),
                          billing.txn_perform(text, text),
                          billing.txn_cancel(text, text, integer),
                          billing.txn_get(text, text),
                          billing.txn_statement(text, timestamptz, timestamptz),
                          billing.claim_renewals(integer, interval),
                          billing.renewal_failed(uuid, text, timestamptz) TO co_billing;

RESET ROLE;
REVOKE CREATE ON SCHEMA billing, app FROM co_auth;
-- trigger funksiyalari hech kimga EXECUTE kerak emas
REVOKE ALL ON FUNCTION billing.check_transaction_update(), billing.check_invoice_update() FROM PUBLIC;
