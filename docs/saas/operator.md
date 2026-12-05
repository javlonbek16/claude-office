# Claude Office SaaS — operator boshqaruvi (operator konsoli va operator ofisi)

> Muallif: system-architect · 2026-12-05 · Asos: `main` febb3db · Holat: **qoralama**. Qabul qilinsa `docs/adr.md` ga ADR-0030 bo'lib yoziladi (qoralama §9 da).
> Bog'liq: `architecture.md` §3, §4, §5, §7 (ADR-0028); `security.md`; `db-schema.md` §1 (`co_breakglass`), `devices.connector_version`/`frozen_at`, `subscriptions`; `roadmap.md` M-9, M-10, M-11, M-12, B-7.
> BA va security inputi (05.12): §8, hujjatga kiritilgan.

## 0. Qisqacha

- Mijozlar (tenantlar) ustidan boshqaruv **hub'ning yopiq admin API'si** orqali bo'ladi. U alohida jarayon (`ops-server`), faqat xususiy tarmoqda ishlaydi, bazaga alohida `co_ops` roli bilan ulanadi. Mijoz hosted web'iga "admin" bayrog'i qo'shilmaydi.
- **Dogfooding:** admin API'ni **operator ofisi** boshqaradi. Bu o'zimizning Claude office, xodimlari monitoring, support, billing va release agentlari. Runner (connector) bizning VM'imizda ishlaydi. Agentlar faqat o'qiydi. Yozuvchi amalni agent taklif qiladi, odam operator 2FA bilan tasdiqlaydi.
- **MVP** (birinchi pullik mijozdan oldin, ≈ 13 kishi-kun): tenantni topish va ro'yxati, holat sahifasi (support uchun), suiiste'molda to'xtatish, global "masofadan yozish o'chiq" kill-switch, tizim banneri, connector'ning minimal versiyasi, operator audit'i, `co-ops` CLI. To'lov o'tmasa operator muzlatmaydi: M-9 grace → Free (product QM-6.3/6.4). **Beta:** veb-konsol, foydalanish va xarajat, insidentlar paneli, mijoz ruxsati bilan support ko'rinishi (break-glass UI).
- Chegaralar: operator mijoz terminalini, ruxsat va task matnini ko'rmaydi (bu ma'lumot bulutda umuman yo'q, `architecture.md` §4). Har amal audit'ga yoziladi, 2FA majburiy, alohida tarmoq va rol.

## 1. Kontekst

`architecture.md` va `roadmap.md` mijoz tomonini qamraydi. Bizning (operator) tomonimizda faqat DB darajasidagi break-glass bor (`db-schema.md` §1, M-11). Sotilgan ofislarni ishlatish uchun kerak bo'ladi:

- qaysi tenantlar bor, tarifi va holati qanday;
- eski yoki zaif connector versiyasini o'chirish;
- suiiste'mol yoki to'lov o'tmaganda tenantni muzlatish;
- hodisa paytida masofadan yozishni hamma uchun bir zumda o'chirish (X-5);
- support: mijozning ruxsati bilan vaqtinchalik ko'rish;
- yuqoridagilarning hammasi audit'ga tushishi.

Foydalanuvchi g'oyasi (05.12): buni alohida Claude office va runner sifatida qurish, ya'ni o'z mahsulotimiz bilan o'zimizni boshqarish.

## 2. Variantlar

