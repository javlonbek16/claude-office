# Assisted onboarding — sotuv operatori qo'llanmasi (M-17)

> Muallif: business-analyst · 2026-12-05 · Holat: **qoralama**. O'rnatish skripti (backend-2) hali yozilmagan. Buyruqlar backend-2 rejasidan olingan (05.12): CLI nomi `co-connector` va hub domeni vaqtincha, F-3/M-11 da o'zgarishi mumkin (§10).
> Bog'liq hujjatlar: `roadmap.md` M-17, X-11, R-5 · `product.md` US-2 (QM-2.1–2.8), §4 tariflar · `architecture.md` §3 (connector) · `security.md`.
> Mijozga beriladigan 1 sahifa: `onboarding-customer.md`.

## 1. Maqsad va chegara

Dasturchi bo'lmagan mijoz (R-5 desktop ilovasi chiqquncha) connector'ni o'zi o'rnata olmaydi. Sotuv operatori u bilan **30 daqiqalik onlayn uchrashuv** o'tkazadi. Uchrashuvda mijoz ekranini ulashadi va operator ko'rsatmasi bilan connector'ni o'rnatadi. Natijada mijozning mashinasi panelda **online** bo'ladi va birinchi ofisi 3D'da ko'rinadi.

Format: masofaviy uchrashuvda buyruqni mijoz o'zi bajaradi. Yuzma-yuz uchrashuvda operator mijoz noutbukida buyruqlarni o'zi yozishi mumkin. Lekin parol, Claude login va juftlash kodini panelga kiritishni har doim mijoz o'zi qiladi (§4). Assisted onboarding'ga Claude Code o'rnatish ham kiradi (decisions.md, 05.12).

Bu qo'llanma kimlar uchun emas: Linux'da terminal bilan ishlay oladigan dasturchi (u panel ko'rsatmasi bo'yicha o'zi o'rnatadi), Windows'ga to'g'ridan-to'g'ri (WSL2'siz) o'rnatish (bu R-2, 1.0 da).

## 2. Qo'llab-quvvatlanadigan tizimlar (MVP)

