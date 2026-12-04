# claude-office SaaS roadmap

Holat: QORALAMA v0.2 (2026-12-05, PM). BA va security natijalari kiritildi; SA (architecture.md) kelgach bahollar,
arxitektura vazifalari va bog'liqliklar yakunlanadi. Belgi **[SA]** — SA hujjatidan to'ldiriladi.

Manbalar: [product.md](product.md) (BA, 8e75d5d) · [security.md](security.md) (security, ce950bf) ·
architecture.md (SA, kutilmoqda) · docs/architecture-review.md §7.6 · docs/oss-readiness.md.

## Mahsulot modeli (qisqa)

- **Bulut (yopiq):** veb 3D panel, akkaunt/workspace, jamoa, billing, connector ↔ brauzer relay'i.
- **Mijoz mashinasi:** rasmiy Claude Code (mijozning o'z obunasi/kaliti) + bizning **connector** (bugungi `server/` + cpanel), bulutga faqat chiquvchi WSS.
- Bulutda faqat holat va metadata saqlanadi. Terminal matni va promptlar saqlanmaydi.
- Tenant = workspace → N mashina → N ofis.

## Bosqichlar

| Bosqich | Maqsad | Chiqish mezoni | Taxminiy muddat |
|---|---|---|---|
| **0. Tayyorgarlik** | Huquqiy bloker va repo tayyorligi | OW personajlari tijoriy build'da yo'q; foydalanuvchi qarorlari Q1–Q6 olingan; panel CLI repoda | [SA] |
| **MVP** | Pul to'laydigan birinchi mijoz | §MVP vazifalari tugagan, security MVP talablari yopilgan, tenant kesishma testi yashil | [SA] |
| **Beta** | Ochiq beta, 10–50 workspace | Push bildirishnoma, audit log, rollar, tashqi pentest o'tgan | [SA] |
| **1.0** | Jamoa/kompaniyalarga sotish | SSO, macOS connector, SLA/backup, SOC 2 yo'li boshlangan | [SA] |

## Vazifalar

Ustunlar: ID · vazifa · egasi (rol) · baho (kun) · bog'liqlik · manba. Baho — security bahosi (ko'rib chiqish va test bilan, ±50%) yoki [SA].

### 0. Tayyorgarlik

| ID | Vazifa | Egasi | Baho | Bog'liqlik | Manba |
|---|---|---|---|---|---|
| P-1 | Tijoriy build'da sukut personaj UBC, OW fayllari artefaktdan chiqariladi; Fab qurilmalari Kenney CC0 bilan almashtiriladi | technical-artist | 1 | Q6 | security §3.1 |
| P-2 | `THIRD_PARTY_NOTICES` + credits sahifasi | frontend | 0.5 | P-1 | security §4 |
| P-3 | Panel CLI (cpanel) va generic rollar repoga (`runner/`, `catalog/`) | system-architect + backend | [SA] | — | arch-review §7.5 E1 |
| P-4 | Runtime porti xabar shaklida (runner ⇄ server chegarasi) | backend | [SA] | P-3 | arch-review §7.6 |
| P-5 | Secret manager, gitleaks + `npm audit` CI'da | devops* | 1 | — | security §4 |

\* devops-engineer hali yollanmagan — team-lead qarori.

### MVP

