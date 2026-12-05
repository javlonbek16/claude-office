# Claude Office SaaS — arxitektura

> Muallif: system-architect · 2026-12-05 · Asos: `main` c6d4fc4 · Holat: **taklif** — foydalanuvchi tasdiqlagach `docs/adr.md` ga ADR-0028 bo'lib yoziladi.
> Bog'liq hujjatlar: `docs/saas/product.md` (BA), `docs/saas/security.md` (security), `docs/saas/roadmap.md` (PM), `docs/adr.md` ADR-0026/0027, `docs/architecture-review.md` §7.
> Narx va hosting raqamlari taxminiy, sotuvchilarning sahifalarida 2026-12 holatiga qayta tekshirilmagan.

## 0. Qisqacha

- **Tavsiya — (a) variant:** mijoz mashinasida **connector** (bugungi `server/` ning runtime qismi + cpanel), bulutda **hub** (akkaunt, tenant, WS relay, billing, hosted 3D UI). Claude Code sessiyalari, kod va Anthropic hisobi mijozda qoladi. Bu ADR-0027 da 03.12 da tanlangan yo'nalishning davomi, yangi burilish emas.
- BA (`product.md` §0) va security (`security.md` §0) farazlari bu arxitekturaga **mos**. Ziddiyat yo'q, faqat 2FA bosqichi kelishildi (§5.3).
- MVP: 1 region, 1 hub jarayoni, Postgres. Redis va gorizontal masshtab — beta'da, kerak bo'lganda.
- MVP'dan oldin kodda **Faza 0** shart: `AgentRuntime` porti (R0–R2), panel CLI'ni repo'ga olib kirish, protokolga `agentId`. Bularsiz connector'ni toza mashinaga o'rnatib bo'lmaydi.
- Taxminiy hajm: Faza 0 ≈ 21.5 kishi-kun, MVP ≈ 73 kishi-kun (QA va security bilan). Hozirgi jamoa bilan (5–6 dasturchi, devops yollansa) Faza 0 + MVP **≈ 7–9 hafta**.

## 1. Hozirgi holat va SaaS'gacha bo'shliqlar

Bugun: bitta foydalanuvchi, bitta mashina. `server/` tmux va `cpanel-*` skriptlarini to'g'ridan-to'g'ri chaqiradi. Holat bitta jarayon xotirasida. Egasi = localhost + token fayli. Mehmon = alohida jarayon + parol + Tailscale Funnel.

| # | Bo'shliq | Bugun qayerda | SaaS'da nima kerak | Bosqich |
|---|---|---|---|---|
| G1 | Runtime server ichiga sochilgan | `exec.js`, `pane-mirror.js`, `state-source.js`, `actions.js`, `office-close.js`, `permission-wire.js` | `AgentRuntime` porti (R2), xabar shaklida (`{id, op, args}`) | Faza 0 |
| G2 | Panel CLI repo'dan tashqarida | `~/.local/bin/cpanel-*` (bash + python) | Connector paketi ichida, versiyalangan, o'rnatuvchi bilan | Faza 0 |
| G3 | Global nomlar: `cp-*` sessiya, `%N` pane | protokol v2, server, klient | Shaffof `agentId`, routing kaliti `(tenant, device, office, agent)` | Faza 0 → MVP |
| G4 | Auth = localhost + bitta token | `security.js`, `owner.js`, `auth.js` | Akkaunt, sessiya, rollar. `AccessPolicy` porti, hub'da implementatsiya | MVP |
| G5 | Tenant tushunchasi yo'q | — | workspace → mashina → ofis. Postgres + RLS | MVP |
| G6 | Mehmon = alohida jarayon + Funnel + parol | `auth.js`, `guest-share.js`, deploy | Hub'dagi muddatli havola, `guestView` allowlist qayta ishlatiladi | MVP |
| G7 | Holat va bildirishnomalar xotirada | `state-poller.js`, `notifs.js` | Hub: oxirgi snapshot (xotira + Postgres, throttle). Ko'p instansiyada Redis | MVP / beta |
| G8 | Bildirishnomalar barcha maydonni o'tkazadi | `notifs.js normalize` (`...x`) | Connector'da maydonlar allowlist'i (matn bulutga chiqmaydi) | MVP |
| G9 | Billing va litsenziya yo'q | — | MoR webhook → entitlements, limitlar hub'da qo'llanadi | MVP |
| G10 | Deploy = bitta mashinaga `deploy.sh` | `tools/deploy.sh` | Hub uchun CI/CD, imzolangan connector relizlari, auto-update | MVP |
| G11 | Kuzatuv faqat `/health` + lokal log | `health.js`, `log.js` | Metrikalar, markaziy log (redaction bilan), alert, status sahifa | MVP |
| G12 | Tijoriy bo'lmagan asset'lar | `public/models/ow/` (RPM asosi), Fab qurilmalari | Almashtiriladigan personaj paketi, tijoriy build'da sukut Quaternius (CC0) | MVP |
| G13 | Faqat Linux + tmux | runtime | macOS (tmux) — beta. Windows (PTY yoki SDK) — 1.0 | beta / 1.0 |

