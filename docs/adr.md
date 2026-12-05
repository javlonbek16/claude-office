# Arxitektura qarorlari (ADR)

> Holat: 2026-12-03 dagi yozuvlar (`main` 0822a59 asosida). Kundalik bir qatorli qarorlar `docs/decisions.md` da; bu fayl — uzoq muddatli arxitektura qarorlari, asosi va rad etilgan muqobillari bilan. Keyin o'zgarganlar: ADR-0011 — Reliz C da merge qilinmagan, foydalanuvchi 2026-12-04 qayta tasdiqladi, Reliz F.1 da kiradi.

Loyihaning doimiy qarorlari shu yerda. Bitta qaror — bitta yozuv. Yozuv o'chirilmaydi: qaror o'zgarsa, yangi yozuv ochiladi, eskisining holati `Almashtirilgan (ADR-NNNN)` bo'ladi.

Qachon yoziladi: qaror bir nechta modulga, protokolga, xavfsizlikka, build/deploy'ga yoki ish tartibiga ta'sir qilsa va keyingi ishlarda unga tayanilsa. Bir martalik vazifa tafsilotlari bu yerga emas, `docs/tasks/` ga yoziladi.

Kim yozadi: qarorni taklif qilgan rol (odatda system-architect) loyiha egasi tasdiqlagandan keyin. Tasdiqlanmagan taklif `Taklif` holatida yoziladi.

Shablon:

```
## ADR-NNNN — Qisqa nom
- Sana: YYYY-MM-DD · Holat: Taklif | Qabul qilingan | Almashtirilgan (ADR-NNNN) | Bekor qilingan
- Kontekst: nima uchun qaror kerak bo'ldi (1–3 gap)
- Qaror: nima qilinadi
- Rad etilgan: muqobillar va nega
- Oqibat: nimaga ta'sir qiladi, nimani unutmaslik kerak
- Manba: hujjat bo'limi / commit
```

## Ro'yxat

| ADR | Nom | Holat |
|---|---|---|
| 0001 | Server — modullar va factory DI, freymvorksiz | Qabul qilingan |
| 0002 | Bundler yo'q: native ESM + importmap, oflayn build | Qabul qilingan |
| 0003 | Klient: bir yo'nalishli oqim, sahna — kontrakt orqali qora quti | Qabul qilingan |
| 0004 | Render faqat kerak bo'lganda, jim holat 0 fps | Qabul qilingan |
| 0005 | GTAO yo'q, sahna ustida blur yo'q | Qabul qilingan |
| 0006 | WS protokoli v2: orqaga mos, yagona jadval, "yangi tur" qoidasi | Qabul qilingan |
| 0007 | Bitta global poller, holat faqat o'zgarganda | Qabul qilingan |
| 0008 | Pane ruxsati bitta nuqtada (`authorizePane`) | Qabul qilingan |
| 0009 | Ruxsat so'rovlariga javob: id + qayta capture, fail closed | Qabul qilingan |
| 0010 | Mehmon rejimi: alohida jarayon, allowlist, ulashish standart bo'sh | Qabul qilingan |
| 0011 | Egasi tokeni standart yoqilgan (Reliz C dan) | Qabul qilingan |
| 0012 | CSP: avval report, buzilish 0 bo'lgach enforce | Qabul qilingan |
| 0013 | Testlar haqiqiy ofisga tegmaydi; dev/test portlari | Qabul qilingan |
| 0014 | Log faqat `log.js` orqali, maxfiy va foydalanuvchi matni yozilmaydi | Qabul qilingan |
| 0015 | Ofisni yopish: server faqat tashqi `close` buyrug'ini chaqiradi | Qabul qilingan |
| 0016 | Legacy sahnani olib tashlash shartlari | Qabul qilingan |
| 0017 | Reliz oqimi: uzluksiz merge, teg, deploy dry-run standart | Qabul qilingan |
| 0018 | Katta vizual ishlar alohida reliz branch'ida (Reliz D) | Qabul qilingan |
| 0019 | Sahna asset'lari: oflayn, ochiq litsenziya, seed = rol | Qabul qilingan |
| 0020 | Commit'larda AI atributsiyasi yo'q | Qabul qilingan |
| 0021 | Shaxsiy loyiha, keyinchalik open source | Qabul qilingan |
| 0022 | Branch → SA merge → `main` ga push | Qabul qilingan |
| 0023 | Har relizdan keyin README va animatsiyalar yangilanadi | Qabul qilingan |
| 0024 | Rollar, skill'lar va ofis turlari konfiguratsiya orqali | Qabul qilingan (yo'nalish), dizayn — Taklif |
| 0025 | Refactor faqat testlar himoyasida, xatti-harakat o'zgarmaydi | Qabul qilingan |
| 0026 | Kod faqat lokal ishlash uchun yozilmaydi | Qabul qilingan |
| 0027 | Mahsulot modeli: control plane + mijozdagi runner | Yo'nalish qabul qilingan; tafsilotlar va litsenziya modeli — Taklif |

