# Claude Office — operator qo'llanmasi

Kim uchun: ofisni ishga tushiradigan, yangilaydigan va tekshiradigan xodim. Manba: `server/config.js`, `server/*.js`, `build.sh`, `~/.local/bin/cpanel-office`, `docs/security-review.md`, `docs/architecture.md` §3.6/§6.1.

## 1. Ishga tushirish

| Buyruq | Nima qiladi |
|---|---|
| `cpanel-office` | Server ishlamasa ko'taradi va brauzerda `http://127.0.0.1:7788/` ni ochadi |
| `cpanel-office start` / `restart` / `stop` / `status` | Faqat server (brauzersiz) / qayta ishga tushirish / to'xtatish / holat |
| `cpanel-office guest [start\|stop\|status\|password [new]]` | Mehmon ofisi (7799, faqat ko'rish), 3-bo'limga qarang |
| `node server.js` (yoki `node server/index.js`) | Repo ichidan qo'lda ishga tushirish; env 2-bo'limda |

- `cpanel-office` ishlab turgan nusxani `~/.local/share/claude-office/server.js` dan ishga tushiradi (`CLAUDE_OFFICE_HOME` bilan almashtiriladi), `setsid nohup` bilan fonda.
- Tirikligini tekshirish: `curl -fs http://127.0.0.1:7788/health` → `ok`. Mehmonsiz rejimda `/health` ham faqat lokal so'rovga javob beradi.
- Loglar: `~/.cache/claude-office.log` (asosiy), `~/.cache/claude-office-guest.log` (mehmon) — format va aylantirish "Loglar" bo'limida. PID: `~/.cache/claude-office-<port>.pid`, `~/.cache/claude-office-guest.pid`.
- Permission audit (har `answer_permission` urinishi, pane matnisiz): `~/.cache/cpanel/permission-audit.jsonl`, 1 MB dan oshsa `.1` ga aylanadi.
- Mehmon audit izi (faqat mehmon serveri): `~/.cache/cpanel/guest-audit.jsonl` — 3-bo'lim, "Mehmon audit izi".
- WS protokoli v2: server ulanganda `hello {guest, v: 2}` yuboradi; `state` faqat o'zgarganda; `visibility {hidden}` yashirin tabda ekran ko'zgusini to'xtatadi.

### Health (`/health`)

Manba: `server/health.js`, `server/http.js`. Poller holatini ko'rsatadi; eski skriptlar (`= ok`, `curl -fs`) buzilmaydi.

| Holat | Qachon | `GET /health` | `GET /health?full=1`, `/health.json` |
|---|---|---|---|
| `ok` | Ko'rinadigan obunachi yo'q (poller atayin to'xtagan) yoki oxirgi muvaffaqiyatli poll ≤ 30 s oldin | 200 `ok` | 200 JSON |
| `degraded` | Poller ishlayapti, lekin 30 s dan ortiq muvaffaqiyatli poll yo'q | 200 `degraded` | 200 JSON |
| `fail` | Poller ishlayapti, lekin 120 s dan ortiq muvaffaqiyatli poll yo'q | 200 `fail` | 503 JSON |

- Muvaffaqiyatli poll: so'ralgan ofislardan kamida bittasining holati olindi — 0 agentli bo'lsa ham (bunday holat klientga yuborilmaydi, oxirgi holat qoladi, lekin manba ishlayapti); ofis so'ralmagan bo'lsa — `tmux` ofislar ro'yxati olindi. Eskirish sikl boshlangan paytdan ham hisoblanadi: uzoq bo'sh turgandan keyin birinchi klient ulansa, darhol `degraded` bo'lmaydi.
- `state-serve` bolasi o'lgan/backoff'da bo'lsa ham bir martalik `cpanel-state --all --json` ishlasa poll muvaffaqiyatli — holat `ok`. Ikkalasi ham ishlamasa, 30 s dan keyin `degraded`.
- Oddiy `/health` `fail` da ham 200 qaytaradi: `cpanel-office` (`up()`), `deploy.sh wait_down` `curl -fs` bilan "server tirikmi" ni tekshiradi, 503 bo'lsa tirik serverni o'chgan deb hisoblab ikkinchisini ishga tushirardi. Holatni tanadan o'qing: `= ok` tekshiruvi (`deploy.sh live_health`) `degraded`/`fail` da o'tmaydi.
- JSON (faqat egasi rejimida, lokal so'rov; mehmon rejimida 404, oddiy `/health` mehmonda doim `ok`):

```json
{"status":"ok","uptimeS":42,
 "poller":{"running":true,"subscribers":1,"lastOkAgoMs":812,"consecutiveFails":0,"intervalMs":2000,"lastPollMs":38,"pollMsP95":95},
 "serve":{"enabled":true,"alive":true,"unsupported":false,"restarts":0},
 "ws":{"clients":2,"guests":0,"v2":2},
 "mem":{"rssMB":71.4,"heapUsedMB":12.9},
 "eventLoopLagMs":21}
```

| Maydon | Ma'nosi |
|---|---|
| `uptimeS` | Server ishga tushganidan beri, soniya |
| `poller.running` | Tik sikli ishlayapti (kamida bitta ko'rinadigan klient bor) |
| `poller.subscribers` | Ko'rinadigan (yashirin tab emas) obunachi klientlar |
| `poller.lastOkAgoMs` | Oxirgi muvaffaqiyatli poll'dan beri, ms; hali bo'lmagan bo'lsa `null` |
| `poller.consecutiveFails` | Ketma-ket muvaffaqiyatsiz poll'lar |
| `poller.intervalMs` | Joriy tik oralig'i (1000 band / 2000 bo'sh) |
| `poller.lastPollMs` | Oxirgi muvaffaqiyatli poll davomiyligi (ro'yxat + holat + enrich), ms; hali bo'lmagan bo'lsa `null` |
| `poller.pollMsP95` | Oxirgi 60 ta muvaffaqiyatli poll davomiyligining p95'i, ms; `null` — hali yo'q. Doimiy 1000+ — manba (`cpanel-state`, tmux) sekin, tik oralig'idan oshib ketmoqda |
| `serve.enabled` | `OFFICE_STATE_SERVE` yoqiq (`--serve` bolasi ishlatiladi) |
| `serve.alive` | Bola hozir tirik (30 s so'rovsiz yopiladi — bu xato emas) |
| `serve.unsupported` | `cpanel-state --serve` ishlamadi, 10 daqiqa bir martalik yo'l |
| `serve.restarts` | Xato (timeout, chiqish, 8 MB qator) tufayli backoff bilan qayta ishga tushirishlar |
| `ws.clients` / `ws.guests` / `ws.v2` | Ochiq WS ulanishlari / ulardan mehmonlar / `hello {v: 2}` yuborganlar |
| `mem.rssMB` / `mem.heapUsedMB` | `process.memoryUsage()` — RSS va ishlatilgan heap, MB (0,1 aniqlikda) |
| `eventLoopLagMs` | Event loop kechikishi p99, ms (`perf_hooks.monitorEventLoopDelay`, o'lchash oralig'i 20 ms ayirilgan — bo'sh server ~0). Oyna ~1 daqiqa: `/health` o'qilganda oyna 60 s dan eski bo'lsa (shu qiymat qaytgach) tozalanadi. Doimiy 100+ — server bloklanmoqda (katta capture, sinxron fayl ishi) |

Yangi maydonlar faqat qo'shilgan: eski maydonlar, `status` qoidalari va HTTP kodlari o'zgarmagan.

- `cpanel-office restart` serverni ko'targandan keyin tayyor bo'lishini kutishi mumkin (hozir faqat `curl -fs` bilan tirikligini tekshiradi):

```bash
for _ in $(seq 1 40); do [ "$(curl -s --max-time 1 "${url}health")" = ok ] && break; sleep 0.5; done
```

  Klient ulanmagan bo'lsa server darhol `ok` (poller to'xtagan). Haqiqiy poll'ni tekshirish uchun brauzer ulangandan keyin `curl -s "${url}health?full=1"` da `lastOkAgoMs` kichik bo'lishi kerak.

### Loglar

Manba: `server/log.js`. Har modul o'z logger'i bilan (`createLogger("state-poller")` va h.k.) yozadi; har yozuv — bitta qator.

- **Format** (`OFFICE_LOG_FORMAT`): `json` (standart) — `{"ts":"2026-12-03T10:00:00.000Z","level":"warn","mod":"state-poller","msg":"cp-a holati ketma-ket 3 marta olinmadi ...","office":"cp-a"}`. `text` — avvalgi odam o'qiydigan ko'rinish `mod: msg` (+ maydonlar `k=v`), terminalda ishlayotgan dasturchi uchun.
- **Maydonlar:** `ts` (ISO, UTC), `level`, `mod` (modul: `server`, `config`, `state-poller`, `state-serve`, `state-source`, `ws`, `auth`, `owner`, `notifs`, `actions`, `permission`, `permission-wire`, `guest-share`, `guest-audit`, `service-watch`, `log`), `msg` (avvalgi matn; boshidagi `mod: ` takrorlanmaydi), qo'shimcha maydonlar (masalan `office`, `host`, `port`, `guest`).
- **Darajalar** (`OFFICE_LOG_LEVEL`): `debug` < `info` (standart) < `warn` < `error`. `debug`/`info` — stdout, `warn`/`error` — stderr. Noma'lum qiymat — standart va bitta ogohlantirish.
- **Ishga tushish qatori:** `Claude Office: http://127.0.0.1:7788` stdout'ga har doim oddiy matn bo'lib chiqadi (odam va skriptlar o'qiydi), JSON rejimida undan keyin xuddi shu `msg` bilan log yozuvi ham bor (`mod: "server"`, `host`, `port`, `guest`).
- **Aylantirish:** `cpanel-office` stdout/stderr'ni `nohup ... >> ~/.cache/claude-office.log` bilan yozadi — bu fayl server'niki emas, server uni aylantira olmaydi (hozircha cheksiz o'sadi). `OFFICE_LOG_FILE` berilsa server barcha yozuvlarni o'zi shu faylga qo'shadi (0600) va hajmi `OFFICE_LOG_MAX_BYTES` (standart 5 MB) dan oshganda aylantiradi: `fayl` → `fayl.1` → … → `fayl.<OFFICE_LOG_KEEP>` (standart 3; eng eskisi o'chadi). Hajm xotirada hisoblanadi (har yozuvda `stat` yo'q). Fayl ochilmasa/yozilmasa — bitta xato va stdout/stderr'ga qaytadi. Bir faylga ikki server (asosiy va mehmon) yozmasin — har biriga alohida fayl.
- **`cpanel-office` bilan integratsiya** — pastdagi "Reliz C: cpanel-office integratsiyasi" bo'limiga qarang.
- **Maxfiylik:** token, cookie, parol, `X-Office-Token`, pane ekran matni, topshiriq matni va ruxsat prompt'i logga yozilmaydi. Qo'shimcha maydon kaliti `token`/`cookie`/`passw`/`authoriz`/`secret` ni o'z ichiga olsa yoki aynan `text`/`screen`/`prompt` bo'lsa (ichma-ich obyektlarda ham) qiymati `"[redacted]"` bo'ladi. `msg` matni tekshirilmaydi — unga bunday qiymat qo'yilmaydi (klient satrlari `ws.js` da 32 belgigacha qisqartiriladi).
- Ko'rish: `tail -f ~/.cache/claude-office.log | jq -c 'select(.level != "info")'`; faqat bir modul — `jq -c 'select(.mod == "state-poller")'`.

### Reliz C: cpanel-office integratsiyasi (spec)

Bajaruvchi: system-architect (`~/.local/bin/cpanel-*` egasi; `.bak-<sana>` bilan, eski xulq saqlanadi). Server tomoni tayyor (main 4ed3899, f27d0c6), bu bo'lim faqat skript shartnomasi.

**1. Log fayllari**

| Server | `OFFICE_LOG_FILE` (server yozadi, aylantiradi) | `nohup` stdout/stderr (`>>`) |
|---|---|---|
| Asosiy (7788) | `~/.cache/claude-office.server.log` | `~/.cache/claude-office.log` |
| Mehmon (7799) | `~/.cache/claude-office-guest.server.log` | `~/.cache/claude-office-guest.log` |

- `start`, `restart` va `guest start` serverni `OFFICE_LOG_FILE=… OFFICE_LOG_MAX_BYTES=5242880 OFFICE_LOG_KEEP=3` bilan ishga tushiradi (XDG_CACHE_HOME hurmat qilinadi).
- `nohup` fayli kichik qoladi: ishga tushish qatori va Node'ning o'zi chiqaradigan xatolar (crash izlari). Ikkala manbani bitta faylga yozdirmang — server aylantirganda `nohup` fd'si eski faylda qolib ketadi.
- `nohup` fayli o'sib ketmasligi uchun `start`/`restart` oldidan u 1 MB dan katta bo'lsa `.1` ga ko'chiriladi (server to'xtagan paytda; bitta eski nusxa).

**2. Health**

- `start`/`restart`: server ko'tarilgach `GET /health` = `ok` ni ~10 s kutadi (allaqachon qilingan: 20×0,5 s). `ok` kelmasa — ogohlantirish, `curl -s …/health?full=1` chiqariladi, exit 0.
- `status`: tirik bo'lsa `/health` tanasini ham ko'rsatadi (`ok` / `degraded` / `fail`). `degraded`/`fail` da `?full=1` dan qisqa qator: `poller.lastOkAgoMs`, `consecutiveFails`, `serve.alive`, `serve.unsupported`. Faqat lokal so'rov, token kerak emas (`/health` egasi tokenidan ozod).
- Mehmon serverida `/health?full=1` 404 — `guest status` faqat oddiy `/health` ni o'qiydi.

**3. Loglarni ko'rish (ixtiyoriy)**

- `cpanel-office logs [-f] [--guest] [--level warn|error] [--mod <modul>]` — `*.server.log` (aylantirilgan `.1` bilan) dan JSON qatorlarni o'qiydi; `jq` bo'lsa chiroyli, bo'lmasa xom qator. Token/parol logda yo'q (server redakt qiladi), shuning uchun chiqarish xavfsiz.

**4. deploy.sh bilan moslik**

- `tools/deploy.sh` jonli tekshiruvi ikkala faylni ko'radi: `claude-office.log` da `Error`, `claude-office.server.log` da `"level":"error"`; fayl yo'q bo'lsa o'tkazib yuboradi (deploy-tests). Yo'llar o'zgarsa `DEPLOY_LIVE_LOG` / `DEPLOY_LIVE_SERVER_LOG` bilan beriladi — skriptdagi standartlarni shu jadval bilan bir xil saqlang.
- deploy.sh `cpanel-office stop` / `start` / `status` ni chaqiradi (`restart` emas). `stop` pid faylini o'chirishi va `start` `/health ok` ni kutishi shu bo'limdagidek qolsin.

**5. Qabul**

- Yangi o'rnatishda ikki fayl paydo bo'ladi, `*.server.log` qatorlari to'g'ri JSON; `OFFICE_LOG_MAX_BYTES` ni kichik berib aylantirish (`.1`…`.3`) ko'rinadi.
- `status` `degraded` ni ko'rsatadi (masalan, sandbox'da `cpanel-state` shim'i javob bermaganda).
- Eski server (reliz-b) bilan ham ishlaydi: u `OFFICE_LOG_*` ni e'tiborsiz qoldiradi, `/health` doim `ok`.

## 2. Muhit o'zgaruvchilari

Server o'qiydiganlari (`server/config.js`, `server/permission-wire.js`, `server/log.js`):

| O'zgaruvchi | Standart | Ma'nosi |
|---|---|---|
| `OFFICE_PORT` | `7788` | HTTP/WS porti |
| `OFFICE_GUEST` | — | `1` — mehmon rejimi (parol bilan, faqat ko'rish) |
| `OFFICE_PASSWORD` | — | Mehmon paroli, kamida 10 belgi; aks holda server chiqib ketadi |
| `OFFICE_HOST` | `127.0.0.1` | Faqat mehmon rejimida o'qiladi. Mehmonsiz rejim har doim `127.0.0.1` |
| `OFFICE_TRUSTED_PROXY` | bo'sh | Vergul bilan IP'lar; `X-Forwarded-For` faqat shulardan kelgan so'rovda hisobga olinadi |
| `OFFICE_GUEST_OFFICES` | bo'sh | Mehmon rejimi: mehmonga ko'rinadigan ofislar, vergul bilan (`OFFICE_PREFIX` bilan boshlanadigan nomlar; noto'g'rilari bitta ogohlantirish bilan tashlanadi). Bo'sh yoki berilmagan — mehmon hech bir ofisni ko'rmaydi. Ruxsat etilmagan ofisga o'tish e'tiborsiz qoldiriladi. `cpanel-office guest start --office <nom>` beradi (bu repodan tashqarida) |
| `OFFICE_GUEST_SHOW_BRANCH` | o'chiq | Mehmon rejimi: faqat `1` mehmonga git branch nomini ko'rsatadi; aks holda bo'sh |
| `OFFICE_GUEST_SHARE_FILE` | `~/.cache/claude-office-guest.json` | Egasi serveri: mehmonga ulashish holati (`cpanel-office guest` yozadi); egasi UI'sida "Mehmon · N ofis" ko'rsatiladi. Fayl yo'q/buzuq — ko'rsatilmaydi |
| `OFFICE_GUEST_MAX_PER_IP` | 3 | Mehmon rejimi: bitta IP'dan bir vaqtdagi WS ulanishlari (umumiy chegara 20). Oshsa 429 |
| `OFFICE_LOGIN_GLOBAL_PER_MIN` | 30 | Mehmon rejimi: barcha IP'lar uchun daqiqasiga `/login` urinishlari. Tugasa rad etilmaydi, sekinlashadi (pastga qarang) |
| `OFFICE_LOGIN_GLOBAL_DELAY_MS` | 3000 | Global limit tugaganda har urinishga qo'shimcha kechikish; parol baribir tekshiriladi, to'g'ri parol o'tadi (bloklash DoS'iga yo'l qo'ymaslik uchun) |
| `OFFICE_CSP` | `enforce` | Asosiy ilova HTML'i uchun CSP: `enforce` — `Content-Security-Policy` (majburiy), `report` — `Content-Security-Policy-Report-Only` (faqat kuzatish), `off` — yo'q. Noma'lum qiymat — `enforce` + ogohlantirish |
| `OFFICE_NOTIF_FILE` | `~/.cache/cpanel/notifications.jsonl` | Bildirishnomalar tarixi (cpanel-hook yozadi) |
| `OFFICE_CMD_STATE` | `cpanel-state` | Ofis holatini beradigan buyruq. Eski nomi `OFFICE_STATE_CMD` ham ishlaydi (`OFFICE_CMD_STATE` ustun) |
| `OFFICE_CMD_WAKE` | `cpanel-wake` | Uxlayotgan xodimni uyg'otish (topshiriqdan oldin) |
| `OFFICE_CMD_SESSIONS` | `cpanel-sessions` | Papkadagi suhbatlar ro'yxati (ofis ochish oynasi) |
| `OFFICE_CMD_VIEW` | `cpanel-view` | tmux "hammasi" ko'rinishidan agentni o'z oynasiga qaytarish (drawer) |
| `OFFICE_CMD_OPEN` | `cpanel` | UI'dan ofis ochish: `<buyruq> <papka> [-r <uuid>]` |
| `OFFICE_CMD_TMUX` | `tmux` | tmux binari (ekran ko'zgusi, klaviatura, ofislar ro'yxati, ruxsat javobi) |
| `OFFICE_DATA_DIR` | `~/.cache/cpanel` | Bildirishnomalar (`notifications.jsonl`) va audit (`permission-audit.jsonl`, `guest-audit.jsonl`) papkasi. Har fayl env'i ustun. `claude-office-guest.json` bunga kirmaydi |
| `OFFICE_CONFIG_DIR` | `$XDG_CONFIG_HOME/cpanel` | `models.json` va `office-owner.token` papkasi. Har fayl env'i ustun |
| `OFFICE_PREFIX` | `cp-` | Ofis (tmux sessiyasi) nomi prefiksi: ofislar ro'yxati, nom tekshiruvi (prefiksdan keyin `[A-Za-z0-9._-]`, `close_office` da 1–64 belgi) va sessiya kaliti `<repo>-<rol>` shundan. Bo'sh — standart. `cpanel-*` ham shu prefiksni ishlatishi shart |
| `OFFICE_PROTECTED` | bo'sh | Himoyalangan (shaxsiy) ofislar, vergul bilan (bo'sh joylar va bo'sh elementlar tashlanadi): UI'dan yopilmaydi — `close_office` → `personal`, `close` buyrug'i umuman chaqirilmaydi. Bo'sh — hech bir ofis server tomonida himoyalanmaydi. `tools/deploy.sh --with-guest` ham ulashish faylidagi shu ofislarni rad etadi |
| `OFFICE_CMD_CLOSE` | `cpanel-office` | Eski nomi `OFFICE_CLOSE_CMD` ham ishlaydi (`OFFICE_CMD_CLOSE` ustun). UI'dan ofisni yopish (`close_office`): `<buyruq> close <ofis> [--force]`, 20 s, bolaga `CPANEL_CLOSE_BY=ui`. QA sandbox o'z nusxasiga yo'naltiradi |
| `OFFICE_POLL_BUSY_MS` | 1000 | Holat poll oralig'i: kuzatilayotgan (ko'rinadigan klienti bor) ofislardan birida agent `busy`/`waiting` bo'lsa yoki ofis tez rejimda (klient amali — topshiriq, model, ofis ochish, ruxsat javobi, uyg'onish — yoki terminalga kiritishdan keyin 5 s) |
| `OFFICE_POLL_IDLE_MS` | 2000 | Holat poll oralig'i: kuzatilayotgan ofislarning hamma agenti bo'sh/o'chiq bo'lsa. Klient amali darhol qo'shimcha poll qiladi; kiritish esa har tugmada emas — ofisga sekundiga ko'pi bilan bitta |
| `OFFICE_STATE_SERVE` | yoqilgan | Holat manbasi: bitta uzoq yashovchi `cpanel-state --all --json --serve` bolasi (har tikda stdin'ga qator, javob — bitta JSON qator). Birinchi so'rovda ishga tushadi, 30 s so'rov bo'lmasa (ko'rinadigan klient yo'q) stdin yopiladi va bola chiqadi; server to'xtaganda o'ldiriladi (SIGTERM; 5 s ichida chiqmasa SIGKILL — `stop` shuncha kutishi mumkin). Javob 5 s kelmasa — shu tikda bir martalik `--all --json`, bola qayta backoff bilan (1..30 s). (Qayta) ishga tushgandan keyingi birinchi javob `OFFICE_STATE_SERVE_FIRST_MS` ichida kelmasa — shu tik darhol bir martalik yo'l (UI 5 s bo'sh turmaydi), bola o'ldirilmaydi; kechikkan javob tashlanadi, 5 s gacha ham kelmasa — o'ldiriladi va backoff. Eski `cpanel-state` (`--serve`siz) aniqlansa — bir martalik yo'l, 10 daqiqada qayta sinash (faqat shu server jarayonida `--serve` hali ishlamagan bo'lsa; ishlagan bo'lsa har qanday chiqish — backoff). `0` — har tikda bir martalik `--all --json` (avvalgidek) |
| `OFFICE_STATE_SERVE_FIRST_MS` | 1500 | `--serve` bolasi (qayta) ishga tushgandan keyingi birinchi javobni kutish, ms. Kechiksa shu tik bir martalik `--all --json` ishlaydi |
| `OFFICE_CLAUDE_DIR` | `~/.claude` | Claude Code ma'lumotlari (`sessions/`, `projects/`) |
| `OFFICE_MODELS_FILE` | `$XDG_CONFIG_HOME/cpanel/models.json` | Rol bo'yicha modellar; `XDG_CONFIG_HOME` bo'sh bo'lsa `~/.config` |
| `OFFICE_PERMISSION_AUDIT` | `~/.cache/cpanel/permission-audit.jsonl` | Ruxsat javoblari audit logi |
| `OFFICE_GUEST_AUDIT` | `~/.cache/cpanel/guest-audit.jsonl` | Mehmon audit izi (3-bo'lim); faqat mehmon serveri yozadi, egasi serveri bu faylga tegmaydi |
| `OFFICE_OWNER_TOKEN_FILE` | `$XDG_CONFIG_HOME/cpanel/office-owner.token` | Egasi tokeni fayli (4-bo'lim, "Egasi tokeni"); mehmonsiz rejimda o'qiladi (`OFFICE_OWNER_TOKEN=off` bo'lmasa). `XDG_CONFIG_HOME` bo'sh bo'lsa `~/.config` |
| `OFFICE_LOG_LEVEL` | `info` | Log darajasi: `debug` \| `info` \| `warn` \| `error` ("Loglar") |
| `OFFICE_LOG_FORMAT` | `json` | `json` — bitta JSON qator; `text` — avvalgi `mod: msg` ko'rinishi |
| `OFFICE_LOG_FILE` | — | Berilsa loglar stdout/stderr o'rniga shu faylga, o'zi aylantiradi |
| `OFFICE_LOG_MAX_BYTES` | 5242880 | `OFFICE_LOG_FILE` shundan oshsa aylantiriladi |
| `OFFICE_LOG_KEEP` | 3 | Saqlanadigan eski fayllar (`.1` .. `.N`); `0` — eskisi saqlanmaydi |
| `OFFICE_OWNER_TOKEN` | yoqilgan | Egasi tokeni standart yoqilgan (ishga tushishda bitta info qatori). Faqat aniq `off` o'chiradi — **faqat dev/QA uchun**, ishga tushishda ogohlantirish chiqadi. `on` — qabul qilinadi (standart bilan bir xil). Boshqa qiymat — ogohlantirish, token yoqilgan. Mehmon rejimida (`OFFICE_GUEST=1`) token hech qachon ishlatilmaydi; aniq `on` + `OFFICE_GUEST=1` — server ishga tushmaydi |

Server `PATH` boshiga `~/.local/bin` ni o'zi qo'shadi (`cpanel-state`, `cpanel` shu yerda).

`cpanel-office` o'qiydiganlari (server bularni o'qimaydi):

| O'zgaruvchi | Standart | Ma'nosi |
|---|---|---|
| `CLAUDE_OFFICE_HOME` | `~/.local/share/claude-office` | Ishlab turgan nusxa papkasi |
| `OFFICE_PORT` | `7788` | Asosiy server porti (serverga uzatiladi) |
| `OFFICE_GUEST_PORT` | `7799` | Mehmon porti (serverga `OFFICE_PORT` sifatida uzatiladi) |
| `OFFICE_GUEST_LAN` | `0` | `1` — mehmon serveriga `OFFICE_HOST=0.0.0.0` beriladi (tavsiya etilmaydi) |
| `XDG_CACHE_HOME` / `XDG_CONFIG_HOME` | `~/.cache` / `~/.config` | Log, PID va parol fayli (`claude-office/guest.env`) joyi |

## 3. Mehmon rejimi qoidalari

- Ishga tushirish faqat `cpanel-office guest start` orqali. U serverga `OFFICE_GUEST=1`, `OFFICE_HOST=127.0.0.1`, `OFFICE_TRUSTED_PROXY=127.0.0.1,::1`, `OFFICE_PORT=7799` va paroldan beradi.
- Parol: kamida 10 belgi (skript 12 belgilik yaratadi, `~/.config/claude-office/guest.env`, 0600). Ko'rish: `guest password`, yangilash: `guest password new` va keyin `guest start`.
- `OFFICE_HOST` standarti `127.0.0.1`. `0.0.0.0` faqat `OFFICE_GUEST_LAN=1` bilan: parol va cookie LAN'da ochiq HTTP'da ketadi, faqat ishonchli tarmoqda.
- Tailscale Funnel (`https://<kompyuter>.ts.net/office/` → `127.0.0.1:7799`) faqat mehmon serveri ishlayotganda yoqiq:
  - `start` Funnel'ni portda aynan `node $home/server.js` + `OFFICE_GUEST=1` turganini tekshirgandan keyin yoqadi;
  - `stop`, `status` va server chiqib ketganda (o'rovchi `guest status` ni chaqiradi) `/office` o'chiriladi;
  - 7799 da begona jarayon bo'lsa Funnel o'chiriladi va start rad etiladi.
- Funnel ortida `OFFICE_TRUSTED_PROXY=127.0.0.1,::1` shart: aks holda hamma mehmon bitta 127.0.0.1 limitiga tushadi va bitta odam hammani bloklaydi.
- Login limiti (IP bo'yicha): 5 noto'g'ri urinish → 10 daqiqa blok (429); bir IP'dan bir vaqtda bitta `/login`; har javob ~400 ms kechiktiriladi. Token cookie `co_guest` (HttpOnly, SameSite=Strict, HTTPS'da Secure) 12 soat.
- WS: ko'pi bilan 20 mehmon, xabar ≤ 64 KB, cookie va bir xil host Origin talab qilinadi.
- Mehmon **ko'radi**: ofis nomi, repo, branch; agentlar roli, holati, model, rang, token sonlari, qisqartirilgan amal nomi (`Bash`, `SendMessage <kim>`), yordamchilar turi; servislar nomi va holati (`auth.js` `guestView` allowlist'i).
- Mehmon **ko'rmaydi / qila olmaydi**: papka yo'llari, pane id, buyruq matnlari, ruxsat dialoglari ("ruxsat kutyapti" deb ko'rinadi), bildirishnomalar; terminal, topshiriq, model, ofis ochish, `answer_permission`. WS'da faqat `hello`, `office`, `visibility` qabul qilinadi.
- **Mehmon audit izi** (`OFFICE_GUEST_AUDIT`, standart `~/.cache/cpanel/guest-audit.jsonl`) — har hodisa bitta JSON qatori, `ts` ISO UTC. Papka 0700, fayl 0600; fayl symlink bo'lsa yozilmaydi (bitta ogohlantirish). 1 MB dan oshsa `.1` ga aylanadi (0600). Yozish xatosi — bitta ogohlantirish, server ishlayveradi. Parol, token, cookie va pane matni yozilmaydi; sessiya `sid` — `co_guest` tokeni sha256'ining birinchi 8 hex belgisi (tokenning o'zi emas). `ip` — login limiti bilan bir xil (`X-Forwarded-For` faqat `OFFICE_TRUSTED_PROXY` dan).

  | `ev` | Maydonlar | Qachon |
  |---|---|---|
  | `start` | `offices`, `showBranch`, `trustedProxy` | Ishga tushishda bir marta (ruxsat etilgan ofislar; proxy sozlanganmi) |
  | `login_ok` | `ip`, `ua`, `sid` | To'g'ri parol (`ua` ≤ 120 belgi, boshqaruv belgilarisiz) |
  | `login_fail` | `ip`, `ua`, `reason`, `fails` | `password` — noto'g'ri parol (`fails` — shu IP'ning ketma-ket urinishi, 5 da blok); `global_limit` — noto'g'ri parol umumiy limit tugagan (sekinlashtirilgan) paytda; `locked` — IP bloklangan (429); `busy` — shu IP'dan parallel `/login` (429) |
  | `ws_reject` | `ip`, `code`, `reason`, `sid`?, `origin`? | `401 auth` — kirmagan/muddati o'tgan; `403 origin` — begona Origin (`origin` — faqat host, ≤ 100 belgi, URL emas bo'lsa `-`); `503 max_guests`; `429 per_ip` |
  | `ws_close` | `ip`, `sid`, `code`, `reason` | `1008 rate` — xabar tezligi oshdi; `1009 size` — xabar 64 KB dan katta |
  | `office_denied` | `ip`, `sid`, `req` (`len`) | Mehmon ruxsat etilmagan ofisni so'radi. `req` — nom `cp-*` shakliga mos bo'lsa, aks holda `-` va `len` (uzunlik) |
  | `close_denied` | `ip`, `sid`, `req` | Mehmon `close_office` yubordi (javob `close-result {err:"guest"}`). `req` — so'ralgan ofis (`cp-*`, tekshiruvdan o'tgan) |
  | `token_expired` | `ip`, `sid` | Token 12 soatlik muddati tugadi. `ip` — shu token bilan kelgan so'rovniki; boshqa so'rov paytidagi tozalashda `-` |
  | `dropped` | `n` | Oldingi minutda chegaradan (600 qator/min) oshib tashlangan hodisalar soni |

  Bir xil (`ev`, `ip`, `reason`, `code`) 10 s ichida takrorlansa — bitta qator, `n` (soni) bilan; qatorning qolgan maydonlari birinchi hodisaniki. Qator oyna yopilganda (10 s) yoki server to'xtaganda yoziladi. Chiqish (logout) oqimi yo'q — `logout` hodisasi ham yo'q. Ko'rish: `jq -c 'select(.ev != "login_ok")' ~/.cache/cpanel/guest-audit.jsonl`.
- Kirishdan oldin ochiq fayllar (faqat GET/HEAD): `/styles/fonts.css`, `/styles/tokens.css`, `/styles/components.css`, `/styles/login.css`, `/icons.svg`, `/vendor/fonts/<nom>.woff2`. Qolgan hammasi login ortida. Ro'yxat `server/auth.js` `PREAUTH` da.

## 4. Xavfsizlik qoidalari

- Mehmonsiz rejim = to'liq terminal, shuning uchun faqat lokal. HTTP va WS so'rovi 403 oladi, agar:
  - proxy sarlavhasi bo'lsa (`X-Forwarded-*`, `Forwarded`, `X-Real-IP`, `Via`, `Tailscale-*`);
  - `Host` aynan `127.0.0.1|localhost|[::1]:<PORT>` bo'lmasa;
  - WS `Origin` bo'lsa va aynan `http://<lokal host>:<PORT>` bo'lmasa.
- Bundan tashqari WS'ga egasi tokeni kerak (`OFFICE_OWNER_TOKEN=off` bo'lmasa) (`co_owner` cookie yoki `X-Office-Token`), aks holda 403 — pastda "Egasi tokeni".
- Mehmonsiz serverning oldiga hech qachon proxy, `tailscale serve` yoki Funnel qo'yilmaydi (2026-12-03 hodisasi: login'siz dev server 7799 orqali internetga chiqqan, `docs/security-review.md` C1).
- Taqiqlangan portlar (dev/test server ishga tushirilmaydi): **7788** — ishlab turgan nusxa, **7799** — Funnel mehmon porti, shuningdek Funnel'dagi boshqa portlar (3200, 3410, 3500, 3600, 7890, 10000).
- Dev nusxalar faqat `127.0.0.1` va **7801+** portlarda. Port olishdan oldin `ss -ltn` va `tailscale serve status` bilan tekshiring. QA sandbox: 7781–7784.
- Pane allowlist (`security.isOfficePane`): `watch`, `fit`, `scroll`, `input` — joriy ofisning agent yoki servis pane'i; `task`, `model`, `answer_permission` — faqat agent pane'i (servis stdin'iga matn tushmasin). Boshqa pane rad etiladi.
- Haqiqiy cp-* ofislarga testdan kiritish yuborilmaydi: test serveri sandbox muhitida, brauzer testlari `tools/qa/ws-guard.js` bilan.
- CSP (`OFFICE_CSP`): sarlavha faqat statik HTML javoblarida (304 da ham), JS/CSS/rasm/`/health` da yo'q. Inline `<script>` lar (redirect, importmap) `script-src` ga `sha256-...` hash bilan qo'shiladi (fayl size+mtime bo'yicha keshlanadi), `unsafe-inline`/`unsafe-eval` yo'q; `'wasm-unsafe-eval'` bor (sahnadagi meshopt dekoderi WebAssembly ishlatadi). `connect-src 'self' blob:`: 'self' shu host'dagi `ws:` ni ham qamraydi (CSP3), `blob:` — GLTFLoader GLB ichidagi teksturalarni blob: URL'dan oladi. Login sahifasining CSP'si alohida (`server/auth.js`), o'zgarmaydi.
  - Reliz C dan standart `enforce` (Chrome/Firefox, https/wss mehmon sahifasida 0 buzilish tasdiqlangan). Buzilgan resurs brauzerda bloklanadi, konsolda `Refused to ...` chiqadi.
  - Klientda yangi inline script, tashqi CDN yoki boshqa manba qo'shsangiz va sahifa buzilsa — vaqtincha `OFFICE_CSP=report` bilan qayta ishga tushiring (eski kuzatish rejimi), konsoldagi buzilishlarni tuzating, keyin env'ni olib tashlang.
  - `off` faqat nosozlikni ajratish uchun; internetga ochiq (mehmon/Funnel) serverda ishlatmang.

### Egasi tokeni

Mehmonsiz rejimda localhost'dagi boshqa sayt yoki jarayon ofisga ulana olmasin (`docs/security-review.md` H1). Kod: `server/owner.js`.

**Standart yoqilgan.** Mehmonsiz rejimda `OFFICE_OWNER_TOKEN` berilmasa ham ishlaydi (ishga tushishda bitta info qatori: `egasi tokeni yoqilgan: <fayl>`). `on` ham qabul qilinadi (bir xil). Noma'lum qiymat (`OFF`, `0`, `false` va h.k.) — ogohlantirish va token yoqilgan holda qoladi. Jonli `cpanel-office` `owner-token` ni qo'llab-quvvatlashi shart (`docs/deploy-checklist.md` §0).

**`OFFICE_OWNER_TOKEN=off` — faqat dev/QA uchun** (aynan `off`). Ishga tushishda ogohlantirish: `egasi tokeni o'chirilgan (OFFICE_OWNER_TOKEN=off) — faqat dev/test uchun`. Token fayli yaratilmaydi, egasi sahifasi yo'q, WS tokensiz (faqat lokal guard), `/owner` va `/owner/code` — 404, `/auth/status` — `{"mode":"owner","ok":true}`. Jonli nusxada ishlatilmaydi. Quyidagilar token yoqilgan holatga tegishli.

- **Fayl:** `OFFICE_OWNER_TOKEN_FILE` (standart `$XDG_CONFIG_HOME/cpanel/office-owner.token`, yo'l `HOME`dan ishga tushganda olinadi — QA sandbox o'z faylini oladi). Ichida 32 bayt hex (64 belgi). Yo'q bo'lsa server o'zi yaratadi (0600, vaqtinchalik fayl -> rename). Bor bo'lsa: egasi joriy foydalanuvchi, huquqlar 0600 (guruh/boshqalarga hech narsa), symlink emas — aks holda server `exit 1`.
- **Muddat va almashtirish:** token muddatsiz. Faqat tashqaridan almashtiriladi (`cpanel-office owner-token new`, yangi faylni rename bilan yozadi). Server faylni ko'pi bilan 5 s da bir marta tekshiradi va o'zgarsa qayta o'qiydi — restart kerak emas. Almashtirilgach eski cookie va eski token 403 oladi. Fayl buzilsa yoki huquqi ochilsa — hamma so'rov rad etiladi (logda sabab).
- **Brauzerga kirish (`cpanel-office`):**
  1. `POST /owner/code`, `Content-Type: application/json`, sarlavha `X-Office-Token: <token>` -> `{"code":"<32 hex>"}`. Kod 60 s amal qiladi, bir martalik, bir vaqtda ko'pi bilan 20 ta.
  2. Brauzerda `http://127.0.0.1:<PORT>/#c=<code>` ochiladi. Cookie'siz `/` egasi sahifasini (`server/owner.html`) beradi: u kodni `POST /owner` (`{"code":...}`) ga yuboradi, kodni manzildan o'chiradi va sahifani yangilaydi.
  3. Server `co_owner` cookie beradi (HttpOnly, SameSite=Strict, Path=/, 30 kun). Qiymati — `HMAC-SHA256(token, "co_owner-v1")`, tokenning o'zi emas.
  - `/owner/code` 404/405 qaytarsa (eski server yoki `OFFICE_OWNER_TOKEN=off`) — oddiy URL ochiladi.
- **Cookie'siz:** `/` va `/index.html` o'rniga egasi sahifasi ("Ofisni cpanel-office orqali oching"). JS/CSS/modellar/vendor fayllari cookie'siz ham beriladi (maxfiy narsa yo'q). WS — 403.
- **CLI va QA:** HTTP va WS so'roviga `X-Office-Token: <token>` sarlavhasi cookie o'rnida ishlaydi. Tokenni buyruq argumentiga yozmang (`ps` da ko'rinadi): `curl -H @<(printf 'X-Office-Token: %s' "$(cat "$F")") ...`.
- **Cheklovlar:** `/owner` va `/owner/code` faqat lokal so'rov (proxy sarlavhasi, begona Host yoki Origin — 403), faqat `POST` (aks holda 405) va aynan `Content-Type: application/json` (aks holda 415). Noto'g'ri token/kod — 403/401; minutiga 10 ta xatodan keyin noto'g'rilari 429 oladi. To'g'ri token va yaroqli kod limitdan o'tadi (boshqa lokal foydalanuvchi egasini to'sa olmasin). Body ≤ 1 KB.
- **Holat:** `GET /auth/status` -> `{"mode":"owner"|"guest","ok":bool}` (no-store). `ok` — WS upgrade bilan bir xil tekshiruv. Mehmon rejimida kirishsiz ham ochiq.
- **Mehmon rejimi (`OFFICE_GUEST=1`):** standartdan qat'i nazar egasi tokeni umuman ishlatilmaydi (token fayli yaratilmaydi), `co_owner` qabul qilinmaydi, `/owner*` — 404. `OFFICE_OWNER_TOKEN` berilmasa — oddiy ishga tushadi; aniq `OFFICE_OWNER_TOKEN=on` + `OFFICE_GUEST=1` — server ishga tushmaydi (`exit 1`), mehmon serverida egasi rejimi yo'q.
- **QA (`tools/qa`):** sandbox HOME (`tools/qa/sandbox.sh env`) bilan ishga tushgan server o'z token faylini avtomatik yaratadi (`/tmp/qa-co/home/.config/cpanel/office-owner.token`). QA vositalari (`ws-probe`, `srvcpu`, `measure`, `tools/qa/owner.js`) `X-Office-Token` ni shu fayldan o'zi yuboradi (`--sandbox` bilan; usiz haqiqiy token fayli o'qiladi va sandbox serveri 403 beradi, yoki `OFFICE_OWNER_TOKEN_FILE` bering). `tools/deploy.sh` staging smoke'i ham WS'ga sandbox tokenini, jonli tekshiruv — haqiqiy token faylini (faqat o'qib) yuboradi.
- **Diqqat:** localhost'da cookie portga bog'lanmaydi. `127.0.0.1` dagi hamma portlar (7788, dev 7801+, QA 7781+) bitta `co_owner` ni bo'lishadi: boshqa portdagi server o'z cookie'sini yozsa, asosiy ofis cookie'si almashadi va qayta `cpanel-office` orqali kirish kerak bo'ladi. Dev/QA serverlarda alohida `OFFICE_OWNER_TOKEN_FILE` yoki `X-Office-Token` ishlating; haqiqiy `~/.config/cpanel/office-owner.token` ni testlarda ishlatmang.

## 5. Yig'ish

```bash
./build.sh <chiqish-papkasi>
```

- Chiqish papkasi: yo'q, bo'sh yoki avvalgi build (ildizida `.co-build` belgisi; build.sh uni o'zi yozadi). Boshqa holat — `exit 2`: belgisiz to'la papka, fayl, symlink, `/`, `$HOME` (env va `os.userInfo()`) va uning ota papkalari, manba repo, uning ota papkalari va ichidagi papkalar (faqat `dist/` ruxsat). Yo'llar symlink/`..` ochilib solishtiriladi. Xabarda yo'l ko'rsatiladi, ichidagilar sanab chiqilmaydi. Belgisiz eski build rad etilsa — yangi papka bering yoki eskisini o'zingiz o'chirib qayta yurgizing.
- Papkani **o'chirib** qayta yaratadi. Ko'chiradi: `server.js`, `package.json`, `server/`, `public/`, `node_modules/ws`, xterm (`xterm.js`, `xterm.css`, LICENSE) va ro'yxatdagi three.js fayllari. npm/internet kerak emas.
- three.js fayllari ro'yxati bitta manbadan olinadi — `server/config.js` `THREE_FILES`. Yangi addon faqat shu yerga qo'shiladi, `build.sh` uni o'zi ko'chiradi.
- Build oxirida tekshiruv: whitelist'dagi har bir three fayli, xterm, `server/`, `login.html`, `index.html` borligi. Biror fayl yo'q bo'lsa `exit 1`.
- Dev sahifalar tarqatilmaydi: `public/ui-dev.html`, `public/ui-dev-permit.html`, `public/src/ui3/dev/` (fixture'larda lokal yo'llar bor).
- Tekshirish: yangi papkada `d=/tmp/co-build-$(date +%s); ./build.sh "$d" && OFFICE_PORT=7801 node "$d/server.js"` (eski `/tmp/co-build` belgisiz bo'lsa rad etiladi).

## 6. Tekshirish

- Server testlari: `timeout 60 node --test test/server`.
- Perf va QA skriptlari `tools/qa/` da (`tools/perf` stage2'da o'chirilgan): `srvcpu.js` (server CPU), `measure.js` (brauzer fps/draw call), `ws-probe.js` (WS zondi). Batafsil: `tools/qa/README.md`.
- QA sandbox — alohida tmux socket (`-L qa-co`) va soxta HOME, jonli ofislar ko'rinmaydi:

```bash
tools/qa/sandbox.sh up 4
( eval "$(tools/qa/sandbox.sh env)" && OFFICE_PORT=7781 node server.js ) &
node tools/qa/ws-probe.js --port 7781 --hello 2 --office cp-qa-sandbox --secs 30
kill %1; tools/qa/sandbox.sh down
```

- Perf o'lchovlari haqiqiy HOME bilan, bittadan, noutbukda boshqa og'ir ish yo'qligida.

## 7. Yangilash

- Ishlab turgan nusxa `~/.local/share/claude-office` (port 7788) faqat QA'dan o'tgach va **team-lead ruxsati** bilan yangilanadi; main'dagi vaqtinchalik bug unga yetib bormasligi kerak.
- **`OFFICE_PROTECTED`:** jonli va mehmon serverlari `OFFICE_PROTECTED=<shaxsiy ofis nomi>` bilan ishga tushirilishi shart (`cpanel-office start` / `guest start` env'ida, repodan tashqarida). Berilmasa shaxsiy ofis server tomonidagi `personal` himoyasini yo'qotadi (ikkinchi qatlam — tashqi `close` buyrug'i uni baribir rad etadi). `tools/deploy.sh` ni ham shu env bilan ishga tushiring — `--with-guest` ulashish faylidagi himoyalangan ofisni rad etadi.
- Tartib: `docs/deploy-checklist.md` (staging build → smoke → nusxa (stop'dan oldin) → stop → zaxira va almashtirish (ikkita rename) → start → tekshiruv → rollback). `build.sh` chiqish papkasini **o'chirib** yaratadi, shuning uchun uni hech qachon to'g'ridan-to'g'ri jonli papkaga yo'naltirmang.
- Skript bilan: avval `tools/deploy.sh --ref reliz-a --dry-run --with-smoke` (reliz tag'i `git archive` bilan /tmp ga eksport qilinadi, main HEAD emas; staging build + buildcheck + smoke), keyin faqat foydalanuvchining "ha" javobidan so'ng `tools/deploy.sh --ref reliz-a --apply`.
- **`--ref` va eski teglar (F-3 dan keyin):** preflight `package.json`/lock'ni bayt-ma-bayt solishtirmaydi, semantik tekshiradi (`node tools/lockcheck.cjs <teg-lock> <manba>`): teg `package-lock.json` idagi runtime paketlar (nom → versiya, ichma-ich ham; `node_modules/@co/*` va boshqa workspace/link yozuvlari e'tiborsiz, lekin o'rnatilgan `@co/*` symlinki manba ildizidan tashqariga yechilsa — `SYMLINK: @co/<nom> → <yo'l> — <manba> tashqarisida`) `$SRC/node_modules` da aynan shu versiyada bo'lishi kerak. Mos bo'lsa workspace'siz eski teglar ham (`reliz-f.1`) `--ref` bilan chiqariladi; farq bo'lsa (masalan `reliz-b.2` — ws 8.22.2, o'rnatilgan 8.23.1) `MOS EMAS: <paket> teg <v>, o'rnatilgan <v>` bilan to'xtaydi — bunday tegga faqat zaxira papkadan: `tools/deploy.sh --rollback [<zaxira>]` (avval dry-run, keyin foydalanuvchi "ha"si bilan `--apply`).
- **Bog'liqlik versiyalari:** `build.sh` paketlarni `node_modules` dan ko'chiradi, shuning uchun preflight `node tools/depcheck.cjs <build-manbasi>` bilan o'rnatilgan har runtime paket (dev/link emas, ichma-ich ham) versiyasini `package-lock.json` bilan, lock'ning `dependencies` ini esa `package.json` bilan solishtiradi; farq bo'lsa (masalan xavfsizlik yangilanishidan keyin eski ws) — preflight xatosi, `npm ci` qiling. `tools/buildcheck.cjs <build> [package-lock.json]` ham build'dagi `node_modules/<paket>/package.json` versiyasini lock bilan tekshiradi (deploy.sh build manbasining lock'ini beradi). Tez test: `node --test test/deploy/depcheck.test.js`.
- **M-1b dan keyin `npm ci` majburiy:** hub workspace'i `pg` paketini qo'shdi (lokal build'ga kirmaydi, lekin lock'da bor). Shu sababli asosiy papkada `npm ci` yurgizilmaguncha `node tools/depcheck.cjs .`, `--ref`'siz deploy va `test:deploy` "YO'Q: node_modules/pg…" xatosi bilan to'xtaydi. Hub DB testlari: `npm run test:hub-db` (docker, port 7845).
- Mehmon serveri ishlayotgan bo'lsa: `cpanel-office guest start` (eski jarayonni to'xtatib yangisini ko'taradi), keyin `cpanel-office guest status`.
- `tools/deploy.sh ... --with-guest`: ishlayotgan mehmonni ulashish fayli (`~/.cache/claude-office-guest.json`: ofislar, `--show-branch`) bo'yicha jonli tekshiruvdan va rollback'dan keyin o'zi qayta ishga tushirib tekshiradi; ishlamayotganini ishga tushirmaydi.
- **deploy.sh testlari** — alohida suite (`test/server` ga kirmaydi, deploy preflight'i ham uni ishga tushirmaydi): `node --test test/deploy`. Har test /tmp da sandbox quradi: soxta HOME, `./build.sh` bilan yig'ilgan "oldingi" jonli papka, soxta `cpanel-office` (bash stub: start/stop/restart/status/guest start|stop haqiqiy `node server.js` ni 7811–7830 dagi bo'sh portda ishga tushiradi, pid/log — soxta cache'da, Funnel o'rniga faqat logga "funnel on/off"). Haqiqiy `~/.local/share/claude-office`, 7788/7799, `~/.cache/claude-office*`, haqiqiy `cpanel-office` va tailscale'ga tegilmaydi: har chaqiruvdan oldin `tools/deploy.sh --print-config` natijasi sandbox ichidami — tekshiriladi. Staging smoke alohida QA sandbox'da (`QA_SANDBOX_ROOT`/`QA_TMUX_SOCK`, umumiy `/tmp/qa-co` emas). Qamrov: dry-run (fayl tizimi surati o'zgarmaydi), `--apply`, buzuq build → avtomatik rollback, `--rollback`, `--with-guest` (ishlayotgan/ishlamayotgan mehmon, yo'q/buzuq ulashish fayli), preflight va staging xatolari, jonli log tekshiruvi, egasi tokeni (stub serverni sandbox HOME bilan ishga tushiradi, token fayli o'sha HOME'da: smoke va jonli WS `X-Office-Token` bilan, jonli token fayli yo'q/eskirgan → 403 sababi va avtomatik rollback, tokensiz eski relizga — `reliz-a.1`, boshqasi `DEPLOY_TEST_OLD_TAG=<teg>` — `--rollback`, `OFFICE_OWNER_TOKEN=off`), `--ref` (haqiqiy repodagi bog'liqliklari mos eng oxirgi teg — hozir `reliz-f.1`, boshqasi — `DEPLOY_TEST_TAG=<teg>`; versiyasi farq qiladigani — hozir `reliz-b.2` — rad etiladi). Boshqa yo'llar fixture repo'da (joriy HEAD'ning vaqtinchalik klonu, `main`, ishchi daraxtdagi `tools/` bilan). ~4 daqiqa; boshlashdan oldin 1 daqiqalik load < 14 kutiladi — boshqa og'ir ish bilan parallel ishga tushirmang. Chiqish: `DEPLOY_TEST_VERBOSE=1`. Testlar o'z serverlari, /tmp papkalari va portlarini o'zi tozalaydi.
- `DEPLOY_LIVE_DIR`, `DEPLOY_LIVE_PORT`, `DEPLOY_GUEST_PORT`, `DEPLOY_CACHE_DIR`, `DEPLOY_CPANEL_OFFICE`, `DEPLOY_MAX_LOAD`, `DEPLOY_LIVE_LOG`, `DEPLOY_LIVE_SERVER_LOG`, `DEPLOY_LIVE_TOKEN_FILE` (jonli egasi tokeni fayli; standart — `OFFICE_OWNER_TOKEN_FILE` yoki `$XDG_CONFIG_HOME/cpanel/office-owner.token`), `DEPLOY_BUILD_ENV` (build profili fayli; standart — `$XDG_CONFIG_HOME/claude-office/build.env`) — faqat shu testlar uchun; berilmasa qiymatlar avvalgidek (`tools/deploy.sh --print-config`). Yo'l/port o'zgaruvchisi `DEPLOY_CPANEL_OFFICE` siz berilsa skript to'xtaydi (haqiqiy `cpanel-office` boshqa nusxani restart qilmasin).

### Jonli build profili (`build.env`)

`CO_CHARACTER_PACK` va `CO_BRAND_*` build vaqtida artefaktga yoziladi: `cpanel-office restart` ularni yo'qotmaydi, lekin keyingi deploy env'siz bo'lsa sukutga qaytadi. Shuning uchun doimiy qiymatlar repodan tashqarida, `guest.env` yonida turadi — `tools/deploy.sh` har deploy'da (oddiy va `--ref` yo'li, staging build va smoke) o'qiydi.

- Bir martalik yaratish (shaxsiy jonli — OW personajlari, ular bilan birga Fab monitor/klaviatura/sichqoncha (paket `devices`), va brend nomi):
  `umask 077; mkdir -p ~/.config/claude-office; printf 'CO_CHARACTER_PACK=ow\nCO_BRAND_NAME="ISHONCH IT"\n' > ~/.config/claude-office/build.env`
- Yo'l: `${XDG_CONFIG_HOME:-~/.config}/claude-office/build.env` (testlar — `DEPLOY_BUILD_ENV`). Fayl yo'q — avvalgidek (preflight'da bitta qator "yo'q — sukut").
- Oq ro'yxat: `CO_BRAND_NAME` (≤ 32 Unicode kod nuqtasi, `brand.js` `NAME_MAX`; locale'ga bog'liq emas), `CO_BRAND_ACCENT` (`#rgb`/`#rrggbb`), `CO_BRAND_LOGO` (≤ 1024 belgi), `CO_CHARACTER_PACK` (`domain/pack.js` id: `[a-z0-9][a-z0-9-]{1,40}`; paket borligini `build.sh` tekshiradi). Bo'sh qiymat = sukut.
- **Source qilinmaydi:** fayl qatorma-qator o'qiladi. Qator — bo'sh, `#` izoh yoki `KALIT=QIYMAT` (oldida bo'sh joy va `export` yo'q). Qiymat aynan matn: `$VAR`, `$(...)`, backtick ochilmaydi, qator ichidagi `#` izoh emas; bir juft tashqi qo'shtirnoq (`"..."` / `'...'`) olib tashlanadi; qo'shtirnoq bilan boshlanib shunday tugamasa — xato, qiymat ichidagi qo'shtirnoq — oddiy matn. Noma'lum kalit, noto'g'ri qator, takror kalit, CR/tab/NUL va yaroqsiz qiymat — har rejimda (dry-run ham) `XATO: <fayl>:<qator>: ...` bilan to'xtaydi, hech narsa o'zgarmaydi.
- **Ustunlik:** muhitda o'rnatilgan kalit (bo'sh bo'lsa ham) fayldagidan ustun — masalan bir martalik sukut build: `CO_CHARACTER_PACK= tools/deploy.sh ...`. Muhitdagi qiymat ham shu qoidalar bilan tekshiriladi.
- Samarali profil preflight/dry-run'da ko'rinadi (kalit=qiymat va manba: `build.env:<qator>` / `env` / `sukut`), build buyrug'i `env CO_...=... build.sh` ko'rinishida chiqadi.