| Tizim | Holat | Izoh |
|---|---|---|
| Linux (Ubuntu 22.04+ va shunga o'xshashlar) | **asosiy** | Connector `systemd --user` xizmati bo'lib ishlaydi |
| macOS (13+, Intel va Apple Silicon) | **smoke darajasi** | launchd agenti bilan ishlaydi. To'liq qo'llab-quvvatlash B-5 da (beta). Mijozga "dastlabki qo'llab-quvvatlash" deb aytiladi |
| Windows 10 (2004+) / 11 | **faqat WSL2 orqali** | Connector WSL2 ichidagi Ubuntu'da ishlaydi. Native Windows — R-2 (1.0) |
| Boshqa (ChromeOS, eski Windows, 32-bit) | yo'q | Uchrashuv o'tkazilmaydi, mijoz kutish ro'yxatiga yoziladi |

## 3. Uchrashuvdan oldin (operator, 1 kun oldin)

1. **Anketani to'ldirish** — mijozdan so'raladi va CRM'ga yoziladi. Bu ma'lumot X-11 / Q4 statistikasi uchun ham kerak:
   - operatsion tizim va versiyasi (Windows 10/11, macOS versiyasi, Linux distributivi);
   - kompyuterda administrator huquqi bormi (Windows'da WSL2 o'rnatish va macOS'da ruxsatlar uchun kerak);
   - kompyuter shaxsiymi yoki korporativmi (korporativ antivirus, proxy, WSL taqiqlangan bo'lishi mumkin);
   - Claude obunasi (Pro/Max yoki Team) bormi va Claude Code'ga kira oladimi;
   - mashina doim yoqiq turadimi (uxlasa ofis panelda offline bo'ladi — QM-2.4).
2. **To'xtash shartlari**: 32-bit yoki qo'llab-quvvatlanmaydigan tizim; administrator huquqi yo'q va WSL2 o'rnatilmagan; korporativ siyosat taqiqlaydi. Bunday holatda uchrashuv belgilanmaydi va sababi CRM'ga yoziladi.
3. Mijoz **o'zi** panelda ro'yxatdan o'tadi va workspace ochadi (US-1). Operator uning nomidan akkaunt ochmaydi.
4. Mijozga `onboarding-customer.md` sahifasi va uchrashuv havolasi yuboriladi.
5. Windows mijozi uchun: WSL2'ni uchrashuvdan **oldin** o'rnatib qo'yishni so'rash mumkin (sahifadagi 1 qadam). O'rnatish qayta yuklashni talab qiladi va uchrashuv vaqtini yeydi.

## 4. Xavfsizlik qoidalari (majburiy)

- Operator mijoz kompyuterini **masofadan boshqarmaydi**. Faqat ekran ulashiladi, buyruqni mijozning o'zi yozadi yoki joylashtiradi.
- Hech qachon so'ralmaydi va ekranda ko'rsatilmaydi: parollar, Claude/Anthropic login ma'lumotlari, API kalitlari, 2FA kodlari, to'lov kartasi. Bunday narsa ekranga chiqsa operator "ekranni yashiring" deydi.
- Juftlash device-code oqimi bilan ishlaydi: skript terminalga kod chiqaradi (XXXX-XXXX, 10 daqiqa amal qiladi), mijoz uni **o'z** panelida ("Mashinalar → Ulash") kiritadi. Operator mijoz akkauntiga hech qachon kirmaydi va kodni o'zining panelida kiritmaydi. Aks holda mashina operatorning workspace'iga ulanib qoladi. Kod chatga yozdirilmaydi.
- Qurilma tokeni mashinada faqat egasiga o'qiladigan faylda saqlanadi, WSL2'da esa WSL ichida (Windows diskida emas). Operator token faylini ochmaydi, uni so'ramaydi va loglarga qo'shib yubortirmaydi.
- Operator mijoz fayllarini ochmaydi va nusxa olmaydi. Log kerak bo'lsa, mijoz uni o'zi yuboradi (§8).
- Masofadan yozish (ruxsat javobi, task) **sukut bo'yicha o'chiq** (QM-2.8). Operator uni mijozning roziligisiz yoqtirmaydi. Yoqishdan oldin nima ekanini tushuntiradi: paneldan agentga buyruq yuborish mumkin bo'ladi, 2FA majburiy.
- Uchrashuv yozib olinmaydi. Yozish kerak bo'lsa, mijozdan alohida rozilik olinadi.

## 5. Uchrashuv rejasi (≤ 30 daqiqa)

| # | Qadam | Kim | Natija |
|---|---|---|---|
| 1 | Salomlashish, maqsad va vaqtni aytish; maxfiylik: "kod va matnlaringiz kompyuteringizda qoladi, bulutga faqat holat ketadi" | operator | mijoz rozi |
| 2 | Ekran ulashish; panelga kirilganini va workspace borligini tekshirish | mijoz | panel ochiq |
| 3 | **Tizimga qarab tayyorlov** (§6): Windows — WSL2 Ubuntu terminali; macOS — Terminal; Linux — terminal | mijoz | terminal ochiq |
| 3a | Claude Code yo'q bo'lsa: rasmiy yo'riqnoma (docs.anthropic.com, Claude Code → o'rnatish) bo'yicha o'rnatiladi, keyin mijoz `claude` ni ishga tushirib brauzerda **o'zi** login qiladi. Operator login oynasiga qaramaydi | mijoz | `claude` ishlaydi |
| 4 | Panelda "Mashina qo'shish" → o'rnatish buyrug'ini nusxalash (`curl -fsSL https://‹hub-domen›/install.sh \| bash`) va terminalga joylashtirish | mijoz | skript ishga tushdi |
| 5 | Skript tekshiradi: Node 22+, `claude` bor va login qilingan, OS (Linux / macOS / WSL2), tmux. tmux yo'q bo'lsa o'zi o'rnatadi: Linux/WSL2'da apt orqali (sudo parolini mijoz o'zi kiritadi), macOS'da brew orqali. Keyin connector paketini o'rnatadi. Tekshiruvdan o'tmasa (masalan Node yoki Claude login yo'q, macOS'da brew yo'q) 2-kod bilan to'xtaydi va nima qilishni aytadi (§7) | skript | barcha tekshiruvlar "OK" |
| 6 | Skript juftlash kodi (XXXX-XXXX) va havolani chiqaradi. Mijoz **o'z** panelida "Mashinalar → Ulash" bo'limiga kodni kiritadi. Tasdiq oynasida workspace nomi, mashina nomi, OS va taxminiy joy/IP'ni tekshirib, "Ulash"ni bosadi (QM-2.9, 2.10). Operator tushuntiradi: "qurilma bildirgan" belgisi bor maydonlarni (nom va OS) qurilmaning o'zi yuboradi. Oynada "siz boshlamagan bo'lsangiz — Rad eting" ogohlantirishi bor. Shu ogohlantirishni mijozga ko'rsating: kelajakda kimdir unga kod yuborsa, uni rad etishi kerak. Skript tasdiqni kutadi | mijoz | 30 s ichida panelda **online** (QM-2.2) |
| 7 | Connector servis sifatida yoqiladi: Linux/WSL2 — `claude-office-connector.service` (systemd user) va `loginctl enable-linger`, macOS — LaunchAgent `com.claude-office.connector`. WSL2'da qo'shimcha ravishda Windows Task Scheduler'da "logon'da" vazifa yaratiladi (sukut bo'yicha, §6). Tekshirish: `co-connector status` | skript | qayta yuklashdan keyin ham ishlaydi |
| 8 | Skript "Birinchi ofisni ochaymi? (H/y)" deb so'raydi va papkani taklif qiladi (sukut `~/ClaudeOffice/Ofis-1`). Ofis sukut paketi bilan **lokal** ochiladi, keyin operator uni panelda 3D'da ko'rsatadi. Paneldan ofis yaratilmaydi, chunki bu masofadan yozish bo'ladi (QM-2.8) | mijoz + operator | ofis 5 s ichida ro'yxatda (QM-2.3) |
| 9 | Qisqa ko'rsatma: holatlar, bildirishnoma, offline nimani anglatadi, masofadan yozish (o'chiq), yangi ofis qo'shish (`co-connector office add <papka>` — mashinaning o'zida) | operator | savollar yo'q |
| 10 | O'chirish yo'lini ko'rsatish (§9) va yordam kanali | operator | mijoz biladi |
| 11 | CRM'ga yozish (§11) | operator | yozuv bor |

