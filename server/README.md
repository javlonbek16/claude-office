# server — dasturchi qo'llanmasi

Kim uchun: `server/` kodini o'zgartiradigan dasturchi. Ishga tushirish: `node server/index.js` (yoki ildizdagi `server.js`). Hamma sozlamalar `server/config.js` da o'qiladi.

Ishga tushirish, mehmon rejimi, egasi tokeni, yig'ish va deploy — `docs/ops.md`. Bu yerda ular takrorlanmaydi.

Dev nusxalar hech qachon 7788 va 7799 portlarida ishga tushirilmasin (7799 Tailscale Funnel orqali internetga ochiq). Dev — faqat `127.0.0.1` va 7801+, QA sandbox — 7781–7784 (`docs/ops.md` §4).

## 1. Modullar xaritasi

| Fayl | Vazifasi | Asosiy eksportlar | Kimga bog'liq |
|---|---|---|---|
| `index.js` | Kirish nuqtasi: modullarni yig'adi (bog'liqliklarni beradi), process handler'lar, `listen` | — (yon ta'sir) | hammasiga |
| `config.js` | Env, yo'llar, `THREE_FILES` whitelist'i, mehmon limitlari; `PATH` boshiga `~/.local/bin` | `PORT`, `GUEST`, `HOST`, `CSP_MODE`, `MODELS`, `*_FILE`, `THREE_FILES`, `GUEST_*`, `LOGIN_GLOBAL_*` | — |
| `runtime/port.js` | AgentRuntime porti (§7.2, §7.6): `call(op, args)` → Promise (faqat JSON), `on(event)`, `capabilities`; op ro'yxati (agent/servis — barqaror `agentId`/`serviceId`, `resolve`; ruxsat: `detectPermission`, `answerPermission` — `capabilities.permissions`), `RuntimeError {code, message}`, wire xato kodi `ERR_RUNTIME` | `createRuntime`, `OPS`, `TERMINAL_OPS`, `PERMISSION_OPS`, `EVENTS`, `CAPABILITIES`, `RuntimeError`, `ERR_RUNTIME` | — |
| `runtime/tmux-cpanel/` | Joriy runtime adapteri: barcha tashqi buyruqlar (tmux, `cpanel-*`) faqat shu yerda. `exec.js` (timeout 8 s, ≤ 4 parallel), `state.js` (ofislar ro'yxati, holat), `state-serve.js` (`--serve` bolasi), `pane-ops.js` (ko'zgu), `agent-ops.js` (uyg'otish, topshiriq, model, ochish, suhbatlar), `office-close.js`, `permission.js` (Claude Code ruxsat dialogi parseri, `id`, eskirish tekshiruvi, pane egaligi — adapterning o'z snapshot'i bo'yicha, tugmalar ketma-ketligi), `answer-io.js` (ruxsat javobi uchun navbatsiz capture/send-keys), `ids.js` (id ↔ pane jadvali, har snapshot'da; pane faqat shu papkada). Op argumentlari (id, ofis, javob) va id egaligi shu yerda ham tekshiriladi → `bad_args`. `legacyPaneMap` (`localRef`, `idOfPane`) — port kontraktidan tashqari, faqat v2 chekkasi uchun | `createTmuxCpanelRuntime(config, deps)` | `../port` (server/* ga bog'liq emas; faqat `index.js` require qiladi) |
| `http.js` | Statik fayllar (ETag/304), vendor (xterm, three whitelist), `/health`, `/auth/status`, CSP va xavfsizlik sarlavhalari | `createHttpHandler`, `serveFile`, `appCsp`, `inlineScriptHashes` | `security`; `auth`/`owner` beriladi |
| `auth.js` | Mehmon rejimi: `/login` (parol, limitlar), `co_guest` token, `PREAUTH` fayllar, `guestView` allowlist'i | `createAuth`, `guestView`, `renderLogin`, `PREAUTH`, `LOGIN_CSP` | `config`, `security`, `login.html` |
| `owner.js` | Egasi tokeni (standart yoqilgan, `OFFICE_OWNER_TOKEN=off` — dev/QA): token fayli, bir martalik kod, `co_owner`, egasi sahifasi | `setupOwner`, `createOwner`, `readToken`, `ensureToken`, `cookieFor` | `security`, `owner.html` |
| `security.js` | Sof modul: pane allowlist, klient IP (XFF faqat ishonchli proxy'dan), lokal so'rov va Origin | `isOfficePane`, `clientIp`, `isLocalRequest`, `isLocalOrigin`, `PROXY_HEADERS` | — |
| `sessions.js` | Tirik Claude sessiyalari (`sessions/*.json`) va subagentlar (`projects/.../subagents`), 1 s kesh | `createSessions` → `liveSessions`, `activeHelpers` | `config` |
| `office-name.js` | Barg modul: ofis nomlash qoidasi — prefiks, nom regex'i (qat'iy 1–64 va chegarasiz variant), repo nomi, himoyalangan ofislar | `OFFICE_PREFIX`, `OFFICE_NAME_RE`, `OFFICE_NAME_ANY_RE`, `isOfficeName`, `officeRepo`, `isProtected`, `parseProtected`, `PROTECTED` | — |
| `state-source.js` | Poller manbasi: ofislar ro'yxati va holat runtime'dan (`listOffices`, `snapshot`), bu yerda repo, yordamchilar (`sessions`) va git branch (exec'siz) qo'shiladi | `createSource` → `listOffices`, `fetchStates`; `createGitHeads` | `office-name`; `runtime`/`sessions` beriladi |
| `state-poller.js` | Bitta global tik (1 s), faqat ko'rinadigan obunachisi bor ofislar; `enrich`, dedupe, `state` faqat o'zgarganda. Ichki holat id bilan, egasiga `wire.state` (v2) orqali | `createPoller` → `subscribe`, `unsubscribe`, `setVisible`, `kick`, `stateOf`, `offices` | — (`source`, `enrich`, `guestView`, `wire` beriladi) |
| `protocol/v2.js` | WS v2 chekkasi: ichki id ↔ simdagi `pane` (`legacyPaneMap` orqali) — `state`, `screen`, `permission-result`, kiruvchi kadr havolasi (`target`) | `createV2` | `runtime/port` |
| `protocol/v3.js` | WS v3 chekkasi (shu interfeys): `agentId`/`serviceId`, `pane` yo'q; screen/permission-result echo, `err:"agent"`, bildirishnomada pane → id, aynan bitta id qoidasi | `createV3` | `runtime/port` |
| `health.js` | `/health` holati: poller va `state-serve` getter'laridan `ok`/`degraded`/`fail` (30 s / 120 s); `?full=1` da poll davomiyligi, WS, xotira, event loop kechikishi | `createHealth`, `createLagMonitor` | — (`poller`, `serve`, `ws` beriladi) |
| `log.js` | Tuzilgan log: `createLogger(mod)` → `debug/info/warn/error(msg, extra)`; JSON/text, maxfiy maydonlarni yashirish, `OFFICE_LOG_FILE` aylantirish; `announce` — ishga tushish qatori | `createLogger`, `announce`, `createLogSystem`, `redact` | — |
| `pane-mirror.js` | Ekran ko'zgusi, har klientga bitta: capture 100/250/1000 ms, input, scroll, fit va qaytarish — runtime terminal op'lari orqali | `createMirror`, `runtimeOps` | `runtime` beriladi |
| `actions.js` | `model` (tekshiruv, band/sessiya, `models.json`), `task` (uyg'otish + topshiriq), `convos`, `open` (UUID va papka tekshiruvi) — tashqi qism runtime op'larida | `createActions` | `config`, `office-name`; `runtime`/`sessions`/`poller` beriladi |
| `notifs.js` | Bildirishnomalar JSONL'i: offset bilan o'qish, `fs.watch` + 2 s poll, oxirgi 200 ta; yozuvga `office`/`kind`/`key`; server hodisalari (`add`, faylga yozilmaydi) | `createNotifs` → `start`, `stop`, `items`, `add`; `normalize` | `config` |
| `service-watch.js` | Servis to'xtashi: `services[].running` true → false o'tishida `kind: "error"` hodisa (`notifs.add` ga); poller `enrich` larini birlashtirish | `createServiceWatcher` → `observe`; `composeEnrich` | — |
| `ws-validate.js` | Sof modul: kiruvchi WS kadr tekshiruvi (JSON, chuqurlik/kalitlar, `t` va maydon turlari; `docs/protocol-v2.md` §1; v3 — `validateClientFrame(raw, 3)`, `docs/protocol-v3.md` §6.3) | `validateClientFrame`, `LIMITS`, `MAX_DEPTH`, `MAX_KEYS`, `ID_RE`, `RULES_V3`, `PERM_FIELD_ERR`, `CLIENT_TYPES` | — |
| `policy.js` | Sof modul: ulanish `caps` = runtime `capabilities` ∩ AccessPolicy (egasi — hammasi, mehmon — `view`; `docs/protocol-v3.md` §4, §6.5) | `CAPS`, `CAP_OF`, `RUNTIME_CAP`, `can`, `capsFor` | — |
| `ws.js` | WS: ulanish tekshiruvi (`verifyClient`), klient holati (`v`, `caps`), marshrutlash, caps tekshiruvi (`CAP_OF`), `authorizeAgent` (runtime `resolve`), notif broadcast (v2/v3), mehmon limitlari; `close_office` (qulflar, `office-closing` broadcast, yopilayotgan ofis agentlari rad) | `attachWs`, `createRouter`, `broadcastNotifs`, `GUEST_OK`, `MAX_PAYLOAD`, `MAX_GUESTS` | `config`, `security`, `ws-validate`, `policy`, `office-name`, `protocol/v2`, `protocol/v3`, `ws` paketi; `poller`/`actions`/`makeMirror`/`answerPermission`/`closeOffice`/`runtime`/`legacy` beriladi |
| `office-close.js` | Ofisni yopish: nom va himoyalangan ofis tekshiruvi, keyin runtime `closeOffice` (20 s) → `close-result` xato kodi; chiqish matni uzatilmaydi | `createOfficeCloser`, `OFFICE_RE` | `office-name`; `runtime` beriladi |
| `guest-audit.js` | Mehmon audit izi (JSONL, faqat mehmon serveri): login, WS rad etish/yopilish, ruxsatsiz ofis; birlashtirish (`n`), minut chegarasi (`dropped`), O_NOFOLLOW/0600, 1 MB → `.1` | `createGuestAudit` → `record`, `flush`, `stop`; `sidOf`, `sidFromReq`, `NOOP` | `log`; `auth`/`ws`/`state-poller` ga `index` ulaydi |
| `permission-wire.js` | Ruxsat dialoglari: poller enricher (`waiting` agentlar → runtime `detectPermission`, `permission.since`), `answer_permission` handler (mehmon rad, runtime `answerPermission` ga faqat ofis/agentId/id/javob, log, `kick`), audit JSONL (`agentId`, rol) | `createPermissionEnricher`, `createAnswerHandler`, `createAuditWriter` | `config`, `log`, `runtime/port`; `runtime` beriladi |
| `login.html` | Mehmon login shabloni (`__LOGIN_STATE__`, `<!--ERR-->`); CSP — `auth.js` `LOGIN_CSP` | — | `auth.js` o'qiydi |
| `owner.html` | Cookie'siz `/` da egasi sahifasi: `#c=<kod>` ni `POST /owner` ga yuboradi | — | `owner.js` o'qiydi (inline script hash'i CSP'da) |

Qoidalar:
- Tashqi bog'liqliklar (tmux, fs, vaqt, `send`) factory parametri orqali beriladi — testda soxtasi qo'yiladi. Modul ichidagi `exec` faqat standart qiymat sifatida.
- `security.js`, `state-poller.js` boshqa `server/*` modullarini `require` qilmaydi (logger ularga `warn`/`log` parametri bilan beriladi).
- Log faqat `require("./log").createLogger("<modul>")` orqali, `console.*` emas. Maxfiy qiymat va foydalanuvchi matni (pane ekrani, topshiriq, prompt) `msg` ga qo'yilmaydi.
- Mehmonga ketadigan maydonlar faqat `auth.js` `guestView` allowlist'i orqali. Holatga yangi maydon qo'shilsa, u allowlist'ga aniq yozilmaguncha mehmonga bormaydi.

### Ma'lumot oqimi

```
runtime (tmux, cpanel-state) ─► state-source ─► state-poller ─(enrich: permission-wire, service-watch)─► ws ─► brauzer
notifications.jsonl ─► notifs ─────────────────────────────────────────────────► ws ─► brauzer
service-watch (enrich) ─(add: servis to'xtadi)─► notifs
brauzer ─► ws.router ─(protocol/v2: pane → id)─► authorizeAgent (runtime resolve) ─► pane-mirror | actions | permission-wire ─► runtime.call (id + ofis) ─► tmux-cpanel adapteri (egalik, id → pane)
```

Holat: `state-poller` tikida `listOffices()` bir marta, keyin ko'rinadigan obunachisi bor ofislar uchun `fetchStates()`. Natija `enrich` dan o'tadi (mehmon emas rejimda `permission-wire` `waiting` agentlarga `permission` qo'shadi), JSON oldingisi bilan solishtiriladi. O'zgargan bo'lsa ofis obunachilariga `state` ketadi, mehmonga — `guestView` orqali. Ko'rinadigan klient qolmasa tik to'xtaydi.

Amallar: WS xabari `ws.createRouter.handle` ga keladi va caps tekshiruvidan (`policy.CAP_OF[t]` ∈ `client.caps`; mehmon — faqat `view`, `GUEST_OK`) o'tadi. Agent/servis kerak bo'lsa v2 `pane` chekkada (`protocol/v2.js`) ichki id'ga aylanadi, `authorizeAgent` uni runtime `resolve` bilan klient ofisiga nisbatan tekshiradi (holat hali yo'q bo'lsa bir marta `poller.kick`); adapter ham egalikni o'zi tekshiradi. Keyin `pane-mirror`, `actions` yoki `permission-wire`; ular `runtime.call(op)` orqali adapterga murojaat qiladi (tmux va `cpanel-*` faqat `runtime/tmux-cpanel/` da). Amaldan keyin `poller.kick(ofis)` holatni darhol yangilaydi.

## 2. Muhit o'zgaruvchilari

Ma'nosi, operator uchun tavsiyalar va `cpanel-office` o'zgaruvchilari — `docs/ops.md` §2. Bu yerda faqat standart qiymat va qaysi modul o'qishi. Hammasi ishga tushishda bir marta o'qiladi, o'zgartirish — restart.

| O'zgaruvchi | Standart | O'qiydi | Qisqacha |
|---|---|---|---|
| `OFFICE_PORT` | `7788` | `config` | HTTP/WS porti |
| `OFFICE_GUEST` | — | `config` | Faqat `1` mehmon rejimini yoqadi |
| `OFFICE_PASSWORD` | — | `config` | Mehmon paroli, ≥ 10 belgi, aks holda `exit 1` |
| `OFFICE_HOST` | `127.0.0.1` | `config` | Faqat mehmon rejimida o'qiladi; mehmonsiz har doim `127.0.0.1` |
| `OFFICE_TRUSTED_PROXY` | bo'sh | `config` → `security.clientIp` | Vergul bilan IP'lar; XFF faqat shulardan |
| `OFFICE_GUEST_OFFICES` | bo'sh | `config` → `index` → `state-poller` | Mehmonga ko'rinadigan ofislar, vergul bilan (`OFFICE_PREFIX` bilan boshlanadigan nomlar; noto'g'rilari bitta ogohlantirish bilan tashlanadi). Bo'sh — mehmon hech bir ofisni ko'rmaydi. `cpanel-office guest start --office <nom>` beradi (bu repodan tashqarida) |
| `OFFICE_GUEST_SHOW_BRANCH` | o'chiq | `config` → `auth.guestView` | Faqat `1` mehmonga git branch nomini ko'rsatadi; aks holda `branch` bo'sh |
| `OFFICE_GUEST_SHARE_FILE` | `~/.cache/claude-office-guest.json` | `config` → `guest-share` → `state-poller` | Egasi serveri: `cpanel-office guest start/stop` yozadigan fayl (mtime keshi bilan o'qiladi). Egasi klientlariga `state.guestShare = {enabled, offices, showBranch} \| null`; mehmonga hech qachon (§3.6.2) |
| `OFFICE_GUEST_MAX_PER_IP` | `3` | `config` → `ws` | Mehmon WS: bitta IP'dan ulanishlar (umumiy chegara `MAX_GUESTS` = 20) |
| `OFFICE_LOGIN_GLOBAL_PER_MIN` | `30` | `config` → `auth` | Barcha IP'lar uchun daqiqasiga `/login` |
| `OFFICE_LOGIN_GLOBAL_DELAY_MS` | `3000` | `config` → `auth` | Global limit tugaganda qo'shimcha kechikish |
| `OFFICE_CSP` | `enforce` | `config` → `http` | `enforce` \| `report` \| `off`; noma'lum — `enforce` + ogohlantirish |
| `OFFICE_NOTIF_FILE` | `$OFFICE_DATA_DIR/notifications.jsonl` | `config` → `notifs` | Bildirishnomalar tarixi (cpanel-hook yozadi) |
| `OFFICE_CMD_STATE` (eski: `OFFICE_STATE_CMD`) | `cpanel-state` | `config.runtime.commands` → `index.js` → `runtime/tmux-cpanel` | Ofis holatini beradigan buyruq |
| `OFFICE_CMD_WAKE` / `_SESSIONS` / `_VIEW` / `_OPEN` | `cpanel-wake` / `cpanel-sessions` / `cpanel-view` / `cpanel` | `config.runtime.commands` → `index.js` → `runtime/tmux-cpanel` | Uyg'otish, suhbatlar ro'yxati, "hammasi" ko'rinishidan chiqish, ofis ochish |
| `OFFICE_CMD_TMUX` | `tmux` | `config.runtime.commands` → `index.js` → `runtime/tmux-cpanel` | tmux binari |
| `OFFICE_DATA_DIR` | `~/.cache/cpanel` | `config` | Bildirishnomalar va audit fayllari papkasi (har fayl env'i ustun) |
| `OFFICE_CONFIG_DIR` | `$XDG_CONFIG_HOME/cpanel` | `config` | `models.json` va egasi tokeni papkasi (har fayl env'i ustun) |
| `OFFICE_PREFIX` | `cp-` | `office-name` | Ofis (tmux sessiyasi) nomi prefiksi; bo'sh — standart |
| `OFFICE_PROTECTED` | bo'sh | `office-name` → `office-close`, `ws` | Himoyalangan (shaxsiy) ofislar, vergul bilan: `close_office` → `personal`, buyruq chaqirilmaydi. Jonli va mehmon serverida shaxsiy ofis nomi bilan beriladi (repodan tashqarida) |
| `OFFICE_CMD_CLOSE` (eski: `OFFICE_CLOSE_CMD`) | `cpanel-office` | `config.runtime.commands` → `index.js` → `runtime/tmux-cpanel` | Ofisni yopish: `<buyruq> close <ofis> [--force]` (faqat egasi serveri) |
| `OFFICE_CLAUDE_DIR` | `~/.claude` | `config` → `sessions` | `sessions/`, `projects/` |
| `OFFICE_MODELS_FILE` | `$XDG_CONFIG_HOME/cpanel/models.json` | `config` → `actions` | Rol bo'yicha modellar; model almashganda yoziladi |
| `OFFICE_PERMISSION_AUDIT` | `$OFFICE_DATA_DIR/permission-audit.jsonl` | `config` → `permission-wire` | Ruxsat javoblari audit'i |
| `OFFICE_GUEST_AUDIT` | `$OFFICE_DATA_DIR/guest-audit.jsonl` | `config` → `guest-audit` → `index` (`auth`, `ws`, `state-poller` ga) | Mehmon audit izi; faqat `OFFICE_GUEST=1` da yoziladi |
| `OFFICE_OWNER_TOKEN` | yoqilgan | `config` → `owner` | Faqat aniq `off` o'chiradi (dev/QA, ogohlantirish bilan); `on` — qabul qilinadi; noma'lum qiymat — ogohlantirish, yoqilgan. Mehmon rejimida token yo'q; aniq `on` + `OFFICE_GUEST=1` — `exit 1` |
| `OFFICE_OWNER_TOKEN_FILE` | `$XDG_CONFIG_HOME/cpanel/office-owner.token` | `config` → `owner` | Mehmonsiz rejimda, `OFFICE_OWNER_TOKEN=off` bo'lmasa (`docs/ops.md` "Egasi tokeni") |
| `XDG_CONFIG_HOME` | `~/.config` | `config` | `models.json` va token fayli standart yo'li |
| `OFFICE_LOG_LEVEL` | `info` | `log` | `debug` \| `info` \| `warn` \| `error`; noma'lum — `info` + ogohlantirish |
| `OFFICE_LOG_FORMAT` | `json` | `log` | `json` (bitta JSON qator) \| `text` (`mod: msg`) |
| `OFFICE_LOG_FILE` | — | `log` | Berilsa loglar shu faylga (0600), stdout/stderr'ga emas; ishga tushish qatori baribir stdout'ga |
| `OFFICE_LOG_MAX_BYTES` | `5242880` | `log` | `OFFICE_LOG_FILE` aylantirish chegarasi (hajm xotirada hisoblanadi) |
| `OFFICE_LOG_KEEP` | `3` | `log` | Eski fayllar `.1` .. `.N` |
| `OFFICE_POLL_BUSY_MS` | `1000` | relb-poll-adaptive, keyingi relizda | Ofisda `busy`/`waiting` agent bo'lsa tik oralig'i |
| `OFFICE_POLL_IDLE_MS` | `2000` | relb-poll-adaptive, keyingi relizda | Hamma agent `idle`/`off` bo'lsa tik oralig'i |
| `OFFICE_STATE_SERVE` | yoqiq | relb-poll-adaptive, keyingi relizda | `0` — `cpanel-state --serve` ishlatilmaydi |

- Moslashuvchan poll (relb-poll-adaptive): `task`, `input`, `answer_permission`, uyg'otish va `open` dan keyin darhol poll, keyin oraliq yana BUSY/IDLE bo'yicha. Holat manbasi zanjiri: `--serve` → `--all --json` → har ofisga matn. Hozirgi main'da tik doim 1 s, zanjir `--all --json` → matn.
- Env'da yo'q, kodda qotirilgan: WS xabar ≤ 64 KiB (`ws.js MAX_PAYLOAD`), mehmon ≤ 20 (`MAX_GUESTS`), mehmon xabar tezligi 10/s, zaxira 20, 10 s'da 200 dan ortiq tashlansa `1008` (`config.GUEST_MSG_*`), exec ≤ 4 parallel, timeout 8 s (`runtime/tmux-cpanel/exec.js`).
- `cpanel-office guest` serverga standart holatda `OFFICE_HOST=127.0.0.1` va `OFFICE_TRUSTED_PROXY=127.0.0.1,::1` beradi. `0.0.0.0` ni faqat skriptga `OFFICE_GUEST_LAN=1` berilganda uzatadi. Server o'zi `OFFICE_GUEST_LAN` ni o'qimaydi, faqat `OFFICE_HOST` ni.

## 3. Protokol v2

Kadr — JSON matn, `t` maydoni bilan, ≤ 64 KiB. Server ulanganda hammaga `hello {guest, v: 3, caps, catalogVersion: ""}` yuboradi; klient `hello {v}` bilan versiyani tanlaydi (`v >= 3` — v3 shakli, `docs/protocol-v3.md`; `>= 2` — v2; yubormasa v1 — farq faqat bildirishnomalarda). Pane talab qiladigan amallar `authorizeAgent` orqali o'tadi (server ichida id, `pane` faqat v2 chekkasida), mehmonga faqat `GUEST_OK` xabarlari.
Barcha xabarlar, maydonlar, chegaralar, mehmon qoidalari va xato kodlari — **`docs/protocol-v2.md`** (yagona manba). Bajariladigan sxema: `test/protocol/schemas.cjs`, tekshirish: `timeout 60 node --test test/protocol`.
Protokolni o'zgartirgan dasturchi uchalasini bitta commit'da yangilaydi: kod, `docs/protocol-v2.md` va `schemas.cjs`.

## 4. Testlar

```bash
timeout 60 node --test test/server          # ~11 s
node --test test/server/ws.test.js          # bitta fayl
```

- `node_modules` kerak (`ws` paketi `require` qilinadi).
- `test/server/index.js` barcha `*.test.js` ni yuklaydi (Node 22 papkani o'zi ochmaydi). Yangi fayl `test/server/<nom>.test.js` — avtomatik qo'shiladi.
- Yordamchilar: `test/server/helpers.js` (`fakeClient`, `sleep`). Fixture'lar: `test/fixtures/permission/*.txt` — Claude Code dialoglarining pane capture'lari (`runtime/tmux-cpanel/permission.js` parser testlari uchun, `test/server/adapter-permission.test.js`).
- Qoida: faqat soxta bog'liqliklar (`tmux`, `runFull`, `source`, `ops`, `now`, `send` factory orqali). Haqiqiy tmux, `cpanel-*`, `~/.claude`, `~/.config/cpanel` testda ishlatilmaydi.
- HTTP/WS testlari port 0 (tasodifiy) da tinglaydi. Bola jarayonlar — vaqtinchalik HOME yoki token fayli bilan. 7788 va 7799 testda ham ishlatilmaydi.
- Qo'lda test — faqat QA sandbox'da: `tools/qa/sandbox.sh up 4`, server `eval "$(tools/qa/sandbox.sh env)"` va `OFFICE_PORT=7781..7784` bilan. Sandbox alohida tmux socket'da (`-L qa-co`) va soxta HOME'da, jonli `cp-*` ofislar ko'rinmaydi; `cpanel-wake`, `cpanel` — faqat log. Tugagach `tools/qa/sandbox.sh down`. Buyruqlar: `docs/ops.md` §6.
- Brauzer testlari `tools/qa/ws-guard.js` bilan: sandbox tasdiqlanmaguncha `input`, `task`, `model` va boshqa xavfli xabarlar bloklanadi.
