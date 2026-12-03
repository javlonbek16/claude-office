# Design QA — fe-2 ui3 harness (stage3-ui)

> Sana: 2026-12-03 · ui-ux-designer · Manba: `../claude-office-stage3/public/ui-dev.html` (127.0.0.1:7793), 1920×967, 1366×768, 1024×768, 390×844. Skrinshotlar: `/tmp/ux-fe2/shots/` (lokal, vaqtinchalik).
> Ko'rilgan stsenariylar: normal, guest, empty, no-agents, disconnected, all-busy, many, sheet (40/64, waiting, servis), hover, token tooltip.
> Scope'dan tashqari: ruxsat paneli (`permit.js`, Reliz B), bo'sh holat kartasi (S6), agar ular keyingi topshiriq bo'lsa.

Umumiy: 1366+ desktopda topbar, rail va sheet DS §7.1/7.3/7.6 ga mos. Tokenlar to'g'ri ishlatilgan, holat lug'ati bir xil, glass/z-qatlamlar to'g'ri. Asosiy muammolar: tor ekranlar va "aloqa yo'q" holati.

## High

**H1. <720px: topbar sig'maydi, sheet header buziladi** (`mobile-390`)
- Muammo: bell va "Ofis ochish" viewport'dan tashqarida qoladi. Tablar yashirilgan, lekin `.co-topbar__office-select` yo'q, shuning uchun ofisni almashtirib bo'lmaydi. Sheet header'da `.co-sheet__title` kengligi 0 — xodim nomi ko'rinmaydi. Holat pill'i "bugun 2.4M" chipi ostiga tushib, ustma-ust chiqadi.
- Nega muhim: telefondan kirgan foydalanuvchi (asosan mehmon) qaysi xodimni ko'rayotganini bilmaydi va ofisni almashtira olmaydi.
- Tuzatish (DS §11):
  - Topbar <720: brend matni yashirin (faqat mark). Branch va token chiplari yashirin. Tablar o'rnida ofis `<select>`. O'ngda bell va "Ofis ochish" faqat ikonka bilan (`aria-label`), mehmonda — guest chip ikonka bilan.
  - Sheet header <720 ikki qatorga bo'linadi: 1-qator — avatar, nom (ellipsis), pill; 2-qator — model, ⤢ va ✕ o'ngda. Token chip va meter yashirin.
- Qabul: 390×844 da gorizontal overflow yo'q (`document.documentElement.scrollWidth === 390`). Bell, primary va ofis select ko'rinadi va bosiladi (≥44px). Sheet'da nom va pill to'liq ko'rinadi, elementlar ustma-ust chiqmaydi.

## Medium

**M1. Aloqa uzilganda composer va model select vizual jihatdan faol ko'rinadi** (`disc-open`)
- Muammo: `textarea.disabled` va `select.disabled` qo'yilgan, lekin ko'rinish o'zgarmaydi. Foydalanuvchi yozmoqchi bo'ladi, ammo hech narsa bo'lmaydi va sabab ko'rsatilmaydi.
- Tuzatish (DS §8 disabled): `.co-composer__field:has(textarea:disabled)` va `.co-select:has(select:disabled)` — opacity .45, `cursor: not-allowed`. Uzilganda placeholder `Aloqa yo'q — qayta ulanganda yozish mumkin` bo'ladi, ulanganda placeholder `{rol} ga topshiriq yozing…` ga qaytadi. Model select `title` ga `S.connOffTitle`.
- Qabul: `?scenario=disconnected&open=team-lead` da composer va select xira, placeholder sababni aytadi. Ulanish tiklanganda darhol eski holatga qaytadi.

**M2. Mehmon chipi 2 qatorga bo'linadi** (`guest-1366`, `guest-open`)
- Muammo: "Mehmon · faqat ko'rish" 28px pill ichida ikki qatorga o'raladi.
- Tuzatish: `.co-guest-chip { flex: none; white-space: nowrap; }`. `design/components.css` da tuzatildi — stage3 `components.css` ga ko'chiring.
- Qabul: 1024–1920 kengliklarda chip bir qatorda, balandligi 28px.

