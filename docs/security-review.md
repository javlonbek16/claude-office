# Xavfsizlik ko'rigi: claude-office server (P9)

Kim uchun: backend-developer (stage1), backend-developer-2 (stage1b), team-lead, QA · Muallif: security-engineer · Sana: 2026-12-03

Ko'rilgan kod: `main` dagi `server.js` (1e5379b), `stage1-server` (374266c, `server/*`), `stage1b-permission` (7d94c87, `server/security.js`, `server/permission.js`, `docs/tasks/permission-protocol.md`). Ko'rik faqat o'qish va tahlildan iborat, kodga o'zgartirish kiritilmagan. Isbotlar faqat o'zim ishga tushirgan nusxalarda olindi: 127.0.0.1:7783 (mehmon) va 127.0.0.1:7784 (egasi). Begona pane sifatida o'zim ochgan `secprobe` tmux sessiyasi ishlatildi, keyin yopildi. Ishlab turgan 7788 ga va ofis agentlariga hech narsa yuborilmadi. Tashqi URL'ga so'rov yuborilmadi.

Jiddiylik bo'yicha: **Critical 1 · High 2 · Medium 9 · Low 6**. Ko'pi stage1/stage1b da qisman yoki to'liq yopilgan. Har topilmada holat ko'rsatilgan.

## Hodisa: egasi rejimidagi dev server internetga ochiq bo'lgan (2026-12-03)