---

## ADR-0001 — Server — modullar va factory DI, freymvorksiz
- Sana: 2026-12-03 · Holat: Qabul qilingan
- Kontekst: bitta katta `server.js` har klient uchun alohida poll qilardi, test qilib bo'lmasdi.
- Qaror: server `server/*.js` modullariga bo'lingan. Tashqi bog'liqliklar (exec/tmux, fs, vaqt, `send`) factory parametri orqali beriladi, `index.js` ularni yig'adi. Sof modullar (`security`, `permission`, `state-poller`, `ws-validate`) boshqa `server/*` ni `require` qilmaydi. HTTP/WS — Node `http` + `ws`, freymvork yo'q.
- Rad etilgan: monolitni qoldirish (CPU muammolari qoladi); Express/Fastify (bog'liqlik qo'shiladi, oflayn o'rnatish qiyinlashadi, marshrutlar kam).
- Oqibat: har yangi tashqi chaqiruv factory parametri bo'ladi va testda soxtasi qo'yiladi. Modullar xaritasi — `server/README.md` §1.
- Manba: `docs/architecture.md` §3.7.

## ADR-0002 — Bundler yo'q: native ESM + importmap, oflayn build
- Sana: 2026-12-03 · Holat: Qabul qilingan
- Kontekst: yuklanishdagi sekinlik JS hajmidan emas, runtime mesh ishlovidan kelardi.
- Qaror: klient native ES modullar + importmap. `build.sh` faqat nusxalaydi, internet va npm kerak emas. three.js fayllari ro'yxati yagona manbada — `server/config.js` `THREE_FILES`. esbuild faqat kelajakda ixtiyoriy `--minify` sifatida.
- Rad etilgan: esbuild majburiy (platforma binary'si, build qadami); Vite (ortiqcha dev server va bog'liqliklar).
- Oqibat: dev = prod. Yangi three addon faqat `THREE_FILES` ga qo'shiladi.
- Manba: `docs/architecture.md` §5.

## ADR-0003 — Klient: bir yo'nalishli oqim, sahna — kontrakt orqali qora quti
- Sana: 2026-12-03 · Holat: Qabul qilingan
- Qaror: WS → store → (UI, sahna). UI va sahna store'ga yozmaydi, hodisa chiqaradi, `main.js` uni amalga aylantiradi. Sahna faqat §3.4 kontrakti orqali ishlaydi (`createScene`, `setOffice`, `Agent.state` busy|waiting|idle|off, yorliq anchor'lari, select/hover/view hodisalari); DOM'ga (o'z canvas va yorliq qatlamidan tashqari), WS'ga va `window` ga tegmaydi. Klient API manbasi — `docs/tasks/store-api.md`.
- Rad etilgan: `window.officeApi` kabi global bog'liqliklar (skript tartibiga bog'lanadi, har o'zgarish 3 faylga tegadi).
- Oqibat: kontraktga yangi maydon faqat ixtiyoriy va SA bilan kelishib qo'shiladi.
- Manba: `docs/architecture.md` §3.1–3.5.