| ID | Vazifa | Egasi | Baho | Bog'liqlik | Manba |
|---|---|---|---|---|---|
| M-1 | Akkaunt + workspace (magic-link / GitHub OAuth), CSRF, atomik rate-limit, 2FA* | backend + frontend | 5 | [SA] auth xizmati | BA US-1, security |
| M-2 | Multi-tenant DB sxemasi, server-side tenant_id, RLS, kesishma testi | database-architect + backend | 4 | M-1 | security (Critical) |
| M-3 | Connector + juftlash: device-code, xeshlangan token, scope, bekor qilish; 30 s ichida online | backend + frontend | 3 + [SA] | P-3, P-4 | BA US-2, security |
| M-4 | Relay/hub: WS auth, Origin, sxema, limitlar, tenant obunasi | backend | 2 + [SA] | M-2, M-3 | security |
| M-5 | Hosted jonli ofis: bugungi UI/protokol v2 multi-tenant'ga, holat ≤3 s, Viewer cheklovi | frontend + backend | [SA] | M-4 | BA US-3 |
| M-6 | Connector faqat o'qiydi; yozish lokal flag + buyruq allowlist | backend | 2 | M-3 | security (Critical) |
| M-7 | Masofadan ruxsat / task / terminal (stale-guard, matn saqlanmaydi) | backend + frontend | [SA] | M-6, **Q2, Q3** | BA, security |
| M-8 | Terminal matni saqlanmaydi, log redaction | backend | 1.5 | M-4 | security |
| M-9 | Jamoa a'zolari va rollar (Owner/Admin/Viewer, oxirgi Owner himoyasi) | backend + frontend | [SA] | M-1 | BA US-4 |
| M-10 | Mehmon havolasi (muddatli, bekor qilinadi, faqat holat, audit) | backend + frontend | 2 | M-5 | BA US-5, security |
| M-11 | To'lov va limitlar (checkout → ≤1 daq, grace 7 kun, muzlatish) | backend + frontend | [SA] | **Q4** | BA US-6 |
| M-12 | Akkauntni o'chirish (30 kunda to'liq), maxfiylik siyosati | backend + BA | [SA] | M-2, Q5 | BA US-7 |
| M-13 | CSP enforce, HSTS, sarlavhalar, XSS testlari | frontend + QA | 1 | M-5 | security |
| M-14 | Imzolangan connector relizlari va auto-update | devops | 2 | P-5 | security |
| M-15 | Minimal audit log | backend | 1.5 | M-2 | security |
| M-16 | Hosting, deploy, monitoring, backup | devops + system-architect | [SA] | **Q7** | [SA] |

\* 2FA bosqichi bo'yicha ziddiyat: security — MVP (ruxsatga javob beruvchilar uchun), BA — beta. SA architecture.md da hal qiladi.

Security bo'yicha ma'lum MVP bahosi: ~27.5 kun (P-1, P-2, P-5 bilan). BA funksiyalari va arxitektura bahosi [SA].

### Beta

