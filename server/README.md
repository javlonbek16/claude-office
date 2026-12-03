# server — dasturchi qo'llanmasi

Kim uchun: `server/` kodini o'zgartiradigan dasturchi. Ishga tushirish: `node server/index.js` (yoki ildizdagi `server.js`). Hamma sozlamalar `server/config.js` da o'qiladi.

Ishga tushirish, mehmon rejimi, egasi tokeni, yig'ish va deploy — `docs/ops.md`. Bu yerda ular takrorlanmaydi.

Dev nusxalar hech qachon 7788 va 7799 portlarida ishga tushirilmasin (7799 Tailscale Funnel orqali internetga ochiq). Dev — faqat `127.0.0.1` va 7801+, QA sandbox — 7781–7784 (`docs/ops.md` §4).

## 1. Modullar xaritasi

| Fayl | Vazifasi | Asosiy eksportlar | Kimga bog'liq |
|---|---|---|---|
| `index.js` | Kirish nuqtasi: modullarni yig'adi (bog'liqliklarni beradi), process handler'lar, `listen` | — (yon ta'sir) | hammasiga |
| `config.js` | Env, yo'llar, `THREE_FILES` whitelist'i, mehmon limitlari; `PATH` boshiga `~/.local/bin` | `PORT`, `GUEST`, `HOST`, `CSP_MODE`, `MODELS`, `*_FILE`, `THREE_FILES`, `GUEST_*`, `LOGIN_GLOBAL_*` | — |
| `exec.js` | Tashqi buyruqlar: timeout 8 s, bir vaqtda ≤ 4 (FIFO navbat); `unlimited` — navbatsiz | `runFull`, `run`, `tmux`, `tmuxNow`, `capture`, `sendKeys`, `sendKeysLiteral`, `SEND_KEYS` | — |
| `http.js` | Statik fayllar (ETag/304), vendor (xterm, three whitelist), `/health`, `/auth/status`, CSP va xavfsizlik sarlavhalari | `createHttpHandler`, `serveFile`, `appCsp`, `inlineScriptHashes` | `security`; `auth`/`owner` beriladi |
| `auth.js` | Mehmon rejimi: `/login` (parol, limitlar), `co_guest` token, `PREAUTH` fayllar, `guestView` allowlist'i | `createAuth`, `guestView`, `renderLogin`, `PREAUTH`, `LOGIN_CSP` | `config`, `security`, `login.html` |
| `owner.js` | Egasi tokeni (`OFFICE_OWNER_TOKEN=on`): token fayli, bir martalik kod, `co_owner`, egasi sahifasi | `setupOwner`, `createOwner`, `readToken`, `ensureToken`, `cookieFor` | `security`, `owner.html` |
| `security.js` | Sof modul: pane allowlist, klient IP (XFF faqat ishonchli proxy'dan), lokal so'rov va Origin | `isOfficePane`, `clientIp`, `isLocalRequest`, `isLocalOrigin`, `PROXY_HEADERS` | — |
| `sessions.js` | Tirik Claude sessiyalari (`sessions/*.json`) va subagentlar (`projects/.../subagents`), 1 s kesh | `createSessions` → `liveSessions`, `activeHelpers` | `config` |
| `state-source.js` | Ofislar ro'yxati (`tmux list-sessions`, `cp-*`) va holat: `cpanel-state --all --json`, bo'lmasa har ofisga matn; tmux meta (tikda 2 exec), git branch exec'siz | `createSource` → `listOffices`, `fetchStates`; parserlar | `config`; `runFull`/`tmux`/`sessions` beriladi |
| `state-poller.js` | Bitta global tik (1 s), faqat ko'rinadigan obunachisi bor ofislar; `enrich`, dedupe, `state` faqat o'zgarganda | `createPoller` → `subscribe`, `unsubscribe`, `setVisible`, `kick`, `stateOf`, `findOffice` | — (`source`, `enrich`, `guestView` beriladi) |
| `health.js` | `/health` holati: poller va `state-serve` getter'laridan `ok`/`degraded`/`fail` (30 s / 120 s) | `createHealth` | — (`poller`, `serve` beriladi) |
| `pane-mirror.js` | Ekran ko'zgusi, har klientga bitta: capture 100/250/1000 ms, input (`send-keys -H`), scroll (SGR yoki tarix), fit (`resize-window` va qaytarish) | `createMirror`, `createPaneOps` | `exec` |
| `actions.js` | `model` (`/exit` → yangi model bilan `-r`, `models.json`), `task` (`cpanel-wake` + `send-keys`), `convos` (`cpanel-sessions`), `open` (`cpanel`) | `createActions` | `exec`, `config`; `sessions`/`poller` beriladi |
| `notifs.js` | Bildirishnomalar JSONL'i: offset bilan o'qish, `fs.watch` + 2 s poll, oxirgi 200 ta; yozuvga `office`/`kind`/`key`; server hodisalari (`add`, faylga yozilmaydi) | `createNotifs` → `start`, `stop`, `items`, `add`; `normalize` | `config` |
| `service-watch.js` | Servis to'xtashi: `services[].running` true → false o'tishida `kind: "error"` hodisa (`notifs.add` ga); poller `enrich` larini birlashtirish | `createServiceWatcher` → `observe`; `composeEnrich` | — |
| `ws.js` | WS: ulanish tekshiruvi (`verifyClient`), klient holati, marshrutlash, `authorizePane`, notif broadcast, mehmon limitlari | `attachWs`, `createRouter`, `broadcastNotifs`, `GUEST_OK`, `MAX_PAYLOAD`, `MAX_GUESTS` | `config`, `security`, `ws` paketi; `poller`/`actions`/`makeMirror`/`answerPermission` beriladi |
| `permission.js` | Sof modul: Claude Code dialogini pane matnidan aniqlash (fail closed), `id`, javob yuborish (qayta capture bilan) | `parse`, `detect`, `detectWithId`, `permissionId`, `answer`, `stripAnsi` | — |
| `permission-wire.js` | `permission.js` ni ulaydi: poller enricher (`waiting` agentlar, 80 qator, `permission.since`), `answer_permission` handler, audit JSONL | `createPermissionEnricher`, `createAnswerHandler`, `createAuditWriter`, `answerDeps` | `exec`, `permission`, `security` |
| `login.html` | Mehmon login shabloni (`__LOGIN_STATE__`, `<!--ERR-->`); CSP — `auth.js` `LOGIN_CSP` | — | `auth.js` o'qiydi |
| `owner.html` | Cookie'siz `/` da egasi sahifasi: `#c=<kod>` ni `POST /owner` ga yuboradi | — | `owner.js` o'qiydi (inline script hash'i CSP'da) |

Qoidalar:
- Tashqi bog'liqliklar (tmux, fs, vaqt, `send`) factory parametri orqali beriladi — testda soxtasi qo'yiladi. Modul ichidagi `exec` faqat standart qiymat sifatida.
- `security.js`, `permission.js`, `state-poller.js` boshqa `server/*` modullarini `require` qilmaydi.
- Mehmonga ketadigan maydonlar faqat `auth.js` `guestView` allowlist'i orqali. Holatga yangi maydon qo'shilsa, u allowlist'ga aniq yozilmaguncha mehmonga bormaydi.

### Ma'lumot oqimi

```
tmux, cpanel-state ─► state-source ─► state-poller ─(enrich: permission-wire, service-watch)─► ws ─► brauzer
notifications.jsonl ─► notifs ─────────────────────────────────────────────────► ws ─► brauzer
service-watch (enrich) ─(add: servis to'xtadi)─► notifs
brauzer ─► ws.router ─► authorizePane (security.isOfficePane) ─► pane-mirror | actions | permission-wire ─► exec ─► tmux
```

Holat: `state-poller` tikida `listOffices()` bir marta, keyin ko'rinadigan obunachisi bor ofislar uchun `fetchStates()`. Natija `enrich` dan o'tadi (mehmon emas rejimda `permission-wire` `waiting` agentlarga `permission` qo'shadi), JSON oldingisi bilan solishtiriladi. O'zgargan bo'lsa ofis obunachilariga `state` ketadi, mehmonga — `guestView` orqali. Ko'rinadigan klient qolmasa tik to'xtaydi.

Amallar: WS xabari `ws.createRouter.handle` ga keladi va mehmon filtri (`GUEST_OK`) dan o'tadi. Pane kerak bo'lsa `authorizePane` uni poller keshidagi joriy ofis holatiga nisbatan `security.isOfficePane` bilan tekshiradi (holat hali yo'q bo'lsa bir marta `poller.kick`). Keyin `pane-mirror`, `actions` yoki `permission-wire` → `permission.answer`; ular `exec` orqali tmux va `cpanel-*` ni chaqiradi. Amaldan keyin `poller.kick(ofis)` holatni darhol yangilaydi.

## 2. Muhit o'zgaruvchilari

Ma'nosi, operator uchun tavsiyalar va `cpanel-office` o'zgaruvchilari — `docs/ops.md` §2. Bu yerda faqat standart qiymat va qaysi modul o'qishi. Hammasi ishga tushishda bir marta o'qiladi, o'zgartirish — restart.

| O'zgaruvchi | Standart | O'qiydi | Qisqacha |
|---|---|---|---|
| `OFFICE_PORT` | `7788` | `config` | HTTP/WS porti |
| `OFFICE_GUEST` | — | `config` | Faqat `1` mehmon rejimini yoqadi |
| `OFFICE_PASSWORD` | — | `config` | Mehmon paroli, ≥ 10 belgi, aks holda `exit 1` |
| `OFFICE_HOST` | `127.0.0.1` | `config` | Faqat mehmon rejimida o'qiladi; mehmonsiz har doim `127.0.0.1` |
| `OFFICE_TRUSTED_PROXY` | bo'sh | `config` → `security.clientIp` | Vergul bilan IP'lar; XFF faqat shulardan |
| `OFFICE_GUEST_OFFICES` | bo'sh | `config` → `index` → `state-poller` | Mehmonga ko'rinadigan ofislar, vergul bilan (`cp-*` nomlar; noto'g'rilari bitta ogohlantirish bilan tashlanadi). Bo'sh — mehmon hech bir ofisni ko'rmaydi. `cpanel-office guest start --office <nom>` beradi (bu repodan tashqarida) |
| `OFFICE_GUEST_SHOW_BRANCH` | o'chiq | `config` → `auth.guestView` | Faqat `1` mehmonga git branch nomini ko'rsatadi; aks holda `branch` bo'sh |
| `OFFICE_GUEST_SHARE_FILE` | `~/.cache/claude-office-guest.json` | `guest-share` → `state-poller` | Egasi serveri: `cpanel-office guest start/stop` yozadigan fayl (mtime keshi bilan o'qiladi). Egasi klientlariga `state.guestShare = {enabled, offices, showBranch} \| null`; mehmonga hech qachon (§3.6.2) |
| `OFFICE_GUEST_MAX_PER_IP` | `3` | `config` → `ws` | Mehmon WS: bitta IP'dan ulanishlar (umumiy chegara `MAX_GUESTS` = 20) |
| `OFFICE_LOGIN_GLOBAL_PER_MIN` | `30` | `config` → `auth` | Barcha IP'lar uchun daqiqasiga `/login` |
| `OFFICE_LOGIN_GLOBAL_DELAY_MS` | `3000` | `config` → `auth` | Global limit tugaganda qo'shimcha kechikish |
| `OFFICE_CSP` | `report` | `config` → `http` | `report` \| `enforce` \| `off`; noma'lum — `report` + ogohlantirish |
| `OFFICE_NOTIF_FILE` | `~/.cache/cpanel/notifications.jsonl` | `config` → `notifs` | Bildirishnomalar tarixi (cpanel-hook yozadi) |
| `OFFICE_STATE_CMD` | `cpanel-state` | `config` → `state-source` | Ofis holatini beradigan buyruq |
| `OFFICE_CLAUDE_DIR` | `~/.claude` | `config` → `sessions` | `sessions/`, `projects/` |
| `OFFICE_MODELS_FILE` | `$XDG_CONFIG_HOME/cpanel/models.json` | `config` → `actions` | Rol bo'yicha modellar; model almashganda yoziladi |
| `OFFICE_PERMISSION_AUDIT` | `~/.cache/cpanel/permission-audit.jsonl` | `permission-wire` | Ruxsat javoblari audit'i. `config` da emas: modul yuklanganda `os.homedir()` dan |
| `OFFICE_OWNER_TOKEN` | o'chiq | `config` → `owner` | Faqat `on` yoqadi; `on` + `OFFICE_GUEST=1` — `exit 1` |
| `OFFICE_OWNER_TOKEN_FILE` | `$XDG_CONFIG_HOME/cpanel/office-owner.token` | `config` → `owner` | Faqat `OFFICE_OWNER_TOKEN=on` da (`docs/ops.md` "Egasi tokeni") |
| `XDG_CONFIG_HOME` | `~/.config` | `config` | `models.json` va token fayli standart yo'li |
| `OFFICE_POLL_BUSY_MS` | `1000` | relb-poll-adaptive, keyingi relizda | Ofisda `busy`/`waiting` agent bo'lsa tik oralig'i |
| `OFFICE_POLL_IDLE_MS` | `2000` | relb-poll-adaptive, keyingi relizda | Hamma agent `idle`/`off` bo'lsa tik oralig'i |
| `OFFICE_STATE_SERVE` | yoqiq | relb-poll-adaptive, keyingi relizda | `0` — `cpanel-state --serve` ishlatilmaydi |

- Moslashuvchan poll (relb-poll-adaptive): `task`, `input`, `answer_permission`, uyg'otish va `open` dan keyin darhol poll, keyin oraliq yana BUSY/IDLE bo'yicha. Holat manbasi zanjiri: `--serve` → `--all --json` → har ofisga matn. Hozirgi main'da tik doim 1 s, zanjir `--all --json` → matn.
- Env'da yo'q, kodda qotirilgan: WS xabar ≤ 64 KiB (`ws.js MAX_PAYLOAD`), mehmon ≤ 20 (`MAX_GUESTS`), mehmon xabar tezligi 10/s, zaxira 20, 10 s'da 200 dan ortiq tashlansa `1008` (`config.GUEST_MSG_*`), exec ≤ 4 parallel, timeout 8 s (`exec.js`).
- `cpanel-office guest` serverga standart holatda `OFFICE_HOST=127.0.0.1` va `OFFICE_TRUSTED_PROXY=127.0.0.1,::1` beradi. `0.0.0.0` ni faqat skriptga `OFFICE_GUEST_LAN=1` berilganda uzatadi. Server o'zi `OFFICE_GUEST_LAN` ni o'qimaydi, faqat `OFFICE_HOST` ni.

## 3. Protokol v2

Kadr — JSON matn, har birida `t`. Kadr ≤ 64 KiB. JSON bo'lmagan xabar va noma'lum `t` jim tashlanadi. Ulanish rad kodlari (`verifyClient`): 401 — mehmon kirmagan, 403 — lokal emas, begona Origin yoki egasi tokeni yo'q, 429 — IP limiti, 503 — mehmonlar to'lgan.

Versiya: server ulanganda doim `hello {guest, v: 2}` yuboradi. Klient `hello {v: 2}` yubormasa v1 hisoblanadi. Farq faqat bildirishnomalarda (pastda). Batafsil: `docs/architecture.md` §3.6, ruxsat dialoglari — §3.6.1 va `docs/tasks/permission-protocol.md`. Klient tiplari: `public/src/net/protocol.js`.

Har xabardagi `dir` serverda yo'lga aylantiriladi: `~/x`, mutlaq yo'l yoki uy papkasiga nisbatan.

### Klient → server

| `t` | Maydonlar | Mehmon | Pane tekshiruvi | Javob |
|---|---|---|---|---|
| `hello` | `v` | ha | — | yo'q; `v >= 2` — klient v2 |
| `visibility` | `hidden` | ha | — | yashirin: ko'zgu to'xtaydi, poller klientni hisobga olmaydi; ko'ringanda oxirgi `state` darhol |
| `office` | `sess` | ha | — | `state`; ro'yxatda yo'q ofis — birinchi ofisga o'tadi |
| `watch` | `pane` (bo'sh/`null` — drawer yopildi) | yo'q | `authorizePane` (bo'sh pane — tekshiruvsiz) | `screen`. Ofis tanlanmagan va pane boshqa ofisda bo'lsa, klient o'sha ofisga o'tadi |
| `fit` | `pane`, `cols`, `rows` | yo'q | `authorizePane`, faqat kuzatilayotgan pane | `screen`; o'lcham 40–400 × 10–200, boshqasi e'tiborsiz |
| `scroll` | `pane`, `up`, `n`, `x`, `y` | yo'q | `authorizePane`, faqat kuzatilayotgan pane | `screen` |
| `input` | `pane`, `data` (satr) | yo'q | `authorizePane` | `screen` (tezlashgan capture) |
| `task` | `pane`, `text` | yo'q | `authorizePane` `agentsOnly` | `toast` (uyg'otish yoki xato) |
| `model` | `pane`, `model` (`opus` \| `sonnet` \| `haiku` \| `fable`) | yo'q | `authorizePane` `agentsOnly` | `model-result`; noma'lum model — javobsiz |
| `convos` | `dir` | yo'q | — | `convos` |
| `open` | `dir`, `resume?` (UUID) | yo'q | — | `opened`, keyin yangi ofisga obuna va `state` |
| `answer_permission` | `pane`, `id` (≤ 64), `choice` (≤ 8), `confirm?` (`"always"`) | yo'q, `permission-result err:"guest"` | `authorizePane` `agentsOnly` | `permission-result` |

- Mehmon uchun `GUEST_OK` = `hello`, `office`, `visibility`. Qolgani jim tashlanadi (`answer_permission` dan tashqari — unga rad javobi).
- `authorizePane` rad etsa `console.warn("pane rad etildi …")`, klientga javob yo'q (`answer_permission` — `err:"pane"`).
- `agentsOnly` — faqat agent pane'i; servis pane'i (`srv:*`) rad etiladi.

### Server → klient

| `t` | Maydonlar | Qachon | v1 / v2 |
|---|---|---|---|
| `hello` | `guest`, `v: 2` | ulanganda, birinchi xabar | bir xil |
| `notifs` | `items` (≤ 200), `initial?` | ulanganda (`initial: true`); keyin v1 — har o'zgarishda, v2 — faqat fayl almashganda (rotate) | ikkalasi; mehmonga yo'q |
| `notif-add` | `items` (faqat yangilari) | yangi yozuv | faqat v2 |
| `state` | `offices` (`cp-*` nomlar), `office` (holat yoki `null`) | obuna, ofis almashishi, tab ko'rinishi, holat yoki ro'yxat o'zgarganda | bir xil; mehmonga `guestView`, `offices` faqat `OFFICE_GUEST_OFFICES` dagilar |
| `screen` | `pane`, `screen`, `cols`, `rows`, `cx`, `cy`, `cursor` (0/1), `dead`, `back` | kuzatilayotgan pane ekrani o'zgarganda | bir xil; mehmonga yo'q |
| `model-result` | `ok`, `role`, `model?` \| `err?` | `model` javobi | bir xil |
| `permission-result` | `ok`, `pane`, `id`, `choice`, `err?` | `answer_permission` javobi | bir xil |
| `convos` | `dir`, `list: [{id, when, title}]` | `convos` javobi | bir xil |
| `opened` | `ok`, `err` | `cpanel` tugaganda | bir xil |
| `toast` | `text` | `task`: uyg'otish boshlandi yoki xato | bir xil |

- `office` shakli: `{sess, repo, dir, branch, agents: [{role, pane, state, when, what, tokens: {today, total, ctx, helpers, parts}, model, color, helpers: [{type, desc}], permission?}], services: [{name, pane, running, code}]}`.
- `guestView`: `dir`, `pane` bo'sh; `branch` bo'sh (`OFFICE_GUEST_SHOW_BRANCH=1` bo'lmasa); `what` qisqartiriladi (`waiting` — "ruxsat kutyapti"); `helpers[].desc` bo'sh; `permission` yo'q.
- `permission`: `{id, type, prompt, detail, options: [{key, label, kind}], truncated?, since}`. `since` — shu `pane`+`id` dialogi birinchi aniqlangan vaqt, epoch **ms**; tiklar orasida o'zgarmaydi, yangi `id` (yoki yopilib qayta ochilgan dialog) — yangi `since`. `err`: `guest` \| `pane` \| `stale` \| `choice` \| `tmux`. Har urinish audit'ga yoziladi.

- `notifs`/`notif-add` yozuvi: hook maydonlari o'zgarmaydi (`id`, `ts` — **soniya**, kasr; `sess`, `pane`, `role`, `msg`, `warn`) + server qo'shadi: `office` (= `sess`), `kind` (`permission` \| `done` \| `error`; yozuvda shulardan biri bo'lsa saqlanadi, aks holda `warn === true` → `permission`, qolgani `done`), `key` = `` `${office}:${role || service}:${kind}` ``. v1 klientlar ham shu yozuvlarni oladi.
- Servis to'xtadi (faqat egasi serveri): ofis holatida `services[].running` `true` → `false` bo'lganda `{id, ts, sess, office, role: "", service, kind: "error", msg: "<nom> to'xtadi", warn: false, key}`. Faqat o'tishda: birinchi ko'rishda to'xtagan, to'xtab turgan yoki yo'qolgan servis — hodisa emas. Faylga yozilmaydi, `notifs` ro'yxatiga (200 chegarasi bilan) qo'shiladi va oddiy yozuvdek yuboriladi; mehmonga yo'q. Cheklov: watcher faqat poller fetch qilgan (ko'rinadigan obunachisi bor) ofislarni ko'radi — obunasiz ofisdagi servis to'xtashi bildirilmaydi.

## 4. Testlar

```bash
timeout 60 node --test test/server          # ~11 s
node --test test/server/ws.test.js          # bitta fayl
```

- `node_modules` kerak (`ws` paketi `require` qilinadi).
- `test/server/index.js` barcha `*.test.js` ni yuklaydi (Node 22 papkani o'zi ochmaydi). Yangi fayl `test/server/<nom>.test.js` — avtomatik qo'shiladi.
- Yordamchilar: `test/server/helpers.js` (`fakeClient`, `sleep`). Fixture'lar: `test/fixtures/permission/*.txt` — Claude Code dialoglarining pane capture'lari (`permission.js` parser testlari uchun).
- Qoida: faqat soxta bog'liqliklar (`tmux`, `runFull`, `source`, `ops`, `now`, `send` factory orqali). Haqiqiy tmux, `cpanel-*`, `~/.claude`, `~/.config/cpanel` testda ishlatilmaydi.
- HTTP/WS testlari port 0 (tasodifiy) da tinglaydi. Bola jarayonlar — vaqtinchalik HOME yoki token fayli bilan. 7788 va 7799 testda ham ishlatilmaydi.
- Qo'lda test — faqat QA sandbox'da: `tools/qa/sandbox.sh up 4`, server `eval "$(tools/qa/sandbox.sh env)"` va `OFFICE_PORT=7781..7784` bilan. Sandbox alohida tmux socket'da (`-L qa-co`) va soxta HOME'da, jonli `cp-*` ofislar ko'rinmaydi; `cpanel-wake`, `cpanel` — faqat log. Tugagach `tools/qa/sandbox.sh down`. Buyruqlar: `docs/ops.md` §6.
- Brauzer testlari `tools/qa/ws-guard.js` bilan: sandbox tasdiqlanmaguncha `input`, `task`, `model` va boshqa xavfli xabarlar bloklanadi.