## ADR-0004 — Render faqat kerak bo'lganda, jim holat 0 fps
- Sana: 2026-12-03 · Holat: Qabul qilingan
- Qaror: render rejimlari: idle 0 fps, ambient 30, interactive 60, `document.hidden` → 0, `reducedMotion` hurmat qilinadi. Nafas, ko'z qisish, ekran animatsiyasi faqat sahna baribir chizilayotganda; alohida "tirik idle" sikli yo'q.
- Rad etilgan: idle'da doimiy 30/60 fps animatsiya (umumiy noutbukda CPU/GPU).
- Oqibat: har vizual o'zgarish perf o'lchovi bilan (oldin/keyin) keladi.

## ADR-0005 — GTAO yo'q, sahna ustida blur yo'q
- Sana: 2026-12-03 · Holat: Qabul qilingan
- Qaror: GTAO butunlay olib tashlangan (high sifatda ham), o'rniga bake qilingan kontakt-AO. Sahna ustidagi panellarda `backdrop-filter` yo'q; blur faqat modal scrim va sahna pauzada.
- Rad etilgan: GTAO ixtiyoriy (artefakt, 2× qimmat); blur faqat idle'da (o'tish sakrashi).
- Oqibat: sahna ustidagi panellar to'qroq yarim shaffof fon bilan.
- Manba: technical-artist o'lchovlari, `docs/qa/perf-report.md`.

## ADR-0006 — WS protokoli v2: orqaga mos, yagona jadval, "yangi tur" qoidasi
- Sana: 2026-12-03 · Holat: Qabul qilingan
- Qaror: server ulanganda `hello {guest, v: 2}` yuboradi; v1 klient ham ishlaydi. Protokolning yagona manbasi — `docs/protocol-v2.md`. Kiruvchi kadrlar `server/ws-validate.js` da tekshiriladi, noto'g'ri kadr jim tashlanadi. Yangi klient xabar turi yoki maydon qo'shilsa, bitta commit'da uchalasi yangilanadi: `ws-validate.js` RULES, `docs/protocol-v2.md` jadvali, `test/protocol`.
- Oqibat: protokolni buzadigan o'zgarish (maydonni olib tashlash, ma'nosini o'zgartirish) alohida ADR va versiya oshirishni talab qiladi.

## ADR-0007 — Bitta global poller, holat faqat o'zgarganda
- Sana: 2026-12-03 · Holat: Qabul qilingan
- Kontekst: har klient alohida poll qilganda har tab +16–18 % yadro yerdi.
- Qaror: bitta global tik, faqat ko'rinadigan obunachisi bor ofislar; holat manbai bitta chaqiruv (`cpanel-state --all --json`, iloji bo'lsa doimiy `--serve` jarayoni, xatoda eski formatga qaytish); `state` faqat o'zgarganda yuboriladi; adaptiv interval (band — ~1 s, bo'sh — ~2 s); yashirin tab (`visibility`) poll qilinmaydi.
- Oqibat: server CPU klientlar soniga bog'liq emas. Maqsad ≤ 12 % yadro (`docs/qa/perf-report.md`).

## ADR-0008 — Pane ruxsati bitta nuqtada (`authorizePane`)
- Sana: 2026-12-03 · Holat: Qabul qilingan
- Qaror: pane'ga tegadigan har amal `ws.js` `authorizePane` → `security.isOfficePane` orqali joriy ofis holatiga nisbatan tekshiriladi. `watch/fit/scroll/input` — agent yoki servis pane'i; `task/model/answer_permission` — faqat agent pane'i.
- Rad etilgan: har handler o'zi tekshirishi (bitta joyni unutish = istalgan tmux pane'ga yozish).
- Oqibat: yangi pane amali qo'shilsa, faqat shu yo'l orqali.

## ADR-0009 — Ruxsat so'rovlariga javob: id + qayta capture, fail closed
- Sana: 2026-12-03 · Holat: Qabul qilingan
- Qaror: `permission {id, type, prompt, detail, options[{kind,key}]}` → `answer_permission {pane, id, choice}` → `permission-result`. Yuborishdan oldin pane qayta capture qilinadi; dialog o'zgargan bo'lsa `stale`. Aniqlab bo'lmagan dialog — javob tugmalari yo'q ("terminalda javob bering").
- Rad etilgan: id'siz, keshdan tekshirish (1 s kechikish, raqam boshqa maydonga tushishi mumkin); klient label'ni parse qilib tarjima qilishi.
- Manba: `docs/architecture.md` §3.6.1, `docs/tasks/permission-protocol.md`.