## 2. Variantlar va qaror

**Kontekst.** Mahsulot sotiladi. Mijozning Claude Code sessiyalari uning mashinasida ishlaydi (ADR-0027). Talablar: terminal matni bulutda saqlanmaydi, bulut buzilsa ham mijozlarda shell olinmaydi (security T1).

| Variant | Plyus | Minus |
|---|---|---|
| **(a) Connector (mijozda) + bulut hub** | Kod, kalit va Claude obunasi mijozda: maxfiylik, Anthropic shartlari va xarajat bo'yicha xavf eng kam. Bizning xarajatimiz faqat metadata relay'i (arzon). Bugungi koddan to'g'ridan-to'g'ri o'sadi (runner = bugungi server). Lokal bepul versiya bilan bir xil kod | Mijoz connector o'rnatadi (onboarding qadami). Mashina uxlasa ofis offline. Windows/macOS uchun alohida ish. Masofadan yozish — xavfsizlik dizayni kerak (§5.4) |
| (b) To'liq bulut: Claude Code bizning konteynerlarimizda | O'rnatish yo'q, har doim online, istalgan OS | Mijoz kodi va Anthropic kalitlari bizda: eng og'ir maxfiylik va huquqiy xavf (Anthropic shartlari, obuna mijozniki). Hisoblash xarajati 10–100 barobar (har agentga CPU/RAM, disk). Mijozning lokal vositalari, DB va servislariga kirish yo'q. Izolyatsiya (sandbox, egress) — alohida katta loyiha |
| (c) Faqat lokal + pullik litsenziya (bulutsiz) | Eng oddiy, infratuzilma yo'q | Asosiy qiymat — masofadan kirish, jamoa, ulashish — yo'qoladi. Agent View va ochiq kodli panellar bilan farq qolmaydi |

**Qaror (taklif): (a).** Sabablar: ADR-0027 bilan bir xil yo'nalish. Bugungi kod (runtime porti → runner) qayta ishlatiladi. Maxfiylik va huquqiy xavf eng kam. Infratuzilma arzon. (b) kelajakda "bulut runner" sifatida qo'shilishi mumkin: `AgentRuntime` porti buni ko'taradi, lekin bu 1.0 dan keyin va alohida qaror bilan.

## 3. Komponentlar

```
 brauzer (hosted web, 3D ofis) ──WSS/HTTPS──►  HUB (bulut)  ◄──WSS (faqat chiquvchi)── CONNECTOR (mijoz mashinasi)
                                               ├ auth, sessiya, AccessPolicy               ├ AgentRuntime: tmux + cpanel
                                               ├ tenant / workspace / a'zolar              ├ holat manbai, permission aniqlash
                                               ├ WS gateway: brauzer + connector           ├ ruxsat stale-guard (2-qatlam)
                                               ├ fan-out, oxirgi snapshot                  ├ maydonlar allowlist'i (redaction)
                                               ├ mehmon havolalari (guestView)             ├ yozish: sukut o'chiq, lokal flag
                                               ├ billing webhook → entitlements            ├ lokal audit
                                               └ audit                                     └ lokal UI rejimi (bugungi mahsulot)
                                               Postgres (RLS) · keyin Redis
```

