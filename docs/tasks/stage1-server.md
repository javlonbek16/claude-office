# 1-bosqich: server bo'linishi va samaradorlik

Kim uchun: **backend-developer** · Hajm: ~1–1.5 kun · Asos: `docs/architecture.md` §1.3–1.4, §1.6, §3.6, §3.7, §4. Xavfsizlik bandlari `docs/security-review.md` dan qo'shiladi (fayl tayyor bo'lgach).
Holat: tasdiqlangan (protokol v2 va "bundler yo'q" — team-lead, 2026-12-03). Ishni foydalanuvchi "boshla" degandan keyin boshlang.

## Maqsad
Serverning CPU sarfi ochiq tablar soniga bog'liq bo'lmasin, yashirin tab hech narsa sarflamasin, kod bitta 528 qatorlik fayldan aniq modullarga o'tsin. Eski klient (`public/office.js`) **o'zgarishsiz** ishlashda davom etishi shart.

## Hozirgi raqamlar (2026-12-03, `tools/perf/srvcpu.js`)

| Holat | CPU (1 yadroga nisbatan) |
|---|---|
| 1 klient | 17.8 % |
| 3 klient | 40.6 % |
| 5 klient | 55.5 % |
| 1 klient + ochiq drawer | 28.7 % |

Sababi:
- har ulanishning o'z 1 s'lik `pushState` taymeri bor: `cpanel-state` (0.13 s Python), 3 ta tmux va `git`;
- holat o'zgarmasa ham yuboriladi;
- ekran ko'zgusi har 150 ms'da 2 ta exec qiladi;
- bildirishnomalar har o'zgarishda 31 KB to'liq yuboriladi.

## Tegadigan fayllar
- `server.js` — ichi bitta qatorga tushadi: `require("./server/index.js")`. Ishga tushirish buyrug'i va `package.json` `start` o'zgarmaydi.
- Yangi papka `server/`: `index.js`, `config.js`, `exec.js`, `http.js`, `auth.js`, `ws.js`, `state-poller.js`, `sessions.js`, `pane-mirror.js`, `actions.js`, `notifs.js`.
- `test/server/*.test.js` — `node:test` testlari, yangi dependency qo'shilmaydi.
- `build.sh` — **faqat bitta qator**: `cp -r "$src/server" "$out/server"`. Boshqa qatorlarga 5-bosqichda tegiladi.

## Ish joyi va port
- Alohida git worktree va branch: `git worktree add ../claude-office-stage1 -b stage1-server`. Shunda 2-bosqich bilan bitta ishchi papkada to'qnashuv bo'lmaydi.
- Merge qilishni team-lead/QA'dan keyin system-architect ko'rib chiqadi.
- Portlar: **7802 — 1-bosqich** (backend). **7799 va 7788 TAQIQLANGAN** (7799 — Tailscale Funnel orqali internetga ochiq mehmon porti, architecture.md §6.1). Band portlar:
  - 7795 — 2-bosqich (frontend);
  - 7796 — dizayn mockup;
  - 7790 — sahna prototipi;
  - 7788 — ishlab turgan nusxa.

## Tegmaslik kerak (parallel ish bor)
- `public/**` — 2-bosqich (frontend-developer) shu yerda ishlaydi.
- `design/**`, `prototype/**`, `docs/architecture.md`.
- `public/models/**`.
- Ishlab turgan nusxa `~/.local/share/claude-office` (pid 7788). Unga tegmang va qayta ishga tushirmang. Faqat QA'dan keyin, team-lead ruxsati bilan yangilanadi.

## Talablar

### 1. Modullar (har biri bitta vazifa)

