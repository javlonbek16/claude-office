# UX audit — hozirgi Claude Office UI

> Sana: 2026-12-03 · Muallif: ui-ux-designer · Manba: `public/index.html`, `office.css`, `office.js`, `office3d.js`, `server.js` (LOGIN_HTML)
> Tekshiruv: http://127.0.0.1:7788/?demo (soxta holatlar), Chrome, 1568×744 va 1920×967 viewport. Topshiriq yuborilmadi, terminalga hech narsa yozilmadi.
> Skrinshotlar: `design/audit/`

| # | Skrinshot | Nima ko'rinadi |
|---|---|---|
| 01 | `audit/01-ofis-umumiy.jpg` | Ofis umumiy ko'rinishi (3D, kunduz) |
| 02 | `audit/02-yorliqlar-zoom.png` | Sahna yorliqlari yaqindan |
| 03 | `audit/03-drawer.jpg` | Drawer ochiq (team-lead) |
| 04 | `audit/04-bildirishnomalar.jpg` | Bildirishnomalar paneli |
| 05 | `audit/05-modal-yorliq-ustida.jpg` | "Ofis ochish" modal — yorliqlar modal ustida |
| 06 | `audit/06-mehmon-drawer.jpg` | Mehmon rejimida xodim tanlangan |

## Umumiy xulosa

3D sahnaning o'zi allaqachon yaxshi (soyalar, AO, odamlar, o'yinxona) — "oddiy" hissini asosan **HTML qatlami** beradi: tekis kulrang topbar, standart `<button>`/`<select>`, emoji-ikonkalar, yagona tipografika va ierarxiyasi yo'q, holat ranglari tasodifiy (tmux ranglari, `#3d5a80` primary, `#e5c07b` accent). UI va sahna ikki xil dunyodan kelgandek: sahna iliq va hajmli, UI esa tekis terminal-panel.

Asosiy UX muammo — **"kim meni kutyapti?"** degan eng muhim savolga tez javob yo'q: ruxsat kutayotgan xodim faqat sahnadagi kichik sariq pufakcha va bildirishnomalar ro'yxatida; ro'yxat/panel yo'q, yorliqlar bir-birini bosib ketadi.

## Topilmalar (ustuvorlik bo'yicha)

### High

| # | Joy | Muammo | Nega foydalanuvchiga zarar | Tuzatish |
|---|---|---|---|---|
| H1 | Modal (05) | CSS2D yorliqlari va pufakchalar `#modal` ustida chiqadi — `.labels3d` z-index modal qatlamidan baland/teng. Modal matni yorliqlar ostida qoladi, "Suhbatlarni ko'rish", "Bekor qilish" tugmalari yopiladi | Formani o'qish va bosish qiyin, buzilgan ko'rinadi | Z-qatlam tokenlari (`--co-z-*`): yorliqlar 10, modal 70. Modal ochilganda scrim + blur |
| H2 | Sahna (01, 02) | Yorliqlar va pufakchalar zich joylashganda ustma-ust tushadi (frontend-developer ↔ backend-developer, qa ↔ "Agent coder"). LOD yo'q: har doim to'liq rol + model + token + pufakcha | Kim qayerda va nima qilayotgani o'qilmaydi; sahna "shovqinli" | LOD 3 bosqich (zoom bo'yicha), busy pufakchasi faqat yaqin zoomda/hover'da; ustuvorlik bo'yicha to'qnashuvni hal qilish (waiting > busy > idle > off) |
| H3 | Butun ilova | "Sizni kutyapti" (ruxsat) holati uchun yagona joy yo'q. Faqat sariq pufakcha + toast (12 s) + bell ro'yxati | Agent ruxsat kutib daqiqalab turib qoladi — jamoa ishi to'xtaydi. Bu mahsulotning eng qimmat holati | Topbar ostida doimiy **diqqat banneri** ("frontend-developer ruxsat kutyapti · Ochish"), xodimlar panelida waiting guruhi tepada, sahnada amber "!" mayoq |
| H4 | Navigatsiya | Xodimlar ro'yxati yo'q — xodimni topish uchun sahnadan qidirish kerak; aylantirilgan/kattalashtirilgan kamerada ba'zilari ko'rinmay qoladi | Sekin, ko'p klik; 10+ xodimda (hire) yanada qiyin | Chapda yig'iladigan **xodimlar paneli (roster rail)**: holat, joriy ish, vaqt, yordamchilar; 1–9 tugmalari |
| H5 | Drawer (03) | Drawer ekranning 64% ini egallaydi, terminal matni esa ko'pincha 3–10 qator — katta bo'sh qora maydon; sahna tepada tor polosaga qisiladi. O'lchamni o'zgartirish faqat "⤢" (64% ↔ 93%) | Kontekst (sahna) yo'qoladi, bo'sh joy behuda | Sudrab o'zgartiriladigan sheet (snap 40/64/92vh), kamera tanlangan xodimni ko'rinadigan qism markaziga qo'yadi; rail ixcham rejimga o'tadi |
| H6 | Drawer header (03) | Holat pill'i demo'da "● ishlayapti", terminal esa "uxlayapti" deydi; "off" holati UI'da "○ ishlamayapti", sahnada "💤 uxlayapti" — **bir holat uch xil nomlanadi** | Ishonch pasayadi, foydalanuvchi qaysi biri to'g'riligini bilmaydi | Yagona lug'at: busy=ishlayapti, waiting=sizni kutyapti, idle=tayyor, off=uxlayapti, error=to'xtagan (design-system.md §6) |

