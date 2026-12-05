# claude-office SaaS roadmap

Holat: **v1.4 — 2026-12-05** (PM; baholar SA 5e83a7a bo'yicha; v1.3: M-16, B-10, X-10 — [operator.md](operator.md) §7, bda2733). Q1, Q8, Q9 team-lead hal qildi (docs/decisions.md).
v1.4 (05.12, foydalanuvchi qarorlari): ADR-0030 operator konsoli **tasdiqlandi**; Q2 = open-core; Q6 = narx Free/Pro $12/Team $20, to'lov provayderlari hammasi (Paddle, Lemon Squeezy, Payme, Click) abstraksiya bilan → M-9 bo'lindi (M-9a–d); non-dev o'rnatish = assisted onboarding (M-17), desktop ilova keyin (R-5). Ochiq: Q3, Q4, Q5, Q7, Q10, Q11 (yuridik shaxs).
v1.5 (05.12): SA M-9 = 14 ni tasdiqladi (+ fiskal chek); BA Q11 tahlili ([product.md](product.md) §11): bitta YaTT tavsiya, Lemon Squeezy 31.03.2027 da yopiladi → M-9b faqat Paddle (**SA majburiy deb yopdi**, 024c419; foydalanuvchi xabardor qilindi); M-17 ga macOS smoke, Windows — WSL2.
Manbalar: [architecture.md](architecture.md) (SA, 2c93240) · [product.md](product.md) (BA, 8e75d5d) ·
[security.md](security.md) (security, ce950bf) · docs/architecture-review.md §7.6.
Baholar SA §8.1 dan (kishi-kun, ko'rib chiqish va test bilan, ±40%). Security bahosi farq qilsa qavsda.

## Mahsulot modeli (qisqa)

- **Litsenziya:** open-core (Q2, 05.12) — connector va lokal versiya ochiq, hub yopiq.
- **Bulut hub (yopiq):** akkaunt, workspace (tenant), WS relay, billing (provayder abstraksiyasi: Paddle — MoR; Payme, Click — O'zbekiston; Lemon Squeezy yopilgani uchun chiqarildi), hosted 3D UI. MVP: 1 region, 1 hub jarayoni, Postgres.
- **Mijoz mashinasi:** rasmiy Claude Code (mijozning o'z obunasi) + **connector** (bugungi `server/` runtime qismi + cpanel), bulutga faqat chiquvchi WSS.
- Bulutda faqat holat va metadata saqlanadi. Terminal matni va promptlar saqlanmaydi.
- Bugungi lokal mahsulot va jonli ofis (7788) o'zgarmaydi. Hub o'chirilsa, connector lokal rejimda ishlayveradi.

## Bosqichlar

Kalendar taxminiy: start 2026-12-07 deb olindi. Hozirgi jamoa (5–6 dasturchi) + devops yollanadi deb hisoblangan.

| Bosqich | Maqsad | Chiqish mezoni | Hajm | Taxminiy muddat |
|---|---|---|---|---|
| **Faza 0** | Kod SaaS'ga tayyor: runtime porti, panel CLI repoda, protokol v3, tijoriy asset'lar | Lokal mahsulot regressiyasiz ishlaydi; connector toza mashinaga o'rnatila oladi; OW tijoriy build'da yo'q | ≈ 21.5 kishi-kun | ~2 hafta: 07.12 – 18.12.2026 |
| **MVP** | Pul to'laydigan birinchi mijoz | Ikki tenant kesishma testi yashil; 1 000 soxta connector, holat p95 ≤ 3 s; security ko'rigi o'tgan; to'lov ishlaydi | ≈ 99.5 kishi-kun (73 + M-16 13 + M-9 multi-provider +8.5 + M-17 5) | ~5–7 hafta: 21.12.2026 – ~05.02.2027 (Yangi yil hisobga olingan; M-16, M-9, M-17 parallel, kritik yo'lga kirmaydi — SA tasdig'i kutilmoqda) |
| **Beta** | Ochiq beta | E2E terminal ko'zgusi, push, 2FA hammaga, macOS, 2 hub instansiyasi, tashqi pentest o'tgan | ≈ 52 kishi-kun (37 + B-10 15) + pentest | ~6–7 hafta: ~mart 2027 o'rtasi–oxiri |
| **1.0** | Jamoa va kompaniyalarga sotish | SSO/SAML, Windows connector, data residency, SOC 2 tayyorgarligi | ≈ 18+ kishi-kun | 2027 Q2 |

Kritik yo'l: R2 runtime porti → protokol v3 → hub va connector → yuk testi + security ko'rigi.

## Vazifalar

### Faza 0 — tayyorgarlik

| ID | Vazifa | Egasi | Baho | Bog'liqlik | Xavf |
|---|---|---|---|---|---|
| F-1 | R0 chegara testi + R1 domain urug'i | backend | 2 | — | past |
| F-2 | R2 `AgentRuntime` porti (ko'chirish, kontrakt testi) | backend | 5 | F-1 | o'rta: jonli ofisda regress |
| F-3 | npm workspaces (`packages/*`), build/deploy moslash | backend-2 | 3 | F-2 | o'rta: build.sh, deploy.sh, importmap |
| F-4 | Panel CLI (cpanel) repoga, connector ichiga | backend-2 | 5 | — | yuqori: testsiz bash/python skriptlar |
| F-5 | Protokol v3: `agentId`, capabilities (v2 bilan parallel) | backend + frontend | 4 | F-2 | o'rta: buzadigan o'zgarish |
| F-6 | Almashtiriladigan personaj paketi, UBC sukut, Fab qurilmalari → Kenney, credits, `THIRD_PARTY_NOTICES` | technical-artist + frontend | 2.5 | Q9 | past |

### MVP

| ID | Vazifa | Egasi | Baho | Bog'liqlik | Xavf |
|---|---|---|---|---|---|
| M-1 | DB sxemasi: tenant, RLS, migratsiyalar | database-architect → database-engineer | 5 (sec: 4) | — | o'rta: RLS xatosi = tenant oqishi |
| M-2 | Hub: WS gateway, routing, fan-out, oxirgi snapshot, limitlar, Origin/sxema tekshiruvi | backend | 6 | F-5, M-1 | o'rta |
| M-3 | Connector: chiquvchi WSS, device-code juftlash, qayta ulanish, yozish flag'i, buyruq allowlist'i | backend | 6 | F-2, F-4 | yuqori: xavfsizlik markazi |
| M-4 | Auth: magic-link, GitHub OAuth, sessiya, CSRF, rate-limit, TOTP (yozishni yoqqan workspace'larning Owner/Admin'i uchun) | backend + frontend | 8 | M-1 | o'rta |
| M-5 | Workspace, a'zolar, 3 rol, takliflar, oxirgi Owner himoyasi | backend + frontend | 7 | M-4 | past |
| M-6 | Hosted web: login, mashinalar, juftlash, offline holat, tarif sahifalari, jonli 3D ofis | frontend + frontend-2 | 6 | M-4, M-2 | past |
| M-7 | Masofadan ruxsat javobi / task (sukut o'chiq, 2FA, matn faqat tranzitda) | backend + frontend | M-2/M-3 ichida | M-3, M-4, **Q3** | yuqori: hujum yuzasi |
| M-8 | Mehmon havolasi (hub'da, faqat holat, muddatli, bekor qilinadi) | backend + frontend | 3 | M-2 | past |
| M-9a | Billing yadrosi: provayder interfeysi (checkout, webhook imzosi, normallashgan hodisalar), idempotent webhook (provider + event_id unique), provayderdan mustaqil entitlements, limitlar, grace 7 kun, muzlatish; renewal/dunning yadroda (MoR'da provayder qiladi, Payme/Click'da biz). Interfeys M-9b dan oldin tayyor bo'lishi shart (SA) | backend | 4.5 | M-1, M-9d | o'rta |
| M-9b | MoR adapteri: Paddle (checkout, webhook, obuna hodisalari, sandbox testlari). Lemon Squeezy chiqarildi — 31.03.2027 da to'xtaydi (SA, 024c419) | backend-2 | 1.5 | M-9a interfeysi | past |
| M-9c | Payme + Click adapterlari: Payme Merchant API (JSON-RPC, tranzaksiya holat mashinasi), Click Prepare/Complete, karta tokeni bilan takroriy to'lov, o'z yangilash/dunning rejalovchimiz; fiskal chek (Payme `detail`/receipts, Click `ofd_data`, IKPU kodi kerak) — faqat so'mda, UZCARD/HUMO | backend | 5.5 + fiskal 1–1.5 [Q11'dan keyin aniqlanadi] | M-9a, **Q11**, merchant shartnomasi | yuqori: MoR emas — soliq/chek bizda (X-12) |
| M-9d | DB: billing kengaytmasi — subscriptions.provider va provayder id'lari, Payme/Click tranzaksiyalari (holat mashinasi, idempotent), saqlangan to'lov usuli (faqat provayder tokeni, karta raqami yo'q), `billing.apply_subscription` definer, co_auth tor UPDATE, yangilash navbati, RLS + katalog/kesishma testlari | database-engineer (SA bilan) | 1.5 | M-1b, M-16a | o'rta: RLS |
| M-10 | Minimal audit + akkauntni o'chirish (30 kun) | backend + frontend | 1.5 + 2.5 | M-1, Q5 (maxfiylik siyosati) | past |
| M-11 | Hosting, CI/CD, secret manager, gitleaks, `npm audit`, imzolangan connector relizlari, auto-update | devops (**yollash kerak**) | 7 | **Q7, Q8** | yuqori: devops yo'q |
| M-12 | Monitoring, alert, status sahifa | devops | 3 | M-11 | past |
| M-13 | Yuk testi (1 000 soxta connector, p95 ≤ 3 s) | backend + QA | 2 | M-2 | o'rta |
| M-14 | QA: ikki tenant kesishma, E2E oqimlar, regress | QA | 6 | hammasi | — |
| M-15 | Security ko'rigi (connector, hub, auth), CSP/HSTS/XSS | security (+ frontend) | 4 | hammasi (M-16 ham) | — |
| M-16a | Operator: `ops` sxemasi, `co_ops` roli, SECURITY DEFINER funksiyalar, `ops.audit` hash-zanjir | database-architect → database-engineer | 2.5 | M-1 | o'rta: rol chegarasi |
| M-16b | Operator: ops-server admin API, pending action, step-up; hub tomonida kill-switch, `suspended`/`paused`, `upgrade_required`, banner | backend (+ frontend banner) | 4.5 | M-2, M-3, M-16a | o'rta |
| M-16c | Operator: `co-ops` CLI (device-code + TOTP, o'qish, amallar, approve) | backend-2 | 2 | M-16b | past |
| M-16d | Operator ofisi: VM, xususiy tarmoq, `ops` rol paketi, runbook | devops + SA | 2 | M-11, M-12 | o'rta: devops kechiksa zaxira — minimum (bitta VM, tailnet, imzosiz connector, runbook) SA + be-2 tomonidan 1 kunda; devops kelgach koddan qayta quriladi |
| M-16e | Operator: security ko'rigi + QA (rol chegarasi, audit append-only, kill-switch, WS uzilishi) | security + QA | 2 | M-16a…d | — |
| M-17 | Assisted onboarding: o'rnatish skripti (tekshiruvlar: Node, Claude Code login; connector o'rnatish, juftlash kodi, servis sifatida yoqish, o'chirish, log) + macOS smoke (launchd servisi) + Windows WSL2 avtostart (Task Scheduler + systemd) + sotuv operatori qo'llanmasi + mijozga 1 sahifa; device-code: kodni skript chiqaradi, faqat mijoz panelda kiritadi (SA, decisions.md); birinchi ofis skript oxirida tasdiq bilan lokal ochiladi; toza mashinada QA | backend-2 + BA (qo'llanma) + QA | 2.5 + 1 (macOS) + 1 + 0.5 = 5 | M-3, F-4 | o'rta: mijoz noutbuki; skript security ko'rigiga (M-15) kiradi; X-11 |

M-9 (05.12, Q6; baho 6 → ≈ 14.5, SA tasdiqladi; Lemon Squeezy chiqarildi): MVP chiqish mezonidagi "to'lov ishlaydi" = M-9a + M-9b (kamida bitta MoR prod'da). M-9c (Payme/Click) Q11 yuridik shaxs va merchant shartnomasiga bog'liq — MVP ichida tayyor bo'lsa kiradi, aks holda birinchi pullik mijozni ushlab turmaydi. M-9d darhol boshlanadi (bog'liqliklari merge bo'lgan).

M-16 (≈ 13, [operator.md](operator.md) §7, ADR-0030 tasdiqlangan 05.12): birinchi pullik mijozdan oldin. Joyi — MVP oxiri, M-9 va M-11 bilan parallel, M-15 dan oldin. Kritik yo'lni uzaytirmaydi. M-16a–c devops'ga bog'liq emas — M-9 bilan birga oldinroq bajariladi; M-16d uchun zaxira bor (jadvalda), shuning uchun devops kechikishi (X-3) birinchi pullik mijozni ushlab turmaydi.

M-3 / M-17 qo'shimcha qabul mezoni (security, juftlash qarori, 05.12; baho o'zgarmaydi): (1) tasdiq oynasida phishing ogohlantirishi, device_name/OS escape qilinadi; (2) user_code ≥ 8 belgi, TTL ≤ 15 daqiqa, approve rate-limit; (3) device_code ≥ 128 bit, `slow_down`, pairing_start'da IP limit; (4) faqat Owner/Admin tasdiqlaydi, audit va revoke; (5) Windows vazifasi admin huquqisiz, token 0600, `/mnt/c` da emas.

M-9a / M-9b qo'shimcha qabul mezoni (security 0003 ko'rigi, 05.12; baho o'zgarmaydi; M-15 da tekshiriladi): (1) checkout klientdan faqat `plan_key` (va o'rinlar soni) oladi, summa yo'q; Payme/Click narxi `billing.prices` (DB) dan, `create_invoice` summani o'zi hisoblaydi (SA, 05.12); Paddle `price_id` xaritasi hub konfiguratsiyasida; (2) Paddle: plan `price_id` dan aniqlanadi, `invoice_id` serverda yaratiladi (`custom_data`) va webhook'da DB'dagi invoice bilan solishtiriladi, payload'dagi tenant'ga ishonilmaydi; (3) renewal worker faqat `renewal_begin` = `created` bo'lsa yechadi, aks holda avval provayder holatini so'raydi; (4) webhook va worker alohida `co_billing` DB login'i bilan ulanadi (`CO_BILLING_DATABASE_URL`), `co_app` pool'i billing funksiyalariga tegmaydi (decisions.md b9b2034).

M-11 / M-16d qo'shimcha qabul mezoni (decisions.md, 05.12, SA): `co_ops` DB'ga faqat ops-server xostidan `hostssl` + mijoz sertifikati (`verify-full`) bilan ulanadi; parol va sertifikat secret manager'da, rotatsiya bilan; `login.approve` va `approve_action` da barcha operatorlarga alert boradi. Baho o'zgarmaydi (~0.5 kun, M-16d ichida).


### Beta

| ID | Vazifa | Egasi | Baho | Bog'liqlik | Xavf |
|---|---|---|---|---|---|
| B-1 | E2E terminal ko'zgusi | backend + frontend | 5 | M-3 | yuqori: kalit almashish |
| B-2 | Imzolangan yozish buyruqlari (WebCrypto) | backend + frontend | 3 | M-4 | o'rta |
| B-3 | Push/PWA, Telegram bildirishnoma (≤ 10 s) | frontend + backend | 4 | M-2 | past |
| B-4 | Kvotalar, sir pattern'larini yashirish | backend | 5 | M-2, M-3 | past |
| B-5 | macOS connector | backend-2 | 5 | F-4 | o'rta |
| B-6 | Redis + 2 hub instansiyasi, sticky LB | backend + devops | 4 | M-2 | o'rta |
| B-7 | 2FA hammaga, audit log UI + eksport, token/xarajat hisoboti | backend + frontend | 1.5 + 3.5 + 4.5 = 9.5 | M-4, M-10 | past |
| B-8 | security.txt, IR runbook, shifrlangan backup | devops + security | 1.5 | M-11 | past |
| B-9 | Tashqi pentest | security (tashkil qiladi) | tashqi, 5–10 kun | MVP, Q7 byudjet | — |
| B-10 | Operator veb-konsoli, support/break-glass UI, foydalanish/xarajat, insidentlar, support/billing agentlariga pending action | frontend + backend | ≈ 15 | B-7 (birga), M-16 | o'rta: X-10 |

### 1.0

| ID | Vazifa | Egasi | Baho | Bog'liqlik | Xavf |
|---|---|---|---|---|---|
| R-1 | SSO/SAML, audit eksport | backend + frontend | 8 | M-4 | o'rta |
| R-2 | Windows connector (PTY yoki Claude Code SDK) | backend | 10 | F-2 | yuqori |
| R-3 | Data residency (2-region), Postgres replika, SOC 2 tayyorgarligi | devops + security | [baholanmagan] | B-6 | o'rta |
| R-4 | Ofis rejimlari, biznes ofisi (BA §3 Could) | BA + backend | [baholanmagan] | F-5 | past |
| R-5 | Desktop ilova (non-dev o'zi o'rnatadi; M-17 o'rnini bosadi) | backend + frontend | [baholanmagan] | R-2, B-5 | o'rta |

## Xavflar

| # | Xavf | Ehtimol / ta'sir | Kamaytirish | Egasi |
|---|---|---|---|---|
| X-1 | Anthropic shartlari 3-tomon UI orqali Claude Code'ni boshqarishga zid bo'lishi | Noma'lum / juda yuqori | Huquqshunos (Q5) MVP sotuvidan oldin; zaxira — API-key rejimi | foydalanuvchi + SA |
| X-2 | OW personajlari Ready Player Me asosida — tijoriy foydalanishga ruxsat yo'q | Aniq / yuqori (bloker) | F-6: UBC sukut; yangi personaj — Q9 | technical-artist |
| X-3 | devops-engineer yo'q — CI/CD, imzolangan relizlar, hosting MVP kritik yo'lida | Aniq / yuqori | Faza 0 davomida yollash (Q8) | team-lead |
| X-4 | Tenant ma'lumotlari aralashishi (RLS xatosi) | O'rta / juda yuqori | M-1 RLS, M-14 kesishma testi, B-9 pentest | database-architect + QA |
| X-5 | Bulutdan yozish — bulut buzilsa mijoz mashinasida buyruq | O'rta / juda yuqori | Sukut o'chiq, lokal flag + allowlist, TOTP; beta'da imzolangan buyruqlar | security |
| X-6 | "Claude" savdo belgisi mahsulot nomida | Yuqori / o'rta | Nomni almashtirish (Q5) | foydalanuvchi |
| X-7 | Panel CLI testsiz bash/python — repoga ko'chirishda regress | Yuqori / o'rta | F-4 sandbox testlari bilan, symlink faqat foydalanuvchi "ha"si bilan | backend-2 + QA |
| X-8 | Bitta noutbuk, og'ir ish 1 ta — baho ±40% dan oshishi | Yuqori / o'rta | Kichik relizlar, targetli testlar; PM har hafta kritik yo'lni kuzatadi | PM + team-lead |
| X-9 | Raqobat (Claude Code Agent View, AgentOps, LangSmith) | Yuqori / o'rta | Segment tanlash (Q4), 3D ofis + jamoa farqi | BA |
| X-11 | Assisted onboarding mijozlari (non-dev) ko'pincha Windows/macOS; connector MVP'da faqat Linux (macOS — B-5 beta, Windows — R-2 1.0) | Yuqori / yuqori | SA (05.12): B-5 oldinga surilmaydi; M-17 da macOS smoke, Windows — WSL2 (native — R-2). Q4 da mijozlar OS'i aniqlanadi: macOS ulushi katta bo'lsa B-5 MVP'ga o'tadi | team-lead + BA |
| X-12 | Payme/Click MoR emas: soliq, fiskal chek, yuridik shaxs bizda | Aniq / o'rta | Q11 tahlili tayyor (product.md §11): YaTT, fiskal chek API orqali; buxgalter soliqni tasdiqlaydi; huquqshunosga 3 savol (Q5) | BA |
| X-13 | Lemon Squeezy yopilishi (31.03.2027), vorisi Stripe MP O'zbekistonni qo'llamaydi | Aniq / past | **Yopildi:** M-9b = faqat Paddle (SA majburiy, 024c419) | BA |
| X-10 | Operator ofisi agentlariga prompt injection (operator ma'lumotiga yaqin) | O'rta / yuqori | Agent faqat `ops:read`/`propose`; yozuvchi amalni odam operator TOTP bilan tasdiqlaydi (operator.md §5.3); M-16e testi | security + SA |

## Foydalanuvchi qarorlari (Javlonbek)

SA §9 (8), BA §9 (5), security §5 (6) birlashtirildi — takrorlar bitta qatorga.
"Kerak bo'ladigan sana" — vazifa kritik yo'lda to'xtab qolmasligi uchun.

| # | Qaror | Variantlar | Tavsiya | Bloklaydi | Kerak bo'ladigan sana |
|---|---|---|---|---|---|
| Q1 | Arxitektura varianti | (a) connector + bulut hub / (b) to'liq bulut | (a) — SA, BA, security bir xil. **Hal: (a), 05.12** | Hammasi | Faza 0 boshi (07.12) |
| Q2 | Biznes / litsenziya modeli | yopiq / open-core (connector va lokal versiya ochiq) / hammasi ochiq + hosted | SA: open-core mos (ADR-0027). **Hal: open-core, 05.12** | F-3 repo tuzilmasi, Q10 | Faza 0 oxiri (18.12) |
| Q3 | MVP'da masofadan yozish (ruxsat javobi, task) va terminal matni | yozish bor, sukut o'chiq, 2FA, terminal ko'zgusi beta'da E2E / faqat kuzatish | SA + security: yozish bor, sukut o'chiq; terminal faqat beta'da E2E. **Qo'shimcha (BA, 05.12):** paneldan ofis yaratishni QM-2.8 dan istisno qilish kerakmi? Hozircha ofislar lokal ochiladi (M-17, `co-connector office add`). SA tavsiyasi: istisno qilinmasin, chunki xavfi masofadan yozish bilan bir xil; yozish o'chiq mashinada panel "ofisni mashinada oching" ko'rsatmasini beradi | M-7, B-1 | MVP boshi (21.12) |
| Q4 | Birinchi segment va mahsulot chegarasi | yakka dasturchi (Pro) / jamoa (Team); o'z rollar freymvorkimiz / istalgan Claude Code paneli | BA tavsiya bermagan — qaror egasida | Ustuvorlik, marketing | MVP boshi |
| Q5 | Mahsulot nomi va Anthropic shartlari — huquqshunos | — | Sotuvdan oldin majburiy | MVP sotuvi, maxfiylik siyosati | MVP oxiridan oldin |
| Q6 | Narx, to'lov provayderi, yuridik shaxs | Free / Pro $12 / Team $20·o'rin; Paddle / Lemon Squeezy (MoR) / Payme–Click | BA: shu narxlar + MoR. **Hal: shu narxlar; provayderlar Paddle, Payme, Click abstraksiya bilan, 05.12 (Lemon Squeezy yopilgani uchun SA chiqardi, 024c419).** Yuridik shaxs → Q11 | M-9 | MVP 3-haftasi (~11.01.2027) |
| Q7 | Hosting provayderi, region, oylik byudjet; pentest byudjeti | MVP ≈ $40–100/oy; EU region, VM/PaaS + managed Postgres | SA: EU, oddiy PaaS yoki VM | M-11, B-9 | MVP boshi |
| Q8 | devops-engineer yollash | ha / yo'q (backend qiladi, muddat cho'ziladi) | SA + PM: ha. **Hal: MVP boshida (21.12), 05.12** | M-11, M-12 | Faza 0 davomida |
| Q9 | Personajlar | UBC sukut / buyurtma personaj (byudjet) / muallif bilan muzokara | Security + SA: UBC sukut. **Hal: UBC sukut, OW ixtiyoriy shaxsiy paket, 05.12** | F-6 | Faza 0 (18.12) |
| Q10 | Repo ommaga ochilsa git tarixi | `filter-repo` (qaytarib bo'lmaydi) / yangi toza repo | Security: yangi toza repo | Q2 = open-core (05.12) — endi faol | Ommaga ochishdan oldin |
| Q11 | Yuridik shaxs (Payme/Click uchun O'zbekiston yuridik shaxsi/YaTT kerak bo'lishi mumkin; MoR uchun ham to'lov oluvchi) | YaTT / MChJ / chet el kompaniyasi | BA (05.12, product.md §11): bitta YaTT (Payme + Click + Paddle bir nom bilan), MChJ shart emas; huquqshunosga 3 savol: eksport/valyuta, Paddle tushumi kimga, YaTT IT Park rezidentligi. **Foydalanuvchi qarori: YaTT ochish** | M-9c, X-12 | MVP 3-haftasi (~11.01.2027) |
| — | Non-dev o'rnatish | desktop ilova / assisted onboarding | **Hal: assisted onboarding (M-17), desktop ilova keyin (R-5), 05.12** | M-17 | — |

## Kuzatuv

### Faza 0 holati (PM yangilaydi)

Kritik yo'l rahbari — system-architect. Reja sanalari PM'niki; surish faqat team-lead orqali, sabab bilan.

| ID | Egasi | Branch | Reja boshi | Reja oxiri (QA'ga) | Holat (05.12, kech) |
|---|---|---|---|---|---|
| F-1 | backend-developer | f0-r0-r1 | 05.12 | 07.12 | QA'da (05.12, @ 90f089e, npm test yashil) |
| F-2 | backend-developer | — | 08.12 | 12.12 | F-1 merge'ini kutadi |
| F-4 | backend-developer-2 | f0-e1-cpanel | 05.12 | 11.12 | **bajarildi**: QA 05.12, main fcdc3cc |
| F-3 | backend-developer-2 | f0-f3-workspaces | 05.12 | 16.12 | **qayta ochildi** (05.12 QA'ga @ 6802dd8 berilgan edi). Team-lead qo'shimcha mezoni: workspaces'dan keyin `deploy.sh --ref reliz-f.1` dry-run ishlashi shart; deploy.sh tekshiruvi semantik qilinmoqda (runtime bog'liqliklar versiyasi). Keyin QA + security ko'rigi. Baho +0.5–1 kun, muddat 16.12 saqlanadi. Rollback (`--rollback`) savoli yopilgan; qoldiq test/arch qoidalari F-1 merge'idan keyin |
| F-5 | backend-developer + frontend-developer | — | 13.12 | 18.12 | F-1 merge'idan keyin karta |
| F-6 | technical-artist + frontend-developer-2 | f6-commercial-assets (+ f6-credits) | 05.12 | 09.12 | QA'da (05.12, @ 5510d21; manifest sxemasi, litsenziya majburiy, fe-2 credits ichida) |
| TA-1 | technical-artist | ta-brand-wall | 10.12 | 10.12 | F-6 merge'idan keyin; devordagi "ISHONCH IT" logotipi brend config'idan olinadi (SaaS), ~0.5 kun |
| M-9d | database-engineer (SA bilan) | m9d-db-billing | 06.12 | 08.12 | QA'da (05.12, muddatdan oldin, @ cadc90a, hub-db 41/41); merge'dan oldin security + database-architect ko'rigi. Deploy: yangi `co_billing` login roli paroli secret manager'da (M-11/M-16d, devops) |
| M-17 | backend-2 (skript) + BA (qo'llanma) | — | 05.12 | M-3 dan keyin | BA qo'llanma qoralamasi main'da (4ee08ed: onboarding-operator.md, onboarding-customer.md, QM-17.1–17.9); juftlash va WSL2 qarorlari SA'da hal (5de00b2, aaee753); skript M-3 ga bog'liq |

Baho: BA V1–V6 qo'shimchalari bilan +2.5 (F-1, F-2, F-5 +0.5; F-6 +1, manifestda litsenziya majburiy — ADR-0029). Faza 0 ≈ 24 kishi-kun (+0.5 TA-1, +0.5–1 F-3 qo'shimcha mezoni). Merge tartibi (SA): F-1 → F-6 → F-3, har biri QA o'tishi bilan.


- PM har juma kritik yo'l (F-2 → F-5 → M-2/M-3 → M-13/M-15) va qarorlar holatini team-lead'ga ≤ 8 qator bilan beradi.
- Bosqich chiqish mezoni bajarilmaguncha keyingi bosqichga o'tilmaydi. Baho ±40% dan oshsa — darhol team-lead'ga sabab bilan.