## ADR-0010 — Mehmon rejimi: alohida jarayon, allowlist, ulashish standart bo'sh
- Sana: 2026-12-03 · Holat: Qabul qilingan
- Qaror: mehmon (`OFFICE_GUEST=1`) — alohida server jarayoni, parol bilan, faqat ko'rish. Mehmonga ketadigan maydonlar faqat `auth.js` `guestView` allowlist'i orqali (yangi maydon allowlist'ga aniq yozilmaguncha mehmonga bormaydi). Ulashilgan ofislar ro'yxati standart bo'sh; egasining shaxsiy (boshqaruv) ofisi hech qachon ulashilmaydi. Mehmon harakatlari audit iziga yoziladi. Mehmonsiz server oldiga hech qachon proxy/Funnel qo'yilmaydi.
- Manba: `docs/ops.md` §3–4, `docs/security-review.md`.

## ADR-0011 — Egasi tokeni standart yoqilgan (Reliz C dan)
- Sana: 2026-12-03 · Holat: Qabul qilingan (yakuniy shart — loyiha egasi C deploy'ini tasdiqlashi). 2026-12-04: C ga kirmadi; foydalanuvchi "ha" dedi → Reliz F.1 (`relb1-owner-default-on`)
- Kontekst: token'siz localhost'dagi boshqa sayt yoki jarayon egasi WS'iga ulana olardi.
- Qaror: Reliz C dan egasi tokeni standart ON; faqat aniq `off` o'chiradi, noma'lum qiymat → yoqilgan (fail closed). Ofis faqat `#c=<bir martalik kod>` bilan ochiladi, cookie — HMAC, token emas.
- Rad etilgan: OFF qoldirish; faqat Funnel uchun ON (ikki rejim, murakkab).
- Oqibat: eski tab/bookmark "Sessiya eskirgan" ko'radi. Rollback — oldingi reliz token'siz ishlaydi.

## ADR-0012 — CSP: avval report, buzilish 0 bo'lgach enforce
- Sana: 2026-12-03 · Holat: Qabul qilingan
- Qaror: `OFFICE_CSP=report|enforce|off`. Inline script'lar hash bilan, `unsafe-inline/unsafe-eval` yo'q, `wasm-unsafe-eval` bor (meshopt). Enforce — mehmon sahifasida (wss orqali ham) buzilish 0 bo'lgach.
- Manba: `docs/ops.md` §4, `docs/security-review.md` B5/R4.

## ADR-0013 — Testlar haqiqiy ofisga tegmaydi; dev/test portlari
- Sana: 2026-12-03 · Holat: Qabul qilingan
- Kontekst: test bir marta haqiqiy agent pane'iga matn yozib yuborgan.
- Qaror: server testlari sandbox muhitida (`tools/qa/sandbox.sh` — alohida tmux socket katalogi), brauzer testlari `tools/qa/ws-guard.js` bilan. Jonli va internetga ochiq portlarda dev/test server ishga tushirilmaydi (ro'yxat — `docs/ops.md` §4). Dev — faqat `127.0.0.1`, alohida portlar; haqiqiy token fayli testda ishlatilmaydi.
- Oqibat: yangi test tmux/cpanel'ga tegsa, sandbox orqali.

## ADR-0014 — Log faqat `log.js` orqali, maxfiy va foydalanuvchi matni yozilmaydi
- Sana: 2026-12-03 · Holat: Qabul qilingan
- Qaror: serverda log faqat `createLogger("<modul>")`, `console.*` emas. Maxfiy qiymatlar yashiriladi (`redact`); pane ekrani, topshiriq, prompt matni `msg` ga qo'yilmaydi.

## ADR-0015 — Ofisni yopish: server faqat tashqi `close` buyrug'ini chaqiradi
- Sana: 2026-12-03 · Holat: Qabul qilingan
- Qaror: UI → `close_office {office, confirm:"close", force?}` → server `OFFICE_CLOSE_CMD close <ofis> [--force]` (timeout 20 s) → `close-result`. Server tmux sessiyani o'zi o'ldirmaydi; xodimlarni yumshoq to'xtatish tashqi buyruqda. Band xodim bo'lsa `--force` siz rad. Shaxsiy ofis yopilmaydi (`personal`). Mehmon yopa olmaydi. Ikki bosqichli server tasdig'i yo'q — tasdiq UI'da (nomni yozish).
- Manba: `docs/tasks/close-office.md`.

## ADR-0016 — Legacy sahnani olib tashlash shartlari
- Sana: 2026-12-03 · Holat: Qabul qilingan
- Qaror: legacy sahna (`public/src/scene/legacy/*`, eski modellar, `?scene=legacy`) yagona rollback dastagi sifatida turadi. Olib tashlash bitta branch'da, faqat: yangi sahna jonli nusxada ≥ 1 sikl fallback'siz ishlagandan keyin, frontend va technical-artist OK bergach. O'chiriladigan fayllar ro'yxati import grafidan isbotlanadi (`tools/legacy-graph.cjs`), fallback — xabarga almashtiriladi.
- Rad etilgan: hozir o'chirish (rollback yo'qoladi); fallback'siz o'chirish (bo'sh ekran xavfi).
- Manba: `docs/tasks/legacy-removal.md`.

## ADR-0017 — Reliz oqimi: uzluksiz merge, teg, deploy dry-run standart
- Sana: 2026-12-03 · Holat: Qabul qilingan
- Qaror: developer "tayyor" → SA smoke (testlar, buildcheck, ws-probe) → `main`; QA `main` ni parallel tekshiradi. Reliz — `main` dagi commit'ga `reliz-*` tegi. Jonli nusxa faqat QA'dan o'tgan teg bilan va loyiha egasi tasdig'i bilan yangilanadi: `tools/deploy.sh` standart dry-run, `--apply` — tasdiqdan keyin; tartib stop → swap → start, xatoda avtomatik rollback.
- Rad etilgan: QA'dan keyin merge (sekin); reliz branch'larini aralashtirish.
- Oqibat: `main` da vaqtincha bug bo'lishi mumkin; jonli nusxa faqat teg'dan.
- Manba: `docs/ops.md` §5–7, `docs/deploy-checklist.md`.

## ADR-0018 — Katta vizual ishlar alohida reliz branch'ida (Reliz D)
- Sana: 2026-12-03 · Holat: Qabul qilingan
- Qaror: personajlar va ish joyi qurilmalari — Reliz D, uzoq yashaydigan `reliz-d` branch; feature branch'lar unga SA orqali merge qilinadi, `main` muntazam `reliz-d` ga merge qilinadi (rebase yo'q). Tartib: tekshiruv → loyiha egasi tasdig'i → bitta namunaning skrinshoti → hammasi. Characters va props orasidagi yagona interfeys — stol anchor'lari (props eksport qiladi, characters o'qiydi).
- Rad etilgan: D ni C ga qo'shish (C kechikadi); yarim tayyor vizualni to'g'ridan `main` ga.

## ADR-0019 — Sahna asset'lari: oflayn, ochiq litsenziya, seed = rol
- Sana: 2026-12-03 · Holat: Qabul qilingan
- Qaror: asset'lar repo ichida, build internetsiz. Litsenziya faqat CC0/CC-BY (yoki aniq qayta tarqatish ruxsati), har biri qayd etiladi; real logo yo'q. Build jami ≤ 20 MB. Xodim ko'rinishining seed'i — rol (ism yoki sessiya emas). Per-desk real yorug'lik yo'q, instancing va umumiy material.

## ADR-0020 — Commit'larda AI atributsiyasi yo'q
- Sana: 2026-12-03 · Holat: Qabul qilingan
- Qaror: commit xabarlari va PR'larda AI/asistent atributsiya qatorlari (`Co-Authored-By` va h.k.) yo'q.

## ADR-0021 — Shaxsiy loyiha, keyinchalik open source
- Sana: 2026-12-03 · Holat: Qabul qilingan
- Kontekst: loyiha shaxsiy (kompaniya ishi emas), GitHub'da private repo. Tayyor bo'lgach open source qilinadi.
- Qaror: repo'ga secret, token, parol, shaxsiy mutlaq yo'llar, haqiqiy sessiya/odam nomlari, kompaniya nomlari va ichki tizim nomlari yozilmaydi (kod, test fixture, hujjat, skrinshot, git tarixi). Kompaniyaga oid ichki ish qoidalari (task-trekker, KPI) repo'da yo'q. Litsenziya tanlash va repo'ni ochish — loyiha egasi qarori.
- Oqibat: mavjud kod, hujjat va fixture'lardagi shaxsiy nomlar, yo'llar va kompaniya izlari tozalanadi (`docs/oss-readiness.md`, `docs/architecture-review.md` §3.4). Repo private bo'lgani uchun tozalash P2. **Yangi kod esa bu qoidaga darhol amal qiladi.** Qaysi qismi ochilishi ADR-0027 dagi model tanloviga bog'liq (open core varianti).

## ADR-0022 — Branch → SA merge → `main` ga push
- Sana: 2026-12-03 · Holat: Qabul qilingan
- Qaror: hamma o'zgarish (hujjat ham) alohida branch'da, ko'pincha alohida worktree'da. `main` ga faqat system-architect merge qiladi (`--no-ff`, `merge: <branch> (...)` xabari) va `git push origin main` qiladi. Boshqalar `main` ga to'g'ridan commit qilmaydi. `git commit -a` ishlatilmaydi.

## ADR-0023 — Har relizdan keyin README va animatsiyalar yangilanadi
- Sana: 2026-12-03 · Holat: Qabul qilingan
- Qaror: har reliz chek-listining majburiy qismi: `README.md` (inglizcha, asosiy) va `README.uz.md`, animatsiyali SVG'lar va demo GIF yangilanadi, `docs/release-notes-*.md` yoziladi. Doimiy qarorlar shu faylga yoziladi.

## ADR-0024 — Rollar, skill'lar va ofis turlari konfiguratsiya orqali
- Sana: 2026-12-03 · Holat: yo'nalish Qabul qilingan; dizayn Taklif (`docs/architecture-review.md` §5)
- Kontekst: kelajakda skill'lar ko'payadi; ofis rejimlari (to'liq jamoa / faqat backend / faqat frontend / faqat devops); dasturlashdan tashqari "biznes ofis" (marketolog, SMM, savdo, HR…).
- Qaror: yangi rol, skill yoki ofis turi qo'shish kod o'zgarishini talab qilmasligi kerak — faqat ma'lumot (katalog fayli) qo'shiladi. Klient va server rol nomlarini kodda bilmaydi, ularni katalogdan oladi; noma'lum rol uchun xavfsiz standart ko'rinish bor.
- Oqibat: rol ro'yxati, rang, belgi, yorliq, kategoriya, ofis turi tarkibi — bitta katalogda. Batafsil seam va bosqichlar — `docs/architecture-review.md`.

## ADR-0025 — Refactor faqat testlar himoyasida, xatti-harakat o'zgarmaydi
- Sana: 2026-12-03 · Holat: Qabul qilingan
- Qaror: refactor kichik bosqichlarda, har biri alohida branch. Avval o'zgaradigan joyni qamraydigan test yoziladi (yoki borligi ko'rsatiladi), keyin refactor; testlar o'zgarishsiz o'tadi. Refactor va yangi funksiya bitta branch'da aralashtirilmaydi. Reja — `docs/architecture-review.md` §7.

## ADR-0026 — Kod faqat lokal ishlash uchun yozilmaydi
- Sana: 2026-12-03 · Holat: Qabul qilingan (loyiha egasi)
- Kontekst: loyiha keyinchalik kengroq qismlarga bo'linadi (runner, server, web, katalog, CLI; hosted variant). Bugungi kodda bitta mashina, bitta foydalanuvchi, tmux, cpanel skriptlari va uy katalogi yo'llari ko'p joyga sochilgan.
- Qaror: har yangi kod `docs/architecture-review.md` §7 dagi maqsadli chegaralarga mos bo'ladi. Xususan:
  - tashqi buyruqlar (tmux, `cpanel-*`) faqat runtime adapteri orqali chaqiriladi;
  - yo'llar, portlar, nomlar, brend va himoyalangan ofislar config'dan olinadi, kodda literal bo'lmaydi;
  - rollar, skill'lar va ofis turlari katalogdan o'qiladi (ADR-0024);
  - domain qoidalari I/O'siz sof modullarda yoziladi;
  - runtime porti chaqiruvlari JSON'ga serializatsiya qilinadi (ADR-0027).
- Rad etilgan: hozirdan paketlarga yoki mikroservislarga bo'lish. Bo'lish chegaralar to'g'ri bo'lgandan keyin, ehtiyoj paydo bo'lganda qilinadi (§7.2, A varianti).
- Oqibat: chegaralarni `test/arch` dagi chegara testi qo'riqlaydi. Mavjud buzilishlar istisno ro'yxatida turadi va bu ro'yxat faqat qisqaradi. Review'da bu qoidaga mos kelmaydigan yangi kod qabul qilinmaydi.

## ADR-0027 — Mahsulot modeli: control plane + mijozdagi runner
- Sana: 2026-12-03 · Holat: yo'nalish Qabul qilingan (loyiha egasi); litsenziya modeli (yopiq / open core / ochiq + hosted) va huquqiy savollar — Taklif, qaror loyiha egasida
- Kontekst: kelajakdagi SaaS. Bizning server — admin panel, litsenziya/tariflar, hosted 3D UI, katalog, orkestratsiya. Mijoz noutbukida — rasmiy Claude Code (mijozning o'z akkaunti; biz kalit yoki obuna saqlamaymiz) va bizning yupqa runner'imiz (hozirgi cpanel va serverning lokal qismi). Runner outbound WS bilan ulanadi va litsenziya tokenisiz ishlamaydi.
- Qaror (arxitektura): runner ⇄ server chegarasi = `AgentRuntime` porti. U hozirdan xabar shaklida (JSON buyruqlar + hodisalar oqimi) loyihalanadi. Buyruqlar WS v2 klient xabarlaridan qayta foydalanadi va o'sha validatsiyadan o'tadi. Transport bosqichma-bosqich almashadi: in-process → lokal jarayon → outbound WS. Pane egaligi va permission stale-guard runner'da ham tekshiriladi.
- Rad etilgan: runner uchun alohida, yangi protokol (ikki manba); hozirdan hosted infratuzilma qurish (ehtiyoj yo'q).
- Oqibat: refactor R2 shu chegarani tayyorlaydi (`docs/architecture-review.md` §7.6, §8). Ochiq savollar: Anthropic shartlari va API key rejimi, tariflar, runner OS'lari, oflayn litsenziya, prompt'larni himoyalash.

## ADR-0028 — SaaS: mijozdagi connector + bulut hub
- Sana: 2026-12-05 · Holat: Qabul qilingan (team-lead, foydalanuvchi bergan avtonomiya bilan; foydalanuvchi o'zi hali tasdiqlamagan; qaytarish mumkin)
- Kontekst: mahsulot SaaS bo'lib sotiladi (foydalanuvchi, 05.12). Talablar: terminal matni bulutda saqlanmaydi; bulut buzilsa ham mijozlarda shell olinmaydi; Claude obunasi va kalitlari mijozda qoladi.
- Qaror: (a) variant — mijoz mashinasida connector (bugungi `server/` runtime qismi + cpanel, faqat chiquvchi WSS, lokal port yo'q, yozish sukut bo'yicha o'chiq), bulutda hub (akkaunt, tenant, WS relay, mehmon, billing, audit, hosted UI). Routing kaliti `(tenant, device, office, agent)`, `tenant_id` faqat server tomonida + RLS. Batafsil — `docs/saas/architecture.md`, xavfsizlik — `docs/saas/security.md`.
- Rad etilgan: (b) to'liq bulut (mijoz kodi va kalitlari bizda, xarajat 10–100x, huquqiy xavf); (c) faqat lokal litsenziya (masofadan kirish va jamoa qiymati yo'qoladi).
- Oqibat: Faza 0 — R0–R2 (`AgentRuntime` porti), protokolga `agentId` (v3, v2 bilan parallel), npm workspaces (architecture-review §7.2 dagi A → B sharti bajarildi: hub ikkinchi iste'molchi), panel CLI repo'ga. ADR-0027 ning davomi. Ochiq: litsenziya modeli (yopiq / open core), mahsulot nomi, hosting va to'lov — foydalanuvchida.

## ADR-0029 — Kengaytirish paketlari: rol, ofis turi va personaj paketlari almashtiriladigan ma'lumot
- Sana: 2026-12-05 · Holat: Qabul qilingan (team-lead, foydalanuvchi bergan avtonomiya bilan; foydalanuvchi o'zi hali tasdiqlamagan; qaytarish mumkin)
- Kontekst: platforma faqat dasturchilar uchun emas (biznes ofis, dasturchi bo'lmagan ish oqimlari). OW personajlari (Ready Player Me asosi) tijoriy build'ga kira olmaydi (`docs/saas/security.md` §3.1).
- Qaror: rollar, ofis turlari va personajlar — **paket** (ma'lumot + asset, versiyalangan manifest bilan), kodda emas (ADR-0024 ning kengaytmasi). Sukut personaj paketi — Quaternius UBC (CC0). OW — faqat ixtiyoriy shaxsiy paket, tijoriy artefakt va hosted deploy'ga kirmaydi. Domain modeli terminalga bog'lanmaydi: `Task` va natija (artefakt havolasi) alohida tushuncha, terminal — runtime'ning bir imkoniyati (`capabilities`).
- Rad etilgan: personaj va rollarni kodda qoldirish; OW'ni tijoriy versiyada saqlash (litsenziya bloker).
- Oqibat: paket manifesti sxemasi `packages/protocol` (yoki `catalog/`) da; manifestda litsenziya maydoni majburiy, tijoriy build litsenziyasi mos kelmaydigan paketni rad etadi. R3/R5 katalog ishlari shu formatga mos qilinadi.

## ADR-0030 — SaaS operator boshqaruvi: yopiq admin API + operator ofisi (dogfooding)
- Sana: 2026-12-05 · Holat: Qabul qilingan (foydalanuvchi, 2026-12-05)
- Kontekst: sotilgan ofislarni (tenantlarni) boshqarish kerak: ro'yxat, muzlatish, connector versiyasi, kill-switch, support, audit. Roadmap'da faqat DB break-glass bor edi. Foydalanuvchi g'oyasi: buni o'zimizning Claude office orqali boshqarish.
- Qaror: hub'da alohida `ops-server` (xususiy tarmoq, alohida `co_ops` roli, faqat SECURITY DEFINER metadata funksiyalari), alohida operator akkauntlari (TOTP majburiy, step-up), `co-ops` CLI. Operator ofisi — bizning VM'dagi Claude office, agentlari faqat `ops:read`; yozuvchi amal = agent taklifi + odam tasdig'i. Har amal `ops.audit` da, tenantga ta'sir qilgani tenant `audit_log` ida ham. Hub ops-server'ga bog'liq emas (sozlamalar DB'da). MVP: tenant qidiruvi va ro'yxati, `suspended`/`paused` holatlari (to'lov — M-9 grace → Free, operator muzlatmaydi), kill-switch + tizim banneri, min connector versiyasi (≥ 14 kun muhlat), audit. Veb-konsol, support UI va break-glass UI — beta (MVP'da break-glass sukut bo'yicha o'chiq).
- Rad etilgan: hub web'ida admin bayrog'i (mijoz bilan umumiy hujum yuzasi); tayyor admin vosita to'g'ridan-to'g'ri DB'ga (RLS va audit chetlab o'tiladi).
- Oqibat: roadmap'ga M-16 (≈ 13 kishi-kun) va B-10 (≈ 15). db-schema'ga `ops` sxemasi. Rol paketi `ops` (ADR-0029). Mijoz terminali va matni operatorga ham ko'rinmaydi (ADR-0028 §4). Rollback: ops-server'ni o'chirish mijozlarga ta'sir qilmaydi. Kill-switch runbook bo'yicha SQL'dan ishlaydi.