| Modul | Vazifa |
|---|---|
| `config.js` | PORT, GUEST, HOST, parol tekshiruvi, yo'llar, MODELS, THREE_FILES whitelist |
| `exec.js` | `run(cmd, args, opts)` o'rami: timeout, **parallellik chegarasi** (bir vaqtda ≤ 4 exec, qolganlari navbatda). Shu yerda `tmux(...)` yordamchisi |
| `http.js` | Statik fayllar. `TYPES` ga `.woff2: font/woff2`, `.jpg: image/jpeg`, `.webp: image/webp`, `.json: application/json` qo'shiladi (yangi UI shriftlari va ikonalari uchun). **ETag** (`W/"<size>-<mtimeMs>"`) va `Last-Modified`; `If-None-Match`/`If-Modified-Since` → **304**. `Cache-Control: no-cache` qoladi (qayta tekshirish arzon). Path traversal himoyasi saqlanadi. `/health` saqlanadi |
| `auth.js` | Mehmon rejimi: login, token, rate-limit, `guestAuthed`, `guestView`. Mantiqni o'zgartirmang, faqat ko'chiring. security-review fix'lari shu yerga tushadi. **Login sahifasi alohida faylga chiqariladi** — `server/login.html` shablon. Ichiga faqat xato matni qo'yiladi, oldin HTML-escape qilinadi. 3-bosqichda frontend-developer login dizaynini shu faylning o'zida yangilaydi, `auth.js` ga tegmaydi. Pre-auth statik allowlist (team-lead, 2026-12-03): autentifikatsiyadan oldin faqat aniq fayllar ochiq — `styles/fonts.css`, `styles/tokens.css`, `styles/components.css`, `styles/login.css`, `icons.svg` va `vendor/fonts/<nom>.woff2` (nom `^[A-Za-z0-9._-]+\.woff2$`). Butun papka ochilmaydi. Yo'l avval decode va normalize qilinadi, `..` yoki qo'shimcha `/` bo'lsa rad etiladi. Faqat GET/HEAD ishlaydi, Content-Type qat'iy belgilanadi. Ro'yxatdan tashqari hamma narsa auth'dan oldin yopiq: rasm, JS, WS va tashqi domen. Fayl yo'q bo'lsa 404 qaytadi. Ro'yxat bitta konstanta bo'lib turadi (`auth.js`), gate uni ishlatadi. `<!--ERR-->` matni serverda HTML-escape qilinadi. Ro'yxatni security-engineer security-review doirasida tasdiqlaydi. |
| `sessions.js` | `liveSessions()` va `activeHelpers()` — **async fs** (`fs.promises`). Natija 1 s TTL bilan keshlanadi va barcha ofislar uchun umumiy |
| `state-poller.js` | Quyida, 2-band |
| `pane-mirror.js` | `capture`, `scroll`, `fitWindow`, `restoreWindow`, `sendHex`. 4-band |
| `actions.js` | `model`, `task` (wake bilan), `convos`, `open`. Mantiq hozirgidek. **Pane tekshiruvi**: 5-band |
| `notifs.js` | Quyida, 6-band |
| `ws.js` | Ulanishlar, xabarlarni marshrutlash, klient holati (`office`, `watched`, `visible`, `v`), broadcast yordamchilari |

### 2. State poller — har ofis uchun bitta
- Ichki tuzilma: `Map<sess, { subs: Set<client>, timer, lastJson, lastState }>` va global `offices` ro'yxati. `tmux list-sessions` har tikda **bir marta** chaqiriladi (ofislar soniga ko'paymaydi).
- Tik har 1 s, faqat ofisning **ko'rinadigan** (visible) obunachisi bo'lsa. Obunachi qolmasa taymer to'xtaydi.
- Obunachi qo'shilganda unga `lastState` **darhol** yuboriladi. Oxirgi holat yo'q bo'lsa — darhol poll qilinadi.
- **Faqat o'zgarganda yuborish**: `JSON.stringify` natijasi `lastJson` dan farq qilsagina broadcast bo'ladi.
  - Mehmonlar uchun `guestView` har o'zgarishda bir marta hisoblanadi va mehmon obunachilarga alohida yuboriladi.
  - Klientga ketadigan xabar shakli **o'zgarmaydi**: `{t:"state", offices, office}`.
