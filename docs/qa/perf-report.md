# Perf hisobot: claude-office (Reliz A)

## 1. Server (backend-developer, 2026-12-03)

### Nima o'lchandi
Node server jarayonining CPU sarfi va uning bola jarayonlari (`cpanel-state`, `tmux`, `git`) birga. Qiymat 1 yadroga nisbatan foizda berilgan. Manba — `/proc/<pid>/stat`: utime+stime va cutime+cstime, 20 s oyna.

### Metodika
- **Skriptlar:** o'sha paytdagi `tools/perf/srvcpu.js` (0/1/3/5 klient) va `srvcpu2.js` (1 klient + drawer, ya'ni `watch`) hamda qo'shimcha ssenariylar: 3 xil ofisda 5 klient, `visibility hidden` va 30 s'dagi `state` xabarlari soni. Hozir hammasi `tools/qa/srvcpu.js` parametrlarida.
- **Ulanish:** har klient — Origin'siz WS. Ulangandan keyin 2 s isinish, keyin 20 s o'lchov.
- **Server:** haqiqiy HOME, jonli tmux, 7 ta ofis. O'lchov vaqtida kuzatilgan ofis cp-claude-office edi, 12 agentdan 7–8 tasi band.
- **Port:** dev serverlar faqat 7801+ portda. 7788 — ishlab turgan nusxa, 7799 — Funnel orqali mehmon porti.
- **Shovqin:** noutbuk umumiy (16 yadro, boshqa ofislar ham ishlaydi). "Oldin" o'lchovi load ~6–7 da, "keyin" o'lchovi load ~13 da olingan. Shuning uchun "keyin" raqamlari biroz oshirilgan bo'lishi mumkin, sharoit yaxshilansa natija kamaymaydi. Har ssenariy bir marta o'lchangan, farq ±2 p.p. atrofida.
- **"Oldin":** baseline b5aa03f (eski bitta `server.js`), 7799 portda.
- **"Keyin":** `stage1-server` a6a772d bilan bir xil kod (main'ga ac6c5e9 bilan merge qilingan), 7802 portda.

### Natijalar

| Ssenariy | Oldin | Keyin | Maqsad (brief) | Holat |
|---|---|---|---|---|
| 0 klient | 0.0 % | 0.2 % | ≤ 0.5 % | ✅ |
| 1 klient | 21.0 % | 12.6 % | ≤ 20 % (SA: ~10 %) | ✅ |
| 3 klient, bitta ofis | 55.3 % | 12.4 % | klient soniga bog'liq emas (±2 p.p.) | ✅ |
| 5 klient, bitta ofis | 83.6 % | 14.5 % | ≤ 22 % | ✅ |
| 5 klient, 3 xil ofis | — | 20.4 % | ≤ 3 × (1 klient) = 37.8 % | ✅ |
| 1 klient, `visibility hidden` | — | 0.3 % | ≤ 1 % | ✅ |
| 1 klient + drawer | 33.4 % | 15.5 % (+2.9) | ≤ +4 % | ✅ |

30 s davomida yuborilgan `state` xabarlari:

| Ofis | Xabarlar | Izoh |
|---|---|---|
| cp-auth-service (hamma agent `off`) | 0 | holat o'zgarmasa xabar yo'q — mezon bajarildi |
| cp-oos-service (bir qismi band) | 3 | faqat haqiqiy o'zgarishda |
| cp-claude-office (7–8 agent band) | 30 | `cpanel-state` dagi band agentning `when` maydoni ("31s", "2m") har soniya o'zgaradi, shuning uchun har soniyada bittadan xabar ketadi |

### Nima uchun tezlashdi
- **Bitta poll:** har ofis uchun bitta poll, har klient uchun alohida emas. Tikda bitta `tmux list-sessions` va bitta `cpanel-state --all --json` chaqiriladi, ular ishlamasa eski formatga qaytiladi. Natijada klient soni CPU'ga deyarli ta'sir qilmaydi.
- **Faqat o'zgarganda:** holat faqat o'zgarganda yuboriladi. Mehmon ko'rinishi har o'zgarishda bir marta hisoblanadi.
- **Yashirin tab:** `visibility hidden` bo'lgan klient poll'ni ham, ekran ko'zgusini ham to'xtatadi.
- **Ekran ko'zgusi:** bitta `tmux display \; capture-pane` exec bilan ishlaydi. Interval moslashuvchan: kiritishdan keyin 100 ms, o'zgarib tursa 250 ms, jim bo'lsa 1 s.
- **Exec va fs:** exec parallelligi ≤ 4 (interaktiv amallar navbatsiz), sinxron fs chaqiruvlari async'ga o'tkazilgan, sessiyalar 1 s keshlanadi.
- **Bildirishnomalar:** `fs.watch` va tail ishlatiladi. v2 klientga faqat yangi yozuvlar (`notif-add`) yuboriladi, har safar 31 KB emas.
- **HTTP:** ETag/`Last-Modified` bilan qayta yuklashda 304 qaytadi.

### Reliz B (2026-12-03)

**Manba:** QA rasmiy o'lchovi (main 61544b6, haqiqiy HOME, 20 s oyna) — `docs/qa/report.md`. `tools/qa/srvcpu.js` endi tirik bola jarayon (`cpanel-state --serve`) CPU'sini ham qo'shadi (qa-serve-shim). Eski usul (`cutime`/`cstime`) faqat tugagan bolalarni sanaydi va uzoq yashaydigan bolani ko'rmaydi.

| Ssenariy | Reliz A oldin | Reliz A | Reliz B | Maqsad |
|---|---|---|---|---|
| 0 klient | 0.0 % | 0.2 % | 0.1 % | ≈ 0 |
| 1 klient | 21.0 % | 12.6–13.8 % | 2.5 % | ≤ 12 % (B), ~10 % |
| 3 klient, bitta ofis | 55.3 % | 12.4–13.9 % | 2.7 % | 1 ≈ 3 ≈ 5 |
| 5 klient, bitta ofis | 83.6 % | 14.0–14.5 % | 2.4 % | 1 ≈ 3 ≈ 5 |
| 5 klient, 3 xil ofis | — | 20.4–21.8 % | 5.4 % | ≤ 15 % |
| yashirin tab | — | 0.1–0.3 % | 0.1 % | ≤ 1 % |

**Nima o'zgardi (Reliz B):**
- **Bitta tikdagi exec:** tmux meta barcha ofislar uchun bitta `list-panes -a` va `list-windows -a` bilan olinadi. git branch exec'siz, `.git/HEAD`dan mtime keshi bilan o'qiladi (perf-source-batch). Natijada tikdagi exec soni ofislar soniga bog'liq emas.
- **`cpanel-state --all --json --serve`:** bitta uzoq yashaydigan bola jarayon, so'rovga ~0.02 s CPU. Python start narxi har tikda to'lanmaydi. Javob bo'lmasa — bir martalik `--all --json`. Klientsiz 30 s'dan keyin yopiladi.
  Soak (system-architect, 900 so'rov): 0.016 s CPU/so'rov, o'rtacha 27 ms, RSS 15→17 MB, fd barqaror, EOF'da toza chiqadi — leak yo'q.
- **Moslashuvchan interval:** band yoki kutayotgan agent bo'lsa 1 s, hammasi bo'sh bo'lsa 2 s. Klient amalidan (task, model, open, ruxsat javobi, wake) keyin darhol poll va 5 s tezkor rejim. Klaviatura poll'ni soniyasiga 1 tadan ko'p chaqirmaydi.

### Chaos soak (backend-developer-2, 2026-12-03)
`tools/qa/chaos.cjs --up 4 --minutes 10 --port 7792 --seed 7`, alohida sandbox (`QA_SANDBOX_ROOT=/tmp/co-be2-soak`, `QA_TMUX_SOCK=be2soak`), main 5626075, load ~14. Artefaktlar: `/tmp/qa-chaos-20261203-153049/`.

| Ko'rsatkich | Natija |
|---|---|
| Davomiylik | 609.6 s |
| Server yiqilishi | 0 |
| `/health` | 121/121 ok, ketma-ket xato 0 |
| RSS (server) | start 62.4 MB, max/end 97.4 MB; qiyalik +1.92 MB/min (warm-up'dan keyin, chegara 2.0) |
| Bola jarayonlar RSS | max 25.8 MB |
| WS | 500 ochildi (473 ulandi), xato 0; begona Origin → 403 (21); katta kadr → 1009 (41/41) |
| Faultlar | cpanel-state fail/slow:800/empty/garbage/slow:6000/die — har biri 5 marta; tmux o'ldirish/qaytish 5 marta, tiklanish 0.9–1.3 s |
| notifs | garbage, yarim qator, rotate, joyida qayta yozish, truncate, katta qator — yiqilish yo'q |

Kuzatuvlar:
- RSS o'sishi chiziqli emas, zinapoya: sakrashlar notifs fazasida (1 MB'gacha uzun qatorlar) bo'ladi, keyin tekislanadi (85 → 92 → 94.5 → 95 → 97 MB). Bu V8 heap'ining katta satrlardan keyin kengayishiga o'xshaydi, chiziqli leak belgisi emas. Lekin qiyalik chegaraga yaqin. Keyingi qadam: 30 daqiqalik soak yoki `heapUsed` namunasi bilan tasdiqlash.
- `/health` oxirida `serve.unsupported: true` ko'rsatdi: "die" faultidan keyin `--serve` 10 daqiqaga o'chib qolgan. Bu 840db0a'dagi `served` tuzatishi yopgan xato (soak undan oldingi main'da ishlagan).
- Chaos topgan `hello.v` chuqur massiv muammosi `fix-hello-v`da tuzatilgan.

### Qolgan narx va keyingi qadamlar
- Reliz A'da 1 klient narxining ~85 % i bola jarayonlarga to'g'ri kelardi: `cpanel-state --all --json` (~0.10 s CPU/tik), `tmux` meta va `git branch`. Reliz B'da uchalasi ham hal qilindi (yuqoriga qarang).
- `when` maydoni sababli band ofisda har soniyada xabar ketadi. Klient vaqtni o'zi hisoblasa (`since` timestamp), bu ham 0 ga tushadi. Bu protokol o'zgarishi — architect qarori.

### Qayta o'lchash
```bash
uptime   # 1-min load < 14
OFFICE_PORT=7802 node server.js &
node tools/qa/srvcpu.js --port 7802 --clients 0,1,3,5
node tools/qa/srvcpu.js --port 7802 --clients 5 --offices cp-a,cp-b,cp-c
node tools/qa/srvcpu.js --port 7802 --clients 1 --hidden
kill %1
```
Drawer ssenariysi (`--watch %pane`) faqat sandbox pane'i bilan o'lchanadi (`tools/qa/sandbox.sh`). Jonli ofis pane'ini bermang.

## 2. Klient (QA qo'shadi)

### Klient: UI blur A/B (frontend-developer-2, 2026-12-03)

Savol: sahna ustidagi UI panellarining `backdrop-filter` (blur) effekti GPU'ni qancha oshiradi? SA gumoni: real ilovada GPU 92–119 %, UI'siz sahna harness'ida 17–28 %.

**Metodika**
- Kod: `relb-client` @ 64b4d02, 2 ta vaqtinchalik worktree. A — o'zgarishsiz. B — `components.css` oxiriga `*{backdrop-filter:none!important}` qo'shilgan, commit qilinmagan.
- Muhit: sandbox 12 rol (`QA_SANDBOX_ROOT=/tmp/fe2-sb`, 5 ta busy, 1 ta waiting), server 7812, `quality=med`, pixelRatio 1, viewport 1600×900.
- Buyruq: `measure.js --sandbox --path '/?debug' --scenarios quiet,active,drawer --secs 15`. Har variant 2 marta o'lchandi, bir vaqtda bitta brauzer.
- Load average o'lchov paytida 6.8–8.5. Natijalar shovqinli, shuning uchun faqat uchburchak soni bir xil bo'lgan juftliklar solishtirildi (kamera kadri yugurishlar orasida farq qildi: ~279k yoki ~107k tri).

**Natijalar** (GPU jarayoni CPU %, 1 yadroga nisbatan; fps — rendered)

| Holat | tri/kadr | A (blur bor) | B (blur yo'q) |
|---|---|---|---|
| jim (ambient 30 fps) | ~279k | GPU 95.7 %, renderer 62 % | GPU 53.7 %, renderer 60 % |
| drawer ochiq, jim | ~106k | GPU 74.2 % / 169.8 % | GPU 52.0 % / 43.0 % |
| jim | ~107k | GPU 163.8 % | GPU 105.7 % |
| faol (kursor) | ~107k | GPU 101.9 %, 30 fps | GPU 100.9 %, 31 fps |

Barcha yugurishlarda: tashqi so'rov 0, 4xx/5xx 0, konsol xatosi 0, long task ≤ 1 (≤ 95 ms).

**Xulosa**
- Blur o'chganda ambient/jim holatlarda GPU taxminan **30–45 %** kamaydi: 96 → 54 % va 74 → 52 % (bir xil kadrdagi juftliklar). Renderer CPU deyarli o'zgarmadi. Demak narx GPU'da, ya'ni kompozitorning har kadrda butun ekran bo'yicha qayta xiralashtirishida.
- Kursor harakatidagi "faol" ssenariyda farq ko'rinmadi (~101 %). U yerda yukni sahnaning o'zi va input belgilaydi.
- Blur SA gumonining bir qismini tushuntiradi. Qolgan farq (UI'siz harness 17–28 %) — DOM yorliqlari, UI qatlamlari va real ilovadagi ambient animatsiyalar. Buni alohida o'lchash kerak.
- "Faqat idle'da blur" (C) varianti alohida o'lchanmadi. Idle'da sahna chizilmaydi (0 fps), shuning uchun C idle'da A ga, ambient va interaktivda esa B ga teng.
- Qaror (team-lead, ui-ux-designer; architecture §3.5): sahna ustidagi panel va yorliqlarda blur yo'q, o'rniga zichroq shisha fon (tokens v1.2), scrim'da blur faqat `body[data-scene="paused"]` holatida. Amalga oshirildi: `stage3-ui` ea8237f.

**Qayta o'lchash**
```
QA_SANDBOX_ROOT=/tmp/fe2-sb QA_TMUX_SOCK=fe2 tools/qa/sandbox.sh up 12
( eval "$(QA_SANDBOX_ROOT=/tmp/fe2-sb QA_TMUX_SOCK=fe2 tools/qa/sandbox.sh env)"; OFFICE_PORT=7812 node server.js ) &
QA_SANDBOX_ROOT=/tmp/fe2-sb QA_TMUX_SOCK=fe2 node tools/qa/measure.js --port 7812 --sandbox --path '/?debug' --office cp-qa-sandbox --scenarios quiet,active,drawer --secs 15
```
Worktree'da `node_modules` bo'lmasa, main'dagi `node_modules` ga symlink qiling (server three/xterm'ni shu yerdan beradi).

## 3. Sahna: sifat darajasi × xodimlar soni (technical-artist-2, 2026-12-03)

### Metodika
- Kod: main `9157396` (sahna kodi `a28f054` gacha o'zgarmagan). Chrome 158 headed, 1600×900, pixelRatio 1, vsync yoqiq, kun rejimi. Load 5–13 (16 yadro).
- **A. Real ilova** — `tools/qa/sandbox.sh` (12 rol, yarmi busy, yarmi idle) + server `OFFICE_PORT=7785`, `tools/qa/measure.js` nusxasi va `--quality` (`localStorage claude-office-quality` init script'i). ws-guard sandbox rejimida bo'ldi, hech narsa bloklanmadi. Senariylar: load, active (kursor harakati), quiet, drawer. Oyna 10 s. Sandbox 12 roldan oshmaydi, shu sabab 20 xodim faqat B'da.
- **B. Sahna harness** — `prototype/scene-dev.html?n=N&q=Q&hud=0&labels=1`, statik server, UI yo'q. 5 s kutib, 10 s oynada `stats()` va jarayon CPU'si (CDP `SystemInfo.getProcessInfo`).
- Ikkala holatda ham sahna `ambient` rejimida (busy xodimlar bor) ishladi. `active` senariysida kursor harakati kamerani qimirlatmaydi, shuning uchun `interactive` rejim o'lchanmadi.

### A. Real ilova (sandbox + ws-guard)
| Xodim | Sifat | Draw call | Tris | fps (quiet) | GPU jarayoni | Renderer | Main thread |
|---|---|---|---|---|---|---|---|
| 1 | low | 52 | 20 k | 30 | 54 % | 32 % | 17 % |
| 1 | med | 65 | 20 k | 30 | 54 % | 31 % | 17 % |
| 1 | high | 97 | 39 k | 25 | 58 % | 35 % | 18 % |
| 12 | low | 75 | 107 k | 25 | 110 % | 63 % | 38 % |
| 12 | med | 88 | 107 k | 25.5 | 120 % | 70 % | 45 % |
| 12 | high | 144 | 213 k | 25 | 93 % | 58 % | 55 % |

Drawer ochiq holatda farq ±3 call. Tashqi so'rov, 4xx/5xx va konsol xatosi yo'q. Ishga tushishda (har o'lchovda yangi brauzer profili, ya'ni sovuq shader keshi) 3–5 ta long task bo'ldi, eng uzuni 2.7–3.4 s, jami 3.8–5.6 s. GLB'lar 6.3–6.7 s da yuklanib bo'ladi.

### B. Sahna harness (UI'siz)
| Xodim | low (call / tris) | med | high | fps | GPU | Renderer | CPU kadr |
|---|---|---|---|---|---|---|---|
| 1 | 51 / 20 k | 64 / 20 k | 96 / 39 k | 30 | 17–19 % | 24–26 % | 1.6–3.1 ms |
| 12 | 77 / 107 k | 90 / 107 k | 145 / 213 k | 29.5–29.8 | 21–24 % | 41–43 % | 9.5–12.5 ms |
| 20 | 94 / 178 k | 107 / 178 k | 179 / 355 k | 29.3–29.8 | 24–28 % | 51–57 % | 9.7–12.5 ms |

Iliq keshda ishga tushish long task'i ~300 ms. Sovuq birinchi yuklanishda 2.06 s.

### Xulosa
- Sahna budjeti (med ≤ 300 call, high ≤ 650 call, ≤ 500 k tris) hamma variantda, 20 xodimda ham bajariladi. high tris'ni taxminan 2 baravar oshiradi (odamlar uchun qo'shimcha pass), call'larni ~1.6 baravar.
- **Asosiy topilma:** bir xil 12 xodimda real ilova GPU'ni harness'dan ~5 baravar ko'p ishlatadi (110–120 % ga 21–24 %) va 30 o'rniga ~25 fps beradi. Sahna o'zi arzon, demak narx UI qatlamida: sahna ustidagi `backdrop-filter` panellar har kadr qayta kompozitsiya qilinadi. Bu fe-1/fe-2'ga berildi. `07b38d6` (sahna ustida backdrop-filter yo'q) dan keyin A jadvali qayta o'lchansin.
- Sovuq ishga tushishdagi 2–3 s long task sababi shader kompilyatsiyasi (TA-1 hal qilmoqda). Pol AO bake'i sababchi emas, u baribir tezlashtirildi: majburiy raster bilan 23–83 ms dan 6–10 ms ga tushdi (`7ec64da`). Eslatma: `stats().startup.floorAO` faqat 2D buyruqlarni yozish vaqtini ko'rsatadi (~2 ms), haqiqiy raster texImage2D paytida bo'ladi.

### Qayta o'lchash
```bash
uptime   # 1 daqiqalik load ≤ 18, boshqa brauzer testi yo'qligini tekshiring
QA_SANDBOX_ROOT=/tmp/ta-sb QA_TMUX_SOCK=ta tools/qa/sandbox.sh up 12   # o'z sandbox'ingiz
( eval "$(QA_SANDBOX_ROOT=/tmp/ta-sb QA_TMUX_SOCK=ta tools/qa/sandbox.sh env)" && OFFICE_PORT=7785 node server.js ) &
# measure.js'da --quality yo'q: localStorage'ga `claude-office-quality` = low|med|high yozadigan init script qo'shing
node tools/qa/measure.js --port 7785 --sandbox --path '/?debug' --office cp-qa-sandbox --scenarios load,active,quiet,drawer --secs 10
# harness: python3 -m http.server 7786 --bind 127.0.0.1 (repo ildizidan), keyin /prototype/scene-dev.html?n=20&q=high&hud=0
```

## 4. Sahna: startup va real GPU (technical-artist, 2026-12-03)

Sharoit: Intel ARL iGPU (ANGLE / Mesa, OpenGL ES 3.2), headed Chrome, 1440×900, harness `prototype/scene-dev.html?n=12` (12 xodim, 2 pod), med. Bosqich vaqtlari `scene.stats().startup` dan olingan, long task'lar PerformanceObserver orqali. Skript: `/tmp/ta-s4/startup.cjs` (harness, server kerak emas).

### Real GPU fps (kamera doim aylanadi — interactive, vsync o'chiq)

| Sifat | fps min / o'rtacha | Draw call | Uchburchak |
|---|---|---|---|
| low | 141 / 198 | 76 | 107 k |
| med | 133 / 156 | 89 | 107 k |
| high | 121 / 141 | 144 | 213 k |

- Yaqin kadr (zoom 2.2, LOD0 odamlar), ambient rejim: 25–30 fps (cheklov 30), 109 call, 278 k tri.
- Jim holat (sandbox, 12 xodim off, `measure.js --sandbox`): active/quiet/drawer/hidden — 0 fps, mode `idle`.

### Startup long task'lari (ms)

| Holat | Sovuq kesh | Iliq kesh |
|---|---|---|
| Boshlang'ich (shader'lar bir task'da, 9157396) | 3570 (bitta task) | 441 |
| Material bo'yicha bo'laklash + HDR RT varianti (b932188) | 1685 (birinchi kadr), 461, 433 (PMREM) | **144** (eng uzuni) |

Topilmalar:
- Long task'ning aybdori — shader kompilyatsiyasi. Pol AO bake'i 2–6 ms (`floorAO`), odamlarni bo'laklab qurish (2 tadan) 26–200 ms ni bir necha task'ga taqsimlaydi.
- Oldingi precompile shader'larni ekran varianti (sRGB + tone mapping) uchun kompilyatsiya qilardi. Haqiqiy render esa HDR render target'ga (linear, tone mapping'siz) bo'ladi, shuning uchun dasturlar birinchi kadrda qayta kompilyatsiya bo'lardi. Tuzatildi: `pipeline.compileFor` RT bilan kompilyatsiya qiladi.
- Bu drayverda (Mesa/ANGLE) `KHR_parallel_shader_compile` amalda sinxron, shader esa birinchi chizilganda yakunlanadi. Shu sabab sovuq keshda birinchi kadr 1.7 s, iliq keshda (Chrome shader keshi) 140 ms.

Keyingi qadamlar (Reliz B, technical-artist):
1. Birinchi kadrdan oldin har bir dastur alohida task'da 1×1 RT'ga chizilib "isitiladi".
2. PMREM birinchi kadrdan keyinga suriladi (433 ms).
3. Variantlar soni kamaytiriladi (receiveShadow/instancing/map kombinatsiyalari).
Maqsad: sovuq keshda ham eng uzun task < 200 ms.
