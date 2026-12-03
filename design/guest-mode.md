# Mehmon rejimi — UX audit va spec

> 2026-12-03 · ui-ux-designer · Manba: `server/auth.js` (`guestView`), `server/ws.js`, ui3 mehmon variantlari (harness `?scenario=guest`), main'dagi login (7809). Egasi: fe-2 (UI), backend (matnlar/server).
> Kim: Funnel (`https://<host>.ts.net/office/`) orqali parol bilan kiradigan tashqi kuzatuvchi — ko'pincha **telefonda**, birinchi marta, kontekstsiz.

## 1. Mehmon nimani ko'radi / ko'rmaydi

| Ko'radi | Ko'rmaydi |
|---|---|
| Ofis tablari (sess nomi), branch, bugungi tokenlar | loyiha papkasi (`dir`), pane id'lari |
| Xodimlar: rol, holat, vaqt, model, shaxsiy rang | joriy ishning to'liq matni — faqat birinchi so'z (`Bash`, `SendMessage X`) |
| Waiting: `ruxsat kutyapti` (buyruqsiz) | ruxsat dialogi, prompt, variantlar (server `permission` ni olib tashlaydi) |
| Yordamchi turlari (`coder`, `runner`) | yordamchi tavsifi |
| Servislar: nom, ishlayapti / to'xtagan · kod | servis loglari |
| 3D sahna (bir xil), yorliqlar | terminal, composer, model select, "Ofis ochish", bildirishnomalar (server yubormaydi) |

**Qaror (security-engineer, 2026-12-03, server filtri — backend B9):** mehmonga eng kam ma'lumot beriladi. Mehmon **faqat egasi ulashgan ofis(lar)ni** ko'radi, boshqa ofis nomlari unga umuman yuborilmaydi. Branch standart holatda yashirin, faqat egasi aniq yoqsa ko'rinadi. Token, rol, holat, model va rang ko'rinaveradi.