### Medium

| # | Joy | Muammo | Nega zarar | Tuzatish |
|---|---|---|---|---|
| M1 | Topbar | Ierarxiya yo'q: brend, 7 ta ofis tabi, branch, token, bell, "2D ko'rinish", "Ofis ochish" bir qatorda bir xil vaznda. Faol tab faqat ingichka sariq ramka | Ko'z qayerga qarashni bilmaydi; primary harakat ajralmaydi | Suzuvchi shisha topbar: chap — brend + tablar, o'ng — meta chiplar + bell + yagona primary tugma. Faol tab — accent fon + pastki chiziq |
| M2 | Topbar | Boshqa ofislarda ruxsat kutayotgan xodim borligi ko'rinmaydi | Boshqa repo'dagi agent soatlab kutishi mumkin | Tabda amber nuqta (o'qilmagan warn bildirishnomalardan klientda hisoblanadi) |
| M3 | Bildirishnomalar (04) | 200 ta yozuv bitta ro'yxatda, filtr/guruh yo'q; o'qilmagan va o'qilgan faqat opacity bilan farq qiladi; xabar matni aralash tilda ("Claude needs your permission") | Muhimini (ruxsat) topish qiyin | Filtr (Hammasi/Ruxsat/Tugatdi/Xato), "Bugun/Kecha" guruhlari, o'qilmagan nuqta, matn o'zbekcha shablon bilan; 50 tadan keyin "Oldingilarini ko'rsatish" |
| M4 | Modal | Bosqichlar ko'rinmaydi: papka → "Suhbatlarni ko'rish" → radio → "Ochish". Xato holati yo'q (papka topilmasa jim), yuklanish holati yo'q, "Ochish" bo'sh papkada ham faol ko'rinadi | Foydalanuvchi nima bo'layotganini bilmaydi | Inline xato, skeleton, primary disabled holati, oxirgi papkalar, footer'da `cpanel` eslatmasi |
| M5 | Composer | Bir qatorli `<input>`, uzun topshiriq ko'rinmaydi; maslahat matni uzun va doim ko'rinib turadi (1 qator to'liq egallaydi) | Uzun TZ yozish noqulay; vizual shovqin | Avto-o'suvchi textarea (1–6 qator), Enter yuborish / Shift+Enter yangi qator, maslahat kbd-chiplar bilan |
| M6 | Sahna HUD | Pastdagi yordam matni bitta uzun qator (~150 belgi) doim ko'rinadi; kamera tugmalari belgilar bilan (⟲ ＋ ⌂), tooltip'siz klaviatura qisqa yo'llari | Shovqin; yangi foydalanuvchi baribir o'qimaydi | "Boshqaruv ?" tugmasi → popover; ikonka tugmalar title + qisqa yo'l bilan; kun/kech tanlovi |
| M7 | Holat ranglari | busy yashil `#98c379` va idle oq/kulrang, waiting sariq `#f2c94c`, off qizil `#e06c75` (pill) — "uxlayapti" qizil bo'lib xato kabi ko'rinadi | Noto'g'ri signal: uxlab yotgan agent "xato"dek | off = kulrang, error = qizil (faqat haqiqiy xato/servis to'xtashi) |
| M8 | Kontekst/token | "bugun 2.4M tok · kontekst 30k" — kontekst chegarasiga nisbatan qancha ekani ko'rinmaydi; batafsil faqat `title` tooltip | /compact vaqtini sezish qiyin | Kontekst o'lchagich (ctx/limit, 70%/90% chegaralar), boy tooltip |

### Low

| # | Joy | Muammo | Tuzatish |
|---|---|---|---|
| L1 | Ikonkalar | Emoji (🏢 🔔 👁 💤 ☕ ⚠) — OS'ga qarab har xil chiqadi, o'lchami nazoratsiz | Lokal SVG sprite (Lucide uslubi), `currentColor` |
| L2 | Tipografiya | `system-ui` 14px va `ui-monospace` aralash, o'lcham/og'irlik shkalasi yo'q | Inter + JetBrains Mono (lokal woff2), 9 bosqichli shkala |
| L3 | Login | Oddiy karta, parolni ko'rsatish yo'q, bloklanganda faqat matn, emoji logo | Shisha karta, blur fon (sahna), ko'z tugmasi, xato/bloklangan holatlar |
| L4 | Bo'sh ofis | Matn faqat qora overlay ustida, harakat tugmasi yo'q (faqat matnda eslatiladi) | Markaziy karta: primary "Ofis ochish" + `cpanel` buyrug'ini nusxalash |
| L5 | Ulanish | WebSocket uzilganda ko'rinadigan holat yo'q | Topbar'da "Qayta ulanmoqda…" pill, sahna xira |
| L6 | Kirish imkoniyati | Ikonka-tugmalarda `aria-label` yo'q (✕ ⤢), toast'lar `role=status` emas, fokus halqasi ko'rinmaydi (`outline:none`) | `aria-label`, `role`, `:focus-visible` halqasi (token) |
| L7 | 2D rejim | "2D ko'rinish" tugmasi qo'shimcha kod va qaror — foydalanuvchi qarori bilan olib tashlanadi | `btn-view`, `office.js` dagi canvas chizish va `.tag/.bubble` CSS olib tashlanadi |
| L8 | Mobil/tor ekran | Topbar o'ralmaydi (7 tab + meta), notif paneli 380px qat'iy, drawer header tugmalari siqiladi | ≤1100px — rail ixcham; ≤720px — tablar o'rniga ofis select, popover to'liq kenglik |

## Kontrast tekshiruvi (hozirgi)

| Juftlik | Nisbat | WCAG AA |
|---|---|---|
| `--muted #8a90a2` / `--panel #1d2029` | 5.1:1 | ✓ |
| `.view-help` 12px `#8a90a2` sahna ustida (soya bilan) | o'zgaruvchan; parket (`#c9a47e`) ustida 1.4:1 | ✗ |
| `.btn.primary` oq / `#3d5a80` | 7.1:1 | ✓, lekin brend bilan bog'liq emas |
| `.l3-tag small #aab3c4` / `rgba(14,17,25,.82)` | ~8.6:1 | ✓ |
| Sariq pufakcha `#111` / `#f2c94c` | 11.9:1 | ✓ |

Yangi tokenlar uchun kontrast: `design-system.md` §2.

## Nima yaxshi — saqlanadi

- 3D sahna, odam animatsiyalari, o'yinxona, xodimlar orasidagi "gaplashish" — mahsulotning o'ziga xosligi.
- Tanlanganda kamera xodimga yaqinlashishi va yopilganda qaytishi.
- Mehmon rejimida server tomonida ma'lumotni qisqartirish (`guestView`).
- Bildirishnoma bosilsa boshqa ofisga o'tib xodimni ochish (`pendingOpen`).
- ↑/↓ topshiriqlar tarixi, tarix scroll ko'rsatkichi (`d-hist`).
