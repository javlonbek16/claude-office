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
- `upsert_user(email, identity)` → user_id; birinchi kirishda Free workspace + Owner a'zolik (QM-1.3).
- `create_session(user_id, ip, ua)`, `create_guest_session(link_id, ip, ua)`, `touch_session(id)`, `mark_mfa(id)`, `revoke_session(id)`, `revoke_user_sessions(user_id)` (QM-1.5).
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
- `schema_migrations` (version, name, sha256, applied_at): qo'llangan fayl o'zgarsa runner to'xtaydi.
- `pg_advisory_lock` — ikki deploy bir vaqtda migratsiya qilmaydi.
- Har migratsiya boshida `lock_timeout = 5s`, `statement_timeout = 60s`: katta jadvalni uzoq bloklash o'rniga xato beradi.
- `co_migrator` bilan deploy qadamida, hub ishga tushishidan oldin. Hub `co_app` bilan ulanadi.
- Buzuvchi o'zgarishlar expand → backfill (partiyalab) → contract, ikki relizda. Backfill ta'sir qilgan qatorlar sonini kutilgan son bilan solishtiradi; contract'dan oldin eski ustunda NULL bo'lmagan, yangisida NULL qator yo'qligi tekshiriladi.
Sabab: ADR-0001 (freymvorksiz), qo'shimcha bog'liqlik yo'q (`pg` baribir kerak), ~100 qator kod, RLS/grant SQL'i to'g'ridan-to'g'ri ko'rinadi. Muqobil: `dbmate` (Go binar, oddiy SQL up/down) — yuklab olish, foydalanuvchi qarori. `node-pg-migrate` — qo'shimcha npm bog'liqlik, JS DSL kerak emas.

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
