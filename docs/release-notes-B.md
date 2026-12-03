# Claude Office — Reliz B: nima o'zgardi

> 2026-12-03 · Javlonbek uchun qisqa sharh · Teg: `reliz-b.1` (commit 7947ecc)

## Qisqacha

- Server deyarli hech narsa sarflamaydi: 1 ta tab ochiq bo'lsa **21% → 2.5%**, 3 ta har xil ofis ochiq bo'lsa **5.4%** (1 yadroga nisbatan).
- Mehmon rejimi xavfsizroq: mehmon faqat siz ulashgan ofisni ko'radi. Login hujumlariga qarshi limitlar qo'shildi.
- Deploy bitta buyruq: zaxira, almashtirish, tekshiruv va xato bo'lsa avtomatik qaytarish.

## Interfeys (dizayner qo'shadi)

_Bu bo'limni ui-ux-designer to'ldiradi._

## Server

### Tezlik

| Ssenariy | Reliz A'gacha | Reliz A | Reliz B |
|---|---|---|---|
| 1 tab | 21.0% | 12.6–13.8% | **2.5%** |
| 3 / 5 tab, bitta ofis | 55 / 84% | ~14% | **2.7 / 2.4%** |
| 5 tab, 3 xil ofis | — | ~21% | **5.4%** |
| Yashirin tab yoki brauzer yopiq | — | 0.1–0.3% | 0.1% |

QA rasmiy o'lchovi. Batafsil: `docs/qa/perf-report.md` va `docs/qa/report.md`.

Nima qildik:
- **`cpanel-state` doimiy rejimda.** Har soniyada Python'ni qayta ishga tushirish o'rniga bitta jarayon ishlaydi va so'rovga ~0.02 s sarflaydi. Brauzer yopilsa, 30 s dan keyin u ham yopiladi. Eski `cpanel-state` bo'lsa, server o'zi oddiy usulga qaytadi.
- **Har soniyada 3 ta buyruq.** Ofislar soni qancha bo'lsa ham shu. tmux ma'lumoti hamma ofislar uchun birdaniga olinadi. Git branch faylidan o'qiladi, `git` buyrug'i chaqirilmaydi.
- **Moslashuvchan interval.**
  - Xodimlar bo'sh bo'lsa, holat 2 s da bir yangilanadi; kimdir ishlayotgan yoki kutayotgan bo'lsa — 1 s da.
  - Siz topshiriq bersangiz, model almashtirsangiz yoki ruxsatga javob bersangiz, holat darhol yangilanadi.

### Mehmon rejimi

- **Faqat ulashilgan ofislar.** Mehmonga faqat `cpanel-office guest start cp-<ofis> …` da ko'rsatilgan ofislar ko'rinadi.
  - Ro'yxat bo'sh bo'lsa, mehmon hech bir ofisni ko'rmaydi.
  - `cp-javlonbek` hech qachon ko'rinmaydi.
  - Branch nomi faqat `--show-branch` bilan ko'rinadi.
- **Ulashilganlar ro'yxati.** Sizning oynangizda mehmon rejimi yoqiq ekani va qaysi ofislar ulashilgani ko'rinadi.
- **Login himoyasi.**
  - Bitta IP: 5 ta xato urinishdan keyin 10 daqiqa blok.
  - Hamma IP'lar birga: daqiqasiga 30 ta urinish. Undan keyin urinishlar rad etilmaydi, faqat 3 s sekinlashadi — to'g'ri parolli mehmon baribir kiradi.
- **Ulanish limitlari.**
  - Bitta IP'dan 3 tagacha, jami 20 tagacha ulanish.
  - Mehmon sekundiga 10 tadan ortiq xabar yuborsa, ortiqchasi tashlab yuboriladi. To'xtamasdan yog'dirsa, ulanish uziladi.
- **Standart holatda lokal.** Mehmon serveri faqat `127.0.0.1` da ishlaydi, internetga Funnel orqali chiqadi. Funnel faqat mehmon serveri ishlab turganda yoqiladi.

### Egasi tokeni (hozircha o'chiq)

Egasi rejimi uchun qo'shimcha himoya tayyor. Ofisni faqat `cpanel-office` bilan ochish mumkin bo'ladi: brauzerga bir martalik kod beriladi, u 30 kunlik cookie'ga almashadi. Bu relizda u **o'chiq**, `OFFICE_OWNER_TOKEN=on` bilan yoqiladi. Keyingi relizda standart holatda yoqiladi. O'shanda eski ochiq tablar "Sessiya eskirgan" deb ko'rsatadi va ofisni `cpanel-office` orqali qayta ochish kerak bo'ladi.

