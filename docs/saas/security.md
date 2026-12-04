# SaaS xavfsizligi: tahdid modeli, MVP talablari, litsenziya auditi

Kim uchun: team-lead, system-architect, business-analyst, project-manager, backend/frontend · Muallif: security-engineer · Sana: 2026-12-05 · Holat: qoralama (SA arxitekturasi `docs/saas/architecture.md` hali yozilmoqda, quyidagi farazlar unga moslashtiriladi)

Asos: `main` a4a2054 (server/*, public/models/*, package-lock.json), oldingi ko'rik `docs/security-review.md` (2026-12-03). Hujjat tahlil va o'qishga asoslangan, kodga o'zgartirish kiritilmagan. Litsenziya bo'yicha xulosalar yuridik maslahat emas: tijoriy sotuvdan oldin huquqshunos tasdiqlashi kerak.

## 0. Farazlar (BA `docs/saas/product.md` bilan bir xil)

- **Connector** mijoz mashinasida ishlaydi (hozirgi `server/` + tmux/cpanel o'rnida) va bulutga faqat **chiquvchi WSS** ochadi. Kiruvchi port, Funnel yoki tunnel yo'q.
- **Bulut**: veb UI, akkaunt/billing va connector ↔ brauzer relay'i. Terminal matni va promptlar bulutda **saqlanmaydi**, faqat tranzitda o'tadi.
- Terminalga yozish va ruxsat (permission) javobi faqat Owner/Admin roli va 2FA bilan. Mehmon havolasi faqat o'qish uchun, muddatli, bekor qilinadi, terminalni ko'rsatmaydi.
- Mijozning Claude Code obunasi va kalitlari mijoz mashinasida qoladi. Bulut ularni ko'rmaydi va saqlamaydi.

## 1. Tahdid modeli

### 1.1 Himoya qilinadigan narsalar (qimmati bo'yicha)

1. **Mijoz mashinasida yozish huquqi.** `input`/`task`/ruxsat javobi amalda mijoz nomidan shell degani (C1 hodisasida aynan shu ochilgan edi). Eng qimmat aktiv.
2. **Terminal/pane matni va promptlar.** Ichida mijoz kodi, `.env`/kalitlar, ichki URL'lar bo'lishi mumkin.
3. **Metadata.** Papka yo'llari, branch va sessiya nomlari, agent buyruqlari, bildirishnomalar.
4. **Hisoblar:** foydalanuvchi sessiyasi, qurilma (connector) tokeni, mehmon havolalari.
5. **Billing va tenant ma'lumotlari.**

### 1.2 Ishonch chegaralari

brauzer ↔ bulut · bulut ↔ connector · connector ↔ tmux/claude (lokal) · tenant ↔ tenant · egasi ↔ mehmon · bulut operatori ↔ mijoz ma'lumoti.

### 1.3 Tahdidlar

| ID | Tahdid | Ta'sir | Asosiy chora |
|---|---|---|---|
| T1 | **Bulut buziladi yoki ichki xodim suiiste'mol qiladi.** Relay barcha connector'larga buyruq yubora oladi. | Barcha mijozlar mashinasida bir vaqtda shell (fleet RCE) — eng og'ir stsenariy | Connector sukut bo'yicha **faqat o'qiydi**. Yozish mijoz mashinasida lokal yoqiladi. Buyruqlar qat'iy sxemada (faqat cp-* pane, `exec` yo'q). Beta'da yozish buyruqlari brauzerdagi qurilma kaliti bilan imzolanadi va connector imzoni tekshiradi, shunda bulut o'zi buyruq yasay olmaydi |
| T2 | **Terminal matni bulutga chiqadi** (relay, log, crash dump, APM) | Mijoz kodi va sirlari oqib chiqadi, GDPR/shartnoma buziladi | Saqlamaslik va log'ga yozmaslik (log redaction). Terminal mirror opt-in. "Faqat holat" rejimi. Connector'da sir pattern'larini yashirish (beta). E2E shifrlash (beta, brauzer ↔ connector) |
| T3 | **Tenant izolyatsiyasi buziladi:** IDOR (office/session/pane id almashtiriladi), WS routing xatosi, kesh yoki pub/sub kalitlari to'qnashadi | Boshqa mijoz terminalini o'qish yoki unga yozish | `tenant_id` faqat server tomonida, sessiya yoki qurilma tokenidan olinadi, klientdan hech qachon olinmaydi. Hozirgi nomlar (`cp-*` sessiya, `%N` pane) global va tenantlar orasida to'qnashadi, shuning uchun routing kaliti `(tenant, device, pane)` bo'ladi. DB'da `tenant_id` va RLS. CI'da ikki tenant o'rtasida kesishma testi |
| T4 | **Auth/token:** parol tanlash, sessiya o'g'irlash, CSRF, muddatsiz token | Hisob egallanadi va undan T1/T2 | Akkaunt (argon2id yoki OIDC), Owner/Admin uchun TOTP 2FA. Cookie `Secure; HttpOnly; SameSite`. CSRF token. Login rate-limit atomik bo'lsin (M4 saboq: hisob so'rov boshida oshiriladi). Hozirgi muddatsiz egasi tokeni modeli SaaS'ga o'tmaydi |
| T5 | **Qurilma (connector) tokeni** o'g'irlanadi yoki loglarga tushadi | Hujumchi soxta connector ulaydi: egasiga soxta holat va ruxsat so'rovlari ko'rsatadi (fishing) yoki matnni tutib qoladi | Device-code oqimi (RFC 8628). DB'da faqat xesh. Scope (read/write), bekor qilish UI, "oxirgi ko'rilgan" vaqt va IP, rotatsiya. Token fayli `0600`, symlink emas (`owner.js` dagi `readToken` yondashuvi) |
| T6 | **Mehmon havolasi** sizib chiqadi: Referer, log, chat tarixi, qidiruv indeksi | Begona odam ofisni ko'radi | ≥128 bit tasodifiy, muddat (sukut 24 soat), bekor qilinadi. Faqat holat, terminal yo'q, yozish yo'q. Token URL fragmentida yoki bir martalik kodda keladi, keyin cookie'ga almashtiriladi (hozirgi `owner.js` kod oqimi kabi). `Referrer-Policy: no-referrer`, `noindex`. Har ochilish auditga yoziladi |
| T7 | **WS:** CSWSH, sxemasiz xabar, katta kadr, flood, tenant'siz obuna | Begona sayt orqali ulanish, DoS, ma'lumot oqishi | Upgrade paytida auth (cookie + qo'shimcha token). Origin aniq allowlist bo'yicha. Sxema validatsiyasi (`ws-validate.js` asos bo'ladi), kadr o'lchami va rate limit. Obuna faqat o'z tenanti ichida. `verifyClient` throw qilmaydi (M2 saboq) |
| T8 | **Agent ↔ bulut kanali:** MITM, replay, soxta bulut, connector yangilanishi orqali supply-chain hujumi | T1 bilan teng | Faqat TLS 1.2+ (WSS), sertifikat tekshiriladi. Xabarlarda `seq`/nonce, replay rad etiladi. Connector relizlari imzolanadi (minisign/Sigstore) va checksum bilan tarqatiladi. Auto-update faqat imzo tekshiruvidan keyin. Connector root huquqisiz ishlaydi |
| T9 | **XSS / prompt injection:** terminal matni, agent chiqishi yoki bildirishnoma UI'da HTML sifatida chiqadi. Begona odam agentga task yozadi | Sessiya o'g'irlanadi va T1. Mijoz repo'siga zararli o'zgartirish kiradi | CSP `enforce` (hozir `report`/`enforce` tanlanadi), HSTS. Matn faqat `textContent`/xterm orqali chiqadi. Task yuborish faqat Owner/Admin va 2FA bilan |
| T10 | **Abuse/DoS:** spam akkauntlar, relay trafigi, tekin tarifni suiiste'mol qilish | Xarajat, boshqa tenantlar sekinlashadi | Har tenant uchun kvota (ulanish, bayt/s, sessiya). Ro'yxatdan o'tishda email tasdiqlash. Login va mehmon so'rovlari uchun global limit |
| T11 | **Operatsion sirlar:** Stripe, DB, imzo kaliti va JWT kaliti repo, log yoki CI'ga tushadi | To'liq buzilish | Secret manager yoki KMS. CI'da gitleaks. Loglarda PII va terminal matni yo'q. Backup shifrlanadi |
| T12 | **Bitta tenant ichida ko'p foydalanuvchi:** Member Owner huquqini oladi | Ichki suiiste'mol | Rollar: Owner/Admin/Member/Viewer. Har yozish va ruxsat javobi auditga yoziladi (kim, qachon, qaysi pane; matnsiz) |

### 1.4 Hozirgi koddan nima o'tadi, nima o'tmaydi

- **O'tadi:** `timingSafeEqual` taqqoslashlari, HttpOnly/SameSite cookie, CSP hash'lari, `ws-validate.js`, `authorizePane`/`isOfficePane` (pane allowlist), mehmon auditi (`guest-audit.js`), `exec.js` dagi `execFile` (shell yo'q).
- **O'tmaydi:** `isLocalRequest`/Host/proxy-guard (bulutda hamma narsa proxy ortida), yagona egasi tokeni fayli, mehmon paroli. Bular SaaS'da akkaunt, qurilma tokeni va havola modeli bilan almashtiriladi. C1 saboqi: egasi rejimi hech qachon tunnel/Funnel orqali tashqariga chiqmaydi. SaaS'da connector'ning lokal HTTP porti umuman bo'lmasligi ma'qul.

## 2. MVP uchun majburiy xavfsizlik talablari

P0 — MVP (birinchi to'lovchi mijoz)dan oldin shart. P1 — ochiq beta'dan oldin. P2 — 1.0 gacha.

**P0**
1. Connector sukut bo'yicha faqat o'qiydi. Yozish (`input`/`task`/ruxsat javobi) mijoz mashinasida lokal flag bilan yoqiladi, faqat cp-* pane'lar uchun. Bulut ixtiyoriy buyruq yoki `exec` yubora olmaydi, buyruq turlari qat'iy allowlist.
2. Tenant izolyatsiyasi: `tenant_id` faqat server tomonida aniqlanadi. Barcha so'rovlar tenant bo'yicha filtrlanadi (RLS). Routing kaliti `(tenant, device, pane)`. Kesishma avtotesti CI'da.
3. Auth: akkaunt (argon2id yoki OIDC Google/GitHub). Owner/Admin uchun 2FA (yozish va ruxsat javobi uchun majburiy). Xavfsiz cookie va CSRF. Atomik login rate-limit (IP va akkaunt bo'yicha).
4. Qurilma tokeni: device-code oqimi, DB'da faqat xesh, scope, bekor qilish UI, rotatsiya.
5. Terminal matni va promptlar bulutda saqlanmaydi va log'ga yozilmaydi. Log redaction, APM/crash dump'dan ham chiqariladi. Maxfiylik siyosatida aniq yoziladi.
6. WS: faqat TLS. Upgrade'da auth, Origin allowlist, sxema validatsiyasi, o'lcham va rate limit, obuna faqat o'z tenanti ichida.
7. Mehmon havolasi: ≥128 bit, muddatli, bekor qilinadi, faqat holat ko'rsatadi, auditga yoziladi, `no-referrer`.
8. CSP `enforce`, HSTS, standart xavfsizlik sarlavhalari. XSS testlari (bildirishnoma, nomlar, terminal).
9. Sirlar secret manager'da. CI'da gitleaks va `npm audit`. Loglarda sir yo'q.
10. Connector relizlari imzolangan va checksum bilan. Auto-update imzo tekshiruvidan keyin.
11. Minimal audit: login/fail, qurilma ulash va bekor qilish, mehmon havolasini yaratish va ochish, yozish buyruqlari (matnsiz).
12. **Litsenziya bloker:** OW personajlari (Ready Player Me asosi) tijoriy build'ga kirmaydi (3-bo'lim). Credits/atributsiya sahifasi va `THIRD_PARTY_NOTICES`.

**P1 (beta)**
- Terminal mirror uchun E2E shifrlash (brauzer ↔ connector, bulut faqat shifrlangan baytlarni ko'radi) yoki u tayyor bo'lguncha mirror o'chiq ("faqat holat").
- Yozish buyruqlarini brauzerdagi qurilma kaliti (WebCrypto) bilan imzolash, connector tekshiradi (T1 ning to'liq yechimi).
- Connector'da sir pattern'larini yashirish (AWS/GitHub/`sk-ant-`/private key va h.k.).
- Rollar: Admin/Member/Viewer. Tenant kvotalari va DoS himoyasi.
- `security.txt` va vulnerability disclosure jarayoni. Incident response runbook. Shifrlangan backup.
- Beta oxirida tashqi pentest.

**P2 (1.0)**
- SSO/SAML (Team), audit log eksporti, avtomatik kalit rotatsiyasi, data residency, bug bounty, SOC 2 tayyorgarligi.

## 3. Litsenziya auditi (tijoriy SaaS)

Tekshirilgan: `public/models/**` (LICENSE.txt fayllari va GLB ichidagi mesh/node nomlari), `public/vendor/fonts`, `package-lock.json` (runtime), `tools/assets/package.json` (dev pipeline), `public/icons.svg`. Repo hozir **private** (GitHub).

| Asset | Joy | Litsenziya | Tijoriy SaaS'da | Xavf | Taklif |
|---|---|---|---|---|---|
| Quaternius Universal Base Characters + Universal Animation Library | `public/models/*.glb`, `public/models/humans/` | CC0 1.0 | Ha | Past | Saqlanadi. Yuklab olingan sana, manba va sha256 qayd etilsin (isbot uchun) |
| Kenney Furniture Pack | `public/models/furniture/` (35 ta) | CC0 1.0 | Ha | Past | Saqlanadi. Asl `License.txt` bor |
| **Fab "Office Worker 1/2/3/6 – Animated"** (Tony Flanagan) | `public/models/ow/` | Fab'da "CC BY 4.0" deb belgilangan | **Yo'q, hozircha** | **Yuqori (bloker)** | Pastga qarang |
| Fab qurilmalari (computerScreen/Keyboard/Mouse, OW2 stolidan) | `public/models/furniture/` | CC BY 4.0 (muallif belgilagan) | Ehtimol ha | O'rta | Kelib chiqishi tekshirilmagan (xuddi shu muallif va zip). Kenney paketidagi CC0 analoglari (computerScreen/Keyboard/Mouse) bilan almashtirish arzon, tavsiya etiladi |
| Inter, JetBrains Mono (fontsource subset) | `public/vendor/fonts/` | SIL OFL 1.1 | Ha (veb'ga joylash mumkin, shriftni alohida sotish taqiqlangan) | Past | `OFL.txt` bor, credits'da ko'rsatilsin |
| three 0.171.0, ws 8.23.1, @xterm/xterm 6.0.0 | runtime npm (tranzitiv bog'liqlik yo'q) | MIT | Ha | Past | `THIRD_PARTY_NOTICES` ga copyright matnlari qo'shilsin (MIT talabi) |
| @gltf-transform/*, gltfpack, meshoptimizer | `tools/assets` (faqat dev, runtime'ga kirmaydi) | MIT (deb bilinadi; `node_modules` o'rnatilmagan, fayldan tekshirilmadi) | Ha | Past | Runtime'ga kirmaydi, notice shart emas |
| Ikonlar | `public/icons.svg` | O'zimiz chizgan | Ha | Past | — |
| Microsoft Rocketbox | — | — | — | — | Repoda topilmadi |

### 3.1 Office Worker personajlari — nima uchun bloker

- GLB va build skriptlarida **`Wolf3D_*`** mesh nomlari bor (`tools/assets/blender/ow_build.py:40,138`, `ow_morphs_dump.py` — "RPM boshi"). Bu personajlar **Ready Player Me** avatarlari ekanini ko'rsatadi (bosh, ko'z, tish, kiyim).
- Ready Player Me shartlari: avatarning intellektual mulki RPM'ga tegishli. Saytdan eksport qilingan avatar faqat **shaxsiy, notijoriy** foydalanish uchun (hujjatlarda CC BY-NC-SA 4.0). Tijoriy foydalanish faqat ro'yxatdan o'tgan Partner sifatida mumkin edi. Muallif RPM qismiga CC BY qo'ya olmaydi, shuning uchun Fab'dagi CC BY bizga shu qismga huquq **bermaydi**.
- RPM 2026-01-31 da yopilgan (Netflix sotib olgan). Partner litsenziyasini olishning amaliy yo'li qolmagan.
- Rig va animatsiya Mixamo'dan (`mixamorig:` prefiksi). Adobe shartlari Mixamo'ni loyiha ichida tijoriy ishlatishga ruxsat beradi, lekin xom personaj va animatsiya fayllarini tarqatishni taqiqlaydi. Litsenziya Adobe ID egasiga (muallifga) berilgan, bizga o'tishi noaniq. Veb ilovada GLB ochiq yuklab olinadi, bu "xom faylni tarqatish"ga yaqin. Xavf o'rta.
- **Taklif (tavsiya etilgani birinchi):**
  1. SaaS/tijoriy build'da sukut personaj **Quaternius UBC** (CC0). Fallback allaqachon bor (`?ow=0`). OW fayllari tijoriy artefakt/deploy'ga kirmasin.
  2. Personajlarni buyurtma qilish yoki o'zimiz yaratish: CC0 yoki eksklyuziv tijoriy litsenziya, RPM va Mixamo'siz. Animatsiya Quaternius UAL (CC0) dan.
  3. Muallifdan yozma tijoriy ruxsat olish. Bu RPM qismini baribir hal qilmaydi, faqat uning o'z ishlari uchun yaraydi.
- Ochiq kodga chiqarish rejasi bor: repo public qilinsa, git tarixidagi OW GLB'lar ham tarqatilgan bo'ladi. Ommaga ochishdan oldin tarixni tozalash yoki yangi toza repo kerak (foydalanuvchi qarori).

### 3.2 Asset bo'lmagan huquqiy xavflar (huquqshunosga)

- **Mahsulot nomi:** "Claude" — Anthropic savdo belgisi. Tijoriy mahsulot nomida (claude-office) ishlatish uchun brend qoidalarini tekshirish yoki nomni o'zgartirish kerak.
- **Anthropic shartlari:** mijozning Claude Code sessiyalarini uchinchi tomon UI orqali boshqarish va kuzatish shartlarga zid emasligi tekshirilsin (obuna mijozniki, kalit mijoz mashinasida qoladi — §0).

## 4. Jadval (PM roadmap uchun)

| Talab yoki xavf | Qaysi bosqichdan oldin | Daraja | Baho (kun) | Egasi |
|---|---|---|---|---|
| Connector faqat o'qiydi, yozish lokal flag + buyruq allowlist | MVP | Critical | 2 | backend |
| Tenant izolyatsiyasi (server-side tenant_id, RLS, routing kaliti, kesishma testi) | MVP | Critical | 4 | backend + database-architect |
| Akkaunt auth + 2FA + CSRF + atomik rate-limit | MVP | Critical | 5 | backend + frontend |
| Qurilma tokeni (device-code, xesh, scope, bekor qilish) | MVP | High | 3 | backend + frontend |
| Terminal matni saqlanmaydi, log redaction | MVP | High | 1.5 | backend |
| WS auth, Origin, sxema, limitlar, tenant obunasi | MVP | High | 2 | backend |
| Mehmon havolasi (muddat, bekor qilish, faqat holat, audit) | MVP | High | 2 | backend + frontend |
| CSP enforce, HSTS, xavfsizlik sarlavhalari, XSS testlari | MVP | Medium | 1 | frontend + QA |
| Secret manager, gitleaks + `npm audit` CI'da | MVP | High | 1 | devops |
| Imzolangan connector relizlari va auto-update | MVP | High | 2 | devops |
| Minimal audit log | MVP | Medium | 1.5 | backend |
| OW personajlarini tijoriy build'dan chiqarish (UBC sukut), Fab qurilmalarini Kenney bilan almashtirish | MVP | Critical (huquqiy) | 1 | technical-artist |
| Credits sahifasi + `THIRD_PARTY_NOTICES` | MVP | Medium | 0.5 | frontend |
| E2E terminal mirror yoki mirror o'chiq | Beta | High | 5 | backend + frontend |
| Yozish buyruqlarini imzolash (WebCrypto) | Beta | High | 3 | backend + frontend |
| Connector'da sir pattern'larini yashirish | Beta | Medium | 2 | backend |
| Rollar va tenant kvotalari | Beta | Medium | 3 | backend |
| security.txt, IR runbook, shifrlangan backup | Beta | Medium | 1.5 | devops + security |
| Tashqi pentest | Beta | High | 5–10 (tashqi) | security (tashkil qiladi) |
| SSO/SAML, audit eksport, kalit rotatsiyasi, SOC 2 | 1.0 | Medium | 10+ | backend + devops |

Bahoda ko'rib chiqish va test ham hisobga olingan. Arxitektura yakunlangach ±50%.

## 5. Foydalanuvchi qarori kerak

1. **OW personajlari:** tijoriy versiyada UBC sukut bo'yicha (tavsiya), buyurtma personaj (byudjet) yoki muallif bilan muzokara.
2. **Mahsulot nomi** ("Claude" savdo belgisi) va huquqshunos bilan Anthropic shartlarini tekshirish.
3. **Terminal matni bulutdan o'tadimi:** MVP faqat holat bilan, mirror E2E bilan beta'da (tavsiya) yoki MVP'da ochiq tranzit (saqlanmaydi, lekin bulut ko'radi).
4. **MVP'da bulutdan yozish** (input/task/ruxsat javobi) bo'ladimi yoki faqat kuzatish.
5. **Git tarixi:** repo ommaga ochilsa OW assetlari tarixdan tozalanadimi (`filter-repo`, qaytarib bo'lmaydi) yoki yangi toza repo ochiladimi.
6. **Hosting va ma'lumot joylashuvi** (region, provayder), **tashqi pentest byudjeti**.

## Manbalar

- Ready Player Me Terms of Use — https://readyplayer.me/terms
- Ready Player Me FAQ (avatar litsenziyasi CC BY-NC-SA 4.0, Partner) — https://docs.readyplayer.me/ready-player-me/faq
- Netflix RPM'ni sotib olgani — https://variety.com/2025/digital/news/netflix-acquires-ready-player-me-games-avatar-creation-1236612915/
- RPM 2026-01-31 da yopilgani — https://en.wikipedia.org/wiki/Ready_Player_Me
- Mixamo FAQ — https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html
- Mixamo tarqatish cheklovlari (ikkilamchi manba) — https://www.licenseorg.com/guide/3d-assets/mixamo
- CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/
