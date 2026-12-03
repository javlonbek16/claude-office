# Open source tayyorlik auditi

Sana: 2026-12-03 · Muallif: security-engineer · Holat: faqat hisobot (tarix qayta yozilmagan, repo public qilinmagan).

Ko'lam: `main` (0822a59) dagi joriy fayllar va **butun git tarixi**: 174 lokal branch, 85 remote branch, 5 teg,
600 commit, 1453 noyob blob (1282 tasi matn). Usul: barcha blob'larni chiqarib, regex bilan skanerlash (secret,
yo'llar, email, kompaniya nomlari, Jira kalitlari, IP/domenlar), commit metadata va xabarlari, `npm audit`,
lock-fayllardagi litsenziyalar, asset LICENSE fayllari. gitleaks/trufflehog o'rnatilmagan — ommaga ochishdan
oldin ulardan biri bilan qayta tekshirish tavsiya etiladi (pastda, 6-bo'lim).

## Xulosa

| # | Daraja | Topilma | Tavsiya |
|---|---|---|---|
| S1 | **Yuqori** | `ws@8.22.2` — GHSA-37g9-w4hg-h9qr (pong javoblari bilan xotira tugashi, DoS) | `npm audit fix`, hozir (open source'dan qat'i nazar) |
| P1 | O'rta | Kompaniya izlari: "ISHONCH IT" logotipi sahnada, ichki repo/ofis nomlari, `DEV-5662` | parametrga chiqarish / neytral demo nomlar |
| P2 | O'rta | Skrinshotlarda ichki ofis nomlari va logotip (44 rasm HEAD'da, 38 tarixda) | qayta suratga olish yoki olib tashlash |
| P3 | O'rta | `cp-javlonbek` kodda qattiq yozilgan (xavfsizlik nazorati) | konfiguratsiyaga chiqarish |
| P4 | Past | `/home/everlast/...` yo'llari (13 fayl HEAD'da, 3 fayl faqat tarixda), hostname `matrix` | `~` / `$HOME` / misol yo'l |
| P5 | Past | Commit muallif email'i; 3 commit muallifi `noreply@anthropic.com` | foydalanuvchi qarori (pastda) |
| P6 | Past | Ichki jarayon hujjatlari (`docs/tasks`, `docs/qa`, `docs/production`, `docs/security-review.md`) | saralash |
| L1 | — | Runtime npm: faqat MIT; asset'lar CC0; shriftlar OFL-1.1 | litsenziya bo'yicha to'siq yo'q |
| H1 | — | **Haqiqiy secret topilmadi** (token, parol, kalit, cookie, .env, PEM) — HEAD'da ham, tarixda ham | tarixni secret uchun tozalash shart emas |

Tarixni qayta yozish (filter-repo) faqat P1/P2/P4/P5 ni tarixdan ham yo'qotish kerak bo'lsa zarur. Secret sababli emas.
Eng oddiy yo'l — pastdagi 7-bo'limdagi "B varianti" (yangi toza repo).

## 1. Secret'lar (H1)