| Komponent | Vazifasi | Texnologiya (taklif) | Bugungi koddan |
|---|---|---|---|
| **Connector** | Mashinadagi ofislarni hub'ga ulaydi. Bugungi lokal mahsulot ham shu (lokal UI rejimi) | Node 22, npm paketi + `systemd --user` xizmati. Ichida cpanel skriptlari | `server/` ning runtime qismi (§7.6 jadvali), `permission.js`, `ws-validate.js`, `notifs.js` |
| **Hub** | Akkaunt, tenant, WS relay, mehmon, billing, audit | Node 22 + `ws`. Bitta jarayon (HTTP API + WS). Freymvorksiz (ADR-0001) | `ws.js` router, `ws-validate.js`, `auth.js guestView`, `log.js` (redaction), `health.js` |
| **Web** | Hosted 3D ofis + akkaunt sahifalari | Bugungi `public/` (native ESM, bundler yo'q — ADR-0002), yangi sahifalar: login, workspace, mashinalar, juftlash, tarif | Butun UI va sahna. Protokol adapteri v2/v3 |
| **DB** | Akkaunt, tenant, mashina, ofis metadata, mehmon, audit, entitlements | Managed Postgres, RLS. Sxemani database-architect loyihalaydi | — |
| **Redis** (beta) | Ko'p instansiyali hub: pub/sub, presence, rate-limit | Managed Redis | — |
| **Email** | Magic-link, taklif, billing xatlari | Tranzaksion email provayderi | — |
| **Billing** | Checkout, obuna, soliq | Provayder abstraksiyasi (Q6, 05.12): Paddle (MoR, xalqaro) + Payme va Click (UZ, Q11 yuridik shaxsga bog'liq). Lemon Squeezy chiqarildi — 16.11.2026 dan yangi do'kon ochilmaydi, 31.03.2027 da yopiladi (product.md §11). Entitlements provayderdan mustaqil, webhook'lar idempotent | — |

**Repo tuzilmasi.** Hub — ikkinchi iste'molchi. Bu architecture-review §7.2 dagi A → B o'tish sharti bajarilganini bildiradi. Shuning uchun npm workspaces: `packages/domain`, `packages/protocol` (sxema va validatsiya), `packages/connector`, `packages/hub`, `packages/web`, `catalog/`. Kod qayta yozilmaydi, ko'chiriladi (ADR-0025). Litsenziya — open-core (Q2, foydalanuvchi 05.12): connector va lokal versiya ochiq, hub/billing/ops yopiq. Repo bo'linishi (ochiq/yopiq qism) — alohida karta, chegarasi workspace'lar bo'yicha.

## 4. Ma'lumot oqimi va maxfiylik

**Qoida: connector'dan faqat allowlist'dagi maydonlar chiqadi** (bugungi `guestView` yondashuvi, lekin hub'ga ketadigan oqim uchun). Yangi maydon allowlist'ga aniq yozilmaguncha bulutga bormaydi.

| Ma'lumot | Bulutga boradimi | Saqlanadimi | Izoh |
|---|---|---|---|
| Ofis: ko'rinadigan nom, holat, xodimlar soni | Ha | Ha (oxirgi snapshot, throttle 30 s + uzilishda) | Papka yo'li o'rniga foydalanuvchi bergan nom yoki yo'l xeshi |
| Xodim: rol, status, model, kontekst %, bugungi tokenlar | Ha | Oxirgi snapshot. Tarix — tarif bo'yicha (24 soat / 30 / 90 kun) | Matnsiz |
| Branch nomi, servislar holati | Ha (sozlamada o'chirsa bo'ladi) | Oxirgi snapshot | Metadata, lekin sezgir bo'lishi mumkin |
| Bildirishnoma | Faqat `kind`, `role`, vaqt, ofis id | Ha (tarix) | Matn connector'da qoladi (G8) |
| Ruxsat so'rovi | Tur, vosita nomi, `id` — har doim. **Buyruq matni** — faqat masofadan yozish yoqilgan bo'lsa, tranzitda | Matn saqlanmaydi va log/APM/crash dump'ga yozilmaydi | Ko'rmasdan ruxsat berish xavfli, shuning uchun matn kerak. Faqat Owner/Admin'ga ko'rsatiladi, Viewer va mehmonga yuborilmaydi. Beta'da E2E bilan yopiladi |
| Task matni (brauzer → connector) | Tranzitda | Yo'q | Faqat yozish yoqilgan bo'lsa |
| Terminal ko'zgusi | MVP'da yo'q | — | Beta: E2E (brauzer ↔ connector kaliti, hub faqat shifrlangan baytni ko'radi) |
| Claude/Anthropic kaliti, obuna | Hech qachon | — | Mijoz mashinasida |

Log, APM va crash dump'larda WS payload'i yozilmaydi. Hub logger'i bugungi `log.js redact` dan foydalanadi. Sentry'da `beforeSend` payload'ni olib tashlaydi.

## 5. Multi-tenant, auth va masofadan yozish

### 5.1 Model
workspace (tenant) → a'zolar (Owner / Admin / Viewer) → mashinalar (connector, qurilma tokeni) → ofislar → xodimlar. MVP'da bitta mashina = bitta workspace (BA §6). `tenant_id` faqat server tomonida: sessiyadan yoki qurilma tokenidan olinadi, klientdan hech qachon olinmaydi. Postgres RLS ikkinchi qatlam. CI'da ikki tenant kesishma testi (security P0-2).

### 5.2 Routing
Brauzer `office` ga obuna bo'ladi → hub `(tenant, device, office)` bo'yicha connector'ni topadi → connector o'zining lokal `cp-*`/`%N` nomlariga tarjima qiladi. Protokolda pane id o'rniga shaffof `agentId` (v3). Hub v3 bilan, lokal UI rejimi v2 bilan ishlaydi, klient ikkalasini ko'taradi (ADR-0006). Connector qayta tekshiradi: pane shu ofisniki (`isOfficePane`), ruxsat `id` si joriy (stale-guard) — hub buzilsa ham boshqa pane'ga yozilmaydi.

### 5.3 Auth
- MVP: email magic-link + GitHub OAuth. O'z parollarimiz yo'q (argon2 kerak emas). Sessiya — server tomonida (Postgres), cookie `Secure; HttpOnly; SameSite=Lax`, CSRF token, atomik rate-limit.
- **2FA (BA ↔ security ziddiyati, qaror):** MVP'da TOTP faqat **masofadan yozishni yoqqan workspace'larda Owner/Admin uchun majburiy**. Faqat ko'radiganlar uchun 2FA ixtiyoriy, hammaga taklif qilish beta'da. Shunda xavfli yo'l (yozish) MVP'dayoq himoyalanadi (security P0-3), lekin Free'dagi kuzatuvchi foydalanuvchiga onboarding og'irlashmaydi (BA). Baho: +1.5 kun. Security shartlari (05.12): (a) "yozish yoqilgan" holati connector'ning lokal flag'idan olinadi (connector `hello` da xabar beradi), bulutdagi sozlamadan emas — akkauntni egallagan odam yozishni bulutdan yoqa olmaydi; (b) hub har yozish/ruxsat xabarini o'tkazishdan oldin sessiya 2FA'dan ≤ 12 soat oldin o'tganini server tomonida tekshiradi (step-up). UI'dagi tekshiruv yetarli emas.
- SSO (Google Workspace / SAML) — 1.0. O'z auth'imiz yoki tayyor provayder: MVP'da o'zimiz (2 usul, Postgres sessiya, RLS bilan bitta joyda). Tayyor provayder SSO paytida qayta ko'rib chiqiladi.
- Connector: device-code oqimi (RFC 8628) — kodni connector chiqaradi, Owner/Admin panelda kiritib tasdiqlaydi (limit shu paytda tekshiriladi), bir martalik, DB'da faqat xesh, scope (read / write), bekor qilish, rotatsiya.

### 5.4 Masofadan yozish (ruxsat javobi, task)
Uch qatlam: (1) connector'da sukut bo'yicha o'chiq, faqat mashinaning o'zida lokal buyruq bilan yoqiladi; (2) buyruqlar qat'iy allowlist (`answer_permission`, `task`; `exec` yo'q), `ws-validate` sxemasi bilan; (3) Owner/Admin + 2FA step-up, hub server tomonida tekshiradi (§5.3). Beta'da (4) brauzerdagi qurilma kaliti (WebCrypto) bilan imzo — bulut o'zi buyruq yasay olmaydi (security T1 ning to'liq yechimi). Har buyruq `id` + `seq` bilan, connector takrorni rad etadi (idempotentlik). Javob timeout'i 10 s, natija brauzerga qaytadi.

## 6. WS masshtabi, hosting, narx

**Yuk taxmini.** Faol ofis ≈ 1 holat xabari/s (bugungi poller faqat o'zgarganda yuboradi, 1–3 KB). 1 000 ta online connector × 2 ofis ≈ 2 000 xabar/s ≈ 4–6 MB/s kiruvchi trafik. Bitta Node `ws` jarayoni 10k+ ulanishni va shu oqimni ko'taradi, lekin bu yuk testi bilan tasdiqlanadi (MVP qabul mezoni: 1 000 soxta connector, holat p95 ≤ 3 s — QM-3.1).

**Bosqichlar.**
- MVP: 1 hub jarayoni (2 vCPU / 4 GB), managed Postgres, CDN ortida statik web. Bitta nuqtada ishdan chiqish (SPOF) qabul qilinadi: connector va brauzer backoff + jitter bilan qayta ulanadi, status sahifa bor. Hub restart'i = qisqa uzilish, ma'lumot yo'qolmaydi (snapshot connector'dan qayta keladi).
- Beta: 2+ hub instansiyasi. Load balancer device bo'yicha sticky, Redis pub/sub orqali brauzer ↔ connector instansiyalarini bog'laydi.
- 1.0: region qo'shish (data residency), Postgres replika.

**Narx (oyiga, taxmin, tekshirilmagan):**

| Bosqich | Tarkibi | Taxmin |
|---|---|---|
| MVP (≤ 500 mijoz) | VM 2 vCPU/4 GB ×1–2, managed Postgres (kichik), email, CDN (bepul tarif), Sentry/Grafana (bepul tarif), domen | $40–100 |
| Beta (≤ 5 000) | Hub ×2–3, Postgres o'rta + backup, Redis, monitoring pullik tarif | $200–500 |
| 1.0 | + ikkinchi region, replika, pentest/SOC 2 (alohida byudjet) | $800+ |

Provayder va region — foydalanuvchi qarori (§9, Q5). Taklif: EU region, oddiy PaaS yoki VM + managed Postgres.

## 7. Monitoring

- Metrikalar: online connector'lar, brauzer ulanishlari, WS xabar/s, holatning connector → brauzer yetib kelish kechikishi (p50/p95), buyruq natijalari (ok/err/timeout), auth xatolari, webhook xatolari.
- Alert: holat p95 > 3 s, hub restart, connector uzilishlari to'satdan ko'payishi, 5xx > 1%, DB ulanishlari, billing webhook xatolari.
- Log: JSON, `log.js` redaction, payload yo'q. Audit (security P0-11) — alohida jadval, log emas.
- Connector: lokal log va `/health` ekvivalenti (port ochmasdan, CLI orqali: `connector status`). Versiyasi hub'da ko'rinadi, eski versiyaga "yangilang" chiqadi.
- Status sahifa va uptime tekshiruvi (tashqi).

## 8. MVP chegarasi va yo'l xaritasi

**Birinchi pullik versiya uchun minimal (MVP):** ro'yxatdan o'tish, workspace, connector + juftlash (Linux), jonli 3D ofis (faqat holat), bildirishnomalar (panelda), masofadan ruxsat javobi/task (sukut o'chiq, 2FA bilan), a'zolar va 3 rol, mehmon havolasi, to'lov va limitlar, minimal audit, akkauntni o'chirish, tijoriy asset'lar (UBC sukut). MVP'da yo'q: terminal ko'zgusi, push, macOS, SSO, Redis.

**Bosqichlar:**
1. **Faza 0 — tayyorgarlik (≈ 2 hafta):** R0–R2 (chegara testi, domain urug'i, `AgentRuntime` porti), npm workspaces, panel CLI repo'ga (E1), protokolga `agentId`/capabilities, almashtiriladigan personaj paketi. Bugungi lokal mahsulot ishlashda davom etadi.
2. **MVP (≈ 5–7 hafta):** hub, auth, tenant + RLS, connector + juftlash, hosted web, mehmon, billing, audit, CI/CD + imzolangan relizlar, monitoring, yuk testi, security ko'rigi.
3. **Beta (≈ 6 hafta):** E2E terminal ko'zgusi, imzolangan buyruqlar, push/PWA/Telegram, 2FA hammaga, kvotalar, sir pattern'larini yashirish, macOS connector, Redis + 2 instansiya, tashqi pentest.
4. **1.0:** SSO/SAML, audit eksport, Windows (PTY yoki Claude Code SDK), data residency, SOC 2 tayyorgarligi.

**Ta'sir va rollout.** Bugungi lokal mahsulot va jonli ofis (7788) o'zgarmaydi: Faza 0 refactor xatti-harakatni saqlaydi (ADR-0025), testlar himoyasida. Hub alohida xizmat, alohida domen. Rollback: hub'ni o'chirish lokal ishlashga ta'sir qilmaydi, connector lokal UI rejimida ishlayveradi. Protokol v3 — v2 bilan parallel.

### 8.1 PM uchun jadval

Baho kishi-kunda, ko'rib chiqish va testni o'z ichiga oladi, ±40%.

| Bosqich | Vazifa | Egasi | Baho | Bog'liqlik | Xavf |
|---|---|---|---|---|---|
| Faza 0 | R0 chegara testi + R1 domain urug'i | backend | 2 | — | past |
| Faza 0 | R2 `AgentRuntime` porti (ko'chirish, kontrakt testi) | backend | 5 | R0 | o'rta: jonli ofisda regress — testlar bilan |
| Faza 0 | npm workspaces (packages/*), build/deploy moslash | backend-2 | 3 | R2 | o'rta: `build.sh`, `deploy.sh`, importmap |
| Faza 0 | Panel CLI (cpanel) repo'ga, connector ichiga | backend-2 | 5 | — | yuqori: bash/python skriptlar, testsiz |
| Faza 0 | Protokol: `agentId`, capabilities (v3, v2 bilan parallel) | backend + frontend | 4 | R2 | o'rta: buzadigan o'zgarish |
| Faza 0 / MVP | Almashtiriladigan personaj paketi, UBC sukut, Fab → Kenney, credits, THIRD_PARTY_NOTICES | technical-artist + frontend | 2.5 | — | past |
| MVP | DB sxemasi (tenant, RLS, migratsiyalar) | database-architect → database-engineer | 5 | — | o'rta: RLS xatosi = tenant oqishi |
| MVP | Hub: WS gateway, routing, fan-out, oxirgi snapshot, limitlar | backend | 6 | protokol v3, DB | o'rta |
| MVP | Connector: chiquvchi WSS, device-code, qayta ulanish, allowlist, yozish flag'i, buyruq allowlist'i | backend | 6 | R2, panel CLI | yuqori: xavfsizlikning markazi |
| MVP | Auth: magic-link, GitHub OAuth, sessiya, CSRF, rate-limit, TOTP (yozish uchun) | backend + frontend | 8 | DB | o'rta |
| MVP | Workspace, a'zolar, rollar, takliflar (API + UI) | backend + frontend | 7 | auth | past |
| MVP | Hosted web: login, mashinalar, juftlash, offline holat, tarif sahifalari | frontend + frontend-2 | 6 | auth, hub | past |
| MVP | Mehmon havolasi (hub'da, `guestView`) | backend + frontend | 3 | hub | past |
| MVP | Billing: provayder abstraksiyasi, webhook (idempotent), entitlements, limitlar, grace (M-9a–d, roadmap v1.4) | backend | 14 | Q6 hal (05.12) | o'rta: yuridik shaxs va provayder |
| MVP | Minimal audit | backend | 1.5 | DB | past |
| MVP | Akkauntni o'chirish (US-7): obunani bekor qilish (MoR API), tokenlar va havolalarni bekor qilish, 30 kunlik tozalash job'i | backend + frontend | 2.5 | billing, DB | o'rta: backup'lardagi nusxalar, RLS bo'ylab kaskad |
| MVP | Hosting, CI/CD, secret manager, gitleaks, imzolangan connector relizlari, auto-update | devops (yollash kerak) | 7 | Q5 qarori | yuqori: devops yo'q |
| MVP | Monitoring, alert, status sahifa | devops | 3 | hosting | past |
| MVP | Yuk testi (1 000 soxta connector, p95 ≤ 3 s) | backend + QA | 2 | hub | o'rta |
| MVP | QA: ikki tenant kesishma, E2E oqimlar, regress | QA | 6 | hammasi | — |
| MVP | Security ko'rigi (connector, hub, auth) | security | 4 | hammasi | — |
| Beta | E2E terminal ko'zgusi | backend + frontend | 5 | connector | yuqori: kalit almashish |
| Beta | Imzolangan yozish buyruqlari (WebCrypto) | backend + frontend | 3 | auth | o'rta |
| Beta | Push/PWA, Telegram bildirishnoma | frontend + backend | 4 | hub | past |
| Beta | Kvotalar, sir pattern'larini yashirish | backend | 5 | hub, connector | past |
| Beta | 2FA hammaga: workspace'da majburlash, tiklash kodlari | backend + frontend | 1.5 | MVP TOTP | past |
| Beta | To'liq audit UI + eksport (Team): filtr, sahifalash, CSV | backend + frontend | 3.5 | minimal audit | past |
| Beta | Token/xarajat hisoboti: kunlik agregatlar jadvali, tarif bo'yicha saqlash muddati, grafiklar | backend + frontend | 4.5 | connector metrikalari, entitlements | past |
| Beta | macOS connector | backend-2 | 5 | panel CLI | o'rta |
| Beta | Redis + 2 instansiya, sticky LB | backend + devops | 4 | hub | o'rta |
| Beta | Tashqi pentest | security (tashkil qiladi) | tashqi | MVP | — |
| 1.0 | SSO/SAML, audit eksport | backend + frontend | 8 | auth | o'rta |
| 1.0 | Windows connector (PTY yoki SDK) | backend | 10 | runtime porti | yuqori |

Jami: Faza 0 ≈ 21.5, MVP ≈ 63 + QA/security 10 ≈ 73 kishi-kun. Parallel ishlasa ≈ 7–9 hafta. Kritik yo'l: R2 → protokol v3 → hub/connector → yuk testi va security ko'rigi.

## 9. Foydalanuvchi qarori kerak

1. **Variant (a)** — connector + bulut hub (tavsiya). (b) to'liq bulut rad etiladi.
2. ✅ (05.12: open-core) **Litsenziya modeli:** yopiq yoki open-core (connector va lokal versiya ochiq) yoki hammasi ochiq + hosted. Repo bo'linishiga ta'sir qiladi (BA Q1, ADR-0027).
3. **Masofadan yozish MVP'dami:** tavsiya — ha, lekin sukut o'chiq, 2FA bilan, ruxsat matni faqat tranzitda; terminal ko'zgusi beta'da E2E bilan (BA Q4, security Q3/Q4).
4. **Mahsulot nomi** ("Claude" — Anthropic savdo belgisi) va Anthropic shartlarini huquqshunos bilan tekshirish (security §3.2).
5. **Hosting provayderi, region va oylik byudjet** (MVP ≈ $40–100).
6. ✅ (05.12: hammasi, abstraksiya bilan; yuridik shaxs — Q11 ochiq) **To'lov provayderi va yuridik shaxs** (Paddle / Lemon Squeezy / Payme–Click).
7. **devops-engineer yollash** — CI/CD, imzolangan relizlar va hosting uchun (bugun jamoada yo'q).
8. **OW personajlari:** tijoriy build'da UBC sukut (tavsiya) yoki buyurtma personaj (byudjet). Repo ommaga ochilsa git tarixi masalasi (security Q1/Q5).
