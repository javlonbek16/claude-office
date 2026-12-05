# SaaS hub DB sxemasi (M-1a)

> Muallif: database-architect · 2026-12-05 · Asos: `main` fe1ffce · Holat: **dizayn**, kod yo'q. Implementatsiya (M-1b, migratsiyalar va testlar) — database-engineer, `pg` bog'liqligi bo'yicha foydalanuvchi qaroridan keyin.
> Bog'liq: `architecture.md` §5.1 (G5), §4 (nima bulutga chiqadi); `security.md` P0-2/3/4/5/7/11; `product.md` §7, US-1…US-7; `roadmap.md` M-1, M-10, M-14, X-4.

## 0. Qisqacha

- Postgres 16, kengaytmasiz (`gen_random_uuid()` o'rnatilgan). Uch sxema: `app` (tenant ma'lumoti), `auth` (tenantdan oldingi qidiruv: sessiya, magic-link, juftlash) va `billing` (webhook va arxiv).
- Har tenant jadvalida `tenant_id uuid NOT NULL`, RLS `ENABLE` + `FORCE`, siyosat `USING` va `WITH CHECK` bilan. Tenant faqat tranzaksiya ichida `set_config('app.tenant_id', …, true)` (ya'ni `SET LOCAL`) bilan beriladi. O'rnatilmagan bo'lsa — 0 qator (fail-closed).
- Tenant ichidagi barcha FK'lar **kompozit** `(tenant_id, id)`: boshqa tenantning qatoriga havola qilish DB darajasida imkonsiz.
- Rollar: `co_migrator` (sxema egasi, faqat migratsiya), `co_app` (hub runtime, NOSUPERUSER, NOBYPASSRLS, hech narsaning egasi emas), `co_auth` va `co_maint` (NOLOGIN, faqat SECURITY DEFINER funksiyalar egasi); `co_breakglass` (operator kirishi, M-11 da qo'shiladi, §1). Superuser va BYPASSRLS hech qayerda yo'q — chetlab o'tish kerak bo'lgan har joyda aniq, buyruq bo'yicha tor siyosat yoziladi.
- Mehmon so'rovlari qo'shimcha `app.guest_link_id` bilan ishlaydi: RESTRICTIVE siyosatlar mehmonga faqat havoladagi ofis va xodimlarni ko'rsatadi (P0-7 DB darajasida ham).
- Matn ustunlari yo'q: terminal, task, ruxsat va bildirishnoma matni uchun joy umuman yaratilmaydi. Nom ustunlari uzunlik va belgi CHECK'i bilan.
- Migratsiya: oddiy SQL fayllar + hub ichidagi kichik runner (~100 qator, o'sha `pg` drayveri). Muqobil — `dbmate` (bitta binar).

## 1. Rollar va ulanish qoidasi

| Rol | Kim ishlatadi | Huquqlar |
|---|---|---|
| `co_migrator` | CI/deploy'dagi migratsiya qadami | `app`, `auth`, `billing` sxemalari va jadvallar egasi. FORCE RLS egaga ham ta'sir qiladi, shuning uchun har jadvalda `FOR ALL TO co_migrator USING (true) WITH CHECK (true)` siyosati bor — aks holda backfill UPDATE'lari jimgina 0 qatorga tegadi va expand/contract'da ma'lumot yo'qoladi. Runtime'da ishlatilmaydi. Odam bu rol bilan kirmaydi: faqat CI/deploy, parol secret manager'da va rotatsiya qilinadi, deploy oynasidan tashqari login → alert |
| `co_app` | hub jarayoni | Faqat kerakli `app` jadvallariga DML. `auth` va `billing` jadvallariga to'g'ridan-to'g'ri huquq yo'q (na o'qish, na yozish) — faqat `auth.*`/`billing.*`/`app.purge_*` funksiyalariga EXECUTE. `audit_log` ga faqat INSERT va SELECT |
| `co_auth` | hech kim login qilmaydi | `auth.*` va `billing.*` SECURITY DEFINER funksiyalarining egasi. Kerakli jadvallarda buyruq bo'yicha tor siyosatlar (`FOR SELECT`/`FOR INSERT`/`FOR UPDATE TO co_auth`) va ustun darajasidagi grant'lar (§3) |
| `co_maint` | hech kim login qilmaydi | `app.purge_*` funksiyalari egasi: saqlash muddati bo'yicha DELETE va `audit_log.ip` ni NULL qilish. Faqat `FOR DELETE` va (audit uchun) `FOR UPDATE` siyosatlari, joriy tenant bilan cheklangan |
| `co_breakglass` (M-11, M-1b'da yo'q) | operator, faqat hodisa paytida | NOLOGIN rol. Operatorning shaxsiy login'iga vaqtinchalik a'zolik beriladi (ticket bilan, muddat tugagach olinadi). Sukut bo'yicha faqat o'qish. Tenant cheklovi GUC'ga emas, grant jadvaliga tayanadi: `breakglass_grants` (operatorning shaxsiy login roli — `session_user`, `co_breakglass` emas, SET ROLE dan keyin ham shaxsga bog'liq; tenant_id, ticket, expires_at) — operator unga yoza olmaydi; RLS `tenant_id IN (grant'lar WHERE rol = session_user AND expires_at > now())`, `app.breakglass_tenant` GUC faqat shu ro'yxat ichidan tanlash uchun. Grant berish/olish va a'zolik GRANT/REVOKE'ni alohida admin jarayoni bajaradi (co_migrator ham, operator ham emas, o'z logi bilan); u grant bilan bir tranzaksiyada tenant `audit_log` ga Owner ko'radigan "operator kirdi" yozuvini majburiy yozadi. `auth` maxfiy ustunlari (token xeshlari, `totp_secret_enc`, recovery kodlar) grant'siz. Rol darajasida `log_statement = 'all'` (SUSET) |

Ulanish qoidasi (hub kodi uchun shart):
- Bazaga yagona kirish yo'li — `withTenant(tenantId, userId, fn)` yordamchisi: BEGIN → `set_config('app.tenant_id', $1, true)` va `set_config('app.user_id', $2, true)` → `fn` → COMMIT. Sessiya darajasidagi `SET` taqiqlanadi (pool'da keyingi so'rovga oqadi). Pool'dan xom `query` olish lint qoidasi bilan taqiqlanadi.
- `tenant_id` faqat sessiya, qurilma tokeni yoki mehmon havolasidan olinadi (`auth.*` funksiyalari natijasi). Klient yuborgan `tenant_id`/`workspaceId` hech qachon `withTenant` ga berilmaydi (security P0-2).
- Siyosat ifodasi: `tenant_id = app.current_tenant()`, bu yerda funksiya `nullif(current_setting('app.tenant_id', true), '')::uuid` qaytaradi (STABLE). Sozlama yo'q → NULL → hech qanday qator mos kelmaydi. `app.current_user()` va `app.current_guest_link()` xuddi shunday.
- Hub `co_app` ulanishlari READ COMMITTED da ishlaydi (sukut); limit va oxirgi Owner tekshiruvlari shunga tayanadi (§2.2).
- `PUBLIC` dan `public` sxemadagi CREATE olib tashlanadi. `ALTER DEFAULT PRIVILEGES` bilan yangi jadvallar avtomatik `co_app` ga ochilmaydi — har grant migratsiyada aniq yoziladi.

## 2. Jadvallar

Umumiy: id'lar `uuid` (`gen_random_uuid()`), vaqtlar `timestamptz`, holatlar `text` + CHECK (PG enum emas, migratsiyasi oson). Emaillar `lower(email)` bo'yicha unikal indeks (citext kengaytmasi kerak emas).

### 2.1 `auth` sxemasi — tenantdan oldingi (foydalanuvchi darajasi)

Bu jadvallarda `tenant_id` yo'q (sessiya va juftlashdagi tenant havolalaridan tashqari), chunki ular tenant tanlanmasdan oldin kerak. RLS + FORCE yoqilgan; `co_app` ga hech qanday huquq yo'q — barcha o'qish va yozish faqat §2.3 funksiyalari orqali.

| Jadval | Asosiy ustunlar | Kalit va cheklovlar | Izoh |
|---|---|---|---|
| `users` | id, email, display_name (≤ 80), totp_secret_enc (bytea, ilova darajasida AES-GCM), totp_enabled_at, created_at, deleted_at | PK id; unikal `lower(email)` WHERE deleted_at IS NULL | Parol yo'q (magic-link + GitHub). TOTP siri qaytarib o'qilishi kerak, shuning uchun xesh emas, shifrlangan; kalit secret manager'da |
| `user_identities` | user_id, provider (`github`/`email`), provider_subject, created_at | PK (provider, provider_subject); FK user_id | QM-1.2: bir tasdiqlangan email = bitta akkaunt |
| `recovery_codes` | user_id, code_hash, used_at | PK (user_id, code_hash) | 2FA zaxira kodlari, faqat xesh |
| `magic_links` | token_hash, email, expires_at (+15 daq), used_at, ip | PK token_hash | Bir martalik: atomik `UPDATE … WHERE used_at IS NULL AND expires_at > now() RETURNING` |
| `sessions` | id, token_hash, kind (`user`/`guest`), user_id, guest_tenant_id, guest_link_id, created_at, last_seen_at, expires_at, mfa_verified_at, ip, user_agent (≤ 200), revoked_at | PK id; unikal token_hash; CHECK: `user` → user_id NOT NULL va guest_* NULL, `guest` → ikkala guest_* NOT NULL va user_id NULL; kompozit FK (guest_tenant_id, guest_link_id) → app.guest_links ON DELETE CASCADE | Server tomonidagi sessiya (arch §5.3). `mfa_verified_at` — step-up: yozish/ruxsat uchun ≤ 12 soat (hub tekshiradi). Mehmon cookie'si ham shu yerda; tenant `resolve_session` da `guest_links` qatoridan olinadi |
| `device_pairings` | id, device_code_hash, user_code_hash, expires_at (+10 daq), status (`pending`/`approved`/`consumed`/`denied`/`expired`), approved_tenant_id, approved_by, device_id, requested_ip | PK id; unikal device_code_hash; unikal user_code_hash WHERE status='pending'; kompozit FK (approved_tenant_id, device_id) → app.devices ON DELETE CASCADE | RFC 8628. Connector so'raydi (tenant hali yo'q), foydalanuvchi panelda tasdiqlaydi. Token bir marta beriladi: `approved → consumed` atomik UPDATE … RETURNING |
| `auth_events` | id (bigint identity), at, user_id (NULL bo'lishi mumkin), email_hash, ip, event (`login_ok`/`login_fail`/`magic_sent`/`logout_all`/`mfa_ok`/`mfa_fail`), method | PK id; indeks (user_id, at) | Tenant aniqlanmagan kirish urinishlari (P0-11 login/fail). Faqat `auth.log_event` orqali yoziladi (user_id NULL bo'lishi mumkin). Email ochiq emas, HMAC xeshi |
| `rate_limits` (UNLOGGED) | key, window_start, count | PK (key, window_start) | Atomik limit: `INSERT … ON CONFLICT DO UPDATE SET count = count + 1 RETURNING count` (QM-1.4, security M4 saboq). Crash'da tozalanishi qabul qilinadi |

### 2.2 `app` sxemasi — tenant jadvallari (hammasida RLS)