- Xato qoidasi: `cpanel-state` timeout yoki bo'sh natija qaytarsa, oxirgi holat saqlanadi. Bo'sh/yarim holat broadcast qilinmaydi. Ketma-ket 3 xatodan keyin bitta `console.warn`.
- `offices` ro'yxati o'zgarsa (ofis ochildi yoki yopildi), barcha klientlarga yangi `state` ketadi.
- Klient `office` xabari bilan boshqa ofisga o'tsa: eski ofis obunasidan chiqariladi, yangisiga qo'shiladi. Yo'q ofis tanlansa — `offices[0]` (hozirgidek).
- Amal (`model`, `open`) tugagach shu ofis poll'i darhol bir marta chaqiriladi (`poller.kick(sess)`).

### 3. Protokol v2 (orqaga mos)

**Klient versiyasi:**
- v2 klient ulanishi bilan `{t:"hello", v:2}` yuboradi.
- `hello` yubormagan klient **v1** hisoblanadi. Unga hammasi hozirgidek ketadi.
- Server birinchi xabari: `{t:"hello", guest, v:2}`. Eski klient ortiqcha `v` maydonini e'tiborsiz qoldiradi.

**Yangi klient → server xabari:** `{t:"visibility", hidden:bool}`.
- `hidden:true` bo'lganda:
  - klient poller obunasida "ko'rinmas" deb belgilanadi;
  - shu klientning ekran ko'zgusi taymeri to'xtatiladi;
  - ofisda ko'rinadigan obunachi qolmasa, ofis taymeri ham to'xtaydi.
- `hidden:false` bo'lganda:
  - oxirgi holat darhol yuboriladi;
  - ko'zgu qayta yoqiladi.

**Bildirishnomalar:**
- Ulanganda: `{t:"notifs", items:[oxirgi 200], initial:true}` (hozirgidek).
- Keyin v2 klientlarga `{t:"notif-add", items:[faqat yangilari]}` yuboriladi.
- v1 klientlarga hozirgidek to'liq `{t:"notifs", items}` ketadi.

**Mehmon rejimi:**
- Mehmonga `hello` va `visibility` ruxsat etiladi.
- `office`dan boshqa barcha amallar yopiq qoladi.

### 4. Ekran ko'zgusi (`pane-mirror.js`)
- `capture` **bitta** tmux chaqiruvi bilan olinadi: `tmux display -p -t P "<format>" \; capture-pane -p -e -t P [range]`. Chiqishning birinchi qatori — o'lchamlar, qolgani — ekran.
- Interval moslashuvchan bo'ladi:

| Holat | Interval |
|---|---|
| `input`/`scroll`/`fit` dan keyingi 2 s | 100 ms |
| Ekran oxirgi 3 s ichida o'zgargan | 250 ms |
| Ekran o'zgarmayapti | 1000 ms |

- `setTimeout` zanjiri ishlatiladi (`setInterval` emas): oldingi capture tugamaguncha keyingisi boshlanmaydi.
- Mavjud xulq saqlanadi:
  - `lastScreen` dedupe;
  - `back` (tarixni scroll qilish);
  - `fit`/`restore` (yopilganda va `watch` almashganda);
  - `scrollChain`.

### 5. Pane tekshiruvi (xavfsizlik, P9)
- `watch`, `fit`, `scroll`, `input`, `task`, `model` amallaridagi `pane` klientning **joriy ofisi** `lastState` ichidagi `agents[].pane` yoki `services[].pane` ro'yxatida bo'lishi shart.
- Ro'yxatda bo'lmasa — amal jim rad etiladi va `console.warn` yoziladi.
- Qo'shimcha talablar `docs/security-review.md` dan qo'shiladi (masalan `X-Forwarded-For` faqat ishonchli proxy'dan). Fayl hali bo'lmasa — security-engineer'dan so'rang, taxmin qilmang.

### 6. Bildirishnomalar (`notifs.js`)
- `fs.watch` ishlatiladi, fallback — 2 s'lik `fs.stat` poll (watch ba'zan uziladi).
- Fayl to'liq o'qilmaydi:
  - oxirgi o'qilgan offset saqlanadi, faqat qo'shilgan baytlar o'qiladi;
  - yarim qator keyingi o'qishga qoldiriladi;
  - fayl qisqarsa (rotate) — to'liq qayta o'qiladi.