### Ishonchlilik

- **tmux yiqilsa yoki o'rnatilmagan bo'lsa** ofislar ro'yxati bo'sh ko'rinadi, ekran qotib qolmaydi.
- **Buzilgan `cp-*` sessiya** (masalan, 1-oynasi yopilgan) boshqa ofislarni ko'rsatishga xalaqit bermaydi.
- **Server barqarorligi.**
  - Juda katta WS xabar ulanishni yopadi, server esa ishlashda davom etadi.
  - Kutilmagan xatolar serverni yiqitmaydi.
- **Sahifa xavfsizligi.** CSP (brauzer xavfsizlik siyosati) kuzatish rejimida qo'shildi: buzilishlar faqat qayd qilinadi, hech narsa bloklanmaydi.

### Deploy

`tools/deploy.sh` — jonli nusxani yangilash. Bosqichlar `docs/deploy-checklist.md` bo'yicha:

1. Testlar.
2. Alohida papkada build va smoke.
3. Zaxira: `~/.local/share/claude-office.bak-<vaqt>`.
4. Almashtirish.
5. `cpanel-office restart`.
6. Tekshiruv. Xato bo'lsa, avtomatik orqaga qaytariladi.

Buyruq qismlari:
- **`--ref <teg>`** — aniq relizni o'rnatadi; ishchi papkadagi o'zgarishlar aralashmaydi.
- **`--with-guest`** — mehmon serveri ishlab turgan bo'lsa, uni o'sha ulashish ro'yxati bilan qayta ishga tushiradi.
- **Standart rejim — faqat ko'rsatish (dry-run).** Haqiqiy yangilash faqat `--apply` va sizning "ha"ingiz bilan.

## Yangi sozlamalar (env)

| O'zgaruvchi | Standart | Nima uchun |
|---|---|---|
| `OFFICE_GUEST_OFFICES` | bo'sh | Mehmonga ko'rinadigan ofislar (`cpanel-office guest start` beradi) |
| `OFFICE_GUEST_SHOW_BRANCH` | 0 | Mehmonga branch nomini ko'rsatish |
| `OFFICE_GUEST_MAX_PER_IP` | 3 | Bitta IP'dan mehmon ulanishlari |
| `OFFICE_LOGIN_GLOBAL_PER_MIN` | 30 | Hamma IP'lar uchun daqiqasiga login urinishlari |
| `OFFICE_LOGIN_GLOBAL_DELAY_MS` | 3000 | Limit tugaganda qo'shimcha kechikish |
| `OFFICE_CSP` | report | CSP rejimi |
| `OFFICE_OWNER_TOKEN` | o'chiq | `on` — egasi tokenini yoqadi |
| `OFFICE_OWNER_TOKEN_FILE` | `~/.config/cpanel/office-owner.token` | Token fayli |
| `OFFICE_POLL_BUSY_MS` / `OFFICE_POLL_IDLE_MS` | 1000 / 2000 | Poll intervali |
| `OFFICE_STATE_SERVE` | yoqiq | `0` — `cpanel-state --serve`ni o'chiradi |

To'liq ro'yxat: `docs/ops.md`.

## Yangilash (migratsiya)

1. `tools/deploy.sh --ref reliz-b.1 --dry-run --with-smoke --with-guest` — avval faqat tekshiruv.
2. Siz "ha" desangiz: shu buyruq `--apply` bilan.
3. Ochiq brauzer tabi bir necha soniyada o'zi qayta ulanadi.
4. Mehmon serveri ishlayotgan bo'lsa, `--with-guest` uni ulashish ro'yxati bilan qayta ko'taradi.
   - Ro'yxat bo'sh bo'lsa, mehmon hech narsa ko'rmaydi.
   - Ulashish: `cpanel-office guest start cp-<ofis>`.
5. Orqaga qaytarish: `tools/deploy.sh --rollback <zaxira> --apply`.

## Keyingi relizda (C)

- **Egasi tokeni** standart holatda yoqiladi.
- **`/health`da poller holati:** `ok`, `degraded` yoki `fail`, batafsil JSON bilan. (`cpanel-office start/restart` `ok`ni kutishni allaqachon biladi, lekin reliz-b.1 serveri doim `ok` qaytaradi — kutish haqiqiy ma'no C'da oladi.)
- **`--serve` qayta ishga tushganda** birinchi holat 1.5 s ichida keladi.