| ID | Vazifa | Egasi | Baho | Bog'liqlik | Manba |
|---|---|---|---|---|---|
| B-1 | Push / Telegram bildirishnoma (≤10 s) | frontend + backend | [SA] | M-5 | BA |
| B-2 | 2FA (agar MVP'da bo'lmasa), Team'da majburiy qilish | backend + frontend | [SA] | M-1 | BA |
| B-3 | Audit log UI (Team), matnsiz | backend + frontend | [SA] | M-15 | BA |
| B-4 | Token/xarajat hisoboti (kun/ofis/xodim) | backend + frontend | [SA] | M-3 metrikalar | BA |
| B-5 | Ofis rejimlari (full/backend/frontend/devops) | system-architect + backend | [SA] | P-3 | BA, ROADMAP §2 |
| B-6 | E2E terminal mirror (yoki mirror o'chiq) | backend + frontend | 5 | M-7, Q3 | security |
| B-7 | Yozish buyruqlarini imzolash (WebCrypto) | backend + frontend | 3 | M-7 | security |
| B-8 | Connector'da sir pattern'larini yashirish | backend | 2 | M-3 | security |
| B-9 | Rollar va tenant kvotalari | backend | 3 | M-9 | security |
| B-10 | security.txt, IR runbook, shifrlangan backup | devops + security | 1.5 | M-16 | security |
| B-11 | Tashqi pentest | security (tashkil qiladi) | 5–10 tashqi | B-6..B-9, Q7 | security |

### 1.0

| ID | Vazifa | Egasi | Baho | Bog'liqlik | Manba |
|---|---|---|---|---|---|
| R-1 | SSO/SAML, audit eksport, kalit rotatsiyasi, SOC 2 yo'li | backend + devops | 10+ | B-3 | security, BA |
| R-2 | Hisob-faktura bilan yillik to'lov | backend | [SA] | M-11 | BA |
| R-3 | macOS connector (10 daqiqada o'rnatish) | backend | [SA] | P-3, Q8 | BA |
| R-4 | Biznes ofisi (3 biznes roli) | BA + backend | [SA] | B-5 | BA, ROADMAP §3 |

## Xavflar

| # | Xavf | Ehtimol / ta'sir | Kamaytirish | Egasi |
|---|---|---|---|---|
| X-1 | OW personajlari (Ready Player Me asos) tijoriy foydalanishga ruxsat bermaydi | Aniq / yuqori (huquqiy bloker) | P-1: UBC sukut; yangi personaj — Q6 | technical-artist |
| X-2 | Anthropic shartlari 3-tomon UI orqali Claude Code'ni boshqarishga zid bo'lishi | Noma'lum / juda yuqori | Huquqshunos (Q5); zaxira — API-key rejimi | foydalanuvchi + SA |
| X-3 | "Claude" savdo belgisi mahsulot nomida | Yuqori / o'rta | Nomni o'zgartirish (Q5) | foydalanuvchi |
| X-4 | Tenant ma'lumotlari aralashib ketishi | O'rta / juda yuqori | M-2 RLS + kesishma testi, B-11 pentest | backend + database-architect |
| X-5 | Bulutdan terminalga yozish — hujum yuzasi (bulut buzilsa mijoz mashinasida buyruq) | O'rta / juda yuqori | M-6 lokal flag + allowlist, B-7 imzolash, Q2 | security |
| X-6 | Raqobat (Claude Code'ning o'z Agent View'i, AgentOps, LangSmith) | Yuqori / o'rta | Segment tanlash (Q9), 3D ofis + jamoa farqi | BA |
| X-7 | Bitta noutbuk va AI jamoa resursi — bahodan oshish | Yuqori / o'rta | Bosqichlarni kichik relizlarga bo'lish, og'ir ish 1 ta | PM + team-lead |
| X-8 | Faqat Linux connector — bozor torayadi | Aniq / o'rta | R-3 macOS, keyin Windows (Q8) | SA |

## Foydalanuvchi qarorlari (Javlonbek)

BA §9 va security §5 birlashtirildi; SA qarorlari kelgach qo'shiladi.

| # | Qaror | Variantlar | Tavsiya | Nimani bloklaydi |
|---|---|---|---|---|
| Q1 | Biznes modeli | yopiq SaaS / open-core (lokal versiya ochiq) | [SA + BA, arch-review §7.6 B varianti] | Repo tuzilmasi, litsenziya, Q10 |
| Q2 | MVP'da bulutdan yozish (ruxsat javobi, task, terminal) | bor / faqat kuzatish | [kelishiladi] | M-7, MVP qiymati |
| Q3 | Terminal matni bulut orqali o'tadimi | MVP faqat holat, E2E mirror beta'da / MVP'da ochiq tranzit | Security: faqat holat + beta'da E2E | M-7, B-6 |
| Q4 | Narx, to'lov provayderi, yuridik shaxs | Free / Pro $12 / Team $20·o'rin; Paddle/Lemon Squeezy yoki Payme/Click | BA: shu narxlar + Merchant of Record | M-11 |
| Q5 | Mahsulot nomi va Anthropic shartlarini huquqshunos bilan tekshirish | — | Sotuvdan oldin majburiy | MVP sotuvi |
| Q6 | Personajlar | UBC sukut / buyurtma personaj (byudjet) / muallif bilan muzokara | Security: UBC sukut | P-1 |
| Q7 | Hosting, ma'lumot regioni, pentest byudjeti | [SA] | [SA] | M-16, B-11 |
| Q8 | Connector OS'lari | Linux / + macOS / + Windows | [SA] | R-3 |
| Q9 | Birinchi segment va mahsulot chegarasi | yakka dasturchi / jamoa; o'z rollar freymvorki / istalgan Claude Code sessiyasi paneli | [BA] | Ustuvorlik, marketing |
| Q10 | Repo ommaga ochilsa git tarixi | `filter-repo` (qaytarib bo'lmaydi) / yangi toza repo | Security: yangi toza repo | Open-core (Q1) |