| Variant | Plyus | Minus |
|---|---|---|
| (A) Hub web'iga admin rol bayrog'i (`is_staff`) | Eng tez: mavjud auth va UI | Mijoz auth'i bilan bir xil hujum yuzasi: mijoz sessiyasidagi bitta XSS yoki IDOR barcha tenantlarga yo'l ochadi. `co_app` RLS'ni chetlab o'tish kerak bo'ladi. Operator akkaunti ommaviy internetda |
| (B) Alohida admin API + `co-ops` CLI, operator ofisidan boshqariladi (dogfooding). Veb-konsol beta'da shu API'ning ikkinchi klienti | Hujum yuzasi alohida (xususiy tarmoq, alohida rol va akkauntlar). MVP'da UI yozilmaydi. Mahsulotni o'zimiz har kuni ishlatamiz: kamchiliklarni mijozdan oldin ko'ramiz. Agentlar monitoring va supportni 24/7 yuritadi | Agentlar operator ma'lumotiga yaqin turadi: prompt injection xavfi (§5.3 da yopiladi). CLI odam uchun veb-paneldan noqulayroq (beta'gacha) |
| (C) Tayyor admin vosita (Retool, Appsmith, Metabase) to'g'ridan-to'g'ri DB'ga | UI tez yig'iladi | DB'ga keng huquqli uchinchi tomon ulanishi (RLS va audit chetlab o'tiladi), qo'shimcha obuna, `co_ops` funksiyalari baribir kerak. Audit va 2FA ularning qoidasiga bog'liq |

**Qaror (taklif): (B).** Sabablar: hujum yuzasi mijoz tomonidan ajratilgan (security T1 ruhida). Hammasi bitta API orqali o'tgani uchun audit bitta joyda. MVP'da UI kerak emas. Dogfooding mahsulot sifatini oshiradi va sotuvda kuchli argument bo'ladi ("bizni ham shu ofis boshqaradi").

## 3. Komponentlar

```
 operator (odam) ── co-ops CLI ─┐                                   ┌─ HUB (ommaviy): mijoz web, WS, auth   ── co_app / co_auth
                                ├── xususiy tarmoq ──► OPS-SERVER ──┤
 OPERATOR OFISI (bizning VM)    │   (Tailscale/WG)    (admin API)   └─ Postgres: ops sxemasi + app.* metadata ── co_ops (SECURITY DEFINER)
  connector + Claude agentlari ─┘                         │
  monitoring · support · billing · release                └─► hub'ga ichki signal: muzlatish, kill-switch, min-versiya (DB jadvali + LISTEN/NOTIFY)
```

| Komponent | Vazifa | Texnologiya |
|---|---|---|
| **ops-server** | Admin API: o'qish (tenantlar, versiyalar, holat), amallar (muzlatish, kill-switch, min-versiya, pending action tasdiqlash), audit | `packages/hub` ichida alohida entrypoint, ommaviy hub bilan bitta kod bazasi, lekin alohida jarayon, port va DB roli. Faqat xususiy interfeysda tinglaydi |
| **`co-ops` CLI** | Odam va agentlar uchun klient | Node, `packages/ops-cli`. Login: device-code + TOTP, token faqat xotira yoki keyring'da |
| **Operator ofisi** | Agent-xodimlar: monitoring, support, billing, release | Oddiy Claude office (connector + cpanel), rol paketi `ops` (ADR-0029). Bizning VM'da. Hub'ga oddiy tenant (`ishonch-ops`) sifatida ulanadi, hub ishlamasa connector'ning lokal UI rejimi ishlaydi |
| **DB `ops` sxemasi** | Operatorlar, ularning sessiyalari, servis tokenlari, pending action'lar, `ops.audit`, global sozlamalar (kill-switch, `min_connector_version`) | Sxemani database-architect loyihalaydi (§10, 1-band) |

Bog'lanish yo'nalishi: hub ops-server'ga murojaat qilmaydi. Global sozlamalar DB'da, hub ularni o'qiydi (keshlaydi, `LISTEN/NOTIFY` bilan darhol yangilaydi, 30 s'lik polling zaxira sifatida). Shuning uchun ops-server o'chib qolsa ham hub ishlayveradi (SPOF emas). Kill-switch esa runbook bo'yicha `co_ops` orqali to'g'ridan-to'g'ri SQL funksiya bilan ham yoqiladi.

## 4. Imkoniyatlar: MVP va beta