| Jadval | Asosiy ustunlar | Kalit va cheklovlar | Izoh |
|---|---|---|---|
| `workspaces` | id (= tenant_id), name (≤ 64), region (sukut `eu`), created_at, deleted_at, purge_after | PK id. Siyosat: `id = app.current_tenant()` | Tenantning o'zi. `region` — 1.0 data residency uchun joy |
| `memberships` | tenant_id, user_id, role (`owner`/`admin`/`viewer`), created_at | PK (tenant_id, user_id); FK tenant_id → workspaces ON DELETE CASCADE; FK user_id → auth.users ON DELETE CASCADE | Oxirgi Owner himoyasi (QM-4.2): DEFERRABLE constraint trigger (SECURITY INVOKER), avval workspace qatorini `FOR UPDATE` bilan bloklaydi, keyin alohida so'rov bilan owner sonini sanaydi — READ COMMITTED'da ikki Admin bir vaqtda pasaytirsa ham to'g'ri. Workspace qatori yo'q yoki `deleted_at` qo'yilgan bo'lsa tekshiruv o'tkazib yuboriladi (purge va US-7 bloklanmasin). Rol ro'yxati CHECK — Member keyin bitta migratsiya bilan qo'shiladi |
| `invitations` | tenant_id, id, email, role, token_hash, invited_by, expires_at (+7 kun), accepted_at, revoked_at | PK (tenant_id, id); unikal token_hash; unikal (tenant_id, lower(email)) WHERE ochiq | QM-4.1. Qabul faqat `auth.accept_invitation` orqali: bitta tranzaksiyada atomik `accepted_at` UPDATE … RETURNING, taklif emaili sessiya foydalanuvchisi emailiga teng, o'rin limiti workspace lock ostida, keyin membership INSERT. Ikki marta yoki boshqa akkaunt qabul qila olmaydi |
| `devices` (mashinalar) | tenant_id, id, name (≤ 64), os, connector_version, token_hash, scopes (`{read}` yoki `{read,write}`), write_enabled_local (bool, connector `hello` dan, faqat ma'lumot uchun), paired_by, paired_at, last_seen_at, last_ip, rotated_at, revoked_at, frozen_at | PK (tenant_id, id); unikal token_hash; CHECK scopes ⊆ {read, write} | P0-4: faqat xesh. "Yozish yoqilgan" bulutdagi sozlamadan emas, connector'dan (arch §5.3 (a)); bu ustun UI va 2FA talabini ko'rsatish uchun, ruxsat bermaydi. `frozen_at` — QM-6.4 muzlatish |
| `offices` | tenant_id, id, device_id, local_key (connector bergan shaffof id, yo'l emas), display_name (≤ 64), status, agent_count, frozen_at, updated_at | PK (tenant_id, id); FK (tenant_id, device_id) → devices ON DELETE CASCADE; unikal (tenant_id, device_id, local_key) | Routing kaliti `(tenant, device, office)` (arch §5.2). Papka yo'li saqlanmaydi |
| `agents` (xodimlar metadata) | tenant_id, office_id, agent_id (v3 shaffof id), role_key (`^[a-z0-9-]{1,40}$`), model (≤ 40), status (CHECK ro'yxati), context_pct (0–100), tokens_today (bigint ≥ 0), updated_at | PK (tenant_id, office_id, agent_id); FK (tenant_id, office_id) → offices ON DELETE CASCADE; fillfactor 70 (HOT update) | Faqat "oxirgi holat" — offline ofisni ko'rsatish uchun. Jonli oqim xotirada; DB'ga yozish throttled (o'zgarganda, ofis bo'yicha ≤ 1 marta / 30 s). Erkin matn ustuni yo'q — sxema darajasida matn oqishi imkonsiz |
| `notifications` | tenant_id, id (bigint identity), office_id, kind (CHECK ro'yxati), role_key, created_at | PK (tenant_id, id); FK (tenant_id, office_id) ON DELETE CASCADE; indeks (tenant_id, created_at DESC) | Matnsiz (G8, QM-3.4). Saqlash tarif bo'yicha (§4) |
| `guest_links` | tenant_id, id, token_hash, password_hash (argon2id, ixtiyoriy), created_by, created_at, expires_at, revoked_at, last_opened_at | PK (tenant_id, id); unikal token_hash; CHECK expires_at ≤ created_at + 30 kun | P0-7: token ≥ 128 bit, DB'da xesh. Har ochilish → audit |
| `guest_link_offices` | tenant_id, guest_link_id, office_id | PK (tenant_id, guest_link_id, office_id); ikkala FK kompozit, CASCADE | Massiv emas, jadval — FK yaxlitligi uchun |
| `subscriptions` (FK CASCADE) | tenant_id, provider, provider_customer_id, provider_subscription_id, plan (`free`/`pro`/`team`), status (`trial`/`active`/`grace`/`free`/`canceled`), trial_ends_at, grace_until, current_period_end, seats, updated_at | PK tenant_id; unikal (provider, provider_subscription_id) | Karta ma'lumoti yo'q (product §7). Webhook tenantni `auth.resolve_subscription` orqali topadi |
| `entitlements` | tenant_id, key (`max_devices`, `max_offices`, `max_guest_links`, `history_days`, `seats`, `audit_export`…), value (bigint), source (`plan`/`override`/`trial`), valid_until | PK (tenant_id, key) | Limitlar hub'da bitta qatordan o'qiladi. Webhook handler tarifdan qayta hisoblaydi. Limit tekshiruvi (QM-2.6, QM-5.5) workspace qatorini `FOR UPDATE` bilan bloklab sanaydi — poyga yo'q |
| `audit_log` | tenant_id, id (bigint identity), at, actor_type (`user`/`device`/`guest`/`system`), actor_id, action (CHECK ro'yxati), object_type, object_id, ip, meta (jsonb, ≤ 1 KB, kalitlari CHECK allowlist'i) | PK (tenant_id, id); indeks (tenant_id, at DESC) | P0-11, QM-3.6. Append-only: `co_app` da UPDATE/DELETE yo'q. Matnsiz. Tozalash faqat `app.purge_*` funksiyasi orqali |
| `usage_daily` (beta, B-7) | tenant_id, office_id, agent_id, day, tokens_in, tokens_out | PK (tenant_id, office_id, agent_id, day) | Token hisoboti uchun joy. MVP'da yaratilmaydi |

Global ma'lumotnoma (RLS'siz, `co_app` faqat SELECT, tenant ustuni yo'q): `plan_limits` (plan, key, value) — tarif → entitlement qiymatlari.

`billing` sxemasi (RLS + FORCE, `co_app` ga huquq yo'q, faqat funksiyalar orqali):
- `billing.events` (provider, event_id, type, received_at, processed_at, tenant_id, result) — PK (provider, event_id), webhook idempotentligi. Xom payload saqlanmaydi (§8 savol 4). `billing.record_event(provider, event_id, type)` yangi bo'lsa true qaytaradi.
- `billing.archive` (tenant_id FK'siz, provider id'lari, plan, davr, summa, sana) — workspace purge'dan oldin `subscriptions` dan nusxa; buxgalteriya muddati huquqshunos qarori (§8 savol 5).

ON DELETE matritsasi (workspace qatori o'chirilganda): `memberships`, `invitations`, `devices` → `offices` → `agents`/`notifications`/`guest_link_offices`, `guest_links` → `auth.sessions` (mehmon), `subscriptions`, `entitlements`, `audit_log`, `usage_daily` — hammasi CASCADE. `auth.device_pairings` — device bo'yicha CASCADE. FK'siz qoladigan yagona narsalar: `billing.events`, `billing.archive`, `auth.auth_events` (user_id ON DELETE SET NULL).

### 2.3 `auth.*` SECURITY DEFINER funksiyalari (egasi `co_auth`)

Umumiy qoidalar: `SET search_path = pg_catalog, pg_temp` (pg_temp oxirida) va barcha jadval nomlari sxema bilan to'liq yoziladi (temp jadval bilan soxtalashtirib bo'lmaydi). `REVOKE EXECUTE … FROM PUBLIC`, `GRANT EXECUTE … TO co_app`. Faqat minimal maydonlar qaytadi, muddat va `revoked_at` funksiya ichida tekshiriladi. Foydalanuvchiga bog'liq funksiyalar foydalanuvchini parametrdan emas, `app.current_user()` dan oladi (hub uni `resolve_session` natijasidan qo'yadi), tenantga bog'liqlari a'zolik va rolni funksiya ichida tekshiradi.

O'qish (tokendan tenantga):
- `resolve_session(token_hash)` → session_id, kind, user_id, tenant_id, guest_link_id, mfa_verified_at. Mehmon uchun tenant `guest_links` qatoridan olinadi; havola bekor yoki muddati o'tgan → bo'sh (QM-5.3: hub har ≤ 60 s qayta tekshiradi).
- `resolve_device(token_hash)` → tenant_id, device_id, scopes. Bekor qilingan yoki muzlatilgan → bo'sh.
- `resolve_guest_link(token_hash)` → tenant_id, link_id, password_hash mavjudligi (parol hub'da argon2id bilan tekshiriladi, keyin `create_guest_session`).
- `resolve_subscription(provider, subscription_id)` → tenant_id.
- `user_workspaces()` → joriy foydalanuvchi a'zo bo'lgan workspace'lar (id, nom, rol).

Yozish (har biri bitta tranzaksiya, atomik):
- `consume_magic_link(token_hash)` → email (UPDATE … WHERE used_at IS NULL AND expires_at > now() RETURNING).
- `upsert_user(email, email_verified, provider, subject)` → user_id; tasdiqlanmagan email bilan bog'lash yoki yaratish rad etiladi; birinchi kirishda Free workspace + Owner a'zolik (QM-1.3).
- `create_session(user_id, ip, ua)`, `create_guest_session(link_token_hash, token_hash, ip, ua)` (id emas — havola tokeni funksiya ichida qayta tekshiriladi), `touch_session(id)`, `mark_mfa(id)`, `revoke_session(id)`, `revoke_user_sessions()` (foydalanuvchi `app.current_user()` dan; QM-1.5).
- `log_event(...)` → `auth_events`; `rate_hit(key, window)` → joriy son.
- `pairing_start(device_code_hash, user_code_hash, ip)`; `pairing_approve(user_code_hash, tenant_id)` — joriy foydalanuvchi shu tenantda Owner/Admin ekanini tekshiradi, workspace'ni `FOR UPDATE` bilan bloklab `max_devices` ni sanaydi, `devices` qatorini yaratadi; `pairing_poll(device_code_hash)` — `approved → consumed` atomik, token xeshini yozadi va tokenni faqat bir marta qaytaradi.
- `accept_invitation(token_hash)` — §2.2 dagi qoida bilan.
- `billing.record_event(...)`.
Natijadan keyin hub `withTenant` ochadi; qolgan hamma ish oddiy RLS ostida.

## 3. RLS tafsiloti

- Har `app` jadvalida bitta `FOR ALL TO co_app` siyosati: `USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant())`. `workspaces` da `id = …`.
- `co_auth` siyosatlari buyruq bo'yicha va tor: `auth.*` jadvallarida SELECT/INSERT/UPDATE (DELETE yo'q); `app` da — SELECT: `devices`, `guest_links`, `invitations`, `memberships`, `workspaces`, `subscriptions`; INSERT: `devices`, `memberships`, `workspaces`, `entitlements`, `subscriptions`; UPDATE: `invitations` (accepted_at), `workspaces` (faqat `FOR UPDATE` lock uchun, ustun grant'i yo'q); `billing.*` — SELECT/INSERT/UPDATE. Ustun grant'lari bilan: masalan `devices` dan faqat tenant_id, id, token_hash, scopes, revoked_at, frozen_at. `co_auth` login qila olmaydi, unga faqat funksiyalar orqali erishiladi.
- `co_maint`: `FOR DELETE TO co_maint USING (tenant_id = app.current_tenant())` saqlash muddati tozalanadigan jadvallarda va `audit_log` da `FOR UPDATE` (faqat ip ustuni). Workspace'ni yakuniy o'chirish ham `co_maint` funksiyasi (`app.purge_workspace`), u avval `billing.archive` ga nusxa oladi.
- Mehmon: `app.guest_link_id` o'rnatilgan bo'lsa RESTRICTIVE siyosatlar ishlaydi — `offices` faqat `guest_link_offices` dagi id'lar, `agents` faqat shu ofislarniki, qolgan barcha `app` jadvallari (devices, invitations, memberships, audit_log, subscriptions, entitlements, notifications, guest_links) → hech narsa. Yozish yo'q. Mehmon ochilishi auditi `auth`-uslubidagi `app.log_guest_open()` definer funksiyasi bilan yoziladi.
- Managed Postgres'da "superuser" berilmaydi — bu bizga mos. Provayderning admin roli (masalan `rds_superuser`/`postgres`) hub'da ishlatilmaydi, faqat rollarni yaratish uchun bir marta.

## 4. PII va saqlash muddati

| Ma'lumot | Qayerda | PII | Saqlash muddati |
|---|---|---|---|
| Email, ism | users, invitations | ha | Akkaunt o'chirilguncha; o'chirilgach 30 kun ichida qator o'chiriladi (US-7) |
| GitHub subject/login | user_identities | ha | Akkaunt bilan birga |
| IP, user agent | sessions, auth_events, audit_log, devices.last_ip, magic_links | ha | Sessiya: muddati tugagach 30 kun. auth_events: 90 kun. audit_log dagi IP: 90 kundan keyin NULL qilinadi, yozuv qoladi |
| Mashina va ofis nomi | devices, offices | ehtimol (hostname odam ismi bo'lishi mumkin) | Mashina/workspace o'chirilguncha |
| Xodim holati | agents | yo'q | Oxirgi holat; ofis o'chsa CASCADE |
| Bildirishnoma tarixi | notifications | yo'q | Tarif: Free 24 soat, Pro 30 kun, Team 90 kun (`entitlements.history_days`) |
| Audit | audit_log | aktor id + IP | 365 kun barcha tariflarda (taklif, §8 savol 3) |
| Tokenlar | *_hash ustunlar | — | Faqat HMAC-SHA256 (server pepper secret manager'da) — DB yolg'iz sizsa token tiklanmaydi. Muddati o'tgan magic-link/pairing 24 soatdan keyin o'chiriladi |
| TOTP siri | users.totp_secret_enc | maxfiy | Shifrlangan, 2FA o'chirilsa NULL |
| Billing | subscriptions, billing.events, billing.archive | provayder id'lari | Obuna tugagach 7 yil (buxgalteriya talabi bo'lishi mumkin — huquqshunos, §8 savol 5); karta yo'q |
| Terminal / task / ruxsat / bildirishnoma matni | **hech qayerda** | — | Ustun yo'q (P0-5, QM-3.4) |

Tozalash: kunlik job, hub `co_app` sifatida har tenant uchun `withTenant` ichida `app.purge_*` (egasi `co_maint`) funksiyalarini chaqiradi, 5 000 qatorlik partiyalar, tungi vaqt; o'chirilgan qatorlar soni logga yoziladi. Akkaunt/workspace o'chirish: darhol `devices.revoked_at`, `guest_links.revoked_at`, mehmon sessiyalari, takliflar bekor; `workspaces.deleted_at`, `purge_after = now() + 30 kun`; 30-kuni `app.purge_workspace` billing'ni `billing.archive` ga ko'chiradi, keyin workspace qatorini o'chiradi va CASCADE audit bilan birga barcha tenant qatorlarini olib ketadi. Audit uchun 365 kun faqat tirik workspace'larga tegishli: o'chirish so'rovi (US-7) undan ustun. Yolg'iz Owner akkauntini o'chirsa — uning workspace'lari ham shu tartibda o'chiriladi. Backup'lardagi nusxa backup saqlash muddati (taklif 30 kun) o'tgach yo'qoladi — maxfiylik siyosatida "≤ 60 kun" deb yoziladi.

## 5. Migratsiya usuli

**Qaror (SA, 05.12): oddiy SQL fayllar + o'z kichik runner'imiz** (`hub/db/migrations/NNNN_nom.sql`, workspace'lar repo ildizida):
- Faqat oldinga (forward-only). Har fayl o'z tranzaksiyasida; `-- no-transaction` sarlavhali fayl (masalan `CREATE INDEX CONCURRENTLY`) tranzaksiyasiz.
- `meta.schema_migrations` (version, name, sha256, applied_at): qo'llangan fayl o'zgarsa runner to'xtaydi.
- `pg_advisory_lock` — ikki deploy bir vaqtda migratsiya qilmaydi.
- Har migratsiya boshida `lock_timeout = 5s`, `statement_timeout = 60s`: katta jadvalni uzoq bloklash o'rniga xato beradi.
- `co_migrator` bilan deploy qadamida, hub ishga tushishidan oldin. Hub `co_app` bilan ulanadi.
- Buzuvchi o'zgarishlar expand → backfill (partiyalab) → contract, ikki relizda. Backfill ta'sir qilgan qatorlar sonini kutilgan son bilan solishtiradi; contract'dan oldin eski ustunda NULL bo'lmagan, yangisida NULL qator yo'qligi tekshiriladi.
Sabab: ADR-0001 (freymvorksiz), qo'shimcha bog'liqlik yo'q (`pg` baribir kerak), ~100 qator kod, RLS/grant SQL'i to'g'ridan-to'g'ri ko'rinadi. Muqobil: `dbmate` (Go binar, oddiy SQL up/down) — yuklab olish, foydalanuvchi qarori. `node-pg-migrate` — qo'shimcha npm bog'liqlik, JS DSL kerak emas.

### 5.1 Implementatsiya farqlari (M-1b, 0001, branch m1b-db-migrations 25525be)

database-architect tomonidan ko'rib chiqildi va qabul qilindi (decisions.md, database-engineer 05.12):
- Rollar migratsiyada emas, `hub/db/bootstrap.sql` da (admin bir marta, `migrate.js --bootstrap`). `co_migrator` `co_auth`/`co_maint` ga `INHERIT FALSE, SET TRUE` bilan a'zo — definer funksiyalarni ular nomidan yaratadi; sxemadagi CREATE huquqi migratsiya oxirida qaytarib olinadi.
- `app.current_tenant/current_user/current_guest_link` — SECURITY INVOKER, `SET search_path` siz (inline bo'lib, siyosat indeks shartiga tushadi), ichidagi nomlar `pg_catalog.` bilan to'liq; katalog testi tekshiradi. Definer funksiyalarda SET majburiy qoladi.
- `co_auth` ga qo'shimcha tor huquqlar: `entitlements` SELECT (limit), `devices` UPDATE(token_hash) (`pairing_poll`), `guest_links` UPDATE(last_opened_at), `audit_log` INSERT (`log_guest_open`, `member.join`); `workspaces` da UPDATE faqat (deleted_at, purge_after) + `auth_update` siyosati (`FOR UPDATE` lock ham shu grant bilan; m1b 8597f03). Tenant cheklovi funksiya ichida (`app.current_tenant()` + Owner tekshiruvi). 0002 da `set_paused` uchun shu grant'ga status ustunlari qo'shiladi.
- `devices.name`/`os` connector `hello` sigacha NULL bo'lishi mumkin; `token_hash` `pairing_poll` gacha NULL (NULL hech bir token bilan mos kelmaydi).
- Qo'shimcha funksiyalar: `auth.create_magic_link`, `auth.purge_expired` va `app.purge_audit` (egasi `co_maint`, §4 muddatlari). `pairing_poll(device_code_hash, token_hash)` token xeshini hub beradi, funksiya status qaytaradi.
- `co_app` ga `app.workspaces` UPDATE **faqat `name`** — §9.6-1, test bilan. CHECK `purge_after >= deleted_at + 30 kun`.
- O'chirish va tiklash faqat definer funksiyalar orqali (egasi `co_auth`, EXECUTE `co_app`; security M-1b o'rta: `co_app` `deleted_at` ni o'tmishga qo'ysa, purge 30 kunsiz o'chirar edi). `app.delete_workspace()` — joriy foydalanuvchi Owner ekanini tekshiradi, `deleted_at = now()`, `purge_after = now() + 30 kun` va o'sha tranzaksiyada qurilma tokenlari, mehmon havolalari va sessiyalari, takliflarni bekor qiladi (§4). `app.restore_workspace()` — faqat Owner, faqat `now() < purge_after` bo'lsa, ikkala ustun NULL; bekor qilingan tokenlar tiklanmaydi (qayta juftlash). Har ikkisi tenant `audit_log` ga yoziladi. `suspended` holat tiklashdan keyin ham saqlanadi.
- `subscriptions` va `entitlements`: `co_app` da faqat SELECT (m1b 9031275). Yozish — webhook va trial uchun definer funksiyalar (`co_auth`), M-9 da `billing.apply_subscription(...)` kabi qo'shiladi; `co_auth` ga shu ikki jadvalda UPDATE (tor ustunlar) M-9 migratsiyasida beriladi.

Rollback: birinchi migratsiya bo'sh bazaga — qaytarish = bazani o'chirish (ma'lumot yo'q). Keyingilari — oldinga tuzatish; har relizdan oldin snapshot/PITR nuqtasi.

## 6. Ikki tenant kesishma testi (M-14, X-4)

DB darajasi (CI'da `postgres:16-alpine`, `co_app` bilan, A va B tenantlar, ikkalasida bir xil `local_key`/`agent_id`):
1. `app.tenant_id` o'rnatilmagan: har `app` jadvalidan SELECT → 0 qator, INSERT → xato.
2. A o'rnatilgan: B qatorini id bo'yicha SELECT/UPDATE/DELETE → 0 qator ta'sir.
3. A o'rnatilgan, `tenant_id = B` bilan INSERT yoki o'z qatorida `tenant_id` ni B ga UPDATE → WITH CHECK xatosi.
4. A da B'ning qurilmasiga havola qiluvchi ofis yoki B ofisiga havola qiluvchi mehmon havolasi → kompozit FK xatosi.
5. Katalog testi: `tenant_id` ustuni bor har jadvalda (`auth` va `billing` ham) `relrowsecurity` va `relforcerowsecurity` = true va ≥ 1 siyosat bor; RLS'siz jadvallar faqat ruxsat ro'yxatida (`plan_limits`); har SECURITY DEFINER funksiyada `search_path` o'rnatilgan va PUBLIC'da EXECUTE yo'q. Yangi jadval yoki funksiya qoidasiz qo'shilsa test yiqiladi.
6. Rol testi: `co_app` — rolsuper = false, rolbypassrls = false, hech bir jadval egasi emas; `co_auth` — rolcanlogin = false.
7. Pool oqishi: bitta ulanishda A tranzaksiyasi tugagach, sozlamasiz keyingi tranzaksiya → 0 qator.
8. Funksiyalar: `resolve_device(B tokeni)` faqat B'ni qaytaradi; bekor qilingan token → bo'sh; `co_app` `auth.*`/`billing.*` jadvallarini to'g'ridan-to'g'ri o'qiy olmaydi; A foydalanuvchisi `pairing_approve(…, B)` chaqirsa → rad; `user_workspaces()` faqat joriy foydalanuvchiniki.
8a. Bir martalik: magic-link, taklif va `pairing_poll` ikki parallel tranzaksiyada faqat bittasida muvaffaqiyatli; boshqa email bilan taklifni qabul qilish → rad.
8b. Mehmon (`app.guest_link_id` o'rnatilgan): havolada yo'q ofis, `devices`, `audit_log`, `invitations` → 0 qator.
8c. Oxirgi Owner: ikki parallel pasaytirish → bittasi rad; workspace purge esa trigger'da to'xtamaydi.
9. Audit append-only: `co_app` UPDATE/DELETE → permission denied.
10. Tozalash: A workspace'ini purge qilish B qatorlari sonini o'zgartirmaydi; purge'dan keyin A ning hech bir jadvalda qatori qolmaydi (`billing.archive` dan tashqari); `co_migrator` backfill'i FORCE RLS ostida haqiqatan qatorlarni yangilaydi.
11. Billing: B obunasi id'si bilan webhook A ning `entitlements` iga tegmaydi; A kontekstida `billing.events` dan hech narsa o'qilmaydi.

Hub darajasi (QA, M-14):
12. A brauzeri B ofis id'siga obuna bo'ladi → rad etiladi, ma'lumot kelmaydi.
13. Xabarda `tenant_id`/`workspaceId` maydoni yuborilsa — e'tiborsiz qoladi (sxema rad etadi).
14. A qurilma tokeni bilan B ofisi `local_key` iga snapshot yuborish → A ning o'z ofisiga yoziladi yoki rad, B o'zgarmaydi.
15. A mehmon havolasi faqat havoladagi ofislarni ko'rsatadi; bekor qilingach ≤ 60 s uziladi.
16. Bir foydalanuvchi ikki workspace'da: workspace almashtirilganda oldingi tenant ma'lumoti keyingi so'rovga o'tmaydi.

## 7. Ta'sir

- Iste'molchi faqat hub. Connector DB'ga tegmaydi; lokal UI rejimi (bugungi mahsulot, 7788) DB'siz qoladi — o'zgarish yo'q.
- Hisobot: MVP'da faqat audit va bildirishnoma ro'yxati; token hisoboti `usage_daily` bilan beta'da.
- Yuk: `agents` va `notifications` yozuvi throttled; 500 mijozgacha partitsiya kerak emas. `notifications`/`audit_log` ≥ ~10 mln qatorga yetsa — oylik range partitsiya (beta), eskisi DROP bilan.

## 8. Ochiq savollar

1. `pg` npm bog'liqligi — foydalanuvchi qarori. Migratsiya vositasi hal bo'ldi: o'z runner'imiz (SA, 05.12; dbmate yuklab olishni talab qiladi).
2. Managed Postgres provayderi va region (arch Q5) — RLS va rollar hamma yirik provayderda bor, lekin PITR va backup muddati provayderga bog'liq.
3. (BA) Audit saqlash muddati: taklif 365 kun barcha tariflarda (hajmi kichik).
4. (BA) Billing webhook xom payload'i: saqlamaslik (taklif) yoki 30 kun shifrlangan (debug uchun)?
5. (huquqshunos) Billing yozuvlari va backup muddati huquqiy talablarga (buxgalteriya, GDPR "≤ 60 kun") mosligi — huquqshunos.
6. Kirish (login) audit'i: foydalanuvchi workspace'ni ochganda tenant audit'iga `session.open` yoziladi (taklif) — QM-3.6 "har kirish" shu bilan yopiladimi?
7. Member roli (security T12) — product'da 3 rol; sxema CHECK bilan, keyin qo'shish arzon. Tasdiq kerak.
8. (BA) IP to'liq saqlanadimi yoki 90 kundan keyin NULL (taklif)?
9. ~~Operator kirishi~~ — hal (security dizayni, SA qarori 05.12, decisions.md c019962): `co_breakglass` (§1), `co_migrator` ga odam kirmaydi. M-1b birinchi migratsiyasida break-glass umuman yo'q; birinchi pullik mijozdan oldin (M-11) qo'shiladi.
10. ~~Bir foydalanuvchi bir nechta workspace'da~~ — hal (SA, 05.12): sxema qo'llaydi, MVP UI'da bitta workspace.

11. (SA/devops, Q5/Q7) Tanlangan managed provayderda rol darajasida `log_statement` (SUSET) yoki `pgaudit` bormi — break-glass jurnali shunga bog'liq.
12. (BA/huquqshunos) Operator kirishi haqida mijozni xabardor qilish: ToS va maxfiylik siyosatida qanday yoziladi, hodisadan keyin Owner'ga alohida xabar yuboriladimi.

## 9. `ops` sxemasi — operator boshqaruvi (M-16a, migratsiya 0002)

> 2026-12-05 · Asos: `operator.md` §3, §5, §8 (main bda2733), ADR-0030 qoralamasi. M-1b (0001) ni bloklamaydi, faqat §9.6 dagi 1-band 0001 ga kiradi.

### 9.1 Rollar

| Rol | Kim | Huquqlar |
|---|---|---|
| `co_ops` | ops-server jarayoni (LOGIN, NOSUPERUSER, NOBYPASSRLS) | Hech narsaning egasi emas. `ops`, `app`, `auth` jadvallarida **hech qanday** to'g'ridan-to'g'ri huquq yo'q (SELECT ham) — faqat `ops` sxemasiga USAGE va `ops.*` funksiyalariga EXECUTE. Shuning uchun UPDATE/DELETE/TRUNCATE ham yo'q |
| `co_opsdef` | hech kim login qilmaydi (NOLOGIN, NOSUPERUSER, NOBYPASSRLS) | `ops.*` SECURITY DEFINER funksiyalari egasi. `ops` jadvallarida buyruq bo'yicha tor siyosatlar (§9.4); `app` da faqat metadata ustunlariga ustun darajasidagi SELECT, `app.workspaces` holat ustunlariga UPDATE va `app.audit_log` ga INSERT (faqat `actor_type = 'operator'`). `auth` ga huquq yo'q — kerak joyda `co_auth` ning tor funksiyalarini chaqiradi (§9.3) |
| `co_migrator` | migratsiya | `ops` sxemasi va jadvallari egasi (boshqa sxemalar kabi). `co_opsdef` ga `WITH INHERIT FALSE, SET TRUE` a'zo — funksiyalarni shu rol nomidan yaratadi. ops-server bu rol bilan ishlamaydi |

Rollar `bootstrap.sql` da yaratiladi (boshqalari kabi), `co_ops` paroli secret manager'da. `co_opsdef` ga `co_ops` ham, `co_app` ham a'zo emas.

### 9.2 Jadvallar (hammasida RLS + FORCE)

| Jadval | Asosiy ustunlar | Kalit va cheklovlar | Izoh |
|---|---|---|---|
| `operators` | id, email (≤ 254), display_name (≤ 80), role (`ops-viewer`/`ops-admin`/`ops-owner`), totp_secret_enc (bytea NOT NULL), totp_last_step (bigint), failed_attempts, locked_until, created_by, created_at, disabled_at | PK id; unikal `lower(email)`; FK created_by → operators | Mijoz akkauntlaridan alohida (`auth.users` bilan bog'lanish yo'q). TOTP siri ilova darajasida AES-GCM, kalit `auth.users` kalitidan **alohida**. Kod qayta ishlatilmaydi: `UPDATE … SET totp_last_step = $step WHERE totp_last_step < $step`, va step faqat `floor(extract(epoch from now()) / 30) ± 1` oralig'ida qabul qilinadi (aks holda katta step last_step'ni kelajakka surib operatorni qulflaydi). 5 xato → 15 daq blok. Kamida 1 faol `ops-owner` (funksiya lock ostida tekshiradi) |
| `operator_recovery_codes` | operator_id, code_hash, used_at | PK (operator_id, code_hash) | Faqat xesh, kodlar oflayn saqlanadi |
| `login_codes` | id, device_code_hash, user_code_hash, status (`pending`/`approved`/`consumed`/`denied`/`expired`), requested_ip, requested_device (≤ 80), created_at, expires_at, approved_by, approved_ip | PK id; unikal device_code_hash; unikal user_code_hash WHERE pending; CHECK expires_at ≤ created_at + 5 daq | Device-code login (§5.2). Tasdiq ekrani requested_ip/requested_device ni ko'rsatadi; tailnet tekshiruvi ops-server'da. `approved → consumed` atomik, token bir marta |
| `sessions` | id, operator_id, token_hash, created_at, expires_at, last_seen_at, stepup_at, ip, user_agent (≤ 200), revoked_at | PK id; unikal token_hash; FK operator_id; CHECK expires_at ≤ created_at + 8 soat | Yozuvchi amal: `stepup_at ≥ now() − 15 daq` funksiya ichida tekshiriladi |
| `agent_tokens` | id, agent_key (`^[a-z0-9-]{1,40}$`), token_hash, scopes (text[]), node_identity (≤ 128, NOT NULL), issued_by, created_at, expires_at, last_used_at, rotated_from, revoked_at, revoked_by | PK id; unikal token_hash; CHECK scopes ⊆ {`ops:read`, `ops:propose`} va bo'sh emas; CHECK expires_at ≤ created_at + 24 soat; indeks (agent_key) WHERE revoked_at IS NULL | Har agentga alohida. Bekor qilish ro'yxati = `revoked_at`. Rotatsiya: yangi qator + eskisi 10 daqiqadan keyin bekor (bir agent_key'da ≤ 2 faol, funksiya tekshiradi). Node identity'ni ops-server peer'dan oladi, funksiya solishtiradi. Scope CHECK'i tufayli agentga kill-switch/operator/email huquqini berib bo'lmaydi |
| `pending_actions` | id, created_at, expires_at, proposed_by_token, proposed_by_operator, action, target_tenant_id, payload (jsonb ≤ 2 KB), payload_hash (bytea), reason_untrusted (≤ 500), ticket (≤ 64), status (`pending`/`executed`/`rejected`/`expired`), decided_by, decided_at, decided_session, self_approved (bool, approve paytida `decided_by = proposed_by_operator` dan hisoblanadi) | PK id; CHECK aynan bittasi: proposed_by_token yoki proposed_by_operator; CHECK action ∈ ro'yxat (`workspace.set_status`, `tenant.revoke_tokens`, `connector.min_version`, `banner.set`) — kill-switch va operator boshqaruvi yo'q; CHECK expires_at ≤ created_at + 24 soat; FK target_tenant_id → app.workspaces ON DELETE CASCADE; indeks (status, created_at) WHERE pending | P0-c: `payload_hash = sha256(action ‖ target ‖ payload)` klient emas, insert funksiyasi hisoblaydi; payload/hash/target ustunlariga UPDATE grant yo'q. Tasdiq va bajarish **bitta tranzaksiyada** (`approved` oraliq holati yo'q). `reason_untrusted` — nomi bilan ishonchsiz, UI/CLI uni escape qilib, alohida ko'rsatadi |
| `audit` | id (bigint identity), at, actor_kind (`operator`/`agent`/`db`/`system`), actor_id, session_id, action (CHECK ro'yxati), target_tenant_id, target_ref (≤ 64), reason_code, ticket (≤ 64), result (`ok`/`denied`/`error`), ip, meta (jsonb ≤ 1 KB, kalitlar allowlist), prev_hash, row_hash | PK id; indekslar (at), (target_tenant_id, at), (actor_id, at). target_tenant_id'da FK **yo'q** (audit tenantdan uzoq yashaydi) | Append-only: faqat `ops.audit_append` (§9.3). Hash-zanjir: funksiya `pg_advisory_xact_lock` oladi, oxirgi `row_hash` ni o'qiydi, `row_hash = sha256(prev_hash ‖ kanonik qator)`. Lock commit'gacha turadi, shuning uchun id tartibi = zanjir tartibi. Birinchi qator prev_hash = 32 nol bayt |
| `audit_checkpoints` | id, upto_id, head_hash, created_at, exported_at | PK id | Kunlik bosh xesh off-box nusxaga eksport qilinadi (joyi devops, Q7). Kelajakdagi tozalash shu nuqtadan boshlanadi (§9.5) |
| `settings` (bitta qator) | id (bool PK, CHECK id), remote_write_off, remote_write_reason (≤ 200), signup_off, version (bigint), updated_at, updated_by | PK id | O-4 (a), (b). Har o'zgarishda version +1 va `pg_notify('ops_settings', version)` |
| `connector_policy` | channel (`stable`/`beta`), min_version, warn_below (`^\d+\.\d+\.\d+$`), enforce_at, security_urgent (bool), updated_at, updated_by | PK channel; CHECK security_urgent OR enforce_at ≥ updated_at + 14 kun | O-2. Muddat o'tgach connector faqat ko'rish rejimida; security_urgent'da darhol faqat yozish bloklanadi (hub qiladi) |
| `banners` | id, level (`info`/`warn`/`critical`), message (≤ 280), starts_at, ends_at, created_by, created_at, cleared_at | PK id; indeks (starts_at) WHERE cleared_at IS NULL | O-11. Operator yozgan matn; tenant matni emas |
| `rate_limits` (UNLOGGED) | key, window_start, count | PK (key, window_start) | Agent: o'qish N/daq, taklif ≤ 10/soat; TOTP urinishlari. `auth.rate_limits` bilan bir xil atomik usul |

`app.workspaces` ga qo'shiladi: `status` (`active`/`paused`/`suspended`, NOT NULL DEFAULT `active`), `status_reason` (`abuse`/`security`/`legal`/`customer_request`), `status_changed_at`, `status_changed_by_kind` (`operator`/`owner`), `status_changed_by`. CHECK: `active` ↔ sabab NULL; `paused` ↔ `customer_request`; `suspended` ↔ `abuse`/`security`/`legal`. **`billing` sababi yo'q** — to'lov o'tmasa M-9 grace → Free va `devices.frozen_at` (QM-6.3/6.4), holat o'zgarmaydi. Qisman indeks (status) WHERE status <> 'active'.
`app.audit_log.actor_type` ga `operator` qo'shiladi (actor_id = operator id, Owner'ga "Claude Office support" deb ko'rsatiladi).

### 9.3 Funksiyalar (egasi `co_opsdef`, EXECUTE faqat `co_ops`)

Umumiy (P0-a): `SECURITY DEFINER`, `SET search_path = pg_catalog, ops, pg_temp` — **pg_temp oxirida aniq yoziladi** (yozilmasa Postgres uni birinchi qidiradi va temp jadval bilan soxtalashtirish mumkin), jadvallar sxema bilan to'liq yoziladi. Har funksiyada `REVOKE EXECUTE … FROM PUBLIC` va `GRANT EXECUTE … TO co_ops`. Migratsiya oxirida `ALTER DEFAULT PRIVILEGES FOR ROLE co_opsdef REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC`.
Aktor: har funksiyaning birinchi parametri — operator sessiyasi yoki agent tokenining **xom qiymati** (+ agent uchun peer node_identity). Xesh funksiya ichida `sha256()` bilan hisoblanadi: DB backup'idan sizgan xesh bilan funksiyani chaqirib bo'lmaydi (pass-the-hash yo'q). Token ≥ 256 bit tasodifiy, shuning uchun pepper'siz sha256 yetarli (`auth` dagi HMAC pepper DB'ga olib kirilmaydi). Xom token log'ga tushmasligi uchun `bootstrap.sql` da `ALTER ROLE co_ops SET …` (SUSET — admin qo'yadi, `co_ops` o'zi o'zgartira olmaydi): `log_parameter_max_length = 0`, `log_parameter_max_length_on_error = 0`, `log_min_duration_statement = -1`, `auto_explain.log_parameter_max_length = 0` (auto_explain yoqilgan bo'lsa); `log_statement` hech qachon `'all'` emas. ops funksiyalari xom tokenni RAISE/xato matniga qo'shmaydi. ops-server va runbook CLI faqat parametrli so'rov ishlatadi — tokenni SQL matniga qo'shish taqiq (`log_min_error_statement` xatoli so'rov matnini yozib qo'yadi). Katalog testi `pg_db_role_setting` da shu qiymatlarni tekshiradi. Funksiya o'zi tekshiradi: muddat, bekor qilish, rol/scope, yozuvchi amal uchun step-up. ops-server'ga "kim chaqirdi" ishonib berilmaydi. Ruxsat rad etilsa funksiya RAISE qilmaydi — audit yozib, `denied` qaytaradi (aks holda rollback audit qatorini ham o'chiradi). Amalning o'zi ichki `BEGIN … EXCEPTION` blokida (savepoint) bajariladi: xatoda amal va status o'zgarishi qaytadi, audit qatori `error` natija bilan qoladi.
Ishonch chegarasi: TOTP kodini ops-server tekshiradi (kalit unda), DB faqat step'ni iste'mol qiladi. Demak `co_ops` kreditiga ega har kim TOTP'ni chetlab o'tib istalgan operator sessiyasini ola oladi — choralar §9.7a-1 (mijoz sertifikati + pg_hba + alert).

- Kirish: `login_start`, `login_approve` (email + TOTP, tailnet ichidan), `login_poll` (sessiya tokeni bir marta), `totp_material(session)` (faqat shifrlangan sir — kalit ops-server'da), `totp_consume(session, step)` (qayta ishlatish taqiqi + step-up), `totp_fail`, `logout`.
- O'qish (har chaqiruv audit'ga): `tenant_list(filtr, limit, cursor)`, `tenant_get(id)` → id, nom, tarif va obuna holati, holat+sabab, a'zolar/mashinalar/ofislar soni, connector versiyalari, last_seen, vaqtlar. Ofis/agent nomlari, email, IP qaytmaydi. `version_distribution()`, `audit_query(...)`, `pending_list()`.
- `tenant_find_by_email(session, email)` — faqat `ops-admin`/`ops-owner`, natija = workspace id'lar. Ichida `auth.ops_workspaces_by_email(email)` (egasi `co_auth`, EXECUTE faqat `co_opsdef`) chaqiriladi.
- Taklif: `propose_action(token, action, target, payload, reason, ticket)` — agent (`ops:propose`) yoki operator.
- Tasdiq: `approve_action(session, id, shown_hash, totp_step)` — **har tasdiq yangi TOTP kodi bilan**; bitta tranzaksiyada: step iste'mol qilinadi, `shown_hash = payload_hash`, `status = 'pending'` va muddati o'tmagan (`UPDATE … WHERE status = 'pending' RETURNING`), keyin amal bajariladi. `reject_action(session, id)`.
- Amallar (ops-admin + step-up; to'g'ridan-to'g'ri yoki approve ichida): `set_workspace_status(…, status, reason_code, ticket)` — `app.workspaces` UPDATE, tenant `app.audit_log` INSERT, `suspended` da `auth.revoke_tenant_tokens(tenant)` (egasi `co_auth`, EXECUTE faqat `co_opsdef`: qurilma va sessiya tokenlari) va `pg_notify('ops_tenant_status', tenant_id)` — hub ochiq WS'larni darhol uzadi (P0-b). `set_connector_policy`, `set_banner`/`clear_banner`.
- Faqat `ops-owner` + step-up: `set_kill_switch`, operatorlarni qo'shish/rol/o'chirish, `agent_token_issue`/`agent_token_revoke`. Agent o'zi: `agent_token_rotate`.
- Runbook: `emergency_kill_switch(reason)` — sessiyasiz, `co_ops` bilan psql'dan; **faqat yoqadi**, o'chirmaydi (eng yomon holat — DoS, ma'lumot sizmaydi). Audit'ga actor_kind `db`, `session_user` va `inet_client_addr()`.
- Hub uchun yagona istisno: `ops.hub_settings()` — EXECUTE faqat `co_app`; settings + connector_policy + faol bannerlarni qaytaradi. Hub `LISTEN ops_settings` / `ops_tenant_status`, 30 s polling zaxira. `co_app` ning `ops` jadvallariga huquqi yo'q.
- `auth.resolve_session`/`resolve_device`/`resolve_guest_link` workspace holatini ham qaytaradi: `suspended` → qurilma va mehmon bo'sh, foydalanuvchi faqat holat sahifasini ko'radi; `paused` → hammasi faqat o'qish.
- `app.set_paused(bool)` (egasi `co_auth`, EXECUTE `co_app`): Owner o'zi pauza qiladi/ochadi; joriy holat `suspended` bo'lsa rad.

### 9.4 Siyosatlar va grant'lar

- `ops` jadvallari: `co_opsdef` uchun buyruq bo'yicha siyosatlar. `audit` va `audit_checkpoints` — faqat SELECT/INSERT (UPDATE/DELETE siyosati va grant'i yo'q); `pending_actions` UPDATE faqat status/decided_* ustunlariga; `sessions`, `agent_tokens` UPDATE faqat last_seen/last_used/stepup/revoked_* ga. TRUNCATE hech kimga (egadan boshqa) berilmaydi.
- `app`: `FOR SELECT TO co_opsdef USING (true)` + ustun grant'lari: `workspaces` (id, name, status*, created_at, deleted_at), `subscriptions` (tenant_id, plan, status, trial_ends_at, grace_until, current_period_end, seats), `devices` (tenant_id, os, connector_version, last_seen_at, revoked_at, frozen_at — name va last_ip **yo'q**), `memberships` (tenant_id, role), `offices`/`agents` (tenant_id, status — faqat sanash). `workspaces` da `FOR UPDATE TO co_opsdef` + faqat status ustunlariga UPDATE. `audit_log`: `FOR INSERT TO co_opsdef WITH CHECK (actor_type = 'operator')`, SELECT yo'q.
- Ruxsat ro'yxati (rol, jadval, ustun) testda qat'iy: yangi ustun grant'siz qoladi.

### 9.5 Saqlash muddati

`ops.audit` — 2 yil (taklif, BA/huquqshunos). Tozalash M-16a da yaratilmaydi; kerak bo'lganda alohida NOLOGIN `co_opsmaint` funksiyasi faqat boshidan, `at < now() − 2 yil` qatorlarni o'chiradi va oldin checkpoint yozadi (zanjir shu nuqtadan tekshiriladi). Sessiyalar va login_codes — muddati o'tgach 30 kun / 24 soat; pending_actions — qaror yoki muddatdan 90 kun keyin (yozuv audit'da qoladi); agent_tokens — muddatdan 90 kun keyin.

### 9.6 Migratsiya va rollback

1. **0001 ga (M-1b, hozir arzon):** `co_app` ga `app.workspaces` da UPDATE faqat ustun darajasida (faqat `name`; o'chirish/tiklash — §5.1 dagi definer funksiyalar). Jadval darajasidagi UPDATE keyin qo'shiladigan `status` ustunlarini ham qamrab oladi — mijoz o'zini `suspended` dan chiqara oladi.
2. `bootstrap.sql`: `co_ops`, `co_opsdef` rollari, `GRANT co_opsdef TO co_migrator WITH INHERIT FALSE, SET TRUE`.
3. 0002: `ops` sxemasi, jadvallar, siyosatlar, funksiyalar; `app.workspaces` ga ustunlar (`ADD COLUMN … DEFAULT 'active' NOT NULL` — PG16'da qayta yozishsiz), CHECK'lar `NOT VALID` + `VALIDATE` (uzoq lock yo'q); `audit_log.actor_type` CHECK'ini shu usulda almashtirish; `auth.resolve_*` yangi versiyalari; `settings` va ikki kanal uchun boshlang'ich qatorlar. Backfill kerak emas (hamma `active`).
4. Rollback: ops-server'ni o'chirish mijozlarga ta'sir qilmaydi (hub sozlamalarni DB'dan o'qiydi). Prod ma'lumotdan oldin — oldinga tuzatish yoki `DROP SCHEMA ops`; prod'dan keyin `ops.audit` hech qachon o'chirilmaydi, faqat oldinga tuzatish. `workspaces.status` ustunlari zararsiz qoladi.

### 9.7 Testlar (§6 ga qo'shimcha)

17. Katalog: `ops` dagi har funksiya SECURITY DEFINER, egasi `co_opsdef`, `search_path` aynan `pg_catalog, ops, pg_temp`, PUBLIC va `co_app` da EXECUTE yo'q (`hub_settings` dan tashqari); `co_opsdef` — rolsuper/rolbypassrls/rolcanlogin = false, hech bir jadval egasi emas.
18. Funksiyaga token xeshini berish → `denied` (faqat xom token ishlaydi). `co_ops`: `has_table_privilege` har `ops`/`app`/`auth` jadvalida barcha buyruqlar uchun false; `auth.*` funksiyalarida EXECUTE yo'q.
19. Audit: `co_opsdef` nomidan UPDATE/DELETE/TRUNCATE → rad; 2 parallel sessiyada 100 ta append → `audit_verify` butun; bitta qatorni egasi o'zgartirsa verify aynan shu id'ni ko'rsatadi; rad etilgan chaqiruv ham audit'da qoladi.
20. Pending: noto'g'ri shown_hash, qayta ishlatilgan TOTP step, oynadan tashqari step (now ± 2 va undan uzoq) → rad va last_step o'zgarmaydi, muddati o'tgan, ikki parallel approve → bittasi; agent tokeni bilan `set_workspace_status`/`set_kill_switch` → `denied`.
21. Agent tokeni: muddati o'tgan, bekor qilingan, boshqa node_identity → rad; `ops:read` bilan propose → rad.
22. Holat: `co_app` `workspaces.status` ni UPDATE qila olmaydi; Owner `set_paused(false)` `suspended` da rad; `suspended` → `resolve_device` va `resolve_guest_link` bo'sh, tenant `audit_log` da `operator` yozuvi; `co_opsdef` `audit_log` ga `actor_type = 'user'` yoza olmaydi.
23. `emergency_kill_switch` faqat yoqadi; `ops-viewer` `tenant_find_by_email` → rad; oxirgi `ops-owner` ni o'chirish/pasaytirish → rad.

### 9.7a Implementatsiya farqlari va ko'rik (M-16a, 0002, branch m16a-db-ops 9c77f5e)

Qabul qilingan farqlar (decisions.md, database-engineer 05.12):
- Login: `login_totp_material(user_code, email)` (shifrlangan sir faqat ochiq login kodi bilan) va `login_fail(user_code, email)` (5 xato → 15 daq blok).
- `approve_action`: taklif lock ostida, avval xesh tekshiriladi, keyin step iste'mol qilinadi — rad etilgan tasdiq step'ni sarflamaydi.
- Agent rotatsiyasi: eski tokenning `revoked_at` i `now() + 10 daq` (UPDATE faqat revoked_* da). Barcha tekshiruvlar `revoked_at IS NULL OR revoked_at > now()`; `agent_token_revoke` shu agent_key'ning hamma faol tokenini `now()` bilan bekor qiladi.
- `auth.revoke_tenant_tokens`: qurilma tokenlari va mehmon sessiyalari; foydalanuvchi sessiyalari tenantga bog'liq emas, qoladi (holatni `user_workspaces().status` beradi).
- `ops.audit_append` va `_*` yordamchilari `co_ops` ga ochiq emas; `audit_verify`/`audit_checkpoint` sessiya bilan.
- `co_auth` ning workspaces siyosati: `status <> 'suspended' OR status_changed_by_kind = 'operator'` (Owner suspended workspace'ni o'chira oladi; purge esa legal hold bilan ushlab turiladi — SA qarori 05.12).

Ko'rik tuzatishlari (database-architect, 05.12; 0002 merge'dan oldin):
1. **`co_ops` krediti = `ops-owner` imkoniyati.** DB TOTP kodini emas, faqat step'ni ko'radi; demak `co_ops` paroli bilan `login_start → login_approve → login_poll` orqali istalgan operator sessiyasi olinadi (§9.3 ishonch chegarasi aniqlashtirildi: "buzilgan ops-server" emas, "`co_ops` krediti" yetarli). Choralar (SA qarori, decisions.md 1b3ca3c): pg_hba'da `co_ops` faqat `hostssl … clientcert=verify-full` va faqat ops-server xostidan (hub infratuzilmasi); operator VM'i DB'ga umuman ulanmaydi, faqat ops-server API orqali (operator.md §6). Parol + sertifikat ikkalasi kerak, ikkalasi secret manager'da, rotatsiya bilan; har `login.approve` va `approve_action` bo'yicha barcha operatorlarga darhol alert (monitoring, M-16d). `login_totp_material` email bo'yicha mavjudlikni oshkor qilmasin: noma'lum email uchun ham bir xil shakl (soxta ciphertext) qaytadi. DB'da TOTP tekshirish (kalitni DB'ga olib kirish) rad etildi — DB backup'i sirni ochib beradi.
2. **`suspended` yangi kirish yaratishni ham bloklaydi.** `auth.pairing_approve`, `auth.accept_invitation` (va 0002'dan keyingi har yangi kirish funksiyasi) workspace'ni `FOR UPDATE` bilan olayotganda `status = 'active'` talab qiladi (`paused` da ham rad — faqat o'qish). `co_app` ning `guest_links`, `guest_link_offices` va `invitations` INSERT'iga RESTRICTIVE siyosat: workspace `status = 'active'`. Qolgan tenant jadvallarida `co_app` uchun RESTRICTIVE INSERT/UPDATE/DELETE faqat `app.tenant_not_suspended()` (`status <> 'suspended'`, topilmasa false) — paused'da connector telemetriyasi (agents, offices, notifications, devices.last_seen_at/connector_version) yozilaveradi, faqat o'qish qoidasi hub'da. `audit_log` bu siyosatlardan chiqarilgan — audit hech qachon bloklanmaydi (SA qarori, decisions.md 627aabf). `revoke_tenant_tokens` ochiq `device_pairings` va `invitations` ni ham bekor qiladi.
3. **Agent tokeni zanjirining umri cheklanadi.** Har tokenda `root_issued_at` (birinchi `agent_token_issue` vaqti, rotatsiyada ko'chadi); `agent_token_rotate` `root_issued_at + 7 kun` dan keyin rad etadi — o'g'irlangan token o'zini cheksiz uzaytira olmaydi, haftada bir operator qayta beradi.
4. **Birinchi `ops-owner`:** qo'lda INSERT o'rniga `ops.bootstrap_owner(email, display_name, totp_secret_enc)` — EXECUTE faqat `co_migrator`, birorta operator bo'lsa rad, `ops.audit` ga `operator.add` (actor_kind `db`) yozadi.
5. Testlar: 1-band — pg_hba testi deploy tekshiruvida (devops); 2-band — suspended/paused'da pairing_approve, accept_invitation, guest link INSERT rad; 3-band — 7 kundan keyin rotate rad; 4-band — ikkinchi bootstrap rad va audit qatori bor.

### 9.8 Ochiq savollar

1. ~~`search_path` da `pg_temp`~~ — security tasdiqladi (05.12).
2. ~~O'z taklifini o'zi tasdiqlash~~ — hal (SA, 05.12, decisions.md): MVP'da mumkin, shart: `ops-admin`+ rol, step-up va `pending_actions.self_approved` + audit meta'da `self_approved` belgisi. Beta'da `suspended` va break-glass uchun ikkinchi operator talabi ko'rib chiqiladi.
3. (devops, Q7) Audit checkpoint off-box joyi (object-lock bucket yoki alohida VM).
4. (BA) `ops.audit` saqlash muddati (taklif 2 yil) — `operator.md` §10.3 bilan bir savol.

## 10. Billing kengaytmasi — ko'p provayder (M-9d, migratsiya 0003)

> 2026-12-05 · Asos: roadmap v1.4 M-9a–d (Q6: Paddle, Payme, Click — abstraksiya bilan; Lemon Squeezy chiqarildi, decisions.md 024c419), §2.2 billing, §5.1 oxirgi bandi. Iste'molchi: M-9a (yadro), M-9b (MoR adapterlari), M-9c (Payme/Click).

### 10.1 Tamoyillar

- **Bitta yozuvchi:** `app.subscriptions` va `app.entitlements` ga faqat `billing.apply_subscription` yozadi (webhook ham, Payme/Click to'lovi ham, yangilash ham shu orqali). Trial — mavjud `upsert_user` (Free).
- **Provayder ikki turda:** MoR (`paddle`) — davr va yangilashni provayder boshqaradi, biz webhook'ni qo'llaymiz; to'g'ridan-to'g'ri (`payme`, `click`) — tranzaksiya, saqlangan karta tokeni va yangilash navbati bizda. Turi provayder nomidan kelib chiqadi (ustun emas). Yangi provayder = CHECK'larni almashtiruvchi migratsiya.
- **Tenant webhook'dan emas, bizning yozuvdan:** birinchi bog'lanish faqat hub yaratgan `billing.invoices` id'si (checkout `custom_data`/`account` ga qo'yiladi, 122 bit tasodifiy) orqali; keyingi hodisalar `(provider, provider_subscription_id)` bo'yicha. Payload'dagi `tenant_id` ga ishonilmaydi.
- **Karta ma'lumoti yo'q:** faqat provayder tokeni, hub shifrlagan (AES-256-GCM, kalit secret manager'da, `key_id` bilan rotatsiya). DB'da kalit yo'q — dump yoki backup tokenni ochmaydi. Ko'rsatish uchun faqat oxirgi 4 raqam va brend.
- Moliyaviy yozuvlar (`invoices`, `transactions`) FK'siz `tenant_id` bilan — workspace purge'dan keyin ham buxgalteriya muddati (§8-5) saqlanadi; token (`payment_methods`) esa workspace bilan CASCADE o'chadi.

### 10.2 Jadval o'zgarishlari

`app.subscriptions` (mavjud ustunlar qoladi):
- `provider` CHECK → `IN ('paddle', 'payme', 'click')` (NOT VALID + VALIDATE). `billing.events.provider` ham shunday.
- Yangi: `provider_updated_at` (oxirgi qo'llangan hodisa vaqti — tartibsiz kelgan eski webhook e'tiborsiz), `cancel_at_period_end` (bool, sukut false), `payment_method_id` (Payme/Click; FK (tenant_id, payment_method_id) → `billing.payment_methods` ON DELETE SET NULL (payment_method_id)), `period` (`month`/`year`, NULL = free).
- CHECK: `status IN ('active','grace') → provider IS NOT NULL`; `status = 'grace' → grace_until IS NOT NULL`; `status = 'trial' → trial_ends_at IS NOT NULL`.

`billing.invoices` — buyurtma (checkout) va yangilash navbati bitta jadvalda:
| Ustun | Izoh |
|---|---|
| id uuid PK, tenant_id (FK'siz) | id — Payme `account.invoice_id`, Click `merchant_trans_id`, MoR `custom_data` |
| kind `checkout`/`renewal`, provider, plan (`pro`/`team`), seats, period, amount_minor (> 0), currency (`^[A-Z]{3}$`) | narx hub beradi (M-9a narx konfiguratsiyasi); renewal oldingi invoice narxini ko'chiradi (narx qulfi) |
| status `open` → `paid` / `void`; `scheduled` → `processing` → `paid` / `scheduled` / `failed` / `void`; `paid` → `refunded` | `open` — checkout, `scheduled/processing` — faqat renewal; o'tishlar trigger bilan |
| provider_subscription_id | MoR: birinchi bog'lanishda yoziladi, unikal — bitta invoice bitta obunani ochadi |
| due_at, attempts (≤ 10), locked_until, last_error (kod, matn emas), created_at, paid_at | navbat: `due_at <= now()` va lease (`locked_until`) tugagan |

Indekslar: navbat — qisman `(due_at) WHERE status IN ('scheduled','processing')` (lease'i tugagan processing ham); tenant tarixi `(tenant_id, created_at DESC)`; tenant'da bitta ochiq renewal — qisman unikal `(tenant_id) WHERE kind = 'renewal' AND status IN ('scheduled','processing')`.

`billing.transactions` — Payme/Click tranzaksiyalari (holat mashinasi):
| Ustun | Izoh |
|---|---|
| id uuid PK, tenant_id (FK'siz), invoice_id → invoices | |
| provider `payme`/`click`, ext_id (`^[A-Za-z0-9_.:-]{1,100}$`) | **unikal (provider, ext_id)** — idempotentlik |
| state `created` / `performed` / `canceled` / `canceled_after_perform` | Payme 1/2/-1/-2; Click prepare/complete/xato |
| amount_minor, currency, provider_time, created_at, performed_at, canceled_at, cancel_reason (int) | CHECK: holat ↔ vaqtlar mosligi (masalan `canceled` → canceled_at va reason NOT NULL, performed_at NULL) |

O'tishlar trigger bilan: `created → performed | canceled`, `performed → canceled_after_perform`; boshqa har o'tish va id/provider/ext_id/invoice_id/amount o'zgarishi → xato. Bitta invoice'da bir vaqtda bitta tirik tranzaksiya: qisman unikal `(invoice_id) WHERE state IN ('created','performed')`.

`billing.payment_methods` — saqlangan to'lov usuli:
| Ustun | Izoh |
|---|---|
| tenant_id FK → workspaces ON DELETE CASCADE, id; PK (tenant_id, id) | |
| provider `payme`/`click`, token_enc bytea (29–2048 bayt), key_id (`^[a-z0-9-]{1,32}$`) | xom token yoki PAN yo'q |
| last4 (`^[0-9]{4}$`), brand (`uzcard`/`humo`/`visa`/`mastercard`/`other`), expires_on (date) | ixtiyoriy, faqat ko'rsatish |
| created_at, created_by, revoked_at | tenant'da bitta faol usul: qisman unikal `(tenant_id) WHERE revoked_at IS NULL` |

### 10.3 Funksiyalar (SECURITY DEFINER, egasi `co_auth`, `search_path = pg_catalog, pg_temp`)

EXECUTE ikki rolga bo'lingan (SA, 05.12): **tenant kontekstli** (withTenant + Owner/Admin) → `co_app`; **tenantsiz** (webhook, Payme/Click callback, yangilash worker'i) → faqat yangi login roli `co_billing` (`bootstrap.sql`, paroli secret manager'da). Sabab: `claim_renewals` barcha tenantlarning `token_enc` ini qaytaradi — hub so'rov yo'lidagi bitta xato/SQL-inj unga yetmasin. 0001 dagi `billing.record_event` ham `co_app` dan olinib `co_billing` ga berildi. `_` bilan boshlanadigan ichki funksiyalar hech kimga ochiq emas.

Yagona yozuvchi `billing._apply(tenant, …)`: subscriptions qatorini `FOR UPDATE` bilan oladi, keyin stale tekshiruvi (webhook ⇄ txn_perform poygasi); boshqa tirik obuna (active/grace yoki provayderli trial) bo'lsa → `rejected`; entitlements qayta hisob (`override` tegilmaydi, Team seats = max(tarif, obuna)); obuna active/grace emas, `cancel_at_period_end` yoki MoR bo'lsa — `scheduled` renewal `void`; plan/holat o'zgarsa `audit_log` `billing.plan` (actor `system`).

`co_app` (tenant kontekstli):
- `create_invoice(provider, plan, seats, period, currency)` → id. Summa = faol narx × seats (`billing.prices`, so'rovdan emas — SA 38a914c); seats narx qatoridagi min_seats..max_seats (Pro 1..1, Team 3..500); narx yo'q → xato `no_price`. Workspace `active`; tirik obuna bo'lsa rad (`subscription_conflict`), istisno — o'sha Payme/Click obunasini qo'lda uzaytirish (kartasiz mijoz).
- `list_prices()` → faol narxlar (plan, period, currency, unit_amount_minor); tenant/foydalanuvchi shart emas (tarif sahifasi).
- `save_payment_method(provider, token_enc, key_id, last4, brand, expires_on)` — eski faol usul bekor, obunaga bog'lanadi, kerak bo'lsa yangilash rejalashtiriladi. `revoke_payment_method(id)` — ochiq renewal `void`.
- `cancel_subscription(bool)` — Payme/Click davr oxirida to'xtatish/qaytarish (MoR'da → `provider_managed`, bekor qilish provayder API + webhook orqali).
- `app.delete_workspace()` endi kartalarni bekor qiladi, kutilayotgan renewal'lar (scheduled va tirik tranzaksiyasiz processing) va ochiq checkout'larni `void` qiladi (MoR obunasini provayderda bekor qilish — hub, M-9a).

O'chirilgan yoki suspended workspace (SA fbd91e7, DB-arch H3): `txn_check`/`txn_create`/`txn_perform` → `invoice_closed` (perform qilinmaydi, `created` qoladi — hub/provayder bekor qiladi); `renewal_begin` va `claim_renewals` → `void`. MoR `apply_subscription` o'chirilgan tenant uchun → event yoziladi, `rejected`, `pg_notify('ops_alert')` (suspended'da obuna qayd etiladi). Suspended'dagi ochiq checkout void qilinmaydi (0002 ga tegilmaydi), lekin to'lanmaydi.

Narx katalogi `billing.prices` (plan, period, currency, unit_amount_minor, min_seats, max_seats, active); o'rin entitlement'i sotib olingan `subscriptions.seats` dan (free/trial'da `plan_limits`): global, RLS'siz (`plan_limits` kabi), yozish faqat `co_migrator`, `co_auth` SELECT, `co_app` faqat `list_prices()` orqali. Eski narx o'chirilmaydi — `active = false`; faol narxga qisman unikal (plan, period, currency). 0003 seed'i: Pro $12, Team $20·o'rin, oylik USD. UZS va yillik narxlar — hal bo'lgach alohida migratsiya. Renewal narxni oldingi to'langan invoice'dan oladi (narx qulfi).

`co_billing` (tenantsiz):
- `apply_subscription(provider, event_id, event_type, event_at, invoice_id, customer_id, subscription_id, plan, status, seats, period, current_period_end, trial_ends_at, grace_until, cancel_at_period_end)` → `applied`/`duplicate`/`stale`/`rejected`. Faqat MoR. Idempotent (`billing.events`); `event_at > now() + 5 daq` → xato. Tenant: avval `(provider, subscription_id)`; topilmasa faqat **ochiq** checkout invoice — birinchi bog'lanishda (faqat status active/trial bo'lsa) invoice `paid` va `provider_subscription_id` yoziladi; to'langan invoice boshqa subscription_id bilan, boshqa tenant/provayder invoice'i → `rejected` (hub alert + refund). `events.result`: ok / ignored (stale) / error (rejected).
- `txn_check(provider, invoice_id, amount)` — faqat `open` checkout (processing renewal'ni Merchant API orqali to'lab bo'lmaydi). `txn_create(provider, ext_id, invoice_id, amount, provider_time)` → created / exists / mismatch / busy / invoice_closed / amount_mismatch / invoice_not_found. `txn_perform(provider, ext_id)` → performed / already / canceled / not_found / performed_unapplied (pul olindi, obunaga qo'llanmadi — alert + refund); invoice `paid`, davr `greatest(current_period_end, now()) + period`, keyingi renewal (oxirgi to'langan invoice narxi bilan). `txn_cancel(provider, ext_id, reason)` — `created` → `canceled` (invoice ochiq qoladi); `performed` → `canceled_after_perform` (refund): invoice `refunded`, davr `current_period_end − period`, `cancel_at_period_end = true` va kutilayotgan renewal `void` — refund'dan keyin avtomatik yechish yo'q (SA fbd91e7); yangi oxir o'tgan bo'lsa obuna `canceled` (Free limitlari). `txn_get`, `txn_statement(provider, from, to ≤ 31 kun)` (Payme CheckTransaction/GetStatement). Natija shakli: `o_result` + tranzaksiya maydonlari. Lock tartibi: invoice → transaction → subscription.
- Yangilash: `claim_renewals(limit ≤ 100, lease 1–30 daq)` — muddati kelgan `scheduled` va lease'i tugagan `processing`, `FOR UPDATE SKIP LOCKED`. Yaroqsiz (faol karta yo'q, workspace o'chirilgan/suspended, obuna active/grace emas yoki `cancel_at_period_end`) → `void`; xuddi shu shart `renewal_begin` da invoice lock ostida qayta tekshiriladi (lease ichida o'zgargan bo'lsa yechilmaydi, DB-arch H2); `attempts ≥ 10` → `failed` (oshirilmaydi — zaharli qator partiyani to'xtatmaydi). `renewal_begin(invoice_id, ext_id)` — **kartadan yechishdan OLDIN** `created` tranzaksiya (ext_id = Payme receipt id / Click merchant_trans_id, chaqiruvdan oldin ma'lum). Worker yiqilsa keyingi claim `o_pending_ext_id` ni qaytaradi (karta qaytmaydi, urinish sanalmaydi): hub yangi to'lov qilmaydi, provayderdan holatni tekshirib (Payme `receipts.check`) `txn_perform` yoki `txn_cancel` chaqiradi. Muvaffaqiyat — `txn_perform`; xato — `txn_cancel` + `renewal_failed(invoice_id, error_code, retry_at)` → retry / failed / pending (tirik tranzaksiya bor) ; birinchi xatoda obuna `grace` (`grace_until = current_period_end + 7 kun`). Grace tugagach Free va muzlatish — M-9a (`billing.expire_due`).

Hub (M-9a/b/c) uchun majburiy talablar (security M-9d ko'rigi, 05.12 — DB ularni tekshira olmaydi):
- Summa DB'da hisoblanadi (`billing.prices` × seats); hub faqat plan/seats/period/currency beradi.
- Paddle: plan/seats webhook'dagi `price_id` dan aniqlanadi (custom_data'dan emas); `invoice_id` custom_data'ga server tomonida (Paddle API'da transaction yaratib) qo'yiladi — Paddle.js'da mijoz uni o'zgartira oladi.
- Worker kartadan faqat `renewal_begin` = `created` (yoki o'z ext_id'si bilan `exists`) bo'lganda yechadi; `busy`/`invoice_closed` → yechmaydi.
- `ops_alert` (`pg_notify`) hodisalarini hub tinglaydi: `billing.charged_closed` (renewal'da pul yechilgan, lekin workspace o'chirilgan/suspended — `txn_perform` = `invoice_closed`) → refund (Payme `receipts.cancel`) yoki qo'lda ko'rish navbati; `billing.performed_unapplied` va `billing.rejected` → alert + refund/ko'rish (DB-arch I1).
- Paddle webhook'da `quantity` (seats) yuborilsin; kelmasa DB tarif qiymatini oladi (Team 3).
- Billing funksiyalarida `40P01` (deadlock) va `40001` bo'lsa hub tranzaksiyani qayta urinadi (2–3 marta, kichik jitter): bir tenantga Payme perform va webhook/cancel parallel kelganda lock tartibi (invoice ↔ subscription) to'qnashishi mumkin; PG bittasini bekor qiladi, ma'lumot buzilmaydi (DB-arch, 05.12).
- `co_app`/`co_billing` uchun `log_parameter_max_length*` = 0 (bootstrap.sql) — xato loglarida shifrlangan token chiqmaydi.

### 10.4 Siyosatlar va grant'lar

- `co_app`, `co_billing`: yangi jadvallarga huquq yo'q, faqat §10.3 bo'yicha EXECUTE.
- `co_auth` (§5.1 oxirgi bandi): `subscriptions` — SELECT barcha ustunlar, UPDATE (provider, provider_customer_id, provider_subscription_id, plan, status, trial_ends_at, grace_until, current_period_end, seats, period, cancel_at_period_end, payment_method_id, provider_updated_at, updated_at); `entitlements` — UPDATE (value, source, valid_until); ikkalasida `auth_update FOR UPDATE TO co_auth`. Tenant_id UPDATE yo'q. Yangi billing jadvallarida SELECT/INSERT/UPDATE (DELETE yo'q). DELETE hech kimda yo'q (payment_methods faqat workspace CASCADE bilan).
- `co_maint`: `invoices`/`transactions` ga huquq yo'q (purge ularga tegmaydi). `purge_workspace` → `payment_methods` CASCADE.
- RLS + FORCE hamma yangi jadvalda, `migrator_all`, `co_auth` buyruq bo'yicha. Katalog testi (§6-5) avtomatik qamraydi.

### 10.5 Migratsiya va rollback

0003 bitta tranzaksiyada: CHECK'lar `NOT VALID` + `VALIDATE`, yangi ustunlar NULL yoki doimiy DEFAULT (PG16 qayta yozishsiz), backfill yo'q (prod'da ma'lumot yo'q; mavjud qatorlar `free`). Rollback: prod ma'lumotidan oldin — oldinga tuzatish yoki yangi jadvallarni DROP; keyin faqat oldinga tuzatish, `invoices`/`transactions` o'chirilmaydi.

### 10.6 Testlar (§6 ga qo'shimcha)

24. Kesishma (§6-11): B obuna id'si bilan `apply_subscription` A ning `subscriptions`/`entitlements` iga tegmaydi; A invoice id'si + B subscription id'si → `rejected`; boshqa provayderdagi invoice → `rejected`.
25. Idempotentlik: bir event ikki marta → `duplicate`, bitta audit qatori; eski `event_at` → `stale`; `txn_create`/`txn_perform`/`txn_cancel` takrori bir xil natija; ikki parallel `txn_perform` → bitta davr uzayishi; refund davrni qaytaradi.
26. Holat mashinasi: `canceled → performed`, `created → canceled_after_perform`, ext_id/amount UPDATE → xato; bitta invoice'da ikkinchi tirik tranzaksiya → rad.
27. Navbat: ikki parallel `claim_renewals` bir invoice'ni olmaydi; `renewal_begin` dan keyin worker yiqilsa qayta claim `o_pending_ext_id` qaytaradi, karta va yangi urinish yo'q; `attempts = 10` → `failed`, partiya to'xtamaydi; suspended / o'chirilgan / `cancel_at_period_end` → `void`.
28. Huquq: `co_app`/`co_billing` `billing.*` jadvallarini o'qiy olmaydi; tenantsiz funksiyalar faqat `co_billing`, tenant kontekstlilari faqat `co_app`; `co_auth` `subscriptions.tenant_id` ni UPDATE qila olmaydi; `payment_methods` da DELETE hech kimda yo'q; A kontekstida `save_payment_method` faqat A ga yozadi, Member → rad.

### 10.7 Ochiq savollar

1. ~~Narx katalogi~~ — hal (SA, decisions.md 38a914c): DB'da `billing.prices`, summa `create_invoice` ichida hisoblanadi; Paddle price_id — hub konfiguratsiyasida. Ochiq: UZS va yillik narx qiymatlari (BA/foydalanuvchi).
6. (mahsulot) `paused` workspace'da yangilash davom etadi (hozirgi xatti-harakat) yoki to'xtaydimi?
2. (BA, Q11) Payme/Click fiskal chek (OFD) id'si — `transactions` ga ustun M-9c da qo'shiladi.
3. ~~Bir tenant'da MoR va Payme bir vaqtda~~ — hal (SA, 05.12): rad; almashtirish eski obuna active/grace'dan chiqqach.
4. (M-9c) Payme Subscribe API (`receipts.pay`) Merchant API callback'larini ham chaqiradimi? Chaqirsa, `txn_check`/`txn_create` processing renewal'ni rad etadi — M-9c'da aniqlanib, kerak bo'lsa 0004 bilan moslanadi.
5. 0003 merge'dan oldin security-engineer ko'rigi (billing token va to'lov yuzasi, SA talabi).

## 11. Juftlash tasdiq oynasi maydonlari (M-3, keyingi bo'sh migratsiya)

> 2026-12-05 · database-architect, backend-developer so'rovi bilan. Asos: decisions.md (SA, 05.12, juftlash), product QM-2.9, roadmap M-3/M-17 qabul mezoni (1)–(3). §10 (M-9d, 0003) bilan bog'liq emas; raqam ketma-ketligi uchun §11.

- `auth.device_pairings` ga ikkita ustun: `requested_device_name` text NULL (1–64 belgi, `[[:cntrl:]]` yo'q va bidi/ko'rinmas belgilar U+200B–U+200F, U+202A–U+202E, U+2066–U+2069 yo'q — `‮` bilan nomni teskari ko'rsatib adashtirishga qarshi) va `requested_os` text NULL (`devices.os` bilan bir xil CHECK: `^[A-Za-z0-9._ -]{1,32}$`). Ikkalasi ham NULL bo'lishi mumkin (eski connector yoki yubormagan holat — UI "noma'lum" deydi). Hub 64 belgigacha qisqartiradi va noto'g'ri belgini olib tashlaydi, DB CHECK — oxirgi to'siq. Qiymatlar connector bildirgani, ishonchli emas (QM-2.9: UI'da "qurilma bildirgan").
- `auth.pairing_start(device_code_hash, user_code_hash, ip, device_name, os)` — imzo o'zgaradi: migratsiyada eski 3 parametrli funksiya DROP qilinadi, yangisi yaratiladi, `REVOKE … FROM PUBLIC` va `GRANT EXECUTE … TO co_app` qayta yoziladi (overload qoldirilmaydi).
- Yangi `auth.pairing_preview(user_code_hash, tenant_id)` → requested_device_name, requested_os, requested_ip, created_at, expires_at. Hozir tasdiq oynasi ma'lumotni o'qiydigan yo'l yo'q (`pairing_approve` darhol tasdiqlaydi). Shartlar `pairing_approve` bilan bir xil: joriy foydalanuvchi shu `tenant_id` da Owner/Admin, workspace `active` (§9.7a-2), status `pending`, `expires_at > now()`; aks holda bo'sh (sabab ochilmaydi). "Biror tenantda Owner/Admin" sharti himoya bermaydi — `upsert_user` har yangi foydalanuvchiga Free workspace va Owner rolini beradi; asosiy himoya — rate limit. Tenant, IP joylashuvi va workspace nomini hub o'zi qo'shadi. Kodni sanab chiqishga qarshi hub `pairing_preview` dan oldin approve bilan bir xil `auth.rate_hit` kalitini (foydalanuvchi + IP) chaqiradi (M-17 (2)).
- `pairing_approve` yaratilgan `devices` qatoriga `name`/`os` ni shu ustunlardan boshlang'ich qiymat sifatida ko'chiradi; connector `hello` keyin yangilaydi.
- Migratsiya: ikkita NULL ustun (PG16 qayta yozishsiz, jadval kichik), backfill yo'q. Rollback: oldinga tuzatish; ustunlar ma'lumot yo'qotmasdan qoldirilishi mumkin.
- PII (§4): hostname — "Mashina va ofis nomi" qatori; pairing qatori muddati tugagach 24 soatda `auth.purge_expired` bilan o'chadi, qo'shimcha muddat kerak emas.
- Testlar: CHECK (65 belgi, boshqaruv belgisi, U+202E, `os` da `;` → xato); preview — boshqa holat/muddati o'tgan/login'siz → bo'sh; eski 3 parametrli `pairing_start` mavjud emas (katalog testi); approve'dan keyin `devices.name/os` to'ldirilgan.