Topilmadi. Tekshirilgan naqshlar: `-----BEGIN ... PRIVATE KEY`, `ghp_/gho_/glpat-/sk-/AKIA/xox`, `api_key|secret|password|token|cookie|bearer = <qiymat>`,
`.env*`, `*.pem`, `*.key`, `id_rsa`, `*.sqlite`, `*.log` fayl nomlari (tarixdagi 628 yo'lning hammasi).

Topilgan "parol"larning hammasi test fixture'lari — ommaga chiqishi xavfsiz:

- `test/server/http.test.js`, `owner.test.js`, `csp.test.js`, `health.test.js` — `parol-1234567`
- `test/server/local-only.test.js` — `abcdefghijkl`
- `test/deploy/harness.js` — `deploy-test-secret-pw`
- `test/server/log.test.js` — `s3cr3t-value-123` (redaksiya testi)
- `server/config.js:20` — `OFFICE_PASSWORD` faqat env'dan, standart qiymat yo'q, < 10 belgi bo'lsa mehmon rejimi ishga tushmaydi (yaxshi).
- Egasi tokeni `~/.config/cpanel/office-owner.token` dan o'qiladi, repoda yo'q.

Commit xabarlarida ham token/parol qiymati yo'q (faqat mexanizm tavsifi).

## 2. Shaxsiy ma'lumot

### P4. Uy papkasi yo'llari va hostname

HEAD'da `/home/everlast/...`:

- `public/src/ui3/dev/permit-fixtures.js:3,4,5,13,39,45,68`
- `public/src/ui3/dev/fixtures.js:16,66`
- `public/src/ui3/dev/harness.js:74`
- `test/client/pure.test.js:55,62,72`
- `tools/qa/measure.js:15`
- `design/labels-compact.md:10,102`, `design/screens.md:140`, `design/mockup/components.html:136`, `design/mockup/open-office.html:52`
- `docs/security-review.md:339`

Faqat tarixda: `tools/perf/measure.js`, `tools/perf/scene.js`, `tools/qa/close-office-ui.js`.

Hostname: hujjatlarda `matrix.example.ts.net` (tailnet nomi `example` bilan almashtirilgan, lekin `matrix` — haqiqiy mashina nomi).
Tailnet domeni, Telegram ID, telefon raqami, ichki IP — **topilmadi** (testlardagi `1.2.3.4`, `10.0.0.x`, `203.0.113.7` — misol manzillar).

Xavf: past (foydalanuvchi nomi va mashina nomi ochiladi). Tavsiya: fixture'larda `/home/user/...`; test va asboblarda `os.homedir()`;
hujjatlarda `~/...` va `<host>.<tailnet>.ts.net`. Tarixni shu sabab bilan tozalash shart emas.

### P5. Commit metadata

- Barcha 597 commit muallifi: `Javlonbek` / `Javlonbek Nematov` va shaxsiy gmail manzili (`n***16@gmail.com`). Public qilinganda email hammaga ko'rinadi.
- 3 commit (`af71e4d`, `5a1b82a`, `b5aa03f`) muallifi `claude-office <noreply@anthropic.com>` — Anthropic manzili noto'g'ri muallif sifatida.
- Commit xabarlarida email, telefon, kompaniya nomi yo'q.

Tavsiya (foydalanuvchi qarori): email'ni GitHub `ID+username@users.noreply.github.com` ga almashtirish faqat tarixni qayta yozish
(`git filter-repo --mailmap`) bilan mumkin. `.mailmap` faqat ko'rinishni o'zgartiradi, asl email baribir obyektlarda qoladi.
Agar email ochilishi muammo bo'lmasa, hech narsa qilmaslik ham mumkin. Kelajakdagi commitlar uchun: `git config user.email <noreply>`.

### Ism

"Javlonbek" ism sifatida `docs/architecture.md`, `docs/security-review.md`, `docs/release-notes-*.md`, `design/close-office.md` va boshqalarda
mahsulot egasi sifatida uchraydi. Bu muallif ismi — odatiy hol; olib tashlash shart emas (P3 dagi kod qismidan tashqari).

## 3. Kompaniya izlari (P1, P2, P3)

### P1. Kod va hujjatlar

| Joy | Nima |
|---|---|
| `public/src/scene/world/textures.js:112`, `public/src/scene/legacy/office3d.js:725` | Sahnadagi devor logotipi: `"ISHONCH IT"` |
| `docs/scene-plan.md:98` | ISHONCH IT logotipi tavsifi |
| `public/src/ui3/dev/fixtures.js:22,48,58,112–123,139,162` | Ichki ofis/repo nomlari: `cp-auth-service`, `cp-mms`, `cp-oos-service`, `cp-warehouse-backend`, `cp-chatbot-product`, branch `release/2.4`, `fix/stock-sync` |
| `public/src/ui3/dev/fixtures.js:139`, `design/qa-fe2-harness.md:79,88` | `cp-ishonch-savdo-warehouse-backend-integration-service-v2-pilot` |
| `design/mockup/open-office.html:52` | `/home/everlast/Desktop/ishonchsale/auth-service` (GitLab guruh nomi) |
| `design/mockup/open-office.html:25`, `public/src/ui3/dev/fixtures.js:205` | Jira kaliti `DEV-5662 — KM ishlari hisoboti` |
| `public/src/ui3/dev/harness.js:74`, `public/src/core/demo.js:4` | `warehouse-backend`, `mms` |
| `design/mockup/assets/shell.js:22,24`, `design/mockup/*.html`, `design/screens.md`, `design/design-system.md:179`, `design/guest-mode.md:83` | `mms`, `warehouse-backend` |

Tarixda qo'shimcha: `public/index.html`, `public/office.js`, `public/office3d.js`, `prototype/scene.js` (eski versiyalar: `ishonchsale`, `warehouse-backend`, `ISHONCH`).

Eslatma: `ishonchli` / `ishonchsiz` (o'zbekcha "trusted/untrusted", `server/auth.js`, `server/ws.js`, `server/security.js` va testlarda) —
oddiy so'z, kompaniya izi emas; tegish shart emas.

Ichki URL/host (`gitlab.ishonchdev.uz`, `atlassian.net`), GitLab tokenlari, `teampulse`, `kpi_calc` — **topilmadi**.

Xavf: o'rta — ichki xizmatlar xaritasi (auth-service, mms, oos, warehouse integratsiyasi) va brend kompaniyaga tegishli.
Tavsiya: logotip matnini konfiguratsiyaga chiqarish (masalan `OFFICE_BRAND`, standart — `Claude Office` yoki bo'sh);
fixture/mockup'larda neytral nomlar (`cp-api`, `cp-web`, `cp-billing`, `ACME-123`). Kompaniyaning ochiq tarqatishga
roziligi kerakmi — foydalanuvchi va kompaniya qarori (loyiha shaxsiy deb belgilangan, lekin kompaniya brendi bor).

### P2. Skrinshotlar

HEAD'da 44 rasm (`docs/production/screenshots/**` 26, `prototype/shots/` 9, `design/audit/` 6, `design/mockup/assets` 3), tarixda 38 noyob yo'l.
Masalan `design/audit/01-ofis-umumiy.jpg` da: tablar `auth-service · chatbot-product · javlonbek · mms · oos-service · warehouse-backend`,
`SendMessage warehouse-backend…` va devorda ISHONCH IT logotipi aniq ko'rinadi. Rasm ichini regex topa olmaydi — qolganlari ham shunday deb hisoblang.

Tavsiya: P1 tuzatilgach demo-rejimda qayta suratga olish; ichki jarayon skrinshotlarini (`docs/production`) repodan chiqarish.
Ular tarixda ham qoladi — to'liq yo'qotish faqat 7-bo'limdagi A/B variant bilan.

### P3. `cp-javlonbek` kodda

- `server/office-close.js:11` — `const PERSONAL_OFFICE = "cp-javlonbek"` (bu ofisni yopib bo'lmaydi)
- `tools/deploy.sh:226` — mehmon ofislari ro'yxatida `cp-javlonbek` taqiqlangan
- testlar: `test/deploy/harness.js:225`, `test/server/close-office.test.js`, `test/deploy/guest.test.js`

Bu xavfsizlik nazorati: boshqa foydalanuvchida bu nom yo'q, demak uning shaxsiy ofisi himoyasiz qoladi.
Tavsiya: `OFFICE_PROTECTED_SESSIONS` (vergul bilan ro'yxat) kabi konfiguratsiya; standart — bo'sh yoki cpanel'dan o'qiladi.
Sizning o'rnatishda env orqali `cp-javlonbek` beriladi. Egasi: backend-developer.

## 4. Litsenziyalar (L1)

### npm

- Runtime (`package-lock.json`): `three` (MIT), `ws` (MIT), `@xterm/xterm` (MIT) — hammasi MIT. `three` brauzerga `/vendor/three/` orqali
  `node_modules` dan beriladi (repoda nusxa yo'q). MIT nusxasi tarqatilganda LICENSE matni saqlanishi kerak — `node_modules` ichida bor.
- Offline asbob (`tools/assets/package-lock.json`, runtime'ga kirmaydi): MIT 19, Apache-2.0 14, ISC, 0BSD va `sharp` ning
  `@img/sharp-libvips-*` paketlari — **LGPL-3.0-or-later**. Ular repoga kiritilmagan, `npm install` bilan alohida keladi va
  dinamik bog'lanadi — MIT/Apache loyiha uchun to'siq emas. Faqat libvips binarlarini repoga yoki relizga qo'shmang.

### 3D asset'lar va shriftlar

| Asset | Manba | Litsenziya | Ochiq tarqatish |
|---|---|---|---|
| `public/models/furniture/*` (38 GLB), `tools/assets/src/kenney-furniture/` | Kenney Furniture Pack 1.0 (opengameart.org/content/furniture-kit) | CC0 1.0 (asl `License.txt` repoda) | ruxsat, atributsiya ixtiyoriy |
| `public/models/{male,female,hair,anims}.glb`, `public/models/humans/*`, `tools/assets/src/humans/` | Quaternius Universal Base Characters [Standard] + Universal Animation Library [Standard] | CC0 1.0 | ruxsat |
| `prototype/models/*` (faqat tarixda) | Kenney Furniture Pack | CC0 | ruxsat |
| `public/vendor/fonts/InterVariable.woff2`, `JetBrainsMono-Variable.woff2` | @fontsource-variable 5.3.0 | SIL OFL 1.1 (`OFL.txt` repoda) | ruxsat; shriftni alohida sotish mumkin emas, OFL.txt yonida qolsin |

Mixamo, Sketchfab, Synty, Ready Player Me yoki boshqa cheklovli asset izlari yo'q (tarixda ham).
Kichik tavsiya: Quaternius uchun asl litsenziya matni/sahifa havolasi va arxiv sha256 qo'shilsin (Kenney uchun bor, Quaternius uchun
faqat qisqa izoh). Atributsiya majburiy emas, lekin `NOTICE`/`CREDITS` faylida Kenney va Quaternius'ni eslatish yaxshi odat.

### Nom

"Claude" — Anthropic'ning savdo belgisi. `claude-office` nomi bilan ochiq loyiha chiqarishdan oldin Anthropic brend qoidalarini
ko'rib chiqing; README'da "Anthropic bilan bog'liq emas" (unofficial) eslatmasi qo'shilsin. Qaror foydalanuvchida.

### Loyiha litsenziyasi: MIT yoki Apache-2.0 (qaror foydalanuvchida)

Ikkalasi ham ruxsat beruvchi va barcha dependency/asset'lar bilan mos.

| | MIT | Apache-2.0 |
|---|---|---|
| Hajm | juda qisqa | uzun |
| Patent | aniq aytilmagan | hissa qo'shuvchilar patent litsenziyasi beradi; patent da'vo qilgan kishi litsenziyani yo'qotadi |
| O'zgartirishlarni belgilash | talab yo'q | o'zgartirilgan fayllarda belgi talab qilinadi |
| NOTICE fayli | yo'q | bo'lsa saqlanishi shart |
| Savdo belgisi | aytilmagan | savdo belgisidan foydalanish huquqi berilmaydi (aniq) |
| Ekotizim | three.js, ws, xterm — MIT | — |

Tavsiya: kichik shaxsiy loyiha uchun **MIT** sodda va ekotizimga mos. Patent himoyasi va hissa qo'shuvchilar ko'payishi muhim bo'lsa — Apache-2.0.
Qaysi biri tanlansa ham: ildizda `LICENSE`, `package.json` da `"license"` maydoni, `"private": true` qolsin (npm'ga tasodifan publish bo'lmasligi uchun).

## 5. Xavfsizlik: kod ochilganda hujum yuzasi

| # | Daraja | Joy | Nima | Tavsiya |
|---|---|---|---|---|
| S1 | **Yuqori** | `package-lock.json:31` | `ws@8.22.2` — GHSA-37g9-w4hg-h9qr, avtomatik pong javoblari cheklanmagan → xotira tugashi (DoS). Mehmon rejimi Tailscale Funnel orqali internetga ochiq — bu **hozir ham** dolzarb | **Tuzatildi** (branchda): `fix-ws-dos` (8ab0226) — ws 8.23.1, `npm audit --omit=dev` 0, test/server 342/342, test/protocol 24/24. Qoldi: main'ga merge va deploy |
| S2 | O'rta | `server/config.js:85,88` | `main` da egasi tokeni standart holatda o'chiq (`OFFICE_OWNER_TOKEN === "on"`); reliz C da yoqilishi rejalashtirilgan. Kod ochilgach boshqalar o'rnatganda 127.0.0.1 dagi har qanday lokal jarayon egasi rejimiga (terminal kiritish, ruxsat berish) kira oladi | Ommaga chiqishdan oldin reliz C (token standart yoqiq) `main` da bo'lsin |
| S3 | O'rta | P3 | himoyalangan ofis nomi qattiq yozilgan | konfiguratsiya |
| S4 | Past | `tools/deploy.sh:417` | `eval "$envline"` — `$SANDBOX env` chiqishi eval qilinadi. Lokal ishonchli skript, lekin ochiq kodda boshqalar uchun xavfli naqsh | `KEY=VALUE` qatorlarini tekshirib, `export` bilan o'qish |
| S5 | Info | `tools/deploy.sh` | Barcha yo'llar `$HOME`/env bilan parametrlangan, sudo/ssh/scp yo'q, smoke serverdan `OFFICE_PASSWORD` olib tashlanadi; parollar chop etilmaydi | o'zgartirish shart emas |
| S6 | Info | `server/config.js:19–22` | Mehmon parolining standart qiymati yo'q, kamida 10 belgi; standart bind 127.0.0.1; Host tekshiruvi bor | yaxshi; README'da Funnel/serve xavfini tushuntirish |
| S7 | Info | butun loyiha | `cpanel-office`, `cpanel-state` (repoda yo'q, shaxsiy asboblar) ga bog'liq; `server/config.js:11` `~/.local/bin` ni PATH boshiga qo'shadi | ochiq foydalanuvchi uchun `OFFICE_STATE_CMD`/`OFFICE_CLOSE_CMD` hujjatlansin; PATH boshiga qo'shish o'rniga to'liq yo'l |

`SECURITY.md` (zaifliklarni qanday xabar qilish) qo'shilsin. `docs/security-review.md` ichki audit — ochiq repoda qolsa, tuzatilmagan
topilmalar xaritasi bo'lib qoladi; ommaga chiqishdan oldin hammasi yopilganini tekshirish yoki faylni chiqarish kerak.

## 6. .gitignore takliflari

Hozir: `node_modules/`, `*.log`, `/dist/`, `.playwright-mcp/`. Qo'shish taklifi:

```gitignore
# muhit va secret'lar
.env
.env.*
!.env.example
*.pem
*.key
*.p12
*.token
office-owner.token
# lokal holat
*.jsonl
.claude/
coverage/
.nyc_output/
# muharrir/OS
.DS_Store
.idea/
.vscode/
*.swp
# asset pipeline oraliq fayllari
tools/assets/node_modules/
tools/assets/preview/
```

Ommaga chiqishdan oldin bir marta: `gitleaks detect --log-opts="--all"` (yoki `trufflehog git file://.`) — mustaqil ikkinchi tekshiruv uchun.
Pre-commit'da `gitleaks protect --staged` foydali.

## 7. Tarix bo'yicha variantlar (qaror foydalanuvchida, hozir hech biri bajarilmagan)

- **A. Joriy repoda tozalash, tarix saqlanadi.** P1–P4, S1–S4 ni tuzatish, keyin `git filter-repo` bilan: `--mailmap` (email),
  `--replace-text` (`ISHONCH IT`, `ishonchsale`, `DEV-5662`, `/home/everlast`), skrinshot yo'llarini `--path ... --invert-paths`.
  Hamma commit hash'i o'zgaradi, barcha worktree/branch/teglar buziladi, force-push kerak. 174 branch va ~33 worktree bilan qimmat.
- **B. Yangi toza repo (tavsiya).** P1–P4, S1–S4 tuzatilgan `main` holatidan bitta boshlang'ich commit bilan yangi public repo;
  hozirgi private repo ichki tarix sifatida qoladi. Tarixda secret yo'qligi uchun yo'qotiladigan narsa faqat commit tarixi.
- **C. Hozirgi repo'ni o'zgarishsiz public qilish.** Tavsiya etilmaydi: tarixda kompaniya brendi, ichki repo nomlari va skrinshotlar qoladi;
  85 remote branch ham ochiladi.

Qaysi variant bo'lsa ham public repoga faqat `main` va kerakli teglar push qilinsin, ish branchlari emas.

## 8. Ommaga chiqishdan oldingi qisqa ro'yxat

1. S1: `ws` yangilash (hozir).
2. Reliz C (egasi tokeni standart yoqiq) `main` da.
3. P3: himoyalangan ofislar konfiguratsiyaga.
4. P1: brend va demo nomlar neytral; P4: yo'llar.
5. P2: skrinshotlar qayta yoki olib tashlash; `docs/` ni saralash (P6).
6. `LICENSE`, `README` (unofficial eslatmasi), `SECURITY.md`, `NOTICE`/`CREDITS`, `.gitignore`.
7. gitleaks bilan yakuniy skan.
8. Variant (A/B) va litsenziya (MIT/Apache-2.0) bo'yicha foydalanuvchi qarori.