| # | Imkoniyat | Nima qiladi | Bosqich | Kim bajaradi (agent / odam) |
|---|---|---|---|---|
| O-1 | Tenantlar ro'yxati, qidiruv va holat sahifasi | workspace, tarif va obuna holati (`subscriptions`), a'zolar soni, mashinalar soni, connector versiyalari, online/offline, `last_seen`, xato kodlari, audit sarlavhalari, holat (active/paused/suspended). Qidiruv: workspace id bo'yicha (agent ham), email bo'yicha (faqat `ops-admin`, natija = id, audit'ga yoziladi) | **MVP** | o'qish: agent faqat id bo'yicha |
| O-2 | Connector versiyasi | versiyalar taqsimoti (`devices.connector_version`); `min_connector_version` (global, kanal bo'yicha) va `warn_below`. Oddiy holatda muhlat ≥ 14 kun: panel banneri + Owner'ga email (14, 3, 1 kun qolganda), muddat o'tgach connector faqat ko'rish rejimida (product §158). Xavfsizlik teshigida darhol: o'qish ishlaydi, faqat yozish bloklanadi + email (BA). Auto-update (M-11) bilan birga ishlaydi | **MVP** | release agenti taklif qiladi, odam tasdiqlaydi |
| O-3 | Tenant holati | `suspended` (suiiste'mol yoki xavfsizlik): yozish, mehmon havolalari va connector ulanishlari to'xtaydi, **ochiq WS ulanishlar darhol uziladi**; Owner "Hisob to'xtatildi, sabab: ToS §X, support@" ni ko'radi, ma'lumot va eksport saqlanadi. `paused` (mijozning o'z so'rovi): hammasi faqat o'qish, Owner sozlamalardan o'zi ochadi. To'lov o'tmasa operator hech narsa qilmaydi: M-9 grace 7 kun → Free, limitdan ortiqchasi muzlaydi (`devices.frozen_at`, product QM-6.3/6.4), operatorda faqat holat ko'rinadi. Har holat va sababi tenant `audit_log` iga yoziladi | **MVP** | odam, step-up bilan (bitta toggle; alohida "ochish" oqimi kerak emas) |
| O-4 | Kill-switch | (a) global "masofadan yozish o'chiq": hub `answer_permission`/`task` xabarlarini tashlaydi va brauzerga sababini aytadi; (b) global "yangi ro'yxatdan o'tish o'chiq"; (c) tenant darajasi = O-3 `suspended` + barcha sessiya va qurilma tokenlarini bekor qilish + ochiq WS'larni uzish. Global kill-switch tenant audit'iga emas, tizim banneri (O-11) va status sahifaga chiqadi | **MVP** | odam, step-up bilan |
| O-11 | Tizim banneri | hosted web'da hamma tenantga ko'rinadigan xabar (kill-switch, insident, rejali ishlar); status sahifaga ham | **MVP** | odam; monitoring agenti matnni taklif qiladi |
| O-5 | Operator audit'i | har o'qish (ro'yxat filtri) va har amal `ops.audit` ga yoziladi (append-only). Tenantga ta'sir qilgan amal shu tenantning `audit_log` iga ham yoziladi (Owner ko'radi) | **MVP** | avtomatik |
| O-6 | Sog'liq | hub metrikalari (M-12) va connector ulanishlari — Grafana yoki tashqi monitoring havolasi, alohida UI yozilmaydi. Monitoring agenti alertlarni o'qiydi va insident qaydini ochadi | MVP: faqat havola va agent; panel — beta | agent |
| O-7 | Foydalanish va xarajat | tenant bo'yicha: online agent-soatlar, WS xabarlar, mehmon havolalari; bizning infratuzilma xarajati (hosting, email, MoR komissiyasi) tenantga taqsimlangan holda; marja | beta | billing agenti hisobot tayyorlaydi |
| O-8 | Insidentlar | hodisa qaydi (boshlanish, ta'sir qilgan tenantlar, harakatlar, yopilish), status sahifaga yozish; IR runbook (B-8) | beta | monitoring agenti qoralaydi, odam e'lon qiladi |
| O-9 | Support ko'rinishi (break-glass) | mijoz Owner'i panelda "supportga N soat ko'rish ruxsati" beradi → `co_breakglass` grant (db-schema §1): bitta tenant, faqat o'qish, faqat metadata, TTL ≤ 1 soat va o'zi tugaydi. Majburiy: sabab, step-up, tenant `audit_log` + Owner'ga xabar, barcha operatorlarga alert. Mijoz istalgan payt bekor qiladi | MVP: sukut bo'yicha **o'chiq**, kerak bo'lsa faqat CLI + runbook (M-11); UI — beta | odam (agentga break-glass berilmaydi) |
| O-10 | Veb-konsol | O-1…O-9 uchun brauzer UI, xuddi shu admin API ustida, xususiy tarmoqda | beta | odam |

**MVP minimumi = O-1, O-2, O-3, O-4, O-5, O-11 + `co-ops` CLI + operator ofisi (monitoring va release agentlari).** Qolgani beta. Support va billing agentlari MVP'da faqat o'qiydi va hisobot beradi.

Support kanali (BA): MVP'da panel ichidagi "Yordam" formasi (workspace_id, tarif va connector versiyasi o'zi qo'shiladi) va support@ email. Ikkalasi bitta ticket navbatiga tushadi, support agenti O-1 dan faqat metadata ko'radi. ToS'ga suiiste'mol bandi qo'shiladi (huquqshunos, Q5).

## 5. Chegaralar va xavfsizlik

### 5.1 Ma'lumot chegarasi
- Operator ko'radigan narsa = hub'da bor narsa: metadata (`architecture.md` §4 jadvali). Terminal, ruxsat va task matni hub'da saqlanmaydi, demak operatorga ham ko'rinmaydi. Bu konsolning emas, arxitekturaning xususiyati.
- `co_ops` `app.*` jadvallariga to'g'ridan-to'g'ri grant olmaydi. U faqat `ops.*` funksiyalari orqali agregat va metadata oladi. **P0 (security):** har SECURITY DEFINER funksiyada `REVOKE EXECUTE FROM PUBLIC` (Postgres'da sukut bo'yicha PUBLIC'da turadi, aks holda `co_app` ham chaqira oladi → tenantlararo sizish), `GRANT EXECUTE` faqat `co_ops` ga, `SET search_path = pg_catalog, ops`. Funksiyalar egasi — alohida NOLOGIN rol (superuser va BYPASSRLS emas), kerakli metadata ustunlariga ustun darajasidagi SELECT bilan. Tenant `audit_log` iga yozish ham shunday definer funksiya orqali, `co_ops` ga INSERT berilmaydi (aks holda istalgan tenant audit'ini soxtalashtiradi). Oladigan maydonlar: tenant id, nom, tarif, holat, sanoqlar, versiyalar, vaqtlar. Ofis va agent nomlari, branch nomi, email'lar — sukut bo'yicha yashirin (email faqat support grant yoki billing so'rovi bilan, audit'ga yoziladi).
- Break-glass (O-9) — yagona yo'l, u orqali tenant ichidagi metadata ko'rinadi (masalan, ofis nomlari). Faqat mijoz ruxsati bilan, faqat odamga.

### 5.2 Kirish
- Operatorlar mijoz akkauntlaridan to'liq alohida (`ops.operators`). Mijoz akkaunti operator bo'la olmaydi va aksincha.
- Login: device-code + TOTP (MVP). TOTP sharti: urinishlar limitlangan, bir kod qayta ishlatilmaydi, secret shifrlangan, recovery kodlar oflayn. WebAuthn — beta, avval break-glass step-up uchun. Sessiya ≤ 8 soat. Yozuvchi amal uchun ≤ 15 daqiqalik step-up.
- Token va log (security, 05.12): DB funksiyalari xom token oladi, xeshni ichida hisoblaydi (pass-the-hash yo'q). ops-server va runbook CLI DB'ga faqat parametrli so'rov (extended protocol) bilan murojaat qiladi, SQL'ga string interpolatsiya qilish taqiqlangan — buni lint yoki test tekshiradi (M-16b/c qabul mezoni). co_ops uchun parametrlar va statement loglari o'chiq (db-schema §9).
- Device-code fishingi: kod TTL ≤ 5 daqiqa, tasdiq faqat tailnet ichidan, tasdiq ekranida so'rov qayerdan kelgani (IP, qurilma nomi) ko'rinadi.
- Tarmoq: ops-server faqat xususiy tarmoqda (Tailscale yoki WireGuard), ommaviy DNS yozuvi yo'q. Beta veb-konsoli ham shu tarmoqda.
- Rollar: `ops-viewer` (o'qish), `ops-admin` (amallar), `ops-owner` (operatorlarni qo'shish, kill-switch). MVP'da 1–2 kishi, lekin rollar boshidan bor.

### 5.3 Agentlar (dogfooding xavfi)
- Har agentga alohida servis tokeni (umumiy emas). Scope: `ops:read` va `ops:propose`. Muddat ≤ 24 soat, avtomatik rotatsiya, Tailscale node identity'ga bog'langan (mTLS bo'lsa yanada yaxshi), bekor qilish ro'yxati bor. Rate-limit: o'qish N/daqiqa, taklif ≤ 10/soat. Javoblarda PII minimal, har chaqiruv audit'ga yoziladi.
- Agent yozuvchi amalni bajarmaydi, faqat **pending action** yaratadi (masalan "tenant X ni `suspended` qilish, dalil: …"). Odam `co-ops approve <id>` + TOTP bilan bajaradi. Sabab: support xati yoki mijoz ofis nomidagi matn (prompt injection) agent orqali tenantga ta'sir qila olmaydi. **P0 (security):** odam ko'rgan narsa aynan bajariladigan narsa — payload xeshi TOTP tasdig'iga bog'lanadi, maqsad tenant va amal ochiq ko'rsatiladi, agent yozgan "sabab" ishonchsiz deb belgilanadi ("tasdiqlashdan charchash" orqali injection o'tmasin).
- Agentga break-glass, kill-switch, operator boshqaruvi va email ko'rish berilmaydi.
- Operator ofisining o'zi uchun claude-office'ning yozish rejimi faqat lokal (bizning VM'da). Bulutdan yozish operator ofisi uchun ham o'chiq — hub buzilsa operator ofisi orqali admin API'ga yo'l ochilmasin.

### 5.4 Audit
- `ops.audit`: kim (operator yoki agent tokeni), nima, qaysi tenant, sabab yoki ticket, natija, IP, vaqt. Append-only: yozuv definer funksiya orqali, `co_ops` da UPDATE/DELETE/TRUNCATE yo'q, ops-server jadval egasi rolida ishlamaydi. Hash-zanjir (har yozuvda oldingisining xeshi) yoki tashqi (off-box) nusxa — buzilish ko'rinadi. Saqlash muddati — BA/huquqshunos (taklif 2 yil).
- Tenantga ta'sir qilgan amallar (muzlatish, ochish, token bekor qilish, support kirishi) shu tenantning `audit_log` iga ham yoziladi, Owner ko'radi.

## 6. Operator ofisi — tuzilishi

| Xodim (agent) | Vazifa | MVP / beta |
|---|---|---|
| monitoring | alert va metrikalarni o'qiydi, insident qaydini qoralaydi, odamga Telegram/email orqali chaqiruv | MVP |
| release | connector versiyalari taqsimoti, `min_connector_version` ni ko'tarish taklifi, reliz eslatmasi | MVP |
| support | murojaatlarni o'qiydi (email/forma), tenant holatini (O-1) tekshiradi, javob qoralaydi; yuborishni odam qiladi | beta (MVP'da faqat o'qish) |
| billing | M-9 webhook xatolari, grace tugayotgan tenantlar, oylik daromad/xarajat hisoboti | beta (MVP'da faqat o'qish) |

- Runner: bizning bitta VM (hub'dan alohida). Unda connector + Claude Code + `co-ops` CLI. Claude obunasi kompaniyaniki. Security talablari: tenant ma'lumoti va odam operatorlarning TOTP secret'lari VM'da yo'q; kirish faqat tailnet orqali (ommaviy SSH yo'q); DB'ga to'g'ridan-to'g'ri yo'l yo'q, faqat ops-server API; chiqish allowlist'da (faqat LLM API va ops-server); agentlar imtiyozsiz user'da; disk shifrlangan, avto-yangilanish yoqilgan, loglar off-box, VM koddan qayta quriladi.
- Ofis hub'ga oddiy tenant sifatida ulanadi: operatorlar uni hosted web'da ko'radi (dogfooding). Hub ishlamay qolsa — connector'ning lokal UI rejimi (Tailscale orqali). Insident paytida operator ofisi hub'ga bog'liq emas.
- Rol paketi `ops` (ADR-0029 formati): rollar, skill'lar, `co-ops` buyruqlari ro'yxati. Kelajakda bu paket mahsulotning o'zi bo'lishi mumkin ("SaaS'ni boshqaradigan ofis" shabloni) — product qarori, BA.

## 7. Baho va roadmap (PM uchun)

| ID | Ish | Kim | Kishi-kun | Bog'liq |
|---|---|---|---|---|
| M-16a | `ops` sxemasi, `co_ops` roli, SECURITY DEFINER funksiyalar (EXECUTE PUBLIC'dan olingan), `ops.audit` hash-zanjir, global sozlamalar, tenant `audit_log` ga yozish funksiyasi | database-architect → database-engineer | 2.5 | M-1 |
| M-16b | ops-server: admin API (O-1…O-5, O-11), pending action (payload xeshi), step-up, hub'ga signal (LISTEN/NOTIFY), hub tomonida `upgrade_required`, kill-switch, `suspended`/`paused` va ochiq WS'larni uzish, tizim banneri | backend (+ frontend banner) | 4.5 | M-2, M-3, M-16a |
| M-16c | `co-ops` CLI: device-code + TOTP login, o'qish, amallar, approve | backend-2 | 2 | M-16b |
| M-16d | Operator ofisi: VM, xususiy tarmoq, `ops` rol paketi (monitoring, release), runbook (kill-switch, break-glass SQL) | devops + SA | 2 | M-11, M-12 |
| M-16e | Security ko'rigi + QA (rol chegarasi, EXECUTE PUBLIC'da emas, agent tokeni, audit append-only, kill-switch, `suspended` da ochiq WS uzilishi testi) | security + QA | 2 | M-16a…d |
| | **MVP jami** | | **≈ 13** | birinchi pullik mijozdan oldin |
| B-10 | Veb-konsol (O-10), support ko'rinishi UI (O-9), foydalanish/xarajat (O-7), insidentlar (O-8), support/billing agentlariga pending action | frontend + backend | ≈ 15 | B-7, M-16 |

Roadmap'dagi joyi: M-16 — MVP oxirida, M-9 (billing, muzlatish manbasi) va M-11 (devops) bilan parallel, M-15 security ko'rigidan oldin. Kritik yo'lni uzaytirmaydi, chunki asosiy bog'liqlik devops (X-3). B-10 beta'da B-7 (audit UI) bilan birga.

## 8. BA va security inputi

- **BA (05.12):** to'lov o'tmasa muzlatish yo'q (product QM-6.3/6.4 — mening qoralamamdagi `billing` sababi bilan ziddiyat edi, BA varianti qabul qilindi). Holatlar: suiiste'mol → `suspended`, mijoz so'rovi → `paused`. Majburiy yangilanish ≥ 14 kun, teshikda darhol (faqat yozish bloklanadi). Owner audit'da muzlatish, ochish, pauza, break-glass va majburiy versiyani ko'radi; global kill-switch — banner va status sahifada. MVP'ga qo'shildi: tenant qidiruvi, holat sahifasi, tizim banneri, ToS suiiste'mol bandi. Hammasi O-1…O-11 ga kiritildi.
- **Security (05.12):** P0-a EXECUTE PUBLIC'dan olinadi + definer egasi alohida rol + tenant audit'ga faqat funksiya orqali (§5.1); P0-b `suspended` da ochiq WS darhol uziladi + test (O-3, M-16e); P0-c pending action payload xeshi TOTP'ga bog'lanadi, audit'da TRUNCATE yo'q, hash-zanjir yoki off-box (§5.3, §5.4); device-code fishingi (§5.2). Agent tokeni: har agentga alohida, `ops:read`/`ops:propose`, ≤ 24 soat, node identity. MVP'da TOTP yetarli, WebAuthn beta. Operator VM talablari (§6). Break-glass UI beta, MVP'da sukut bo'yicha o'chiq.

## 9. ADR-0030 qoralamasi

**ADR-0030 — SaaS operator boshqaruvi: yopiq admin API + operator ofisi (dogfooding)**
- Sana: 2026-12-05 · Holat: Qoralama (system-architect; team-lead/foydalanuvchi tasdig'i kutilmoqda)
- Kontekst: sotilgan ofislarni (tenantlarni) boshqarish kerak: ro'yxat, muzlatish, connector versiyasi, kill-switch, support, audit. Roadmap'da faqat DB break-glass bor edi. Foydalanuvchi g'oyasi: buni o'zimizning Claude office orqali boshqarish.
- Qaror: hub'da alohida `ops-server` (xususiy tarmoq, alohida `co_ops` roli, faqat SECURITY DEFINER metadata funksiyalari), alohida operator akkauntlari (TOTP majburiy, step-up), `co-ops` CLI. Operator ofisi — bizning VM'dagi Claude office, agentlari faqat `ops:read`; yozuvchi amal = agent taklifi + odam tasdig'i. Har amal `ops.audit` da, tenantga ta'sir qilgani tenant `audit_log` ida ham. Hub ops-server'ga bog'liq emas (sozlamalar DB'da). MVP: tenant qidiruvi va ro'yxati, `suspended`/`paused` holatlari (to'lov — M-9 grace → Free, operator muzlatmaydi), kill-switch + tizim banneri, min connector versiyasi (≥ 14 kun muhlat), audit. Veb-konsol, support UI va break-glass UI — beta (MVP'da break-glass sukut bo'yicha o'chiq).
- Rad etilgan: hub web'ida admin bayrog'i (mijoz bilan umumiy hujum yuzasi); tayyor admin vosita to'g'ridan-to'g'ri DB'ga (RLS va audit chetlab o'tiladi).
- Oqibat: roadmap'ga M-16 (≈ 13 kishi-kun) va B-10 (≈ 15). db-schema'ga `ops` sxemasi. Rol paketi `ops` (ADR-0029). Mijoz terminali va matni operatorga ham ko'rinmaydi (ADR-0028 §4). Rollback: ops-server'ni o'chirish mijozlarga ta'sir qilmaydi. Kill-switch runbook bo'yicha SQL'dan ishlaydi.

## 10. Ochiq savollar

1. (database-architect) `ops` sxemasi: operatorlar, sessiyalar, servis tokenlari, pending action'lar, `ops.audit`, `ops.settings`; `co_ops` funksiyalari ro'yxati. M-1b birinchi migratsiyasini bloklamaydi — 0002 sifatida.
2. (BA) Support SLA va javob vaqti; `suspended` matnining yakuniy varianti (ToS § raqami bilan, huquqshunos).
3. (BA/huquqshunos) `ops.audit` saqlash muddati (taklif 2 yil).
4. (foydalanuvchi) Operator ofisi uchun alohida Claude obunasi (kompaniya hisobi) va VM xarajati — hosting qarori (Q7) bilan birga.
5. (product) `ops` rol paketini keyinchalik mijozlarga shablon sifatida sotish.
