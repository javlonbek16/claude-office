# Claude Office qayta dizayn/refactor — QA test-plan

- Muallif: qa-engineer · Sana: 2026-12-03 · Holat: v1.
- Test asosi:
  - `docs/architecture.md` (§1.6 o'lchovlar, §3.4 sahna budjeti, §3.6 protokol v2, §6 bosqichlar);
  - `docs/tasks/stage1-server.md`, `docs/tasks/stage2-client-skeleton.md` (qabul mezonlari);
  - `design/screens.md` (S1–S7 + umumiy mezonlar), `design/handoff-frontend.md` §6;
  - `docs/scene-plan.md`, `tools/perf/README.md`.
- `docs/security-review.md` hali yo'q. U chiqqach SEC bo'limi undagi talablar bilan to'ldiriladi.
- Hujjatlar va kod bir-biriga zid bo'lsa, QA o'zi bittasini tanlamaydi: farq team-lead'ga (talab bo'yicha bo'lsa — business-analyst/system-architect'ga) yuboriladi.

---

## 0. Test muhiti va qoidalar

### 0.1 Portlar (QA o'z portlarida ishlaydi)

| Port | Nima uchun | Kim ishlatadi |
|---|---|---|
| 7788 | Ishlab turgan nusxa. **Tegilmaydi**: faqat "oldin" ko'rinishini brauzerda ko'rish mumkin, perf skriptlari unga ulanmaydi | — |
| 7802 / 7795 | 1- va 2-bosqich dev serverlari | backend / frontend |
| **taqiqlangan** | 7788 (ishlab turgan nusxa), 7799 va Tailscale Funnel'dagi 3200, 3410, 3500, 3600, 7890, 10000 — internetga ochiq (architecture §6.1). Ularda test server ishga tushirilmaydi va o'lchov qilinmaydi | — |
| 7790 / 7796 | Sahna prototipi / dizayn mockup | technical-artist / ui-ux |
| **7781** | QA: tekshirilayotgan bosqich branch'i (egasi rejimi) | QA |
| **7782** | QA: mehmon rejimi (`OFFICE_GUEST=1`, HOST 0.0.0.0, test tugashi bilan to'xtatiladi) | QA |
| **7783** | QA: `build.sh` natijasi (tarqatish testi) | QA |
| **7784** | QA: baseline `af71e4d` (perf "oldin" raqamlari va v1 server moslik testi uchun) | QA |

Har ishga tushirishdan oldin `ss -ltnp | grep 778` bilan port bo'shligi tekshiriladi.

### 0.2 Kod
- Har bosqich o'z worktree'sidan tekshiriladi: `../claude-office-stage1`, `../claude-office-stage2` va h.k.
- Baseline uchun QA'ning alohida worktree'si: `git worktree add ../claude-office-qa-base af71e4d`. Faqat o'qish va ishga tushirish uchun, unda hech narsa o'zgartirilmaydi.
- Topshirilgan commit hash hisobotda yoziladi. Developer keyin commit qo'shsa, QA qaytadan boshlaydi.

### 0.3 Test ma'lumotlari — QA sandbox ofisi
Haqiqiy ofislarga (`cp-*` sessiyalarida jonli Claude) **input, task, model va open yuborilmaydi**: bu hamkasblarning ishini buzadi.

Shu sabab `cp-qa-sandbox` tmux sessiyasi yasaladi — **`tools/qa/sandbox.sh`** (`up [N]`, `state <rol> <holat>`, `helper`, `pane`, `down`). Holat izolyatsiyalangan HOME'dagi `cpanel-state` shim'i orqali beriladi; `cpanel-wake`/`cpanel` shim'lari faqat log yozadi:
- 3–12 ta pane, ichida `bash` yoki `cat` ishlaydi, `@role` belgilangan (team-lead, coder, …);
- busy holatini `@busy_since`/`@what` optsiyalari bilan simulyatsiya qilish;
- servis oynasi `srv:echo`: har soniya bitta qator chiqaradi; `srv:dead` — `exit 1` bilan tugaydi (kod 1);
- "begona" pane uchun alohida sessiya: `qa-foreign` (`cp-` prefiksisiz, ofis sifatida ko'rinmaydi).

Sandbox alohida tmux socket'da (`tmux -L qa-co`, security Q1): QA serveri faqat sandbox'ni ko'radi, jonli ofislar unga ko'rinmaydi va 7788 da sandbox ko'rinmaydi. Tugagach `sandbox.sh down`. Jonli ofis ko'rinadigan serverda faqat ko'rish senariysi, skrinshotsiz (Q4).

12 xodimli perf o'lchovi: `?demo` rejimi yoki 12 rolli sandbox. Qaysi biri ishlatilgani hisobotda yoziladi.

### 0.4 Bildirishnomalar fayli
Server `~/.cache/cpanel/notifications.jsonl` ni o'qiydi (yo'l qattiq yozilgan). Unga test yozuvi qo'shilsa, u 7788 dagi foydalanuvchiga ham toast va beep bo'lib boradi.
- **Qaror (team-lead, 2026-12-03):** backend 1-bosqichda `OFFICE_NOTIF_FILE` muhit o'zgaruvchisini qo'shadi. QA serveri vaqtinchalik faylni o'qiydi (`/tmp/qa-co/home/.cache/cpanel/notifications.jsonl`).
- Shu env bo'lmasa notif testlari (F-19, F-20, P-11, PF-S8, G-07) **o'tkazilmaydi** va hisobotda "bloklangan" deb yoziladi. Haqiqiy faylga yozilmaydi.

### 0.5 Resurs qoidalari
- Bir vaqtda bitta og'ir ish. Oldin `uptime`: 1 daqiqalik load > 16 bo'lsa kutiladi. `pgrep -f 'Unity/Hub/Editor|surefire|GradleDaemon'` bo'sh bo'lishi kerak.
- Perf o'lchovlari ketma-ket bajariladi. Har o'lchovdan oldin load yoziladi; load 8 dan yuqori bo'lsa natija "shovqinli" deb belgilanadi va qayta o'lchanadi.
- Tugagach QA ochgan barcha server, brauzer, tmux sandbox va worktree yopiladi yoki o'chiriladi.

### 0.6 Vositalar
- API/WS: `curl`, kichik `node` WS skriptlari (`/tmp/qa-co/` papkasida, repo'ga yozilmaydi).
- UI: Playwright (Chromium 1255, Firefox 1543 — `~/.cache/ms-playwright`) va tizimdagi `google-chrome`, `firefox`.
- QA skriptlari: `tools/qa/` (README bor) — `sandbox.sh`, `ws-probe.js`, `srvcpu.js`, `measure.js`. 2026-12-03 da baseline (`af71e4d`) ustida sinab ko'rildi.
- Perf: `tools/perf/*`. **Diqqat:** `tools/perf` faqat Phase 0 baseline uchun qoladi; bosqichlar `tools/qa` bilan o'lchanadi (SA qarori, 3bd7f3a). `tools/qa` skriptlari taqiqlangan portlarga ulanmaydi.
- **Brauzer testlarida `tools/qa/ws-guard.js` majburiy**: sandbox'dan tashqaridagi pane'larga `input/task/model/fit/scroll/open/answer` xabarlari brauzerdan chiqmaydi (2026-12-03 dagi hodisa: raqam tugmasi jonli ofis pane'iga `input` yubordi).
- Unit testlar: `node --test test/server`, `node --test test/client`.

---

## 1. Bosqich → test to'plami

| Bosqich | Majburiy to'plamlar |
|---|---|
| 1 Server | P (protokol), F (eski `office.js` bilan), R, PF-S, SEC, D-01 (build'da `server/`), unit `test/server` |
| 2 Klient skeleti | F, R, K (2-bosqich tuzilma), PF-C (render-on-demand), G (mehmon), BR, P-12/P-13 (v1+v2 moslik), unit `test/client` |
| 3 Yangi UI | UI (S1–S7 + umumiy), F, R, G, BR, PF-C (regress), SEC-05 (login shabloni) |
| 4 Yangi sahna | SC (kontrakt + budjet), PF-C, PF-L, F (sahna bilan bog'liqlari), R, BR |
| Vizual reliz (3D/personaj/UI ko'rinishi, Reliz E dan) | **VIS-01…08** (`tools/qa/scene-accept.sh`), unit `test/client`, deploy'dan keyin `page-smoke.js --allow-live` |
| 5 Build + regress | D (tarqatish), to'liq F + R + G + SEC + BR, barcha PF yakuniy jadvali |

Belgilar: "1+" — 1-bosqichdan boshlab har bosqichda qayta tekshiriladi.

---

## 2. Funksional testlar (F)

| ID | Test | Qadamlar | Kutilgan natija | Bosqich |
|---|---|---|---|---|
| F-01 | Ilova ochilishi | 7781 ni oching | Birinchi ofis, branch, tokenlar ko'rinadi. Xodimlar soni `cpanel-state <sess>` chiqishiga teng. Konsolda xato yo'q | 1+ |
| F-02 | Ofis almashtirish | Boshqa ofis tabini bosing | ≤ 1.2 s ichida xodimlar, branch, tokenlar yangi ofisniki. Eski ofis yorliqlari qolmaydi | 1+ |
| F-03 | Bir nechta ofis, bir nechta tab | 2 tab: A ofis va B ofis. Sandbox'da holatni o'zgartiring | Har tab faqat o'z ofisini ko'rsatadi, o'zgarish faqat tegishli tabda | 1+ |
| F-04 | Ofis yopilishi | Sandbox ochiq tabda turib `tmux kill-session -t cp-qa-sandbox` | Tab barcha klientlarda ≤ 2 s ichida yo'qoladi. Joriy ofis yopilgan bo'lsa `offices[0]` ga o'tadi. Konsolda xato yo'q | 1+ |
| F-05 | Ofis paydo bo'lishi | Sandbox'ni qayta yarating | Yangi tab barcha klientlarda ≤ 2 s ichida paydo bo'ladi | 1+ |
| F-06 | "Ofis ochish" modal | Modal → papka kiriting → suhbatlar ro'yxati → "Yangi suhbat" → Ochish | Ro'yxat keladi; noto'g'ri papkada xato matni; ochilgach toast va yangi ofis tabi. **Faqat QA papkasi** (`/tmp/qa-co/proj`) bilan, ochilgan ofis test oxirida yopiladi | 1+ |
| F-07 | Xodim tanlash | (a) sahnadagi xodimni bosish (b) yorlig'ini bosish (c) `1`..`9`, `0` tugmalari (d) 3+: rail qatori | To'g'ri xodimning drawer'i ochiladi, kamera unga fokus qiladi. Input fokusda bo'lsa raqam tugmalari xodim ochmaydi | 1+ |
| F-08 | Rack / servislar | Rack'ni bosing → servisni tanlang | Servis logi terminali ochiladi, composer yo'q. `srv:dead` "to'xtagan · kod 1" ko'rinadi | 1+ |
| F-09 | Drawer yopish va oyna o'lchami | Oldin `tmux display -p -t <pane> '#{window_width}x#{window_height}'`, drawer oching, keyin Esc yoki ✕ | Yopiladi, kamera oldingi ko'rinishga qaytadi. Pane o'lchami boshlang'ich qiymatga tiklanadi. Terminal fokusda bo'lsa Esc drawer'ni yopmaydi, pane'ga ketadi | 1+ |
| F-10 | Terminal ko'zgusi | Sandbox pane'ga `tmux send-keys` bilan matn chiqaring | Drawer'da ≤ 300 ms ichida ko'rinadi (faol rejim). Ranglar (ANSI) saqlanadi, kursor joyida | 1+ |
| F-11 | Terminalga yozish | Terminalni bosing, `echo qa-123` + Enter | Pane'da buyruq bajariladi (`capture-pane` bilan tasdiqlang). Kirill/o'zbek harflari buzilmaydi | 1+ |
| F-12 | Wheel-scroll | Claude pane'da va servis logida g'ildirak yuqoriga/pastga | Tarix ko'rinadi (`back`), pastga qaytganda jonli ko'rinish tiklanadi. 3+: scroll pill | 1+ |
| F-13 | Selection-copy | Matnni belgilang, Ctrl+Shift+C | Clipboard'da belgilangan matn | 1+ |
| F-14 | Fit / kattalashtirish | Drawer'ni kattalashtiring (⤢/F), brauzer oynasini o'zgartiring | Pane cols/rows yangi o'lchamga moslanadi, matn qirqilmaydi | 1+ |
| F-15 | Topshiriq yuborish | Composer'ga matn → Enter | Pane'ga matn yetadi. Toast chiqadi. Shift+Enter — yangi qator. 3+: bo'sh composer'da yuborish disabled | 1+ |
| F-16 | Task tarixi | 2 ta task yuboring, ↑/↓ | Oldingi tasklar qaytadi. `claude-office-task-history` kaliti saqlanadi va sahifa yangilangandan keyin ham ishlaydi | 1+ |
| F-17 | Uxlayotgan xodimni uyg'otish | `off` holatdagi sandbox xodimiga task | Wake ketma-ketligi bajariladi, task yetadi (eski xulq bilan solishtiring) | 1+ |
| F-18 | Model almashtirish | Idle xodimda model select | `model-result` toast. Yangi model keyingi `state` da (kick) ≤ 1.2 s ichida. 3+: busy'da select disabled, title'da sabab | 1+ |
| F-19 | Bildirishnoma kelishi | Notif fayliga yozuv qo'shing (§0.4) | Toast + beep, qo'ng'iroqcha soni +1. v2 klient `notif-add` oladi | 1+ |
| F-20 | Bildirishnoma paneli | Panelni oching, yozuvni bosing | Kerakli ofisga o'tadi va xodimni ochadi (`pendingOpen`). O'qilgan holati `claude-office-notif-read` da saqlanadi | 1+ |
| F-21 | Ulanish uzilishi | QA serverini to'xtating (7781) | 2+: ulanish holati ko'rinadi (3+: amber pill ≤ 1 s). Composer/boshqaruv disabled. JS xatolar sikli yo'q | 1+ |
| F-22 | Qayta ulanish | Serverni 5 s va 30 s dan keyin qayta yoqing | Backoff 1.5 → 10 s. Ulangach holat darhol keladi, ochiq drawer `watch` ni qayta yuboradi, terminal ishlaydi, takror listener (ikki marta toast) yo'q | 1+ |
| F-23 | Tab yashirilishi | Tabni yashiring (boshqa tab), 30 s, qaytaring | Qaytganda holat darhol yangilanadi, terminal jonli | 1+ |
| F-24 | Bo'sh ofis | Xodimsiz sandbox (`@roles` bo'sh) | Bo'sh holat (`#empty`, 3+: S6) ko'rinadi, sahna bo'sh xona | 2+ |
| F-25 | `?demo` rejimi | `/?demo` | Barcha holatlar ko'rinadi, server holatiga bog'liq emas | 1+ |
| F-26 | Kamera boshqaruvi | HUD tugmalari, sichqoncha bilan aylantirish va zoom, "uy" tugmasi | Kamera harakatlanadi, uy tugmasi standart ko'rinishga qaytaradi | 1+ |
| F-27 | Klaviatura yorliqlari | `1`–`9`, `0`, Esc, F (3+), `[` (3+) | Har biri hujjatdagidek ishlaydi, inputda fokus bo'lsa ishlamaydi | 1+ |

---

## 3. Regress (R) — eski funksiyalar yo'qolmasin

Har bosqich yakunida baseline (7784) bilan yonma-yon solishtiriladi. 2D rejim bundan mustasno: u ataylab olib tashlanadi.

| ID | Tekshiruv | Kutilgan natija | Bosqich |
|---|---|---|---|
| R-01 | Baseline'dagi har funksiya ro'yxati (F-01…F-27) yangi branch'da ham bor | Yo'qolgan funksiya yo'q | 1+ |
| R-02 | localStorage kalitlari: `claude-office-task-history`, `claude-office-notif-read`, `claude-office-ao` | Baseline'da yozilgan qiymatlar yangi versiyada o'qiladi (migratsiya yo'qotishsiz). `claude-office-ao="0"` → `quality: 'med'` | 2+ |
| R-03 | `claude-office-view` kaliti | O'chirilgan, 2D/3D tugmasi yo'q | 2+ |
| R-04 | Yorliq ma'lumotlari: rol, model, holat, tokenlar, yordamchilar | Baseline bilan bir xil ma'lumot (3+ da ko'rinish yangi, mazmun bir xil) | 1+ |
| R-05 | Token tooltip: bugun / yordamchilar / kirish / kesh yozish / kesh o'qish / chiqish / butun suhbat | Hammasi bor, raqamlar baseline bilan bir xil | 1+ |
| R-06 | Kun/tun almashuvi, soat | Ishlaydi; 3+: HUD tugmasi va prefs | 1+ |
| R-07 | Xodim animatsiyalari: yurish, yozish, konvert (SendMessage), ping-pong, TV/arkada | 2-bosqichda o'zgarmaydi. 4-bosqichda yangi sahnaning hujjatdagi ro'yxati bo'yicha | 1–3, 4 |
| R-08 | `/health` | `ok` | 1+ |
| R-09 | Ishga tushirish buyrug'i: `node server.js`, `npm start`, `OFFICE_PORT` | O'zgarmagan | 1+ |
| R-10 | Server loglarida xato/stack trace (F-to'plamini o'tkazgan vaqt davomida) | Yo'q (kutilgan `console.warn` dan tashqari) | 1+ |

---

## 4. Server va protokol (P) — 1-bosqich, keyin 1+

| ID | Test | Qadamlar | Kutilgan natija | Bosqich |
|---|---|---|---|---|
| P-01 | hello v2 | WS skript `{t:"hello",v:2}` yuboradi | Server birinchi xabari `{t:"hello", guest, v:2}` | 1+ |
| P-02 | v1 klient | `hello` yubormaydigan klient | Hammasi eskicha: `state` keladi, notif o'zgarganda to'liq `notifs` keladi, `notif-add` yo'q | 1+ |
| P-03 | Faqat o'zgarganda `state` | Holat o'zgarmaydi, 30 s kuting (sandbox, tokenlar o'zgarmaydi) | `state` xabarlari soni **0** (ulanishdagi birinchisidan tashqari) | 1+ |
| P-04 | O'zgarish kechikishi | Sandbox'da `@what` ni o'zgartiring, vaqtni yozing | `state` ≤ 1.2 s ichida keladi | 1+ |
| P-05 | Yangi ulanishga darhol holat | Ulanish → birinchi `state` gacha bo'lgan vaqt | Poll tayyor bo'lsa ≤ 100 ms, bo'lmasa ≤ 1.2 s | 1+ |
| P-06 | `visibility hidden` | `{t:"visibility",hidden:true}`, 10 s | Shu klientga `state`/`screen` kelmaydi. Ofisda boshqa ko'rinadigan obunachi bo'lmasa `cpanel-state` jarayonlari ishga tushmaydi (`pgrep -c cpanel-state` 1 s interval bilan 10 s kuzatiladi) | 1+ |
| P-07 | `visibility` qaytishi | `hidden:false` | Oxirgi holat darhol keladi, ekran ko'zgusi qayta yoqiladi | 1+ |
| P-08 | Ofis almashtirish obunasi | Klient A→B ofisga o'tadi, A ofisda boshqa obunachi yo'q | A ofisi poll'i to'xtaydi (A uchun `cpanel-state` chaqirilmaydi) | 1+ |
| P-09 | Yo'q ofis | `{t:"office", office:"cp-yoq"}` | `offices[0]` holati keladi, server qulamaydi | 1+ |
| P-10 | `cpanel-state` xatosi | PATH'ga timeout qiladigan yoki bo'sh chiqaradigan soxta `cpanel-state` qo'ying | Oxirgi holat saqlanadi, bo'sh/yarim `state` yuborilmaydi. 3 xatodan keyin bitta `console.warn` | 1 |
| P-11 | Notif tail | Faylga: yarim qator → qolgani; 3 ta yozuv birdan; faylni qisqartirish (rotate) | Yarim qator bitta to'liq yozuv bo'lib keladi. 3 ta — bitta `notif-add` da. Rotate'dan keyin to'g'ri qayta o'qiladi. Xotirada ≤ 200 | 1+ |
| P-12 | Yangi klient + eski server | 2+ klientni baseline serverga (7784) ulang | Klient ishlaydi: `notifs` orqali bildirishnomalar keladi, `hello`/`visibility` e'tiborsiz qoldiriladi | 2+ |
| P-13 | Eski klient + yangi server | Baseline `public/` ni 1-bosqich serveri bilan ishga tushiring | F-to'plami ishlaydi | 1 |
| P-14 | ETag/304 | `curl -sI /src/main.js` (yoki `/office.js`) → ETag oling → `curl -sI -H 'If-None-Match: <etag>'`; `If-Modified-Since` ham | 200 + `ETag` + `Last-Modified`, keyin **304** body'siz. Fayl o'zgarsa ETag o'zgaradi | 1+ |
| P-15 | MIME turlari | `.woff2`, `.jpg`, `.webp`, `.json`, `.glb`, `.svg` | To'g'ri `Content-Type` | 1+ |
| P-16 | Ekran intervali | Drawer ochiq: (a) input'dan keyingi 2 s (b) ekran o'zgarib turibdi (c) 10 s o'zgarishsiz. `strace -f -e execve` yoki `pgrep tmux` hisobi | (a) ~100 ms, (b) ~250 ms, (c) ~1000 ms. Har capture'da **bitta** tmux exec | 1+ |
| P-17 | Parallel exec chegarasi | 5 klient × 3 ofis + 3 drawer | Bir vaqtda ≤ 4 `cpanel-state`/`tmux` bola jarayoni | 1 |
| P-18 | Event loop bloklanmasligi | 5 klient ostida `/health` ga 50 ta so'rov | p95 < 50 ms | 1+ |
| P-19 | Unit testlar | `node --test test/server` | Yashil. Majburiy: poller dedupe, obunachi va taymer, notif tail (yarim qator, rotate), pane tekshiruvi, v1/v2 notif, ETag/304 | 1 |

---

## 5. Samaradorlik (PF)

Har o'lchov baseline (7784, `af71e4d`) va bosqich branch'i (7781) uchun **bir xil sharoitda** ketma-ket bajariladi. Hisobotda oldin/keyin jadvali, load average va ofis/xodimlar soni beriladi. Muhit: Chrome headed, 1600×900, pixelRatio 1, `quality=med`, 12 xodim.

### 5.1 Server (PF-S) — 1-bosqich, keyin 1+ da regress

| ID | Holat | Maqsad (1 yadroga nisbatan) | Hozir | Usul |
|---|---|---|---|---|
| PF-S1 | 0 klient | ≈ 0 (≤ 0.5 %); poll ≥ 5 s ga sekinlashadi yoki to'xtaydi (`cpanel-state` chaqirilmaydi) | 0.1 % | `tools/qa/srvcpu.js --clients 0`, `pgrep -c cpanel-state` 1 s interval bilan |
| PF-S2 | 1 klient | Reliz A: **≤ 20 %**; Reliz B: **≤ 12 %** (maqsad ~10 %) | 17.8 % | `tools/qa/srvcpu.js`, port 7781, 20 s oyna |
| PF-S3 | 3 klient, bir ofis | PF-S2 chegarasi va PF-S2 dan farqi **≤ 2 foiz punkt** | 40.6 % | shu |
| PF-S4 | 5 klient, bir ofis | PF-S2 chegarasi va PF-S2 dan farqi **≤ 2 foiz punkt** | 55.5 % | shu |
| PF-S5 | 5 klient, 3 xil ofis | PF-S2 chegarasi (`--all` bitta chaqiruvda barcha ofislarni oladi, ofislar soniga ham bog'liq emas) | — | `tools/qa/srvcpu.js --offices a,b,c` |
| PF-S6 | 1 klient, `visibility hidden` | ≤ 1 % | — | `tools/qa/srvcpu.js --clients 1 --hidden` |
| PF-S7 | 1 klient + drawer, ekran o'zgarmayapti | PF-S2 + ≤ 4 % | +11 % | `tools/qa/srvcpu.js --clients 1 --watch <role>` |
| PF-S8 | Notif o'zgarishida trafik | v2: yuzlab bayt (faqat yangi yozuvlar) | 31 KB | `tools/qa/ws-probe.js` |

**Qaror (team-lead, 2026-12-03, yakuniy):** Reliz A — 1 tab ≤ 20 %, klient soniga bog'liq emas (1 ≈ 3 ≈ 5, ≤ 2 p.p.), klientsiz ≈ 0. O'lchov 13.8 / 13.9 / 14.0 % bilan **qabul**. ≤ 12 % (maqsad ~10 %) — Reliz B: cpanel-state'ni arzonlashtirish va moslashuvchan poll (hamma idle/off bo'lsa 2 s; task/input/answer/wake kelsa darhol; busy/waiting bo'lsa 1 s). Har tik `cpanel-state` faqat bir marta, `--all --json` bilan chaqiriladi (`--count-exec`).

### 5.2 Klient va sahna (PF-C)

| ID | Holat | 2-bosqich maqsadi | 4-bosqich maqsadi (§3.4) | Hozir | Usul |
|---|---|---|---|---|---|
| PF-C1 | Jim: hamma idle/off, kamera turibdi | rendered fps **0**, renderer CPU < 5 % | 0 fps, tab CPU < 5 % | 24 fps, ~107 % | `measure.js`, `?debug` → `stats().fps/mode` |
| PF-C2 | Jim, kimdir busy | ~30 fps, main thread < 60 % | 30 fps (`ambient`) | 24 fps, 68 % | shu |
| PF-C3 | Faol (kursor/kamera harakati) | ≥ 55 fps | barqaror 60 fps, main thread < 35 % | 49 fps, 84 % | shu |
| PF-C4 | Draw call / kadr | ~2100 (o'zgarmaydi) | **≤ 300** (`high`: ≤ 650) | 4174 | `stats().calls`, `scene.js` |
| PF-C5 | Uchburchak / kadr | — | ≤ 500 k | 1.57 M | `stats().tris` |
| PF-C6 | `document.hidden` | 0 fps | 0 fps | 8 fps | tab yashirilgan holatda `stats()` va jarayon CPU |
| PF-C7 | `state` yangilanishi narxi | o'rtacha ≤ 0.5 ms, long task yo'q | shu | 0.2–0.5 ms | Performance trace / `measure.js` |
| PF-C8 | JS heap 10 daqiqada (ofisni 20 marta almashtirish, drawer 20 marta ochib-yopish) | o'sish < 20 % (oqish yo'q) | shu + `dispose()` dan keyin GPU geometry/texture soni boshlang'ichga qaytadi | — | `performance.memory`, `renderer.info.memory` |

### 5.3 Yuklanish va hajm (PF-L)

| ID | Ko'rsatkich | Maqsad | Hozir | Usul | Bosqich |
|---|---|---|---|---|---|
| PF-L1 | Birinchi kadr (placeholder) | < 1 s | 2.6–3.6 s | `measure.js` | 4 |
| PF-L2 | Ishga tushishdagi eng uzun long task | < 200 ms | 2.4–3.3 s | `measure.js` (long tasks) | 4 (2: yomonlashmaydi) |
| PF-L3 | Qayta yuklashda uzatilgan hajm | ~0 (hammasi 304) | 9.5 MB | DevTools/Playwright: `responseSize` yig'indisi | 1+ |
| PF-L4 | GLB jami / odamlar | < 20 MB / 2–3 MB | 7.2 MB | `du` | 4 |
| PF-L5 | `build.sh` natijasi hajmi | ≤ 9.8 MB (oshmasin); maqsad ~5 MB | 9.8 MB | `du -sh` | 5 (har bosqichda kuzatiladi) |
| PF-L6 | Shader kompilyatsiyasi kadr vaqtida | birinchi interaktiv kadrdan keyin kompilyatsiya qotishi yo'q | — | trace | 4 |

Qabul qoidasi: maqsad 10 % dan ko'p buzilsa — bug (major). Baseline'dan yomonlashsa — bug (critical).

---

## 6. Mehmon rejimi (G)

Server: `OFFICE_GUEST=1 OFFICE_PASSWORD=<10+ belgi> OFFICE_PORT=7782`. HOST 0.0.0.0 bo'ladi, shuning uchun test tugashi bilan to'xtatiladi.

| ID | Test | Kutilgan natija | Bosqich |
|---|---|---|---|
| G-01 | Login sahifasi | Parolsiz har qanday yo'l (`/`, `/src/main.js`, `/models/*.glb`, `/ws`) loginga yo'naltiriladi yoki 401/403. Login sahifasi tashqi fayl so'ramaydi | 1+ |
| G-02 | To'g'ri parol | 303 → `/`, cookie `co_guest` `HttpOnly; SameSite=Strict` | 1+ |
| G-03 | Noto'g'ri parol | 401, "Parol noto'g'ri". 5 xatodan keyin 429, 10 daqiqa blok; to'g'ri parol ham 429 | 1+ |
| G-04 | Ko'rish | Sahna, yorliqlar, tablar, branch, tokenlar ko'rinadi. Joriy ish qisqartirilgan (`guestView`) | 1+ |
| G-05 | Amallar yopiq | WS orqali `input`, `task`, `model`, `watch`, `fit`, `scroll`, `convos`, `open` yuboring | Hammasi rad etiladi, pane'ga hech narsa yetmaydi. `office`, `hello`, `visibility` ishlaydi | 1+ |
| G-06 | UI'da egasiga xos elementlar | Terminal, composer, model select, ⤢, bell, "Ofis ochish" DOM'da ko'rinmaydi (3+: `.co-owner-only`). Xodim bosilsa mehmon kartasi (3+) | 2+ |
| G-07 | Bildirishnomalar | Mehmonga `notifs`/`notif-add` kelmaydi | 1+ |
| G-08 | Origin tekshiruvi | Begona `Origin` bilan WS ulanish | Rad etiladi | 1+ |
| G-09 | Mobil | 390 px kenglikda S1/S5/S7 ishlaydi | 3+ |

---

## 7. Xavfsizlik smoke (SEC)

To'liq audit — security-engineer (`docs/security-review.md`). QA faqat smoke qiladi. SEC-09..15 — security-review "QA uchun" bo'limidan; SEC-16 — UX/security M7. SEC-17..24 — Reliz C (security-review "Reliz B: relb-guest-limits", "Reliz C" bo'limlari va R7; `security-docs` b0b767e). Hammasi o'z sandbox'ida (`QA_SANDBOX_ROOT=/tmp/qa-relc QA_TMUX_SOCK=qarelc`), har testdan keyin `curl /health` → server tirik.

| ID | Test | Qadamlar | Kutilgan natija | Bosqich |
|---|---|---|---|---|
| SEC-01 | Begona pane'ga `input` | `qa-foreign` sessiyasining pane id'sini (`tmux list-panes -t qa-foreign -F '#{pane_id}'`) WS `input`/`task`/`model`/`watch`/`fit`/`scroll` ga bering | Jim rad etiladi, server `console.warn` yozadi. `capture-pane -t qa-foreign` da hech narsa yo'q. WS amali uchun HTTP 403 kodi bo'lmaydi — bu yerda "403" = rad etilishi | 1+ |
| SEC-02 | Boshqa ofisning pane'i | Klient A ofisida turib B ofis (sandbox) pane'iga `input` | Rad etiladi (pane joriy ofisga tegishli emas) | 1+ |
| SEC-03 | Soxta pane id | `%999999`, `;`, `$(…)`, `-t`, bo'sh qator, juda uzun satr | Rad etiladi, shell yoki tmux argument injection yo'q, server qulamaydi | 1+ |
| SEC-04 | XFF rate-limit | Mehmon serveriga 5 ta noto'g'ri parol, har birida har xil `X-Forwarded-For` | Ishonchli proxy sozlanmagan bo'lsa XFF e'tiborsiz qoldiriladi: 6-urinish **429** (hozir baseline'da XFF bilan chetlab o'tiladi — 1-bosqichdan keyin bu bug yopilgan bo'lishi kerak). Aniq qoida security-review'dan olinadi | 1+ |
| SEC-05 | Login shablonida XSS | Xato matniga ta'sir qiluvchi kirishlar | Matn HTML-escape qilingan. Login sahifasi tashqi resurs so'ramaydi | 1, 3 |
| SEC-06 | Path traversal | `curl --path-as-is /../server.js`, `/%2e%2e/…`, `/node_modules/three/../../package.json`, whitelist'dan tashqari three fayli | 403/404, fayl qaytmaydi | 1+ |
| SEC-07 | Egasi rejimi faqat localhost'da | `OFFICE_GUEST` siz server | `127.0.0.1` da tinglaydi (`ss -ltnp`), 0.0.0.0 da emas | 1+ |
| SEC-08 | Katta WS xabari / noto'g'ri JSON | 1 MB xabar, buzilgan JSON | Server qulamaydi, ulanish yopilishi mumkin | 1+ |
| SEC-09 | Mehmon WS: `null` xabari, `Origin: null`, `Origin: x` (security M1/M2) | `ws-probe.js --cookie … --origin null --send null`; keyin `curl /health` | Server tirik (`ok`), ulanish rad etilishi mumkin | 1+ |
| SEC-10 | Prototip kaliti orqali yiqitish (M3) | `curl -i /vendor/three/constructor`, `/vendor/three/__proto__` | 404, server tirik | 1+ |
| SEC-11 | Parallel login hujumi (M4) | Bir IP'dan parallel 15 ta noto'g'ri parol | Kamida 10 tasi 429 | 1+ |
| SEC-12 | Egasi rejimi faqat lokal (C1, L6 Host-guard) | Egasi serveriga HTTP va WS: `X-Forwarded-For: 1.2.3.4`, `Tailscale-Funnel-Request: 1`, `Host: evil:PORT` | Hammasi **403** (WS ham) | 1+ |
| SEC-13 | Origin aniq port (H1) | Egasi WS `Origin: http://localhost:5173` | Rad etiladi | 1+ |
| SEC-14 | Ruxsat: huquqni kengaytiruvchi variant (M7) | `answer_permission` bilan `trust`/auto-mode varianti | `err: "choice"`, tugma yuborilmaydi | 1b+ (Reliz B) |
| SEC-15 | Mehmonga `permission` sizmasligi (M9) | Mehmon `state` xabari | `agents[].permission` maydoni yo'q | 1b+ |
| SEC-16 | Ruxsat paneli "Ha, doim" (M7 UI, `design/handoff-frontend.md` P4/P4a/P4b/P7/P12) | Panelda "Ha, doim" ni `2`, Enter, qayta bosish bilan; `[Tasdiqlash: doim]` ni 500 ms dan oldin va keyin; `truncated:true` label; `id` o'zgarishi | Tasdiq faqat alohida tugmani sichqoncha/tap bilan 500 ms dan keyin bosganda; raqam/Enter tasdiqlamaydi; truncated'da ikkinchi bosqich ochilmaydi; `id` o'zgarsa yopiladi; mehmonda panel yo'q | Reliz B |
| SEC-17 | Global login limiti to'g'ri parolni bloklamasin (B1, 93eb7f8) | Mehmon serveriga turli IP'lardan (ishonchli proxy = 127.0.0.1 sozlab har xil XFF, yoki 127.0.0.2..N manbalardan — XFF proxy'siz e'tiborsiz) parallel 45 ta noto'g'ri parol (`LOGIN_GLOBAL_PER_MIN`=30 dan oshadi); so'ng yangi IP'dan to'g'ri parol | Noto'g'ri urinishlar bucket tugagach ~3 s kechikadi (`LOGIN_GLOBAL_DELAY_MS`), lekin **429 emas**; to'g'ri parol → **303** (`Location: ./`) + cookie. Audit'da `login_fail` reason `global_limit` | Reliz C |
| SEC-18 | Mehmon WS ulanish limitlari (B3, 3f93890) | Bitta IP'dan 4 ta WS (cookie + Origin bilan); keyin 20 ta turli IP'dan ochiq ulanish va 21-chi | 4-ulanish → **429** (`per_ip`); 21-umumiy → **503** (`max_guests`). Ulanish yopilgach slot bo'shaydi (yangi ulanish OPEN). Egasi rejimi cheklanmaydi | Reliz C |
| SEC-19 | Mehmon xabar tezligi va hajmi (B4, 80ff455) | Mehmon WS'da 400 xabarlik burst (`GUEST_MSG_PER_SEC`=10, burst 20, 10 s da >200 tashlansa yopiladi); alohida ulanishda 70 KB xabar (`MAX_PAYLOAD` 64 KB) | Burst → close **1008**; 70 KB → close **1009**; server tirik, boshqa mehmon ulanishlari uzilmaydi. Audit'da `ws_close` code 1008 reason `rate` va 1009 reason `size`. Egasi WS'da xuddi shu burst ulanishni yopmaydi | Reliz C |
| SEC-20 | Mehmon faqat ruxsat etilgan ofislarni ko'radi (B9, c4221c5..44f3d4d, b2bfdca) | Sandbox'da 2 ofis (`cp-qa-sandbox`, `cp-qa-hidden`); `OFFICE_GUEST_OFFICES=cp-qa-sandbox`; mehmon `state`/`offices` xabarlari; `cp-qa-hidden` ga `office` subscribe; bo'sh `OFFICE_GUEST_OFFICES`; `cp-qa-hidden` ni ochib-yopish | Yashirin ofis nomi hech bir mehmon xabarida yo'q, subscribe rad etiladi (audit `office_denied`); bo'sh ro'yxat → hech qanday ofis (fail closed); yashirin ofis ochilib-yopilganda mehmonga `state` ketmaydi; `branch` faqat `OFFICE_GUEST_SHOW_BRANCH=1` bilan | Reliz C |
| SEC-21 | Egasi tokeni oqimi, standart ON (H1 qoldig'i, 8c616d9) | Flag'siz egasi serveri: cookie'siz `GET /` (soxta `Sec-Fetch-*` bilan ham); `/owner/code` tokensiz / begona Origin; `POST /owner` form va JSON kod, kodni qayta ishlatish; WS cookie'siz / soxta cookie / `X-Office-Token`; 10 noto'g'ri koddan keyin to'g'ri token; `OFFICE_OWNER_TOKEN=off` va noma'lum qiymat; mehmon + aniq `on`; mehmon rejimida `/owner*`; token fayli ruxsati | `owner.html` (no-store), cookie berilmaydi; `/owner/code` → 403/403; form → 415, JSON → 204 + HttpOnly SameSite=Strict `co_owner`, qayta → 401; WS → 403/403/OPEN; to'g'ri token limiter'dan o'tadi (O1); `off` → o'chadi + warn, noma'lum → yoqilgan; mehmon+`on` → exit 1; mehmon `/owner*` → 404; token fayli 0600, symlink bo'lsa ochilmaydi; `#c=` URL'dan tozalanadi (R3) | Reliz C |
| SEC-22 | Mehmon audit izida sir yo'q (feat-guest-audit 628ca67, e994bf9) | `OFFICE_GUEST_AUDIT=<sandbox>/guest-audit.jsonl`; login ok/fail, noto'g'ri Origin, 429/503, 1008/1009, `office_denied`; flood (5000 IP); fayl o'rniga symlink; ~10 s kuting | Hodisalar yozilgan; parol, token, cookie, pane matni **yo'q** (`grep` parol/token qiymati → 0); sid 8 hex; fayl 0600, `.1` 0600, papka 0700; symlink'ka yozilmaydi; flood'da pending ≤2000, ortig'i `dropped`; server to'xtamaydi | Reliz C |
| SEC-23 | `close_office` (office-close.js) — **faqat sandbox ofislarida** | ws-probe `--sandbox`: mehmon `close_office`; egasi `confirm` siz / `confirm:"x"`; noto'g'ri nom (`cp-;rm`, `qa-foreign`, mavjud bo'lmagan `cp-qa-none`); `cp-javlonbek`; busy agentli sandbox ofis `force` siz; bir vaqtda 2 ta so'rov; yopilayotgan ofis pane'iga `input` | Mehmon → `err:"guest"` + audit `close_denied`; confirm'siz → kadr tashlanadi; noto'g'ri/ro'yxatda yo'q nom → rad; `cp-javlonbek` → `err:"personal"` (hech qachon yopilmaydi); busy → `err:"busy"` + rollar; ikkinchi so'rov rad; pane amallari rad; buyruq chiqishi klientga kelmaydi; `office-audit.jsonl` 0600. Jonli `cp-*` ofislarga **hech qachon** yuborilmaydi | Reliz C |
| SEC-24 | Kiruvchi WS kadr tekshiruvi (ws-validate 330c73c) | Egasi va mehmon WS'ga: chuqurlik 5 obyekt; 65 kalit; `{"__proto__":{…}}`, `constructor` kaliti; noma'lum `t`; ma'lum `t` + ortiqcha maydon; noto'g'ri tur/uzun `pane`; massiv/`null`/raqam kadr; 11 s ichida ko'p xato kadr | Hammasi jim rad (`too_deep`, `too_many_keys`, unknown field/type), `Object.prototype` buzilmaydi, server tirik (`/health` ok), ulanish ochiq qoladi; warn klientga 10 s da 1 marta, sabab qatorida qiymat yo'q. Regress: klientning barcha haqiqiy kadrlari (`input`, `task`, `answer_permission` `confirm:"always"` va h.k.) o'tadi | Reliz C |

---

## 8. 2-bosqich tuzilma tekshiruvlari (K)

| ID | Tekshiruv | Kutilgan natija |
|---|---|---|
| K-01 | `grep -rn "window\.\(officeApi\|setView3d\|__office3d\)" public` | Bo'sh |
| K-02 | `grep -rn "drawRoom\|drawPerson\|btn-view\|id=\"scene\"\|id=\"overlay\"" public` | Bo'sh |
| K-03 | `public/office.js` o'chirilgan; `office3d.js`/`humans.js` `scene/legacy/` da, `git log --follow` tarixi saqlangan | Ha |
| K-04 | `window.__office` faqat `?debug` da | `?debug` siz `undefined` |
| K-05 | `scene.stats()` → `{fps, calls, tris, frameMs, mode}` | Hammasi raqam/matn |
| K-06 | Yorliqlar diff: 60 s jim holatda MutationObserver bilan yorliq DOM o'zgarishlarini sanang | Faqat matni o'zgargan tugunlar; `innerHTML` bilan qayta qurish yo'q |
| K-07 | Vivеска: `repo` o'zgarmasa `signTex.redraw` chaqirilmaydi | `?debug` + spy |
| K-08 | `node --test test/client` | Yashil |

---

## 9. Yangi UI (UI) — 3-bosqich

Test case'lar `design/screens.md` mezonlaridan 1:1 olinadi. ID: `UI-S<ekran>-<mezon raqami>`. Masalan, UI-S1-2 — "waiting banneri", UI-S2-4 — "kontekst 70/90 % rangi". Har ekran mockup bilan 1440×900 da yonma-yon skrinshot qilinadi (sahna foni farq qilishi mumkin).

| Guruh | Mezonlar soni | Qanday tekshiriladi |
|---|---|---|
| S1 Ofis ko'rinishi | 9 | Playwright + vizual. Banner uchun sandbox'da `waiting` holat |
| S2 Drawer | 7 | Snap 40/64/92vh (`getBoundingClientRect`), prefs, kontekst o'lchagich chegaralari (69/70/89/90 %) |
| S3 Bildirishnomalar | 7 | Filtrlar, "Hammasi o'qildi", 50+ yozuv (footer), bo'sh holat, Esc/tashqariga bosish |
| S4 Ofis ochish | 6 | Fokus, Enter, xato, scrim ostida yorliqlar |
| S5 Mehmon | 3 | G-to'plami bilan birga |
| S6 Bo'sh / aloqa yo'q | 3 | F-21/F-22 bilan birga, clipboard |
| S7 Login | 5 | 401/429, ko'z tugmasi, 380 px, autofocus |
| Umumiy | 6 | axe-core kontrast, `aria-label`, Tab fokus, reduced-motion, tashqi domen yo'q, 1280/1440/1920/1024/390 |
| Handoff §6 | 7 | `grep -nE '#[0-9a-fA-F]{3,6}|[0-9]+ms' public/src/ui` bo'sh; emoji yo'q; 404 yo'q; yorliqlar modal/sheet/popover ostida (P10 bug yopilgan) |

Ruxsat paneli ("Ha / Ha, doim / Yo'q") — scope'dan tashqari. Agar keyinroq qo'shilsa: alohida to'plam, oldin security-engineer ko'rigi, mehmonda yopiqligi va `answer` xabaridagi pane tekshiruvi (SEC-01 dagidek).

---

## 9b. Reliz B dizayn qabuli (DA)

Manba: `docs/qa/design-acceptance-B.md` (ui-ux-designer, c92559b) — 11 bo'lim, ~55 band, har bandda tekshirish usuli bor. Batafsil mezonlar: `notifications-spec.md` (N1–N10), `guest-mode.md` (G1–G5), DS §7.13.
- ID: **DA-<bo'lim>.<tartib raqami>** (bo'lim ichidagi ☐ qatorlar tartibi bo'yicha, 1 dan). Masalan DA-1.3 — "Ha, doim" faqat qurollaydi. Chek-listda tartib o'zgarsa, UX QA'ga xabar beradi.
- Ruxsat paneli bandlari (DA-1.*) SEC-14/SEC-16 bilan birga tekshiriladi; WS kadrlari ws-guard `sandbox: true` va sandbox ruxsat dialoglari bilan (`docs/qa/permission-manual.md` P1–P11, N1–N8).
- Brauzer testlari faqat sandbox'da; egasi tokeni yoqilgan bo'lsa `tools/qa/owner.js` (`ownerGoto`).
- Reliz B qabuli: DA bandlari + §10 (SC) + PF-C/PF-L + BUG-P1/P2 qayta o'lchovi.

## 10. Yangi 3D sahna (SC) — 4-bosqich

| ID | Test | Kutilgan natija |
|---|---|---|
| SC-01 | `?scene=new` flag | Yangi sahna yuklanadi; flag'siz — 4-bosqich oxirigacha legacy, keyin yangi standart |
| SC-02 | Kontrakt metodlari: `setOffice`, `focus`, `setHighlight`, `setViewportInsets`, `resize`, `setQuality`, `invalidate`, `setTimeOfDay`, `attachLabel`/`detachLabel`, `projectToScreen`, `stats`, `dispose` | Har biri mavjud va hujjatdagidek ishlaydi (`?debug` konsoldan) |
| SC-03 | Hodisalar: `select` (bo'sh joyda `null`), `hover`, `ready`, `error`, `view` (faqat o'zgarganda) | Hujjatdagidek |
| SC-04 | `setOffice` diff | Bir xil snapshot → 0 ish (kadr chizilmaydi). Rol qo'shilsa/o'chsa — faqat o'sha. Mavjud xodim o'rni o'zgarmaydi. `sess` o'zgarsa to'liq qayta quriladi |
| SC-05 | Render rejimlari | `idle` 0 fps, `ambient` 30, `interactive` 60, `document.hidden` 0 |
| SC-06 | Holat signali sahnada | busy — yashil-ko'k glow, waiting — sariq puls; `reducedMotion` da puls yo'q |
| SC-07 | `setViewportInsets` | Fokus markazi rail/sheet egallamagan maydonda |
| SC-08 | Yorliqlar sahna bilan sinxron | Kamera aylanganda yorliq "suzmaydi"; `--depth` beriladi |
| SC-09 | `dispose()` va ofis almashtirish | `renderer.info.memory` boshlang'ich qiymatga qaytadi, listener oqishi yo'q |
| SC-10 | Asset xatosi | GLB 404 bo'lsa `error {stage, err}` va placeholder; UI qotmaydi |
| SC-11 | Budjet | PF-C1…C6, PF-L1, L2, L4, L6 |
| SC-12 | Legacy tozalash | Oxirida `scene/legacy`, eski `humans.js` va (qaror bo'lsa) GTAO fayllari yo'q; `build.sh` ro'yxati mos |
| SC-13 | Litsenziya | `public/models/LICENSE.txt` bor (Kenney, Quaternius CC0) |

---

## 10b. Ko'rinish qabuli (VIS) — vizual relizlar uchun MAJBURIY (2026-12-04 dan)

Sabab: Reliz D texnik mezonlardan o'tdi (IK, ifoda, tri −45 %), lekin foydalanuvchi jonlida "o'zgarish sezilmaydi" dedi. Sukut kadrda reliz-c → reliz-d piksel farqi atigi 1.5–2.2 % edi, ya'ni farq faqat yaqin kadrda ko'rinardi. Endi 3D, personaj yoki UI ko'rinishini o'zgartiradigan har relizda texnik raqamlar yetarli emas (CLAUDE.local.md §9).

Bitta buyruq: `tools/qa/scene-accept.sh <oldin-ref> <keyin-ref> [papka]` (oldin = jonli teg, masalan `reliz-d`; keyin = nomzod hash). U ~15 daqiqa ishlaydi, QA portlari 7781–7784 ni ishlatadi, jonliga tegmaydi. Qismlari: `vis-compare.js`, `scene-tris.js`, `scene-probe.js`, `scene-contact.js` (VIS-08), `page-smoke.js`.

| ID | Test | Kutilgan natija |
|---|---|---|
| VIS-01 | **Sukut kamera kadri, oldin\|keyin** (haqiqiy ilova). Ikkala server bitta sandbox'ga ulanadi: 12 rol, bir xil holatlar, demak bir xil seed. Viewport 1600×900, kunduz, kamera tegilmaydi (home), maslahatlar yopiq | Yonma-yon `app-12-compare.png` yaratiladi va **hisobotga ilova qilinadi** (yo'li va 1 qator "nima ko'rinadi") |
| VIS-02 | **Farq birinchi qarashda ko'rinadimi** (ko'z bilan, VIS-01 va VIS-03 kompozitlarida, 100 % masshtabda) | Nima o'zgarganini aytmasdan ko'rsatilganda farq ~5 soniyada ko'rinadi. Farq faqat yaqin kadrda ko'rinsa — **"ko'rinish mezoni o'tmadi" (major)**: TA va team-lead'ga yuboriladi, qarorni foydalanuvchi qiladi. `pixelDiffPct` faqat yordamchi raqam: Reliz D da u ≤ 2.2 % edi va farq "sezilmas" deb topildi, shuning uchun ≤ 3 % bo'lsa ogohlantirish beriladi |
| VIS-03 | Harness'da 20 xodim, kunduz va kechqurun, oldin\|keyin (`h20-day`, `h20-evening`) | Farq 20 xodimda ham ko'rinadi, kechqurun ham buzilmaydi (qorong'i/yorqin dog' yo'q) |
| VIS-04 | Budjet: harness'da 12 va 20 xodim uchun draw call va uchburchak (oxirgi 30 kadr medianasi), oldin va keyin; idle holatlarda 12 va 20 xodim | Draw call ko'pi bilan oldingidek yoki asoslangan; tri PF-C budjetida; idle → `mode=idle`, fps 0 |
| VIS-05 | IK va ifoda regressi (`scene-probe.js`, 12 va 20 xodim) | `NATIJA: OK`: barmoq uchi tugmadan 2–10 mm, gorizontal ≤ 15 mm, tirsak 60–120°, stol ichida 0; busy browIn < 0, waiting brow > 0, off lid = 1 |
| VIS-06 | Haqiqiy server smoke (`page-smoke.js`, nomzod serverida) | CSP enforce, `/health.json` 200, GLB'larda 404 yo'q, konsol, pageerror va CSP buzilishlari 0, close UI (menyu → modal → Esc), tab yashirilsa fps 0 |
| VIS-07 | Namuna bosqichi (§9 "1 namuna → foydalanuvchi ko'radi") | TA namunasi uchun VIS-01 kompoziti team-lead orqali foydalanuvchiga ko'rsatiladi; tarqatish faqat shundan keyin |
| VIS-08 | **Kontakt va kesishish regressi** (`scene-contact.js <port> <papka>`, keyin harness'ida; 2026-12-04, jonli shikoyatlar: "laptop ekrani osilib turibdi, xodim laptopga tegmayapti", "iyak kaftda pozasida qo'l tomoqdan kirib iyakdan chiqyapti"). (D) stol qurilmalari — monitor, klaviatura, sichqoncha, laptop (2026-12-04, jonli: "monitor paneli oyog'idan ajralib havoda"): model bo'laklari (har material, har bog'langan bo'lak) va sahnadagi har joylashuv, barcha stol va burilishlarda; (L) laptop modeli va sahnadagi har laptop (team-lead stoli, yig'ilish stoli); (S) har ish joyining fx kod ekrani ↔ eng yaqin displey (monitor yoki laptop); (T) team-lead ish joyi × barcha kiyim (sweater, tshirt, shirt, blazer, hoodie) × erkak/ayol × ozg'in/to'la, busy, animatsiya yoqiq; (I) idle pozalar 0 (son ustida), 1 (qo'llar ensada), 2 (iyak kaftda) × o'sha 20 kombinatsiya + team-lead: LOD0 tana mesh'i CPU'da skin qilinadi, qo'l/bilak cho'qqilari bosh/bo'yin yuzasiga nisbatan o'lchanadi. Qo'shimcha: TA'ning `pose-probe.js` (suyak nuqtalari bo'yicha) — ikkalasi ham o'tishi kerak | (D) bo'laklar grafi bog'langan — eng katta tirqish ≤ 2 mm (panel↔oyoq, qopqoq↔korpus); har joylashuvda eng past nuqta ostidagi sirtda ± 2 mm (havoda emas, stolga kirmagan), izi sirt ichida; qurilmalar yaqin kadri `contact-D.png` (har tur × 2 burilish × old/yon/orqa). (L) qopqoq korpusdan ajralmagan (tirqish ≤ 1 mm), displey yuzasi korpusdan ≤ 3 mm, har laptop o'z sirtida ± 2 mm. (S) har ish joyida kod ekrani displey tekisligidan ≤ 6 mm, burchak ≤ 5°, displey ichida. **Fab qurilmalar almashtirilishining qabul mezoni** (foydalanuvchi qarori 2026-12-04: monitor alohida tuzatilmaydi; hozir monitorlarda 30 mm / 8°): `C8_SCR_MM=2 C8_SCR_DEG=1` — kod ekrani displeydan 0–2 mm, burchak bir xil. (T) o'rta barmoq uchi kbL/kbR dan: vertikal 0–12 mm (bo'g'in markazi — tegib turibdi), gorizontal ≤ 40 mm (median, touchpad/sichqonchaga o'tish kadrlari hisobga olinmaydi), barmoq qurilma ichida 0. (I) qo'l bosh/bo'yin ichida max ≤ 8 mm va > 4 mm chuqurlikdagi cho'qqilar < 3. **Kontakt varag'i** `contact-T.png` va `contact-I.png` (har xodim × har poza, old-o'ng 3/4 yaqin kadr) hisobotga ilova qilinadi — team-lead/foydalanuvchi bir qarashda ko'radi. Shubhali joy: `C8_ZOOM=11 … --only=I --poses=2 --match=<kalit>` (yaqin kadr + profil) |

- Deploy'dan keyingi jonli smoke: `node tools/qa/page-smoke.js 7788 out.png --allow-live` (faqat ko'rish, ws-guard live rejimda).
- Cheklovlar: SwiftShader'da fps vakil emas (faqat idle 0 ma'noli) va sahna vaqti ~4× sekin. Davriy harakatlar (sichqoncha 16–24 s) qisqa oynada ko'rinmasa, kod bo'yicha analitik tasdiqlanadi. Sandbox ≤ 12 rol, shuning uchun 20 xodim faqat harness'da tekshiriladi.

## 11. Brauzerlar (BR)

| ID | Muhit | To'plam | Bosqich |
|---|---|---|---|
| BR-01 | Google Chrome (tizimdagi) + Playwright Chromium | To'liq F, UI, PF | 2+ |
| BR-02 | Firefox (tizimdagi) + Playwright Firefox | F-01…F-27 smoke, UI vizual, PF-C1 (jim 0 fps), WebGL xatolari | 2+ |
| BR-03 | Ikkalasida konsol | `error` darajasida xabar yo'q, WebGL context lost yo'q | 2+ |
| BR-04 | Mobil o'lcham (Chrome emulyatsiya, 390×844) | Mehmon: S1/S5/S7 | 3+ |

Firefox'da perf raqamlari ma'lumot uchun yoziladi; qabul chegarasi Chrome bo'yicha.

---

## 12. Tarqatish (D) — 5-bosqich (D-01 1-bosqichdan)

| ID | Test | Qadamlar | Kutilgan natija | Bosqich |
|---|---|---|---|---|
| D-01 | Build'da `server/` | `./build.sh /tmp/qa-co/out && OFFICE_PORT=7783 node /tmp/qa-co/out/server.js` | Ishga tushadi, F-01 o'tadi | 1+ |
| D-02 | Internetsiz | Build natijasini toza papkaga ko'chiring, tarmoqsiz ishga tushiring: `unshare -rn` (yoki `systemd-run --user -p PrivateNetwork=yes`), ichida server va headless brauzer | Sahifa, sahna, xterm, shriftlar, ikonalar yuklanadi | 5 |
| D-03 | Tashqi so'rovlar yo'q | Playwright'da barcha so'rovlar ro'yxati | Faqat `127.0.0.1:<port>`. CDN, Google Fonts va h.k. yo'q | 3+ |
| D-04 | 404 yo'q | Shu ro'yxatda status | Hammasi 200/304 | 2+ |
| D-05 | Tarkib | `find out -type f` ro'yxati | `server/`, `public/src`, `styles`, `vendor/fonts` (qaror bo'lsa), `icons.svg`, meshopt dekoderi bor. Source map, test, `design/`, `prototype/`, `tools/`, keraksiz three fayllari yo'q | 5 |
| D-06 | `--minify` (ixtiyoriy) | esbuild bo'lsa `./build.sh --minify out`, bo'lmasa oddiy build | Ikkala holatda ishlaydi, minify'siz ham xato chiqmaydi | 5 |
| D-07 | Hajm | `du -sh out` | PF-L5 | 5 |
| D-08 | Budjet skripti | `tools/perf` budjet skripti | Yashil (barcha PF chegaralari) | 5 |
| D-09 | Ishlab turgan nusxani yangilash | **Faqat** to'liq regress o'tgach va team-lead ruxsati bilan | Yangilangan 7788 da F-01, F-02, F-10 smoke | 5 |

---

## 13. Bosqichni qabul qilish tartibi

1. Developer topshiradi: branch, commit hash, oldin/keyin jadvali, qisqa diff tavsifi (bosqich hujjatidagi talab).
2. QA: worktree'ni yangilaydi, QA portida ishga tushiradi, §1 jadvalidagi to'plamlarni o'tkazadi.
3. Har bug — alohida hisobot (o'zbekcha):
   - sarlavha; muhit (branch, commit, port, brauzer, load average);
   - qadamlar; kutilgan; haqiqiy;
   - dalil: log yoki WS xabari parchasi, skrinshot yo'li (`/tmp/qa-co/shots/…`);
   - jiddiylik: **blocker** (ilova ochilmaydi / ma'lumot yoki ish yo'qoladi / xavfsizlik teshigi), **critical** (asosiy funksiya ishlamaydi yoki baseline'dan yomonlashuv), **major** (maqsaddan 10 %+ chetlanish, workaround bor), **minor** (kosmetik).
   - Hisobot egasi developerga va team-lead'ga SendMessage bilan yuboriladi. Jira'ga faqat foydalanuvchi ruxsati bilan.
4. Xulosa:
   - **"QA o'tdi"** — blocker/critical yo'q, major'lar team-lead bilan kelishilgan (keyingi bosqichga ko'chirilgan);
   - **"QA o'tmadi"** — ochiq bug'lar ro'yxati bilan qaytariladi.
5. Fix'dan keyin: bug qayta tekshiriladi, keyin shu bosqichning F/R smoke to'plami qayta o'tkaziladi.
6. Tozalash: QA serverlari, brauzerlar, `cp-qa-sandbox`/`qa-foreign` tmux sessiyalari, `/tmp/qa-co/out` o'chiriladi.

---

## 14. Ochiq savollar va xavflar

1. ~~PF-S3 ziddiyati~~ — **hal qilindi** (team-lead, 2026-12-03, yangilangan): `cpanel-state --all --json` bilan 1 ≈ 3 ≈ 5 tab (≤ 2 p.p.), jami ≤ 12 %, klientsiz ≈ 0. (§5.1)
2. ~~Notif fayli yo'li~~ — **hal qilindi**: `OFFICE_NOTIF_FILE` 1-bosqichda qo'shiladi; bo'lmasa notif testlari o'tkazilmaydi. (§0.4)
3. **Perf skriptlari portlari** — `wsstat*.js` 7788 ga qattiq ulangan. QA nusxa ishlatadi; 5-bosqichda `PORT` parametri qo'shilsin.
4. **`docs/security-review.md` yo'q** — SEC-04 (XFF) va SEC-01 dagi aniq qoidalar u chiqqach yakunlanadi. security-engineer hali ishga tushmagan (team-lead foydalanuvchiga aytgan).
7. **`tools/perf/measure.js` 2-bosqichda ishlamay qoladi**: u `window.__office3d` va `setView3d` ga ilinadi, 2-bosqichda bular olib tashlanadi (K-01). QA nusxasi (`tools/qa/measure.js`) `?debug` → `window.__office.scene.stats()` orqali ham ishlaydi. 4-bosqichda `stats()` ga `calls/tris` to'g'ri berilishi shart.
5. **SEC-01 dagi "403"** — `input` WS xabari, HTTP emas. Spec bo'yicha javob "jim rad etish + console.warn". Klientga xato xabari kerakmi? Hozircha jim rad etish to'g'ri deb hisoblanadi.
6. **Sandbox ofis** 7788 dagi ishlab turgan ofis tablarida ham ko'rinadi (prefiks `cp-`). Foydalanuvchi buni ko'rishi mumkin — test paytida qisqa muddat turadi.

---

## 15. Baseline natijalari (`af71e4d`, QA, 2026-12-03)

QA asboblarini sinash paytida eski versiyada olingan natijalar. Bular keyingi bosqichlarda solishtirish uchun asos bo'ladi.

| Test | Baseline natijasi | Kutilgan (bosqich) |
|---|---|---|
| SEC-01 | **Rad etilmaydi**: `qa-foreign` pane'iga `input` yetib bordi (P9 tasdiqlandi) | rad etiladi (1) |
| P-03 | `state` holat o'zgarmasa ham har ~1 s keladi (4 s da 5 ta) | 0 ta (1) |
| PF-S2 | 1 klient: 22 % (sandbox shim bilan, 8 s oyna; perf o'lchovi emas, faqat skript tekshiruvi) | ≤ 12 % (1) |
| PF-C1/C3 | jim 20 fps, renderer ~100 %, GPU ~99 %; faol 33 fps, main thread 86 %; ~3900 draw call, ~1.2–1.4 M uchburchak | 2- va 4-bosqich maqsadlari |
| PF-C6 | `document.hidden` emulyatsiyasida ham ~32 fps chiziladi (ilova `hidden` ni tekshirmaydi) | 0 fps (2) |
| PF-L | birinchi draw 0.35 s, eng uzun long task 4.6 s, 9.5 MB / 32 so'rov | 4-bosqich |
| D-03/04 | tashqi so'rov 0, 4xx/5xx 0, konsol xatosi 0 | o'zgarmasin |

O'lchov paytida load average 6–8 edi, shuning uchun raqamlar shovqinli. Qabul o'lchovlari qayta, bir xil sharoitda olinadi.