**M3. "Javob berish" tugmasi rol nomi va meta ustiga chiqadi** (`hover-wait`)
- Muammo: absolute tugma qatorning o'rtasini yopadi: "frontend-dev[eloper]", vaqt va model ko'rinmaydi.
- Tuzatish: waiting qatorda tugma faqat `.co-agent__side` ustunining joyini egallasin. Hover/fokusda `.co-agent-row:hover .co-agent__side { visibility: hidden }` qo'yiladi, tugma o'ngga tekislanadi. Waiting qatorida `.co-agent__body` doim tugma kengligicha `padding-right` oladi, shunda nom hover'da ham, hover'siz ham bir xil ellipsis bilan kesiladi (sakrash bo'lmaydi).
- Qabul: hover'da rol nomi tugma ostida qolmaydi, qator balandligi o'zgarmaydi.

**M4. Ko'p xodimli ofis: qidiruv yo'q, "to'xtagan" xulosada yo'q** (`many-1366`)
- Muammo: 12 xodim bo'lsa ro'yxat scroll bo'ladi, servislar ko'rinmay qoladi. DS §7.3 dagi `/` qidiruv (10+ xodim bo'lsa filter input) yo'q. Xulosa pill'larida xodimning `To'xtagan` guruhi soni yo'q.
- Tuzatish: xodim soni ≥10 bo'lsa sarlavha ostida filter input chiqadi (`/` fokuslaydi, Esc tozalaydi, rol bo'yicha filtr). Xulosaga qizil pill `N to'xtagan` qo'shiladi (0 bo'lsa yashirin).
- Qabul: `?scenario=many` da `/` filter inputga fokus beradi, "sec" yozilsa faqat security-engineer qoladi. Error xodim bo'lsa qizil pill ko'rinadi.

**M5. Sheet 64vh ochiq bo'lsa 768px balandlikda yig'ilgan rail atigi 2 avatar ko'rsatadi** (`open-1366`, `service-1366`)
- Muammo: rail sheet ustiga ko'tariladi (`data-sheet=64`) va ~190px qoladi, qolgan xodimlar scroll ortida. Waiting xodim 3-o'rinda bo'lsa ko'rinmaydi.
- Tuzatish: yig'ilgan rail (60px) sheet ochiq bo'lsa ham to'liq balandlikda qoladi (top: topbar ostidan, bottom: inset). Sheet `left` qiymati `calc(var(--co-inset) * 2 + var(--co-rail-w-collapsed))` bo'ladi. To'liq kenglikdagi rail (40vh, yig'ilmagan) uchun hozirgi xulq qoladi. 92vh da rail sheet ustida emas — yonida.
- Qabul: 1366×768, sheet 64 va 92 da yig'ilgan rail barcha (≤9) avatarlarni scroll'siz ko'rsatadi, sheet rail bilan ustma-ust chiqmaydi.

**M6. Bo'sh holatlar ko'rsatilmaydi** (`empty`, `no-agents`) — S6 shu harness'ga kirsa
- Muammo: ochiq ofis yo'q bo'lsa butun ekran bo'sh, faqat topbar'da "Ochiq ofis yo'q" yozuvi turadi. no-agents holatida hech qanday matn yo'q. Bu holatlar uchun `strings.js` da `empty.*` matnlari bor, lekin komponent yo'q.
- Tuzatish: DS §7.10 `.co-empty` kartasi (mockup `empty.html`). no-agents uchun `noAgentsTitle`/`noAgentsText`, CTA'siz.
- Qabul: ikkala stsenariyda ham markazda karta chiqadi. Empty holatda "Ofis ochish" modalni ochadi, nusxa tugmasi ishlaydi.

## Low

- **L1.** Xulosa pill'lari `0 bo'sh` va `0 ishlayapti` ko'rinib turadi (`allbusy`). 0 bo'lsa yashirilsin (waiting pill bilan bir xil).
- **L2.** Servis sheet'da composer yo'q, shuning uchun log bloki viewport pastiga tegib turadi. Pastdan `--co-space-5` joy qoldirilsin. ⤢ oldidagi ajratgich (`sep`) servisda ham ko'rinadi — model select yo'q bo'lsa yashirilsin.
- **L3.** Token tooltip'ida "Bugun" bosh harf bilan, "yordamchilar, kirish, kesh…" kichik harf bilan yozilgan. Bular "Bugun"ning tarkibiy qismlari — chapdan `--co-space-4` siljitilsin (yoki hammasi bosh harf bilan). Tooltip ochiq turganda store yangilansa, qiymat eskisicha qoladi (bir marta ko'rindi: chip 4.3M, tooltip 6 090 000; qayta chiqmadi). Ochiq tooltip kontenti obuna orqali yangilansin.
- **L4.** `.co-meter` ga `aria-valuetext="61k / 200k, 30%"` qo'shilsin.
- **L5.** Servis qatorlari fokusda `highlight` chaqirmaydi (xodim qatorlari chaqiradi) — bir xil qilinsin.
- **L6.** 1024 kenglikdagi yig'ilgan rail'da ikki xodimga bir xil "DE" initsiali chiqqan (database-engineer va devops-engineer). Initsial to'qnashsa ikkinchi xodimga keyingi harf berilsin ("DV"), yoki avatar raqami ko'rsatilsin.
- **L7 (info).** Ish paytida konsolda vaqtincha `fixtures.js does not provide an export named 'CONVOS'` xatosi chiqdi (fayl tahrir qilinayotgan edi). Keyin 9 marta qayta yuklanganda xato bo'lmadi.

## Yaxshi chiqqan
Tab scroll va fade mask, faol tab chizig'i, amber nuqtalar. Rail guruhlari va tartibi, off xodim 60% xira. Yordamchi chiplar. Mehmon kartasi (S5). Kontekst o'lchagich ranglari (152k → amber). Servis sheet pill'i (`to'xtagan · kod 1`). Token tooltip'ining tuzilishi.

## Ruxsat paneli — `ui-dev-permit.html` (permit.js `ff4cf1f`), 1366×768

Skrinshotlar: `/tmp/ux-permit/`. Konsolda xato yo'q. M7 asosiy qoidalari bajarilgan: tasdiq tugmasi alohida qatorda (64px pastda, o'ng chetda), dastlabki 500 ms xira va `aria-disabled`, label to'liq, Esc bekor qiladi va fokus joyida qoladi, yuborishda spinner va "Yuborilmoqda…", toast. Shuningdek Batafsil/Yig'ish, banner (faqat tool: Ha/Yo'q/Ochish) va rail "Javob berish" ishlaydi, XSS matn sifatida chiqadi, mehmonda va noma'lum type'da panel yo'q.

**Medium**
- **R1. Qurollanganda tugmalar suriladi.** ⚠ ikonka qo'shilgani uchun "Ha, doim" 102 → 120px bo'ladi, "Ha" esa 18px chapga siljiydi. Tugmalar sichqoncha ostida ko'chmasligi kerak, aks holda noto'g'ri bosish xavfi bor. Tuzatish: ⚠ ikonka `.co-kbd` o'rnini egallasin (qurollanganda kbd yashiriladi) yoki tugmaga qurollangan holatdagi kenglik `min-width` sifatida berilsin. Qabul: qurollanishdan oldin va keyin barcha tugmalarning `x` va `width` qiymatlari bir xil.
- **R2. Truncated holatda tugma baribir qurollangan ko'rinadi** (`is-armed`, ⚠, qizil chegara), garchi tasdiq tugmasi chiqmasa ham. Bu P4b ga zid. "Terminalda ko'rish" tugmasi esa ikki marta chiqadi. Tuzatish: `armed.trunc` bo'lsa `is-armed`, ikonka va `aria-pressed` qo'yilmasin. Tools qatorida "Terminalda ko'rish" bo'lsa, note qatorida takrorlanmasin. Qabul: truncated kartada bosgandan keyin tugma ko'rinishi o'zgarmaydi, faqat bitta note matni va bitta "Terminalda ko'rish" tugmasi bor.
- **R3. `question` turida savol variantlardan pastda chiqadi.** Tepada "Database" sarlavhasi, savol ("Qaysi ma'lumotlar bazasini ishlatamiz?") esa tugmalar ostida — foydalanuvchi javoblarni savolni o'qimasdan ko'radi. Tuzatish: `.co-permit--column` da `ask` qismi `actions` dan oldin tursin (DOM tartibi). Qabul: question kartasida tartib: sarlavha → savol → variantlar.

**Low**
- **R4.** Dialog yopilgandan keyin `co-sr` live-region'da eski matn ("… ruxsat so'rayapti: …") qolib ketadi. `permission` yo'qolganda tozalansin.
- **R5.** Tasdiq tugmasining xira holati uchun CSS `design/components.css` ga qo'shildi (`.co-permit__confirm > .co-btn[aria-disabled]`). Hozir u inline'da ishlayapti — stage3 CSS'ga ko'chirilsin.

## Chekka holatlar auditi — stage3-ui `0e4b053` (harness, Chrome, 1920 va ~1366)

Tekshirilgan holatlar: 0 ofis (`empty`), 1 ofis, 20 xodim, juda uzun ofis nomi (`cp-ishonch-savdo-warehouse-backend-integration-service-v2`), 9 ta tab ~1366 kenglikda + aloqa uzilgan, bildirishnomalar 0 / 100.
Yaxshi chiqqanlar: bo'sh ofis kartasi, 0 bildirishnomada bo'sh holat, 100 tasida "99+" belgisi, "Oldingilarini ko'rsatish (50)", kun bo'yicha guruhlash, 20 xodimda `/` qidiruv, tablar scroll bo'lganda fade. 1366 kenglikda topbar sig'adi: hamma tugma ko'rinadi, gorizontal scroll yo'q.

**Medium**
- **E1. Bildirishnomadagi ofis chipi uzun nomda popover'dan chiqib ketadi.** Natijada gorizontal scrollbar paydo bo'ladi va o'qilmagan nuqtasi matn ustiga tushadi. Tuzatish: `.co-notif` meta chipiga `max-width: 180px` va ellipsis, to'liq nom `title` da. Popover'da `overflow-x: hidden`. Qabul: 60 belgili ofis nomida gorizontal scroll yo'q, nuqta o'z joyida.
- **E2. Waiting qatorida qisqa nom ham kesiladi** ("qa-engin…"). `.co-agent__side` "Javob berish" uchun doim 100px egallaydi, natijada body uchun 90px qoladi. Tuzatish: side ustuni tabiiy kengligida qoladi. Hover/fokusda tugma side ustuni ustiga chiqadi (absolute, o'ngdan), nomning oxiri shu paytda `mask-image` bilan xiralashadi. Qator balandligi o'zgarmaydi. Qabul: hover'siz holatda waiting qatoridagi nom boshqa qatorlardagidek kesiladi; "qa-engineer" to'liq ko'rinadi.
- **E3. Uzun nomli tab boshqa tablarni siqib chiqaradi.** ~1366 kenglikda 9 ta tabdan 2–3 tasigina ko'rinadi. Tuzatish: `.co-tab { max-width: 200px }`, nom ellipsis bilan, to'liq nom `title` da. Faol tab ham shunday. Qabul: 60 belgili nom ~200px egallaydi.

**Low**
- **E4.** Rail sarlavhasi ostida uzun ofis nomi 2 qatorga o'raladi ("20 ta · ishonch-savdo-…"). U 1 qatorda ellipsis bilan, to'liq nomi `title` da bo'lsin.
- **E5.** Bo'sh ofisda HUD (kun/kech va kamera) ko'rinadi. Bu ma'qul, chunki sahna bor — o'zgarish kerak emas, faqat qayd uchun.