- **Nima bo'ldi:** Tailscale Funnel `https://<host>.ts.net/office` yo'lini `http://127.0.0.1:7799` ga yo'naltirib turgan. Bu yo'lni `cpanel-office guest start` yaratadi va o'zi yopmaydi. Architecture §6.1 esa 7799 ni stage1 dev serveriga bergan edi. Natijada mehmon rejimisiz (login yo'q, terminal ochiq) server internetga chiqib qolgan. Batafsil: C1.
- **Ochiq vaqt:** backend-developer ma'lumoti bo'yicha taxminan 13:19–13:21 va 13:37–13:52 (+05). Server ~13:55 da to'xtatildi.
- **Qilingan choralar:** server to'xtatildi. Dev endi faqat 127.0.0.1 va 7801+ portlarda ishlaydi. 7788, 7799 va Funnel'dagi portlar taqiqlangan ro'yxatda (architecture §6.1, ee26903). stage1'ga Host/proxy-guard qo'shildi (431adc8, quyida).
- **Kirish bo'lgan-bo'lmaganini tekshirish (security-engineer 2026-12-03 da bajardi, faqat o'qish):**
  - Server logi: `/tmp/co-*.log` da faqat start qatori bor. Ulanishlar logga yozilmagan, bu manba bo'yicha aniqlab bo'lmaydi.
  - `journalctl -u tailscaled` (13:10–14:00): HTTP/Funnel access log yo'q, faqat tarmoq marshrutlari. Funnel kiruvchi so'rovlarni lokal logga yozmaydi.
  - Claude transkriptlari (`~/.claude/projects/**/*.jsonl`, ichiga yozilgan user xabarlari, 13:15–13:55): 18 ta yozuv topildi. Ularning hammasi foydalanuvchining o'z xabarlari (claude-office va oos-service team-lead'lari) yoki backend-developer-2 ning `/tmp/permtest`, `/tmp/co-permfx` fixture sessiyalari (hujjatlashtirilgan). Begona topshiriq topilmadi.
  - `~/.zsh_history` (shu oyna): faqat cpanel'ning o'zi ishga tushirgan `claude -n …` va `cpanel-zzz`. Begona buyruq yo'q.
  - **Xulosa:** agentlarga yoki shell'ga begona input berilgani haqida iz topilmadi. Lekin holatni faqat **o'qish** (papka yo'llari, agent buyruqlari, bildirishnomalar) iz qoldirmaydi va uni inkor qilib bo'lmaydi. Ehtimoli past: URL'ni bilish va 17 daqiqa ichida skript bilan ulanish kerak edi.
- **Foydalanuvchi qo'shimcha tekshirishi mumkin:**
  1. Tailscale admin konsolida (login.tailscale.com → Logs) shu oyna uchun Funnel/tarmoq loglari bor-yo'qligi. Funnel kiruvchi ulanishlari tarifga qarab ko'rinmasligi mumkin.
  2. Ofis agentlari ekranlarida (cp-* pane'lar) shu vaqtdagi kutilmagan topshiriq yoki ruxsat javoblari. Har agentning transkriptidagi 13:19–13:52 oralig'ini ko'zdan kechirish kifoya.
  3. Bildirishnomalarda maxfiy narsa bo'lgan bo'lsa (token, parol, ichki URL), ularni ehtiyot uchun yangilash. Bildirishnomalar faqat matn va holatdan iborat, lekin ichida buyruq matnlari bo'lishi mumkin.
- **Mehmon rejimi qanday ulanishi kerak (tavsiya):** `OFFICE_HOST` standarti `127.0.0.1` bo'lsin. Funnel uchun shu yetarli: Funnel/serve 127.0.0.1 ga proxy qiladi. `cpanel-office guest start` `OFFICE_TRUSTED_PROXY=127.0.0.1,::1` ni bersin (M5). Funnel faqat mehmon server ko'tarilganda yoqilsin va `guest stop` da o'chirilsin. LAN'ga ochish (`0.0.0.0`) faqat aniq flag bilan va "parol ochiq HTTP'da ketadi" ogohlantirishi bilan bo'lsin (M8).

## Critical

### C1. Mehmon rejimisiz server Tailscale Funnel orqali internetga ochiq edi
- **Joy:** `tailscale funnel status` (`/office` → `http://127.0.0.1:7799`, Funnel yoqiq). `docs/architecture.md:461` stage1 dev serveriga 7799 ni bergan. `cpanel-office guest start` ham 7799 ni Funnel'ga ulaydi va funnel yo'lini o'zi yopmaydi. Egasi rejimidagi WS tekshiruvi: `server.js:330`, `server/ws.js:108` (`!origin` → qabul).
- **Isbot:** 7799 da stage1 dev serveri ishlagan (`OFFICE_PORT=7799`, `OFFICE_GUEST` yo'q). `curl 127.0.0.1:7799/` login emas, `index.html` qaytargan. Origin'siz WS klient tekshiruvdan o'tadi. Shuning uchun internetdagi istalgan odam `https://<host>.ts.net/office/` orqali ofis holatini o'qiy olgan (papka yo'llari, buyruqlar, bildirishnomalar) va agent pane'lariga `input`/`task` yubora olgan. Bu foydalanuvchi nomidan shell degani. backend-developer ma'lumotiga ko'ra ochiq vaqt taxminan 13:19–13:21 va 13:37–13:52 bo'lgan. Server loglari saqlanmagan, ulanish bo'lgan-bo'lmagani noma'lum.
- **Holat:** 7799 dagi server to'xtatildi, stage1 dev endi 7801+ portlarda (architecture §6.1: 7802). Funnel'dagi `/office` yo'li hali yoqiq. Uni yopish team-lead yoki foydalanuvchi qarori. Kod tomoni stage1 431adc8 da yopildi: `http.js` `isLocalRequest` proxy sarlavhalari (`X-Forwarded-For/Host/Proto`, `Forwarded`, `X-Real-IP`, `Via`, `Tailscale-*`) bo'lsa yoki Host lokal `:<PORT>` bo'lmasa 403 qaytaradi. Egasi rejimida WS Origin faqat aniq `http://(127.0.0.1|localhost|[::1]):<PORT>`. Ko'rib chiqildi, to'g'ri. Qo'shimcha: `x-forwarded-` bilan boshlanadigan **hamma** sarlavhalarni prefiks bo'yicha rad eting (`X-Forwarded-Port`, `X-Forwarded-Server` va h.k.). Team-lead qarori bo'yicha Origin'siz WS uchun ham auth cookie talab qilinishi hali qo'shilmagan.
- **Fix:**
  1. Funnel faqat mehmon server ishlaganda yoqilsin. `guest stop` va server o'chganda yo'l olib tashlansin. `guest start` Funnel'ni yoqishdan oldin portda aynan mehmon rejimidagi server turganini tekshirsin (masalan `/health` rejimni qaytaradi).
  2. 7799 port taqsimotidan chiqarilsin. Bu port mehmon/Funnel uchun band.
  3. Egasi rejimida (kodda) proxy orqali kelgan har qanday so'rov rad etilsin: `X-Forwarded-*`, `Forwarded` yoki `Tailscale-*` sarlavhasi bo'lsa HTTP va WS upgrade 403 olsin. Host aniq `127.0.0.1:<PORT>` yoki `localhost:<PORT>` bo'lishi shart. Faqat Host'ga tayanib bo'lmaydi: Funnel Host'ni almashtiradimi, tasdiqlanmagan. backend-developer stage1'ga kiritishni taklif qildi, ko'rikdan o'tdi.
  4. Origin'siz WS faqat yuqoridagi shartlar bajarilganda qabul qilinsin (H1 ga qarang).

## High

### H1. Egasi rejimida WS'da auth yo'q, Origin localhost'ning istalgan portiga ruxsat beradi
- **Joy:** `server.js:328-330`, `server/ws.js:106-108` (regex `^https?://(127.0.0.1|localhost)(:\d+)?$`).
- **Isbot:** `Origin: http://localhost:5173` bilan ulanish main'da ham, stage1 374266c da ham qabul qilindi. Main'da u orqali begona pane'ga input yetib bordi (H2). Stage1'da klient avtomatik ravishda birinchi ofisga (cp-auth-service) obuna bo'ldi.
- **Holat:** Origin qismi stage1 431adc8 da yopildi (aniq port). Egasi tokeni/cookie hali yo'q.
- **Xavf:** localhost'dagi istalgan boshqa sayt (dev serverlar, Funnel orqali ochilgan 3200/3500/3410/3600 xizmatlari, sandbox'lar) brauzer orqali ofisga ulanib agentlarga topshiriq yubora oladi. Ulardan birida XSS yoki zararli npm paketi bo'lsa, natija shell bo'ladi.
- **Fix:** Origin aniq mos kelsin: `http://127.0.0.1:<PORT>` va `http://localhost:<PORT>`. Origin'siz ulanish faqat lokal Host bilan va proxy sarlavhalarisiz qabul qilinsin. Mustahkamroq variant: server har ishga tushganda tasodifiy egasi tokenini yaratadi, `cpanel-office` uni URL fragment yoki cookie orqali beradi, WS esa tokensiz ulanishni rad etadi.

### H2. P9-a: `input`/`task`/`model`/`watch`/`fit`/`scroll` istalgan tmux pane'ni qabul qiladi
- **Joy:** `server.js:412-484`.
- **Isbot:** `secprobe` sessiyasidagi `%126` pane'iga (cp-* emas) `input` yetib bordi, `watch` esa uning ekranini qaytardi. QA SEC-01 bilan bir xil natija.
- **Holat: stage1'da yopilgan.** `ws.js:31-41` dagi `authorizePane` pane'ni faqat joriy ofis (cp-* ro'yxatida) `lastState` agents/services ro'yxatidan qabul qiladi. Xuddi shu probe stage1'da rad etildi (`pane rad etildi: %126`). stage1b'dagi `security.isOfficePane` bundan ham qattiqroq (`%<raqam>` shakli). Integratsiyada shu funksiyani ishlating.
- **Mehmon:** main'da mehmonga faqat `office` ruxsat etilgan (`server.js:406`), stage1'da `GUEST_OK` (`ws.js:10`). Mehmon pane'ga yozolmaydi. Bu to'g'ri.

## Medium

### M1. Mehmon WS orqali serverni yiqitadi: `"null"` xabari
- **Joy:** `server.js:402` (`m.dir` null ustida o'qiladi, async handler'da unhandled rejection bo'ladi va process tushadi).
- **Isbot:** mehmon cookie bilan WS'ga `null` yuborildi. Server `TypeError: Cannot read properties of null (reading 'dir')` bilan tushdi, `/health` javob bermadi.
- **Holat: stage1'da yopilgan** (`ws.js:50`, `.catch` 121). Xuddi shu probe stage1'da server tirik qoldi.

### M2. Mehmon WS orqali serverni yiqitadi: `Origin: null` (yoki URL bo'lmagan Origin)
- **Joy:** `server.js:329`, `server/ws.js:107`. `new URL(origin)` `verifyClient` ichida throw qiladi, natijada `upgrade` handler'da uncaught exception chiqadi.
- **Isbot:** mehmon cookie va `Origin: null` bilan server main'da ham, stage1'da ham `TypeError: Invalid URL` bilan tushdi. Cookie'siz bo'lsa 401, tushmaydi (`guestAuthed` birinchi tekshiriladi).
- **Holat: stage1'da ochiq** (431adc8 da ham mehmon tarmog'ida `new URL(origin)` qolgan).
- **Fix:** Origin'ni `try` ichida parse qiling, xato bo'lsa rad eting. `verifyClient` hech qachon throw qilmasin. Test: `Origin: null`, `Origin: x`, Origin'siz ulanishlarda server tirik qoladi.

### M3. Egasi/mehmon HTTP: `/vendor/three/constructor` serverni yiqitadi
- **Joy:** `server.js:310`. `THREE_FILES[key]` prototip kalitlarini (`constructor`, `__proto__`) qaytaradi, `path.join` esa throw qiladi.
- **Isbot:** `GET /vendor/three/constructor` dan keyin process tushdi (`ERR_INVALID_ARG_TYPE`). Mehmon rejimida bu so'rov gate ortida, ya'ni faqat kirgan mehmonga ochiq.
- **Holat: stage1'da yopilgan** (`http.js:71`, `hasOwnProperty`, 404).

### M4. Login rate-limit chetlab o'tiladi (P9-b)
- **Joy:** `server.js:237-239` (`X-Forwarded-For` ning chap qiymati), `server.js:258-269`, `server/auth.js:89-100`.
- **Isbot (main):** har urinishda `X-Forwarded-For` ni almashtirib 8 ta noto'g'ri parol yuborildi, hammasi 401, 429 kelmadi. LAN'da (0.0.0.0) XFF to'liq hujumchi qo'lida. Funnel ortida esa chap qiymat ham hujumchi qo'lida (proxy qo'shib yozsa).
- **Isbot (main va stage1):** bitta IP'dan **parallel** 15 ta noto'g'ri urinish yuborildi, hammasi 401, 429 kelmadi. Sabab: `f` so'rov boshida olinadi, hisob esa 400 ms kutishdan keyin oshiriladi. Yangi IP uchun har parallel so'rov alohida `{n:0}` obyekt oladi.
- **Holat:** XFF qismi stage1'da yopilgan (`auth.js:71-77`: XFF faqat ishonchli proxy'dan, o'ngdan birinchi ishonchsiz qiymat olinadi). Parallel qismi ochiq.
- **Xavf darajasi:** parol 12 belgi, 56 belgili alifbodan (~69 bit, `cpanel-office` yaratadi), shuning uchun amalda tanlab bo'lmaydi. Bu himoya qatlami. `OFFICE_PASSWORD` qo'lda qisqa qo'yilsa (minimum 10) xavf oshadi.
- **Fix:** hisobni so'rov boshida oshiring, lock tekshiruvi ham boshida bo'lsin. IP bo'yicha bir vaqtdagi `/login` so'rovlarini 1 taga cheklang. Umumiy (global) sekinlatish qo'shing.

### M5. Funnel ortida stage1: barcha mehmonlar bitta 127.0.0.1 hisobida, lockout DoS
- **Joy:** `server/config.js:24` (`OFFICE_TRUSTED_PROXY` standart bo'sh), `cpanel-office` (mehmon start'da bu o'zgaruvchi berilmaydi).
- **Isbot:** stage1 mehmon nusxasiga 127.0.0.1 dan 5 ta noto'g'ri urinish yuborildi. Shundan keyin har qanday XFF bilan va hatto **to'g'ri parol** bilan ham 429 qaytdi. Funnel ulanishlari 127.0.0.1 dan keladi. Demak internetdagi bitta odam har 10 daqiqada hamma mehmonni bloklab qo'yishi mumkin.
- **Fix:** `cpanel-office guest start` Funnel bilan ishlaganda `OFFICE_TRUSTED_PROXY=127.0.0.1,::1` ni bersin. Tekshirildi: shu sozlamada urinishlar mijoz bo'yicha alohida sanaladi. Muqobil yo'l: mehmon serveri faqat 127.0.0.1 da tinglasin va faqat Funnel orqali ochilsin (M8).

### M6. Ruxsat (stage1b): foydalanuvchi ko'rmagan narsa bir bosishda tasdiqlanadi va `id` buni ajratmaydi
- **Joy:** `server/permission.js:157-176` (`detail` 200 belgigacha kesiladi, Edit/Write diff'i umuman kirmaydi), `permission.js:323-329` (`id` kesilgan `prompt`/`detail`/label'dan hisoblanadi).
- **Xavf:** (a) Bash buyrug'i 200 belgidan uzun bo'lsa, xavfli qism (`…; curl … | sh`) UI'da ko'rinmaydi. (b) "Do you want to make this edit to X?" dialogida diff ko'rinmaydi, bir faylga ikki xil o'zgartirish bir xil `id` oladi. (c) Shuning uchun stale-guard almashtirishni sezmaydi. Masalan agent A dialogini bekor qilib, boshi bir xil B dialogini ochsa, foydalanuvchining A uchun bosgani B ni tasdiqlaydi. Agent prompt-injection ostida bo'lsa, bu real ssenariy.
- **Fix:** `id` ni kesilmagan to'liq dialog blokidan hisoblang (buyruq va diff ham kirsin, faqat kursor holati chiqarilsin). `detail` kesilgan bo'lsa `truncated: true` belgisini yuboring. UI bunday holda va Edit/Write'da tasdiq tugmasi o'rniga "terminalda ko'rish" ni ko'rsatsin yoki to'liq matnni ochib bersin.

### M7. Ruxsat (stage1b): huquqni kengaytiradigan variantlar bir bosishda yuboriladi
- **Joy:** `server/permission.js:58-66` (`kindOf`), `docs/tasks/permission-protocol.md` §8.
- **Xavf:**
  - `trust` ("Yes, I trust this folder") papkadagi `.claude/settings*.json` hook'lari va MCP'larini yoqadi. `open` amali istalgan papkani ofis qilib ocha oladi. Begona repo uchun bitta bosish = repo'dagi kodni bajarish.
  - "Yes, and switch to auto mode" / "accept edits" va plan'dagi "Yes, and use auto mode" sessiyaning keyingi barcha ruxsatlarini o'chiradi.
  - `allow_always` doimiy qoida yozadi. Qoida doirasi (masalan `rm:*`) label'da, label esa 120 belgigacha kesiladi.
- **Qaror (tavsiya):**
  1. `trust` va auto-mode/accept-edits variantlari **faqat terminal orqali**. Server `answer_permission` da ularni `err:"choice"` bilan rad etadi (fail closed), UI tugmani ko'rsatmaydi, "terminalda javob bering" deydi.
  2. `allow_always` faqat egasi uchun va **ikkinchi tasdiq** bilan: klient `confirm:"always"` maydonini faqat to'liq (kesilmagan) label ko'rsatilgan modaldan keyin yuboradi, server bu maydonsiz rad etadi. Har javob uchun sabab va kind'ni logga yozing (pane matnisiz).
  3. Mehmon rad etiladi. Hozir to'g'ri: `deps.guest !== false` fail-closed.
- **Integratsiya talabi:** `answer` ga beriladigan `state` klientning `client.office` holatidan olinsin, xabar ichidagi qiymatdan emas. `isOfficePane` deps'da albatta berilsin.

### M8. Mehmon rejimi standart holatda 0.0.0.0 da ochiq HTTP orqali ishlaydi
- **Joy:** `server.js:20`, `server/config.js:17`, `cpanel-office` (`OFFICE_HOST=0.0.0.0`).
- **Xavf:** lokal tarmoqda (Wi-Fi) parol va `co_guest` cookie ochiq matnda ketadi. Cookie `Secure` emas.
- **Fix:** standart `127.0.0.1` bo'lsin va faqat Funnel (HTTPS) orqali ochilsin. LAN'ga ochish ixtiyoriy flag orqali va ogohlantirish bilan bo'lsin.

### M9. `guestView` agent obyektini to'liq nusxalaydi: kelajakdagi `permission` maydoni mehmonga sizadi
- **Joy:** `server.js:298`, `server/auth.js:44` (`{ ...a, pane: "", … }`).
- **Xavf:** stage1b ulanganda agentga `permission` (Bash buyrug'i, fayl yo'li, plan qatori) qo'shiladi. `architecture.md` §3.6 uni mehmondan olib tashlashni talab qiladi, lekin kod spread qiladi, ya'ni mehmon buyruq matnlarini ko'radi.
- **Fix:** `guestView` allowlist bo'yicha qursin (role, state, when, what (qisqartirilgan), tokens, model, color, helpers.type). Test kerak: `permission` va kelajakdagi yangi maydonlar mehmonga bormasligi.

## Low

### L1. `open` dagi `resume` tekshirilmaydi
- **Joy:** `server.js:504`, `server/actions.js:95`. Qiymat `cpanel … -r <resume>` ga, u yerdan `claude` argv'iga o'tadi. Shell injection yo'q: `cpanel-lib` `printf %q` ishlatadi. Lekin `-` bilan boshlangan qiymat claude'ning boshqa flag'i sifatida o'qilishi mumkin (tasdiqlanmagan).
- **Fix:** `resume` faqat UUID regex'iga mos bo'lsa qabul qilinsin.

### L2. WS: xabar hajmi va ulanishlar soni cheklanmagan
- **Joy:** `server.js:325`, `server/ws.js:103` (`ws` standarti `maxPayload` 100 MiB). Main'da har ulanish har sekund o'zining tmux/cpanel-state chaqiruvlarini bajaradi, ya'ni ko'p mehmon tab'i CPU'ni yeydi. Stage1'da umumiy poller bu qismini yumshatadi.
- **Fix:** `maxPayload` ~64 KiB. Mehmon ulanishlari IP bo'yicha va umumiy cheklansin. Mehmondan keladigan xabar tezligi cheklansin.

### L3. `loginFails`/`guestTokens` xaritalari tozalanmaydi
- **Joy:** `server.js:233-234`, `server/auth.js:63-64`. Main'da XFF almashtirilsa xotira cheksiz o'sadi.
- **Fix:** davriy tozalash va maksimal hajm.

### L4. Xavfsizlik sarlavhalari yo'q
- CSP, `X-Frame-Options`/`frame-ancestors 'none'`, `X-Content-Type-Options: nosniff` va `Referrer-Policy` qo'yilmagan. Mehmon sahifasi Funnel orqali internetga ochiq.
- **Fix:** hamma javoblarga shu sarlavhalarni qo'shing. Login va ofis sahifalariga qat'iy CSP qo'ying (inline script/style login'da bor, uni hash yoki fayl orqali hal qiling).

### L5. Ikkita `clientIp` va buzilgan XFF ishlovi
- **Joy:** `server/auth.js:71-77` (stage1) va `server/security.js:47-64` (stage1b), mantiq har xil. stage1b'da XFF'da bitta noto'g'ri yozuv bo'lsa butun natija proxy manziliga tushadi (`security.js:57-59`). Shu yo'l bilan hujumchi o'zini umumiy 127.0.0.1 hisobiga o'tkaza oladi.
- **Fix:** integratsiyada bitta funksiya (`security.clientIp`) qolsin. O'ngdan yurilsin, birinchi ishonchsiz yoki noto'g'ri yozuvda to'xtab, oxirgi to'g'ri ishonchsiz IP qaytarilsin.

### L6. Host sarlavhasi tekshirilmaydi (DNS rebinding)
- HTTP'da faqat statik fayllar beriladi, maxfiy narsa yo'q. WS Origin bilan himoyalangan. C1 va H1 fix'lari (Host allowlist) buni ham yopadi.

## Tekshirildi — muammo topilmadi

- **Path traversal:** main va stage1'da `/../server.js`, `/%2e%2e/…`, `/..%2f…`, `/..\…` va `/vendor/three/../../package.json` sinab ko'rildi, hammasi 404. Stage1 `resolvePublic` `root + sep` bilan tekshiradi. `public/` ichida symlink yo'q.
- **Pre-auth allowlist (stage1 `auth.js:14-33`):** aniq fayllar va bitta woff2 regex. `decodeURIComponent`, `..`/`//`/`\`/`\0` rad etiladi, faqat GET/HEAD. To'g'ri.
- **tmux/pty injection:** hamma joyda `execFile`, shell ishlatilmaydi. Matn `send-keys -l --` bilan, input `-H` hex bilan yuboriladi. stage1b `sendKeys` nomli tugmalar allowlist'ini ishlatadi, ruxsat javobida klient matni yuborilmaydi. `model` dagi `@launch` buyrug'i tmux pane opsiyasidan olinadi, klientdan emas. `cpanel` argumentlarni `%q` bilan qo'yadi.
- **Auth:** token 32 bayt tasodifiy. Parol `sha256` + `timingSafeEqual` bilan solishtiriladi. Cookie `HttpOnly; SameSite=Strict; Path=/`, TTL 12 soat. Login xato matni konstanta (main) yoki HTML-escape qilingan (stage1). Parol fayli `0600`.
- **Maxfiy ma'lumot:** bildirishnomalar mehmonga yuborilmaydi. `guestView` `dir`, `pane`, buyruq matni va helper tavsifini olib tashlaydi. `branch`, `repo`, rol nomlari, token sonlari va `what` ning birinchi so'zi (`SendMessage <rol>`) qoladi. Bu ruxsat etilgan daraja.
- **Klient XSS:** `public/*.js` da holat ma'lumotlari `innerHTML` ga yozilmaydi. Stage2/3 UI'da ham shu qoida saqlansin: agent matni (`what`, bildirishnoma, ruxsat label'i) faqat `textContent` bilan chiqarilsin. Egasi sahifasidagi XSS = shell.
- **answer_permission (stage1b):** tartib to'g'ri: guest → pane → kesh `id` → `choice` → in-flight → qayta capture → qayta aniqlash. Raqamsiz `trust` uchun Enter'dan oldin kursor tekshiriladi. Qolgan muammolar M6/M7 da.

## QA uchun (test-plan.md SEC qatorlariga qo'shimcha)

| ID | Tekshiruv | Kutilgan |
|---|---|---|
| SEC-09 | Kirgan mehmon WS'ga `null`, `Origin: null`, `Origin: x` bilan ulanish/xabar | Server tirik qoladi (`/health` = ok) |
| SEC-10 | `GET /vendor/three/constructor`, `/vendor/three/__proto__` | 404, server tirik |
| SEC-11 | Bir IP'dan parallel 15 ta noto'g'ri login | Kamida 10 tasi 429 |
| SEC-12 | Egasi serveriga `X-Forwarded-For`, `Tailscale-Funnel-Request` sarlavhasi yoki `Host: evil:PORT` bilan HTTP va WS | 403 |
| SEC-13 | Egasi WS `Origin: http://localhost:5173` | Rad etiladi |
| SEC-14 | Ruxsat: `trust`/auto-mode varianti `answer_permission` bilan | `err: "choice"`, tugma yuborilmaydi |
| SEC-15 | Mehmon holatida `permission` maydoni | Yo'q |

## 2-tur: fix'lar holati, QA izolyatsiyasi, klient (2026-12-03)

### Fix'lar holati (branch'larda, main'ga merge hali yo'q)

| Topilma | Holat | Qayerda |
|---|---|---|
| C1 kod tomoni (proxy sarlavhalari, Host, Origin aniq port) | Yopildi, ko'rildi | stage1 431adc8, 59ab11a (`security.isLocalRequest/isLocalOrigin`) |
| C1 Funnel `/office` yo'li | **Ochiq** — team-lead/foydalanuvchi qarori | Repo'dan tashqarida |
| H1 Origin istalgan port | Yopildi (egasi tokeni yo'q) | 431adc8 |
| H2 begona pane | Yopildi | stage1 `authorizePane` → `security.isOfficePane` (95767ca) |
| M1, M3 | Yopildi | stage1 |
| M2, M4, M8 (config), M9 (allowlist), L1–L4 | Ishlanmoqda (backend-developer) | stage1-server |
| M5, M8 (`cpanel-office` 58-qator `OFFICE_HOST=0.0.0.0`) | **Ochiq** — skript repo'dan tashqarida | team-lead/foydalanuvchi |
| M6, M7 | Ishlanmoqda (backend-developer-2) | stage1b-permission |
| M9 `permission` mehmonga | Yopildi (9ea75fb, `guestView` uni olib tashlaydi). Allowlist hali yo'q | stage1b-permission |
| L5 | Yopildi, ko'rildi | stage1b-sec 94af07c |

`answer_permission` ulanishi (fef5416, 8cae385) ko'rildi:
- `state` `client.office` dan olinadi, `isOfficePane` deps'da beriladi.
- Mehmonga `err:"guest"` qaytadi.
- Literal kalitlar faqat `[1-9yn]`, pane matni logga yozilmaydi.

Qolgan talab (M7 audit): hozir logga faqat rad etilgan javoblar yoziladi. Muvaffaqiyatli javob ham `pane`, `type`, `kind`, `id` bilan yozilsin.

**`allow_always` UI (frontend-developer-2 ga yuborildi):** modal o'rniga panel ichida ikki bosqichli tasdiq qabul qilinadi, quyidagi shartlar bilan:
- ikkinchi bosqichda to'liq label ko'rinadi, `truncated:true` bo'lsa ikkinchi bosqich ochilmaydi;
- tasdiq tugmasi birinchi tugma joyida turmaydi yoki ~500 ms o'chiq turadi;
- raqam tugmalari va Enter tasdiqni bosmaydi;
- `id` o'zgarsa ikkinchi bosqich yopiladi;
- matn faqat `textContent` bilan chiziladi;
- mehmonda panel yo'q.

### QA sandbox va ws-guard (`tools/qa/sandbox.sh`, `tools/qa/ws-guard.js`)

Yaxshi tomonlari:
- sandbox agent pane'larida Claude emas, `bash --norc` ishlaydi;
- `cpanel`/`cpanel-wake` shim'lari faqat log yozadi, HOME soxta;
- ws-guard sandbox yo'q bo'lsa hamma xavfli xabarni bloklaydi (fail closed);
- tmux pane id'lari tmux server qayta ishga tushmaguncha qayta ishlatilmaydi.

Kamchiliklar:
- **Q1 (Medium) — QA serveri haqiqiy tmux serverini bo'lishadi.**
  - Ofislar ro'yxatida barcha jonli `cp-*` ofislar bor.
  - stage1 yangi klientni `offices[0]` ga obuna qiladi (alifbo bo'yicha jonli ofis, masalan `cp-auth-service`, `cp-qa-sandbox` emas).
  - Shuning uchun ofis tanlamagan har qanday test jonli ofis bilan ishlaydi. Raqam tugmasi hodisasi (BUG-1) aynan shu yo'l bilan sodir bo'lgan.
  - Fix:
    - sandbox HOME'ning `.local/bin` iga `tmux` shim qo'yilsin (`exec /usr/bin/tmux -L qa-co "$@"`);
    - `sandbox.sh` sessiyalarni ham shu socket'da yaratsin.
    - Shunda QA serveri, haqiqiy `cpanel-state` (PATH meros qoladi) va testlar faqat sandbox'ni ko'radi. Jonli ofislar umuman ko'rinmaydi.
- **Q2 (Medium) — `tools/qa/ws-probe.js` da himoya yo'q.**
  - `--send` istalgan pane'ga `input`/`task` yuboradi.
  - Fix: xavfli turlar uchun `sandboxPanes()` tekshiruvi qo'shilsin, faqat `--unsafe` flag bilan o'chirilsin.
- **Q3 (Low) — ws-guard xavfli turlarning qora ro'yxatiga (`DANGER`) tayanadi.**
  - Protokolga yangi yozuvchi tur qo'shilsa, u avtomatik o'tib ketadi.
  - Fix: xavfsiz turlar allowlist'i bo'lsin (`hello`, `visibility`, `office`, `watch`, `convos`), qolgani faqat sandbox pane bilan o'tsin. JSON bo'lmagan xabar ham bloklansin.
- **Q4 (Low) — `watch` bloklanmaydi.**
  - Jonli ofis bilan o'tkazilgan "faqat ko'rish" testlarida haqiqiy agent ekranlari `/tmp/qa-co/shots` skrinshotlariga tushadi.
  - Fix: skrinshotlar faqat sandbox bilan olinsin yoki test tugagach o'chirilsin.

### Klient XSS yuzasi

main (`public/src`, stage2) va stage3 (`public/src/ui3`) tekshirildi:
- `innerHTML`/`outerHTML`/`insertAdjacentHTML`/`eval`/`new Function` yo'q.
- `ui3/dom.js` `h()` matnni faqat `textContent`/text node orqali yozadi.
- Dinamik atributlar faqat konstanta ikonka nomlari (`icons.svg#i-…`).
- Agent rangi `personVar` allowlist orqali CSS o'zgaruvchisiga aylanadi.
- Ruxsat paneli hali yozilmagan. Unga talab yuqorida (`textContent`) berilgan.

Saqlanishi kerak bo'lgan qoida: server/agentdan kelgan satrni (`what`, bildirishnoma, ruxsat label/detail, ofis/rol nomi, convos sarlavhasi) hech qachon `h()` ning `href`/`src`/`style`/`on*` atributlariga bermang. Faqat matn sifatida chizing.

### `cpanel-office` (mehmon start/stop, javlonbek-team-lead yangilagan; faqat o'qildi)

Yopilgan:
- C1 ildizi: Funnel `/office` faqat `gours()` tasdiqlaganda yoqiladi, ya'ni portda aynan `node $home/server.js` + `OFFICE_GUEST=1` turgan bo'lishi kerak.
- `status`/`start`/`stop` begona jarayon ko'rsa Funnel'ni o'chiradi. Hozir Funnel'da `/office` yo'q (tekshirildi).
- M5: `OFFICE_TRUSTED_PROXY=127.0.0.1,::1` beriladi.
- M8: `OFFICE_HOST` standarti `127.0.0.1`, LAN faqat `OFFICE_GUEST_LAN=1` bilan.
- `gours` fail-closed: pid ko'rinmasa yoki cmdline nisbiy (`node server.js`) bo'lsa — "bizniki emas".

Qolgan:
- **K1 (Medium) — Funnel mehmon server o'lgandan keyin ham yoqiq qoladi.**
  - Server qulasa, OOM bo'lsa yoki kompyuter qayta yoqilsa, `/office` yo'li `status` yoki `start` chaqirilguncha yoqiq turadi.
  - Bu orada 7799 ni boshqa jarayon egallasa (eski branch'dagi dev server, Host-guard'siz), C1 takrorlanadi.
  - Fix: serverni o'rovchi ichida ishga tushiring — `node` tugashi bilan `tailscale funnel … /office off` bajariladi. Yoki systemd user unit'ida `ExecStopPost` bilan.
  - Stage1 Host-guard (egasi rejimida proxy orqali kelgan so'rov 403) faqat yangi kodda ishlaydi.
- **K2 (Low) — LAN rejimida ogohlantirish chiqmaydi.**
  - `OFFICE_GUEST_LAN=1` bo'lsa, start paytida "parol va cookie LAN'da ochiq HTTP orqali ketadi" degan yozuv chiqsin.

### QA izolyatsiyasi fix'i (qa-isolation 14610f5) — ko'rildi

Q1–Q4 yopildi:
- sandbox alohida `tmux -L qa-co` serverida ishlaydi va HOME'da `tmux` shim'i bor;
- ws-guard/ws-probe allowlist (`hello`, `visibility`, `office`, `watch`, `convos`) bilan ishlaydi;
- xavfli tur faqat tasdiqlangan sandbox serverda o'tadi: `offices` ichida faqat `cp-qa-*`, pane qa-co socket'ida bo'lishi kerak, live rejim yopishqoq;
- skrinshot faqat tasdiqlangan sandbox'da olinadi.

Qolgan Low'lar — b333559 da yopildi, ko'rildi:
- `QA_TMUX_SOCK=default` yoki bo'sh qiymat rad etilsin;
- `env` `OFFICE_MODELS_FILE` ni aniq bersin (`XDG_CONFIG_HOME` o'rnatilgan bo'lsa yozuv chetga chiqadi);
- protokolga ofislar ro'yxatini olib yuradigan boshqa tur qo'shilsa, `observe` uni ham tekshirsin.

### 3-tur: stage1-server a6a772d qayta tekshiruvi (2026-12-03)

Kod ko'rildi. Isbotlar `git archive a6a772d` nusxasida, 127.0.0.1:7783 (mehmon) va :7784 (egasi) portlarida qayta ishga tushirildi.

| Topilma | Commit | Natija |
|---|---|---|
| C1 kod | 431adc8, ac5aeb9 | **Yopildi.** HTTP: `X-Forwarded-For`, `X-Forwarded-Port`, `Forwarded`, `Tailscale-Funnel-Request`, `Host: evil.test:7784`, `Host: 127.0.0.1:9999` → 403. Oddiy so'rov → 200 |
| H1 | 431adc8 | **Yopildi.** WS `Origin: http://localhost:5173`, `null`, Origin'siz, proxy sarlavhali → 401. Faqat `http://127.0.0.1:7784` → OPEN |
| H2 | 95767ca, 6b02622 | **Yopildi.** Begona pane'ga input bormadi (`rad etildi` ×2, marker 0). `task`/`model` endi faqat agent pane'lariga |
| M2 | 70e8542 | **Yopildi.** Mehmon `Origin: null` → 401, server tirik |
| M1 | — | **Yopildi.** `null` xabaridan keyin server tirik |
| M3 | — | **Yopildi.** `/vendor/three/constructor` → 404 |
| M4 | f1246f8 | **Yopildi.** Parallel 15 ta noto'g'ri urinishdan 14 tasi 429 |
| M8 (kod) | 25f8f6d | **Yopildi.** Mehmon standarti 127.0.0.1 |
| M9 | d651309 | **Yopildi.** `guestView` allowlist (office: sess/repo/branch; agent: role/state/when/model/color/tokens/helpers.type) |
| L1 | fa8321f | **Yopildi.** `resume` faqat UUID |
| L2 | 22b8b6e | **Qisman.** 200 KB frame → 1009, server tirik (error listener'siz crash ham tuzatildi). Mehmon ulanishlari umumiy ≤20 |
| L3 | e52ed56 | **Yopildi.** Daqiqasiga bir marta tozalanadi |
| L4 | e53ee76 | **Qisman.** nosniff/XFO DENY/no-referrer hamma javobda. CSP faqat login'da (`script-src 'unsafe-inline'` login redirect skripti uchun) |
| L5 | 94af07c / a6a772d | **Yopildi** |

Reliz B ga qoldi:
- global login sekinlatish;
- xaritalar uchun maksimal hajm;
- IP bo'yicha mehmon ulanishlari limiti va xabar tezligi limiti;
- 3D ilova uchun CSP;
- M6/M7 (stage1b-permission, ishlanmoqda);
- K1 (system-architect).

Diqqat (L2): umumiy ≤20 limit tufayli bitta kirgan mehmon 20 ta ulanish ochib qolganlarni kirita olmaydi. Parol bilan cheklangan, shuning uchun Low. IP bo'yicha limit Reliz B'da.

## 4-tur: main a991288 — Reliz A sign-off (2026-12-03)

**Kim uchun:** team-lead, system-architect, backend-developer, backend-developer-2, QA.

**Qanday tekshirildi:** `git archive a991288` nusxasi QA sandbox env'i bilan (`tmux -L qa-co`) 127.0.0.1:7803 (egasi) va :7804 (mehmon) portlarida ishga tushirildi. Sandbox'ni boshqa sessiya ko'targan edi, uning pane'lariga yozilmadi. Begona pane sifatida qa-co'da o'zim ochgan sessiya ishlatildi, keyin yopildi.

**Natija:**
- **Egasi rejimi:** `X-Forwarded-For`, `Tailscale-Funnel-Request` va `Host: evil.test` bilan kelgan so'rovlar 403 oldi. WS'da `Origin: http://localhost:5173` 401 oldi, faqat `http://127.0.0.1:7803` ulandi. Begona pane'ga input bormadi (`pane rad etildi: %15`, marker 0).
- **Mehmon rejimi:**
  - `Origin: null`, `Origin: %%%` va `null` xabari server'ni yiqitmadi.
  - Pre-auth: faqat aniq fayllar ochiq (`/styles/tokens.css`, `/icons.svg`, `?query` bilan ham) → 200.
  - `/styles/../`, `%2e%2e`, `%2f`, `%00`, `//`, katta harf, `/index.html`, `/src/*`, `/vendor/three/*` → 401. POST → 401.
- **Ruxsat (M6/M7, stage1b-perm2):**
  - `id` = sha1(pane, type, to'liq raw dialog bloki).
  - `trust` va auto-mode/accept-edits variantlari `terminal: true` bilan belgilanadi, ochiq ro'yxatga chiqmaydi va `choiceAllowed` ularni rad etadi.
  - `allow_always` faqat `confirm:"always"` bilan o'tadi.
  - Kesilgan label yoki plan bo'lsa `truncated` keladi.
  - Audit: `~/.cache/cpanel/permission-audit.jsonl` ga ts/who/office/pane/role/id/type/choice/kind/confirm/ok/err yoziladi, pane matni va label yozilmaydi. ws darajasida rad etilganlar ham yoziladi.
- `node --test test/server`: 125/125 o'tdi.

**Xulosa:** Reliz A server qismi uchun xavfsizlik bo'yicha **to'siq yo'q**. Critical va High topilmalar hammasi yopildi, M1–M9 ham yopildi.

### Ochiq ro'yxat (Reliz B)

| ID | Joy (main a991288) | Kutilgan fix | Egasi |
|---|---|---|---|
| B1 (M4 qoldig'i) | `server/auth.js:83-154` | Global login sekinlatish: hamma IP bo'yicha daqiqasiga N (masalan 30) urinishdan keyin har urinishga qo'shimcha kechikish yoki 429. To'g'ri parol bilan kirish bloklanmasin: lock faqat noto'g'ri urinishlarni sanaydi | backend |
| B2 (L3 qoldig'i) | `server/auth.js:86-88` | `loginFails` ≤ 10 000 (eng eskisini o'chirish), `guestTokens` ≤ 1 000 (eng eski token o'chadi) | backend |
| B3 (L2 qoldig'i) | `server/ws.js:167-180` | Mehmon WS: IP bo'yicha ≤ 3 ulanish (IP `security.clientIp` orqali), umumiy limit (20) qoladi | backend |
| B4 (L2 qoldig'i) | `server/ws.js:194` | Mehmon xabar tezligi: ulanish boshiga ≤ 10 xabar/s, oshsa ulanish 1008 bilan yopiladi. Egasi rejimi cheklanmaydi | backend |
| B5 (L4 qoldig'i) | `server/http.js:52-57` | Asosiy ilova uchun CSP: `default-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; frame-ancestors 'none'`. Avval `Content-Security-Policy-Report-Only` bilan 3D klientda sinalsin, keyin majburiy | backend + frontend |
| B6 (K1) | `~/.local/bin/cpanel-office` | **Yopildi.** O'rovchi: `node` chiqqanda `guest status` → Funnel `/office` o'chadi. Reboot qorovuli: `~/.config/systemd/user/cpanel-office-funnel-guard.{service,timer}` (boot'dan 45 s keyin va har 5 daqiqada `guest status`), timer enabled — security-engineer tekshirdi. Qoldiq: qorovul 5 daqiqada bir ishlaydi, lekin o'rovchi crash'ni darhol yopadi, egasi rejimi esa Host-guard + token bilan himoyalangan | system-architect |
| B7 (M6 UI) | `public/src/ui3/*` (ruxsat paneli) | `truncated:true` va plan'da tasdiq tugmasi o'rniga "terminalda ko'rish". `allow_always` inline tasdiq shartlari (2-tur) | frontend-developer-2 |
| B8 (QA) | `docs/qa/test-plan.md` | SEC-09..15 test-plan'ga qo'shilsin, B1–B4 uchun testlar yozilsin | QA |
| B9 (Medium, mehmon ma'lumoti) — **yopildi** (fix-guest-offices c4221c5..44f3d4d, ko'rildi; qoldiq: ro'yxatdan tashqari ofis ochilib-yopilsa qayta state keladi, ya'ni faqat vaqt signali, nom sizmaydi — qabul qilindi) | `server/auth.js` `guestView`, `server/state-poller.js` (mehmon `offices`) | Mehmon faqat `OFFICE_GUEST_OFFICES` dagi ofislarni ko'radi (bo'sh — hech narsa, fail closed). Ro'yxatdan tashqari ofis nomi hech bir mehmon xabarida bo'lmaydi, unga `office` subscribe qilib bo'lmaydi. `branch` faqat `OFFICE_GUEST_SHOW_BRANCH=1` bilan ko'rinadi. Tavsiyaga ko'ra token, rol, holat va model qoladi. `cpanel-office guest start --office <nom>` (repo'dan tashqari) | backend-developer-2 (+ dizayner bo'sh holati, team-lead cpanel-office) |

## 5-tur: build va bog'liqliklar (2026-12-03, main 61592f0)

### Build auditi

Tekshirish usuli: `./build.sh /tmp/secreview/build` main worktree'dan ishga tushirildi (16:30 dagi `/tmp/co-build` hali yo'q edi). Natija 13 MB: `server.js`, `server/`, `public/`, `package.json` va `node_modules` ichidan faqat `ws`, `@xterm/xterm` (4 fayl) hamda `three` (ro'yxatdagi fayllar).

Yaxshi:
- test/fixture, `tools/`, `docs/`, `.playwright-mcp`, source map, audit log va sandbox skriptlari yo'q;
- maxfiy ma'lumot (parol, token) yo'q;
- standart sozlamalar xavfsiz: egasi `127.0.0.1`, mehmon faqat `OFFICE_GUEST=1` bilan va standart `127.0.0.1`. Audit log `~/.cache/cpanel/permission-audit.jsonl` da (build'da emas).

Topilmalar:
- **D1 (Medium, funksional) — `build.sh` `THREE_FILES` dagi 3 faylni ko'chirmaydi.** Bular `libs/meshopt_decoder.module.js`, `postprocessing/UnrealBloomPass.js`, `shaders/LuminosityHighPassShader.js`. `public/src/scene/assets.js:4` meshopt_decoder'ni statik import qiladi. Lekin `new.js` `scene/index.js:78` da dinamik `import()` + `catch` bilan yuklanadi, shuning uchun ilova yiqilmaydi, faqat yangi 3D sahna o'rniga eski (legacy) sahna ochiladi (konsolda `[scene] yangi sahna yuklanmadi` warn). Tekshiruv faqat statik bo'ldi (build natijasi va importlar), brauzerda sinalmagan. Fix: ro'yxatni `THREE_FILES` dan generatsiya qilish va build oxirida har bir fayl borligini tekshirish. backend-developer'ga yuborildi.
- **D2 (Low) — dev sahifalar build'ga kiradi.** `public/ui-dev.html`, `public/ui-dev-permit.html` va `public/src/ui3/dev/*` ko'chiriladi. Ular mock WS ishlatadi, haqiqiy serverga yozmaydi. Lekin `permit-fixtures.js` da `/home/everlast/Desktop/...` yo'llari bor va kirgan mehmon ularni ochishi mumkin. Fix: `build.sh` ularni (va `README.md` larni) chiqarib tashlasin.

### Bog'liqliklar (package-lock)

| Paket | Versiya | Ma'lum CVE (bilimim, 2026-06 gacha) |
|---|---|---|
| ws | 8.22.2 → 8.23.1 | CVE-2024-37890 (ko'p sarlavha bilan DoS) 8.17.1 da yopilgan — ta'sir yo'q. **GHSA-37g9-w4hg-h9qr (High, pong javoblari bilan xotira tugashi — DoS) 8.22.2 ga ta'sir qiladi** — 2026-12-03 da `npm audit` bilan topildi, `fix-ws-dos` (8ab0226) da 8.23.1 ga yangilandi (docs/oss-readiness.md S1) |
| @xterm/xterm | 6.0.0 | Ma'lum zaiflik yo'q (eski CVE-2019-0542 < 3.8.1) |
| three | 0.171.0 | Ma'lum zaiflik yo'q (eski ReDoS < 0.125) |

- 2026-12-03: `npm audit --omit=dev` ishga tushirildi — 8.22.2 da 1 ta high (yuqoridagi GHSA). 8.23.1 bilan 0 vulnerabilities.
- Root `package.json` da `devDependencies` yo'q.
- `tools/assets` (gltf-transform, meshoptimizer, gltfpack, sharp) alohida `package.json`/lock bilan, faqat dev uchun: `build.sh` ulardan hech narsa ko'chirmaydi. Runtime'da faqat three'ning `meshopt_decoder.module.js` kerak (D1).

### Jonli nusxani yangilash

Tartib: `docs/deploy-checklist.md` (staging build, smoke, zaxira bilan almashtirish, restart, tekshiruv, bitta buyruqli rollback). `docs/ops.md` §7 dagi `./build.sh ~/.local/share/claude-office` ishlatilmasin: u jonli papkani zaxirasiz o'chiradi.

**D1/D2 holati:** yopildi — build-fix 5a93831, main'da e66ce8a. Ko'rildi, SA buildcheck: OK.
- three ro'yxati `THREE_FILES` dan olinadi.
- Build oxirida whitelist, xterm, server va index fayllari tekshiriladi, biror fayl yo'q bo'lsa exit 1.
- `ui-dev*.html` va `src/ui3/dev/` build'dan chiqarib tashlangan.

### B5: asosiy ilova CSP'si (relb-csp 9623218, b46c6e4) — ko'rildi

**Tasdiqlandi:**
- Policy: `default-src 'self'; script-src 'self' <inline sha256>; connect-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'`.
- Faqat `public/` dagi text/html javoblarga (200/HEAD/304) qo'yiladi.
- `OFFICE_CSP=report|enforce|off`, standart `report`.
- Inline script hashlari fayl size+mtime bo'yicha keshlanadi. Login CSP'si alohida.

**Eslatmalar (Low):**
1. Report-Only rejimida `report-to`/`report-uri` yo'q, buzilishlar faqat brauzer konsolida ko'rinadi. Frontend tekshiruvida konsolni CSP xabarlari bo'yicha filtrlash kerak.
2. `connect-src 'self'` ichida `ws:`/`wss:` faqat CSP3 brauzerlarda bor (Chrome, Firefox, Safari 15.4+). Enforce'dan oldin Funnel (`wss:`) orqali mehmon sahifasida WS ulanishini ham sinang.
3. `style-src 'unsafe-inline'` qoladi (CSS2D va inline style'lar). Qabul qilinadi, chunki klient `innerHTML` ishlatmaydi.

**Enforce'ni standart qilish sharti:** frontend egasi va mehmon (Funnel) sahifalarida report-only bilan buzilish 0 ekanini tasdiqlashi kerak.

### Reliz B: relb-guest-limits 5dc564d (B1–B4) va relb-csp — ko'rildi

`git archive 5dc564d` nusxasi 127.0.0.1:7783 da mehmon rejimida (`OFFICE_TRUSTED_PROXY=127.0.0.1`, XFF bilan turli IP'lar) sinaldi.

| Band | Natija |
|---|---|
| B1 global login limiti (1560510 → 93eb7f8) | **Yopildi (93eb7f8):** bucket tugasa 429 emas, +3 s kechikish va parol baribir tekshiriladi. Qayta probe: 45 parallel noto'g'ri urinishdan keyin yangi IP'dan to'g'ri parol → 303. Avvalgi holat: 45 ta parallel noto'g'ri urinishdan keyin yangi IP'dan to'g'ri parol ham 429 oldi. Bir necha o'nlab IP'li hujumchi hamma mehmonni bloklab qo'yadi. Fix: bucket tugaganda 429 o'rniga qo'shimcha kechikish qo'yilsin va parol baribir tekshirilsin |
| B2 xarita hajmi (9142958, f21097c) | Yopildi. Eviction avval lock qilinmagan eng eski yozuvni chiqaradi (f21097c) |
| B3 IP bo'yicha ≤3 WS (3f93890) | Yopildi: 4-ulanish → 429 |
| B4 xabar tezligi (80ff455) | Yopildi: 400 xabarlik burst → 1008 |
| Rad kodlari (4bfed98) | OK: `Origin: null` → 403, server tirik |
| B5 CSP (4110901, b5638c1, 9ffe6de) | Yopildi. `'wasm-unsafe-eval'` meshopt WebAssembly uchun qabul qilinadi (JS eval'ga ruxsat bermaydi). Enforce — report-only buzilishi 0 bo'lgach |

**Egasi tokeni (H1 qoldig'i) dizayni.** Bootstrap `GET /` + `Sec-Fetch-*` bo'lmasin: bu sarlavhalarni soxtalashtirish mumkin, ya'ni boshqa OS foydalanuvchisi cookie'ni olib qo'yadi. Uning o'rniga:
- `cpanel-office` brauzerni `#t=<token>` fragmenti bilan ochadi;
- klient tokenni `POST /owner` ga yuboradi (guard'lar + timingSafeEqual), server HttpOnly SameSite=Strict cookie qo'yadi (~30 kun);
- token fayli atomar 0600 bilan yaratiladi, o'qishda uid va ruxsatlar tekshiriladi;
- token muddatsiz, qo'lda almashtirish buyrug'i bor;
- `OFFICE_OWNER_TOKEN=off` hech qachon standart emas.

### Egasi tokeni (H1 qoldig'i) — relb-owner-token 9933781, ko'rildi

`git archive 9933781` nusxasi sandbox HOME bilan 127.0.0.1:7784 da end-to-end sinaldi.

Hammasi o'tdi:
- token fayli 0600, `O_NOFOLLOW` bilan ochiladi, uid/rejim tekshiriladi;
- cookie'siz `GET /` (soxta `Sec-Fetch-*` bilan ham) → `owner.html` (CSP hash, `no-store`), cookie berilmaydi;
- `/owner/code`: tokensiz → 403, begona Origin → 403;
- `/owner`: form → 415, JSON kod → 204 + `co_owner` = HMAC(token), kod qayta → 401;
- WS: cookie'siz → 403, cookie yoki `X-Office-Token` bilan → OPEN, soxta cookie → 403;
- mehmon rejimida `/owner*` → 404.

Qoldiq:
- **O1 — yopildi (f83f294):** limiter endi faqat xatolarni sanaydi, to'g'ri token va yaroqli kod o'tadi. Avval: noto'g'ri urinishlar limiti umumiy va `/owner/code` dan oldin tekshiriladi. 10 ta noto'g'ri koddan keyin to'g'ri token bilan ham 429 qaytadi. Lokal foydalanuvchi egasining kirishini to'sib turishi mumkin. Fix: to'g'ri `X-Office-Token` limiter'dan o'tsin.
- **O2 (Low):** cookie allaqachon bo'lsa `#c=` URL'da qoladi. Klient yuklanishda uni `replaceState` bilan o'chirsin.
- **O3 (qabul qilingan):** `xdg-open` argv'idagi bir martalik kodni 60 s ichida `ps` dan o'g'irlash mumkin.

### Holat: main 9345029 (2026-12-03 kech) — ochiq ro'yxat yangilandi

Qo'shimcha ko'rildi, muammo yo'q:
- `guestShare` (49147fe, ad10ad4): fayl ~/.cache'dan o'qiladi, normallashtiriladi, ≤64 KB. Faqat egasi klientlariga yuboriladi, mehmon xabarida maydon yo'q.
- `cpanel-state --serve` adapteri (9d12b11): bola jarayon bilan stdin/stdout orqali ishlaydi, tarmoq yo'q, qator ≤8 MB, bo'sh turganda yopiladi.
- G5 (519cc01): login `Location` doim `./`, ochiq redirect yo'q.

| # | Band | Egasi | Holat |
|---|---|---|---|
| R1 | Egasi tokeni standart yoqilgan — relb1-owner-default-on f23459a (ko'rildi). Faqat aniq `off` o'chiradi (warn), noma'lum qiymat → yoqilgan (fail closed), mehmon + aniq `on` → exit 1. deploy.sh tokenni node ichida fayldan o'qiydi | backend-developer + SA | **Merge bo'lgach yopiladi.** Unga qadar main'da flag standart o'chiq (Reliz A guard'lari) |
| R2 | `cpanel-office` `#c=<kod>` bilan ochadi, `owner-token new` bor | javlonbek-team-lead | **Yopildi** (tekshirildi): token argv'da emas, `-H @<(...)` orqali uzatiladi; yangi token `umask 077` + mktemp bilan yaratiladi |
| R3 | `#c=` tozalash, WS 403 banneri | frontend | **Yopildi**: `public/src/main.js:27-28` `replaceState` (main), 403 banneri main'da |
| R4 | CSP enforce (L4 qoldig'i) | backend-developer-2 | fe-1 ning lokal TLS (https/wss) bilan mehmon sahifasi tekshiruvi 0 buzilish bersa — standart `enforce` |
| R5 | `cpanel-office guest start [<cp-ofis>…] [--show-branch]` | javlonbek-team-lead | **Yopildi** (tekshirildi): nomlar `cp-[A-Za-z0-9._-]+` bilan tekshiriladi, `cp-javlonbek` rad etiladi, standart — 0 ofis, flag saqlanmaydi, start chiqishida "branch ko'rinadi" yoziladi. guestShare fayli mktemp+mv bilan atomar yoziladi, stop/status (o'rovchi) `enabled:false` qiladi |
| R6 | B7 ruxsat paneli | frontend-developer-2 | **Yopildi** (main `public/src/ui3/permit.js`, tekshirildi): variantsiz dialog → "Terminalda javob bering"; `truncated` bo'lsa qurollanmaydi ("terminalda ko'ring"); Edit/Write uchun "Terminalda ko'rish"; tasdiq faqat haqiqiy sichqoncha/tap bilan (`isTrusted`, `detail===0` rad), CONFIRM_GUARD kechikishi, `id` o'zgarsa tasdiq rad etiladi; mehmonda bloklangan |
| R7 | B8: SEC-09..15, B1–B4, egasi tokeni va B9 testlari test-plan'da | QA | Ochiq |
| R8 | B9 vaqt signali | backend-developer-2 | **Yopildi** (fix-guest-timing b2bfdca, ko'rildi): ruxsatsiz ofis ochilsa/yopilsa mehmonga state ketmaydi, faqat filtrlangan ro'yxat o'zgarsa yuboriladi |

### Kiruvchi WS kadr tekshiruvi (feat-ws-validate 330c73c) — ko'rildi, tasdiqlandi

`server/ws-validate.js` `router.handle` boshida (mehmonning `GUEST_OK` filtridan oldin) ishlaydi:
- JSON → oddiy obyekt (prototipi `Object.prototype`) → chuqurlik ≤4 va kalitlar ≤64 (iterativ, qiymatlarga tegilmasdan) → `t` allowlist → maydon turi va uzunligi → noma'lum maydon rad etiladi (`__proto__`/`constructor` ham shu yerda);
- sabab qatorlarida qiymat yo'q, warn klient boshiga 10 s da bir marta;
- main'dagi klient yuboradigan barcha turlar RULES'da, `confirm` faqat `"always"` — regress yo'q.
Qoida: protokolga yangi klient turi qo'shilsa, `RULES` va test birga yangilanadi.

### Mehmon audit izi (feat-guest-audit 628ca67) — ko'rildi, tasdiqlandi

`~/.cache/cpanel/guest-audit.jsonl` (`OFFICE_GUEST_AUDIT`), faqat mehmon serveri yozadi.

**Hodisalar:** `start`, `login_ok`, `login_fail` (reason: password, locked, global_limit, busy), `token_expired`, `ws_reject` (401/403/429/503, 403 da origin host), `ws_close` (1008/1009), `office_denied` (`req` regex'ga mos bo'lsa, aks holda `-` + `len`), `dropped`.

**Xavfsizlik:**
- maydonlar allowlist bo'yicha yoziladi; parol, token, cookie va pane matni yozilmaydi;
- sid = sha256(token) ning 8 hex belgisi;
- ua ≤120, boshqaruv belgilarisiz;
- fayl `O_NOFOLLOW` bilan ochiladi, symlink'ka yozilmaydi; 0600, `.1` ham 0600, papka 0700;
- xato bo'lsa bitta warn, server to'xtamaydi.

**Floodga chidamlilik:** (ev, ip, reason, code) 10 s ichida bitta qatorga `n` bilan yig'iladi; minutiga ≤600 qator, ortig'i `dropped` ga sanaladi.

**Qabul qilingan farqlar:**
- `logout` yo'q (logout oqimi yo'q);
- yig'ishda birinchi qatorning sid'i qoladi;
- bitta `.1` avlod saqlanadi.

**Low — yopildi (e994bf9):** yig'ish jadvali ≤2000 kalit, ortig'i `dropped` ga sanaladi. Test: 5000 ta IP → pending ≤2000, dropped 3000.

### Reliz C: egasi tokeni standart ON (relb1-owner-default-on 8c616d9) va close_office — ko'rildi

**Egasi tokeni (8c616d9):** f23459a ga nisbatan server mantig'ida farq yo'q (faqat JSON logger). `tools/deploy.sh` da o'zgarishlar:
- WS hello tokenni node ichida fayldan o'qiydi; xato xabarlarida fayl yo'li bor, tokenning o'zi chiqmaydi;
- qo'lda rollback'dan keyin WS tekshiruvi;
- server JSON logidagi `"level":"error"` tekshiriladi.

**JSON logger (`server/log.js`):** `token|cookie|passw|authoriz|secret|text|screen|prompt` kalitli maydonlar `[redacted]` bo'ladi. `msg` matniga maxfiy qiymat qo'yilmaydi (tekshirildi).

**Xulosa:** to'siq yo'q.

**close_office (`server/office-close.js`, `server/ws.js`, `cpanel-office close`):** to'siq yo'q.
- Faqat egasi bajara oladi. Mehmon → `err:"guest"` va audit'ga `close_denied`. `confirm:"close"` bo'lmasa kadr tashlanadi.
- Ofis nomi regex bilan tekshiriladi, ofis jonli ro'yxatda bo'lishi shart, `cp-javlonbek` hech qachon yopilmaydi (server ham, cpanel-office ham rad etadi).
- Bitta klient va bitta ofis uchun bir vaqtda bitta so'rov. Yopilayotgan ofis pane'lariga amallar rad etiladi.
- Buyruq shell'siz `execFile` bilan chaqiriladi, chiqishi klientga uzatilmaydi.
- cpanel-office: tmux nishonlari `=` (aniq nom); busy/waiting agent bo'lsa `--force` siz rad etadi. Audit `~/.cache/cpanel/office-audit.jsonl` (umask 077, sess sanitizatsiya qilingan).
- Low: auditdagi `by` maydoni (`CPANEL_CLOSE_BY` env) sanitizatsiya qilinmaydi. Server uni doim `"ui"` qilib beradi, lekin qo'lda CLI chaqiruvida JSON buzilishi mumkin — `sess` kabi tozalansin.

**R7 (QA SEC testlari):** test-plan'da SEC-09..16 bor. Reliz B uchun SEC-17..24 (B1, B3/B4, B9, egasi tokeni, mehmon audit, close_office, ws-validate) QA'ga yuborildi — ochiq.