UI (mehmon):
| Holat | Ko'rinish |
|---|---|
| 1 ta ulashilgan ofis | tablar qatori yo'q; brenddan keyin ofis nomi oddiy matn (`--co-text-small`, muted) sifatida turadi, bosilmaydi |
| 2+ ofis | odatdagi tablar, faqat ulashilganlar |
| 0 ta ofis | `.co-empty` kartasi: ikonka `users`, sarlavha "Egasi hali ofis ulashmagan", matn "Ofis ulashilishi bilan jamoa shu yerda paydo bo'ladi." CTA va buyruq yo'q. Rail va HUD yashirin |
| branch yashirin | topbar'da branch chipi yo'q (bo'sh joy qolmaydi) |

Qabul: mehmon WS xabarlarida ulashilmagan sess nomlari yo'q (Network → WS); 1 ofisda `.co-tabs` DOM'da yo'q; 0 ofisda "Egasi hali ofis ulashmagan".

## 2. Topilmalar

**G1 — High (mehmon uchun). Telefonda tepa panel sig'maydi va sheet header buziladi** — bu `qa-fe2-harness.md` dagi H1. Funnel'dan keladigan mehmon odatda telefonda bo'ladi, shuning uchun uning birinchi taassuroti shu buzilgan ekran. **Ustuvorlik:** Reliz B'dagi responsive o'tish mehmon ko'rinishidan boshlansin.

**G2 — Medium. Sahna yuklanayotganda hech qanday holat ko'rsatilmaydi.** Modellar ~9.5 MB, internet va telefon orqali bir necha soniya yuklanadi. Shu vaqt ichida qorong'i bo'sh ekran turadi, "buzilgan" degan taassurot qoladi. UI sahnaning `ready` hodisasini kutmaydi.
- Spec: sahna markazida glass karta `.co-empty` uslubida ko'rsatiladi: logo, "Ofis yuklanmoqda…" va progress chizig'i (sahna `progress` beradi, bermasa — noaniq shimmer). Rail va topbar darhol ishlaydi.
- `ready` kelganda karta 320 ms ichida yo'qoladi.
- 15 s dan keyin ham `ready` kelmasa: "Sahna sekin yuklanmoqda — xodimlarni chapdagi ro'yxatdan kuzatishingiz mumkin" + "Sahnasiz davom etish" (ghost). Bosilsa sahna yuklanishi to'xtaydi, ro'yxat qoladi.
- Mehmon va `pointer: coarse` uchun sahna sifati boshidanoq `low`.
- Qabul: DevTools'da Network "Slow 4G" bilan ochilganda karta va progress ko'rinadi, rail ishlaydi; 15 s da sekin yuklanish matni chiqadi.

**G3 — Medium. "Sizni kutyapti" mehmonga noto'g'ri gapiradi.** Ruxsatni mehmon emas, ofis egasi beradi. Hozir mehmon rail'da `SIZNI KUTYAPTI`, pill'da `sizni kutyapti`, bannerda `{rol} ruxsat kutyapti` + `Ochish` ni ko'radi. Natijada u o'zidan biror harakat kutilyapti deb o'ylaydi.
- Spec: `body.is-guest` da (yoki `store.guest`) matnlar quyidagicha almashadi:

| Joy | Egasi | Mehmon |
|---|---|---|
| holat (pill, rail, chip aria-label) | `sizni kutyapti` | `ruxsat kutyapti` |
| rail guruhi | `Sizni kutyapti · N` | `Ruxsat kutyapti · N` |
| xulosa pill | `N kutyapti` | `N kutyapti` (o'zgarmaydi) |
| banner | `{rol} ruxsat kutyapti: {buyruq}` + `Ochish` | `{rol} ofis egasining javobini kutyapti` + `Ko'rish` |

  Rang va ikonka (amber) o'zgarmaydi — holat bir xil, faqat kimga tegishli ekani aniqroq aytiladi. DS §6 ga izoh qo'shiladi.
- Qabul: `?scenario=guest` da "sizni" so'zi hech qayerda yo'q.

**G4 — Low. "Faqat ko'rish" belgilarining izchilligi.** Hozir mazmun bir xil, lekin har joyda boshqacha yozilgan:
- login: "Faqat ko'rish rejimi — terminal va boshqaruv yopiq";
- topbar chipi: "Mehmon · faqat ko'rish", title "Terminal va boshqaruv faqat ofis egasiga ochiq";
- mehmon kartasi: "Terminal va boshqaruv faqat ofis egasiga ochiq. Siz holat va jarayonni kuzatishingiz mumkin."

Bu qabul qilinadi. Shart: yangi joylarda ham faqat shu ikki ibora ishlatilsin — "faqat ko'rish" (qisqa) va "Terminal va boshqaruv faqat ofis egasiga ochiq" (to'liq). Ikonka hamma joyda `eye` (chip) yoki `lock` (karta), boshqasi emas.

**G5 — Low. Sessiya eskirganda** (12 soatlik token) bannerda "Sessiya eskirgan. Parol bilan qayta kiring" chiqadi va login'ga havola beradi — to'g'ri. SA qarori: URL'da `next` parametri **bo'lmaydi** (open redirect xavfi), login'dan keyin har doim `./` ga qaytiladi. "O'sha ofisga qaytish" klientda hal qilinadi: oxirgi tanlangan ofis prefs'da (localStorage) saqlanadi va hali ulashilgan bo'lsa avtomatik tanlanadi, aks holda birinchi ulashilgan ofis ochiladi. Qabul: mehmon B ofisda turib qayta kirsa, B ochiladi; B ulashilmay qolgan bo'lsa — birinchi ulashilgan ofis.

**G6 — info. Login sahifasi kontekstsiz** ("Claude Office" + parol). Bu ataylab shunday: autentifikatsiyadan oldin egasining ismi yoki loyiha nomi chiqmasin. O'zgartirilmaydi.

**G7 — info. Birinchi ochilish maslahatlari** mehmonga faqat 1 (rail) va 4 (kamera) ko'rsatiladi (DS §7.13).

## 3. Birinchi taassurot — maqsadli oqim (Funnel, telefon)

1. Link → login: logo, bitta maydon, katta "Kirish" tugmasi, faqat ko'rish izohi. Klaviatura avtomatik ochiladi (`autofocus`).
2. Kirish → darhol topbar (mehmon chipi bilan) va markazda "Ofis yuklanmoqda…" kartasi (G2). Xodimlar ro'yxati telefonda "Xodimlar" tugmasi orqali ochiladi (H1).
3. Sahna tayyor → kamera ofisni ko'rsatadi, amber romb va yorliqlar ko'rinadi, 1-maslahat chiqadi.
4. Xodimni bosish → mehmon kartasi (terminalsiz), qulf izohi bilan.

Qabul: 390×844, Slow 4G — 3 soniya ichida mehmon "nimadir yuklanyapti" deb tushunadi (karta), hech bir ekranda gorizontal scroll yo'q, "sizni kutyapti" matni yo'q.

## 4. Egasi ko'rinishida ulashish belgisi (Reliz B, faqat o'qish uchun)

SA qarori: Reliz B da ulashish faqat CLI orqali qilinadi — `cpanel-office guest start <ofis> [<ofis>…]`. UI faqat holatni ko'rsatadi, uni o'zgartirmaydi.

- **Ulashilgan ofis tabi:** ofis nomidan keyin `eye` ikonka (`co-icon--sm`, `--co-idle` rangi). Tab `title`: "{ofis} — mehmonlarga ko'rinadi (faqat ko'rish)". Faol tabda ham, nofaol tabda ham chiqadi.
- **Topbar meta:** mehmon serveri ishlayotgan bo'lsa, ulanish pill'i yonida idle rangdagi pill `eye` + "Mehmon · N ofis" chiqadi. Hover/fokusda boy tooltip ochiladi: ulashilgan ofislar ro'yxati, branch ko'rinishi (yoqiq/yo'q), pastda mono matn "o'zgartirish: cpanel-office guest start …". Pill bosilmaydi.
- Mehmon serveri o'chiq bo'lsa, na pill, na tabdagi `eye` ko'rinadi.
- Ma'lumot manbai: `state.guestShare {enabled, offices, showBranch}` (architecture.md §3.6.2). `enabled=false` bo'lsa belgilar yo'q; `offices` — ulashilgan sess ro'yxati; `showBranch` — tooltip'dagi "Branch: ko'rinadi/yashirin".
- Qabul: `guest start cp-mms` dan keyin egasi UI'sida mms tabida `eye` va "Mehmon · 1 ofis" ko'rinadi; `guest stop` dan keyin ikkalasi ham yo'qoladi.

**Branch ko'rinishi (security-engineer qarori):** `cpanel-office guest start … --show-branch` (server tomonida `OFFICE_GUEST_SHOW_BRANCH=1`). Standart holatda o'chiq, UI'da sozlamasi yo'q. Shartlar:
1. Flag har bir `guest start` da qaytadan beriladi va saqlanmaydi.
2. Yoqilganda start chiqishida bir qator chiqadi: "branch nomlari mehmonga ko'rinadi".
3. Flag faqat branch'ni ochadi. Papka, pane va buyruq matnlari baribir yashirin qoladi.

Egasi UI'sida bu holat meta pill'ining tooltip'ida ko'rinadi: "Branch: ko'rinadi" yoki "Branch: yashirin".

**Keyingi bosqich (C):** egasining UI'sidan ulashishni boshqarish — "Mehmonlar" popover'i, har ofis uchun "Mehmonga ko'rsatish" toggle'i va "Branch ham ko'rinsin" sozlamasi. Buning uchun egasi va mehmon serverlari orasida umumiy holat va jonli qayta o'qish kerak bo'ladi. Branch sozlamasi security-engineer bilan alohida hal qilinadi. Mockup hozircha qilinmaydi.