30 daqiqada tugamasa, ikkinchi uchrashuv belgilanadi. Sababi CRM'ga yoziladi va BA'ga haftalik yuboriladi.

## 6. Tizimga qarab tayyorlov

**Windows (WSL2).**
- WSL2 yo'q bo'lsa: PowerShell'ni administrator sifatida ochib `wsl --install` bajariladi → qayta yuklash → Ubuntu foydalanuvchi nomi va paroli o'rnatiladi. Parolni mijoz o'zi tanlaydi va aytmaydi.
- BIOS'da virtualizatsiya o'chiq bo'lsa, WSL2 ishlamaydi. Uchrashuv to'xtatiladi va mijozga yo'riqnoma beriladi.
- WSL ichida systemd yoqilgan bo'lishi kerak (yangi o'rnatishlarda odatda yoqiq). O'chiq bo'lsa, skript o'zi sozlamaydi va 3-kod bilan to'xtaydi. Shunda alohida qadam bajariladi:
  1. Ubuntu terminalida `/etc/wsl.conf` fayliga `[boot]` bo'limi va `systemd=true` qatori yoziladi. Buning uchun sudo kerak, Ubuntu parolini mijoz o'zi kiritadi.
  2. Windows PowerShell'da `wsl --shutdown` bajariladi va Ubuntu qayta ochiladi.
  3. O'rnatish buyrug'i qayta ishga tushiriladi.
- **Avtomatik ishga tushish:** `install` WSL2'ni aniqlasa, sukut bo'yicha Windows Task Scheduler'da foydalanuvchi darajasidagi "logon'da" vazifa yaratadi (admin kerak emas). Foydalanuvchi Windows'ga kirganda WSL va connector o'zi ishga tushadi (SA qarori, decisions.md 05.12).
- **Muhim cheklov:** Windows'ga foydalanuvchi kirmaguncha va kompyuter uyqu rejimida bo'lganda mashina panelda offline ko'rinadi. Bu mijoz sahifasida ham yozilgan, uchrashuvda yana bir marta aytiladi.

**macOS.**
- Terminal ilovasi ochiladi. Xizmat foydalanuvchi LaunchAgent'i bo'lib ishlaydi va login bo'lganda o'zi ishga tushadi, sudo kerak emas. Node yoki Homebrew yo'q bo'lsa, skript ko'rsatma chiqarib to'xtaydi (2-kod). Ko'rsatmaga amal qilinadi va skript qayta ishga tushiriladi.
- Tizim xavfsizlik oynalari chiqsa (fon jarayoni, tarmoq ruxsati), mijoz o'zi tasdiqlaydi.
- Mijozga aytiladi: macOS uchun bu dastlabki qo'llab-quvvatlash, muammo bo'lsa yordam kanaliga yozsin.