- Xotirada oxirgi 200 ta yozuv saqlanadi.
- Mehmonga bildirishnoma yuborilmaydi (hozirgidek).

## Qabul mezonlari
1. Eski `public/office.js` bilan funksional regress yo'q. Quyidagilar ishlashi shart:
   - ofis almashtirish;
   - drawer ochish/yopish va oyna o'lchamini tiklash;
   - terminal: yozish, wheel-scroll (Claude va servis loglari), selection;
   - task yuborish, uxlayotgan xodimni uyg'otish;
   - model almashtirish;
   - "Ofis ochish": suhbatlar ro'yxati, ochish;
   - bildirishnoma kelishi, toast va beep;
   - mehmon rejimi: login, noto'g'ri parol limiti, `guestView`, amallar yopiqligi.
2. O'lchov maqsadlari (`tools/qa/srvcpu.js`, soxta ofis — `tools/qa/sandbox.sh`, 7802-port, 20 s oyna):

| Holat | Maqsad (1 yadroga nisbatan) |
|---|---|
| 0 klient | ≤ 0.5 % |
| 1 klient | ≤ 20 % (narxning asosiy qismi `cpanel-state`, bu cpanel tomonidagi alohida masala) |
| **5 klient, bir xil ofis** | **≤ 22 %** (hozir 55.5 %) |
| 5 klient, 3 ta har xil ofis | ≤ 3 × (1 klient narxi) |
| 1 klient, `visibility hidden` | ≤ 1 % |
| 1 klient + drawer, ekran o'zgarmayapti | ≤ +4 % (hozir +11 %) |

3. Holat o'zgarmagan 30 s davomida `state` xabarlari soni 0 bo'lishi kerak. `wsstat.js` ni portga moslab tekshiring. O'zgarishdan keyin xabar ≤ 1.2 s ichida keladi.
4. Statik fayllar ikkinchi yuklashda `304` qaytaradi (`curl -I -H 'If-None-Match: …'`).
5. Ofisga tegishli bo'lmagan pane'ga `input` yuborilsa rad etiladi (testda ko'rsatilsin).
6. `node --test test/server` yashil. Kamida quyidagilar uchun test bo'lsin:
   - poller dedupe;
   - obunachi hisobi va taymer to'xtashi;
   - `notifs` tail (yarim qator, rotate);
   - pane tekshiruvi;
   - v1/v2 bildirishnoma xabarlari;
   - ETag/304.
7. `./build.sh /tmp/co-out && OFFICE_PORT=7798 node /tmp/co-out/server.js` ishlaydi (server/ papkasi nusxalangan).

## Tekshirish usuli
- Ishga tushirish: `OFFICE_PORT=7802 node server.js` (ishlab turgan 7788'ga tegilmaydi).
- O'lchovlar: `tools/qa/` (qa-engineer). Hamma shu skriptlar bilan o'lchaydi.
- Brauzer regressi: Chrome'da `http://127.0.0.1:7802/` va `?demo`.
- Mehmon rejimi: `OFFICE_GUEST=1 OFFICE_PASSWORD=<10+ belgi> OFFICE_PORT=7797 node server.js`. HOST `0.0.0.0` bo'ladi — sinovdan keyin darhol to'xtating.
- Og'ir ish qoidasi: bir vaqtda bitta o'lchov, oldin `uptime` (load ≤ 16).
- Natijani QA'ga bering: o'lchov jadvali (oldin/keyin) va qisqa diff tavsifi.

## Scope'dan tashqari
- `tmux -C` control mode push — alohida qaror.
- `cpanel-state --all/JSON` — cpanel tomonida, foydalanuvchi qaroridan keyin.
- gzip.
- Ruxsat paneli (`answer` xabari).
- Klient tomonidagi o'zgarishlar.