**Linux.** Terminal ochiladi, alohida tayyorlov kerak emas. Xizmat `systemd --user` bilan ishlaydi. Login qilmasdan ham ishlashi uchun skript `loginctl enable-linger` ni o'zi yoqadi (odatda sudo'siz). Yoqilmasa ham skript to'xtamaydi: "connector faqat siz tizimga kirganingizda ishlaydi" degan ogohlantirish chiqaradi va `co-connector status` ham shuni ko'rsatadi. `--no-linger` bayrog'i bilan bu qadam o'tkazib yuboriladi.

## 7. Tez-tez uchraydigan muammolar

| Belgi | Sabab | Nima qilinadi |
|---|---|---|
| Skript "Node 22 kerak" deydi (2-kod) | Node yo'q yoki eski | Skript ko'rsatgan usul bilan o'rnatiladi va skript qayta ishga tushiriladi |
| "Claude Code topilmadi" yoki "login qilinmagan" (2-kod) | Claude Code o'rnatilmagan yoki kirilmagan | Mijoz Claude Code'ni o'rnatadi va **o'zi** login qiladi. Operator login oynasiga qaramaydi |
| Juftlash muddati o'tdi (4-kod) yoki panel kodni qabul qilmaydi | Kod eskirgan (10 daq) yoki noto'g'ri yozilgan | `co-connector pair` bilan yangi kod olinadi |
| Skript "systemd yo'q" deydi (3-kod) | WSL2'da systemd o'chiq | §6, Windows bo'limidagi alohida qadam |
| Panel kodni qabul qilmaydi, "Tarifni oshiring" deydi | Tarif mashina limiti (Free — 1, Pro — 3) | Eski mashinani o'chirish yoki tarifni oshirish (QM-2.6) |
| Kod kiritildi, lekin 30 s da online bo'lmadi | Proxy/firewall chiquvchi WSS'ni bloklaydi | Boshqa tarmoqdan sinab ko'riladi; korporativ bo'lsa IT bo'limiga hub domeni yoziladi |
| Qayta yuklashdan keyin offline | Servis yoqilmagan (WSL'da systemd o'chiq, Linux'da linger yoqilmagan, macOS'da agent yuklanmagan) yoki WSL ishga tushmagan | `co-connector status` ogohlantirishini o'qing, kerak bo'lsa `co-connector restart`. WSL'da avval Windows'ga kirilganini tekshiring. Task Scheduler vazifasi bo'lmasa, `co-connector install` qayta ishga tushiriladi |
| Ofis ro'yxatda yo'q | Ofis (tmux sessiyasi) ochilmagan | Birinchi ofis ochiladi (5-jadval, 8-qadam) |
| Panel "yozish bu mashinada o'chiq" deydi | Bu xato emas, sukut sozlama (QM-2.8) | Mijoz xohlasa, mashinaning o'zida lokal yoqadi |

## 8. Loglar

Muammo hal bo'lmasa, mijoz `co-connector logs --lines 200` natijasini yoki log faylini yordam kanaliga **o'zi** yuboradi. Fayllar: Linux/WSL2 — `~/.local/state/claude-office/` papkasi, macOS — `~/Library/Logs/claude-office/` papkasi (`connector.log`, o'rnatish logi `install-<sana>.log`). backend-2 rejasiga ko'ra logga token, juftlash kodi, terminal matni va promptlar yozilmaydi. QA buni tekshiradi, M-15 security ko'rigiga ham kiradi. Token alohida faylda saqlanadi va **hech qachon yuborilmaydi**. Operator logni CRM'ga biriktiradi va mijozning boshqa fayllarini so'ramaydi.

## 9. O'chirish

1. Mashinada `co-connector uninstall --purge` bajariladi: servis to'xtatiladi va o'chiriladi, connector, qurilma tokeni va konfiguratsiya o'chiriladi. `--purge`siz token va konfiguratsiya qoladi (qayta o'rnatish uchun). Mijozning ofislari va fayllari o'chirilmaydi.
2. Panelda mashina o'chiriladi → qurilma tokeni darhol bekor qilinadi (QM-2.5).
3. Faqat 1-qadam qilinsa, mashina panelda offline bo'lib qoladi. Shuning uchun ikkala qadam ham ko'rsatiladi.

## 10. Ochiq savollar va ziddiyatlar

Hal bo'ldi (05.12):
- backend-2: ishga tushirish usuli, buyruqlar (`install`, `pair`, `status`, `logs`, `restart`, `uninstall`), chiqish kodlari (0 / 2 / 3 / 4), log joyi, servis nomlari, linger (skript yoqadi, `--no-linger`), tmux (skript o'rnatadi), birinchi ofis (`--office <papka>`, `--no-office`). M-17 boshlanganda interfeys shu bo'yicha qotiriladi.
- SA: juftlash device-code oqimi bilan ishlaydi. QM-2.1/2.6 yangilangan.
- PM + BA: kodni faqat mijoz kiritadi, tasdiq oynasi talablari QM-2.9 da. Birinchi ofis skriptda lokal ochiladi (decisions.md).

Ochiq:
1. WSL2 avtomatik ishga tushishi (Task Scheduler) sukut bo'yicha yoqiladi (SA qarori). Natijani backend-2 M-17 smoke'da tasdiqlaydi.
2. Paneldan ofis qo'shish QM-2.8 dan istisno qilinadimi — roadmap Q3 da security bilan ko'riladi. Hal bo'lguncha keyingi ofislar ham lokal qo'shiladi: `co-connector office add <papka>`, `office list`, `office remove <nom>` (backend-2, 05.12).
3. `curl | bash` usuli — M-15 security ko'rigida: skript imzosi yoki checksum'i, HTTPS majburiy.
4. Yordam kanali — sotuv bo'limi belgilaydi.

## 11. Uchrashuvdan keyin — CRM yozuvi

Har uchrashuvdan keyin quyidagilar yoziladi: sana; operator; OS va versiya; WSL2 oldindan o'rnatilganmi; davomiylik (daqiqa); natija (online / qisman / muvaffaqiyatsiz); muammolar (§7 jadvalidagi belgi nomi bilan); ikkinchi uchrashuv kerakmi. Hisobot haftada bir marta BA'ga beriladi. Bu **X-11** uchun asos: macOS ulushi katta bo'lsa, B-5 MVP'ga o'tkaziladi.

## 12. Qabul mezonlari (QA uchun)

- QM-17.1: Toza Ubuntu 22.04 mashinada qo'llanmaning §5 qadamlari bo'yicha mashina 30 daqiqadan kam vaqtda panelda online bo'ladi va birinchi ofis 3D'da ko'rinadi.
- QM-17.2: Toza Windows 11 + WSL2 (Ubuntu) da xuddi shunday. WSL2 o'rnatish vaqti 30 daqiqaga kirmaydi, agar u uchrashuvdan oldin bajarilgan bo'lsa.
- QM-17.3: macOS'da (smoke) o'rnatish, juftlash va launchd servisi ishlaydi. Qayta yuklashdan keyin mashina 60 s ichida online bo'ladi.
- QM-17.4: Linux va WSL2'da qayta yuklashdan keyin mashina operatorsiz online bo'ladi. WSL2'da bu Windows'ga kirilgandan keyin sodir bo'ladi (Task Scheduler vazifasi).
- QM-17.10: Skript oxirida birinchi ofisni so'raydi. "H" javobida `~/ClaudeOffice/Ofis-1` papkasida ofis ochiladi va 5 s ichida panelda chiqadi. `--no-office` berilsa ofis ochilmaydi.
- QM-17.5: §7 jadvalidagi har bir belgi uchun skript tushunarli xabar va hujjatdagi chiqish kodini beradi: Node yo'q yoki Claude login yo'q — 2; WSL2'da systemd o'chiq — 3; juftlash muddati o'tdi — 4. Tarif limitida panel aniq xabar ko'rsatadi. Xabarlar qo'llanmadagi ko'rsatmaga mos keladi.
- QM-17.6: `uninstall --purge`dan keyin mashinada connector jarayoni, servisi, tokeni va konfiguratsiyasi qolmaydi, ofis fayllari esa saqlanadi. Paneldan o'chirilgan mashina qayta ulana olmaydi.
- QM-17.7: Uchrashuv davomida operator ekranida parol, login ma'lumoti, API kaliti yoki juftlash kodi chatda yozma ko'rinishda paydo bo'lmaydi (qo'llanmani o'qib tekshiriladi; rol o'yinida sinaladi).
- QM-17.8: §8 dagi log fayllarida (connector va install loglari) token, juftlash kodi va prompt/terminal matni yo'q: grep bilan tekshiriladi, security M-15 da ham ko'radi. Token fayli faqat egasiga o'qiladi (0600).
- QM-17.9: Mijoz sahifasi (`onboarding-customer.md`) bir sahifaga sig'adi va texnik bo'lmagan odam uchun tushunarli (QA va bitta dasturchi bo'lmagan tester o'qiydi).
