# hub/fleet — Fleet v0 hub

Barcha noutbuklardagi runner'lar uchun markaziy panel. Dizayn: [docs/saas/fleet-v0.md](../../docs/saas/fleet-v0.md).
Alohida jarayon, faqat `127.0.0.1` da tinglaydi. Tailnet'ga faqat `tailscale serve` orqali chiqariladi (Funnel emas).
Panel amallari — "Kirish" (bir martalik login kodi), qurilmani bekor qilish va juftlashni tasdiqlash/rad etish.
Qurilma qo'shishning asosiy yo'li — device-code juftlash (RFC 8628, pastda); `cli.js add` (qo'lda token) zaxira yo'l.

## Ishga tushirish

```sh
node hub/fleet/index.js                                        # 127.0.0.1:7841, admin token faylini yaratadi
node hub/fleet/cli.js pending                                  # kutilayotgan juftlashlar: HINT IP NAME AGE EXPIRES STATUS
node hub/fleet/cli.js approve K7QM-4XTB --name mac --enter-url https://mac.tail-abc.ts.net:8444   # kod — noutbuk ekranidan
node hub/fleet/cli.js deny K7QM-4XTB                           # juftlashni rad etish
node hub/fleet/cli.js add mac --enter-url https://mac.tail-abc.ts.net:8444   # qo'lda: tokenni BIR marta chiqaradi
node hub/fleet/cli.js set-enter-url mac http://127.0.0.1:7788
node hub/fleet/cli.js list                                     # jadval: tokensiz, xeshsiz (fayllarni o'zi o'qiydi)
node hub/fleet/cli.js revoke mac                               # hub tirik ulanishni darhol 4401 bilan uzadi
node hub/fleet/cli.js login                                    # panel uchun kod (60 s, bir martalik)
```

`list` dan boshqa barcha buyruqlar hub'ning lokal admin API'siga (`127.0.0.1:CO_FLEET_PORT`, admin token bilan) murojaat qiladi — hub ishlab turishi kerak. Hub o'chiq bo'lsa: `hub'ga ulanmadi (127.0.0.1:<port>, ECONNREFUSED) — hub ishga tushganmi?`, chiqish kodi 1. Hub rad etsa (409 nom band, 400 noto'g'ri nom/enter-url, 404 qurilma yo'q) — xabari stderr'ga, kod 1. Noto'g'ri argument — kod 2.

Token runner'da `~/.config/claude-office/fleet.token` ga (0600) saqlanadi. Hub faqat uning sha256 xeshini saqlaydi.

**enter_url** — "Kirish" bosilganda ochiladigan runner manzili. Uni faqat admin beradi (`add --enter-url`, `set-enter-url` yoki `approve --enter-url`); runner hello'sidagi `enterUrl` e'tiborsiz qoldiriladi. Ruxsat etilganlar: `https://<host>.ts.net[:port]` yoki `http://127.0.0.1[:port]`, `http://localhost[:port]`. Login/parol, yo'l, query va fragment bo'lmasligi kerak. Boshqa qiymatda hub 400 qaytaradi, CLI nol bo'lmagan kod bilan chiqadi. enter_url yo'q qurilmada "Kirish" o'chiq (403).

## Fayllar (har birining yagona yozuvchisi bor)

| Fayl | Yozuvchi | Ichida |
|---|---|---|
| `registry.json` | faqat hub (admin API, panel revoke, juftlash; tmp + rename) | id, name, token_hash, enter_url, created_at, revoked_at |
| `state.json` | faqat hub (≤ 1 marta / 10 s) | runner_version, last_seen_at |
| `admin.token` | hub (ishga tushganda, 0600, symlink emas) | 32 bayt hex |
| `audit.log` | faqat hub (JSON qatorlar, 0600) | login, enter, device connect/disconnect/auth-fail, add/revoke/set-enter-url (`via`), pair-start/approve/deny/poll |

registry.json'ning yagona yozuvchisi — hub: CLI ham admin API orqali so'raydi, shuning uchun ikki yozuvchi bir-birining o'zgarishini (masalan revoke'ni) yo'qotmaydi. Hub yozgandan keyin registry'ni darhol qayta o'qiydi va ulanishlarni tekshiradi — bekor qilingan qurilmaning tirik WS'i 4401 bilan darhol yopiladi. Qo'lda tahrir ham sezildi: mtime o'zgarganda qayta o'qiladi (har auth'da va kamida 1 s da bir marta). Audit va loglarga token, device_code, user_code, kod, cookie va URL yozilmaydi.

## Muhit o'zgaruvchilari

| O'zgaruvchi | Sukut |
|---|---|
| `CO_FLEET_PORT` | `7841` (7788 va 7799 rad etiladi) |
| `CO_FLEET_REGISTRY` | `~/.config/claude-office/fleet/registry.json` |
| `CO_FLEET_STATE` | registry yonida `state.json` |
| `CO_FLEET_ADMIN_TOKEN_FILE` | `~/.config/claude-office/fleet/admin.token` |
| `CO_FLEET_AUDIT` | `~/.config/claude-office/fleet/audit.log` |
| `CO_FLEET_ORIGINS` | `http://127.0.0.1:<port>,http://localhost:<port>` (vergul bilan). Host sarlavhasi ham shu ro'yxatdan |
| `CO_FLEET_SECURE` | `1` bo'lsa cookie `__Host-fleet_sess` (Secure). `X-Forwarded-Proto: https` ham shu rejimni yoqadi |

## HTTP API

Barcha javoblarda CSP (`default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`), `nosniff` va `Referrer-Policy: no-referrer` bor. CORS sarlavhasi yo'q, `OPTIONS` uchun 405. `/fleet/api/*` da Host allowlist'da bo'lmasa 421 qaytadi. Har POST uchun: Origin allowlist'da bo'lishi kerak (yo'q yoki begona bo'lsa 403), `Content-Type: application/json` (aks holda 415), body ≤ 4 KB (aks holda 413). Login'dan boshqa har chaqiruv sessiya cookie'sini talab qiladi (yo'q bo'lsa 401).

| Yo'l | Javob |
|---|---|
| `GET /`, `GET /fleet` | 302 → `/fleet/` |
| `GET /fleet/<fayl>` | `public/` dan statik fayl; boshqasi 404 |
| `GET /fleet/api/me` | 200 `{ok:true}` · 401 |
| `POST /fleet/api/login` `{code}` | 204 + cookie · 401 noto'g'ri kod · 429 (minutiga 10 xatodan keyin) |
| `POST /fleet/api/logout` | 204 + `Max-Age=0` cookie · 401 |
| `GET /fleet/api/devices` | 200 `{devices:[{id,name,online,lastSeenAt,runnerVersion,enter,offices:[{office,name,agents:[{agentId,role,status,model}]}]}]}`. `agentId` = `deviceId/runnerAgentId` |
| `POST /fleet/api/enter` `{deviceId, office}` | 200 `{url}` · 400 · 403 `enter-disabled` · 404 · 409 `offline` · 429 `rate` (sessiyaga minutiga 10) yoki `busy` (shu qurilmada javob kutilmoqda) · 502 `{error}` runner xatosi · 504 `timeout` (5 s) |
| `POST /fleet/api/devices/revoke` `{deviceId}` | 200 `{id, name, revoked_at}` · 400 `invalid` (UUID emas) · 404 `not-found`. Tirik WS darhol 4401 bilan yopiladi; audit `revoke` `via:"panel"` |
| `GET /fleet/api/pair` | admin `GET /fleet/admin/pair` bilan bir xil |
| `POST /fleet/api/pair/approve` `{user_code, name, enterUrl?}` | admin bilan bir xil javoblar; audit `via:"panel"` |
| `POST /fleet/api/pair/deny` `{user_code}` | admin bilan bir xil javoblar; audit `via:"panel"` |

Cookie: http'da `fleet_sess=<id>; HttpOnly; SameSite=Strict; Path=/fleet; Max-Age=43200`, https'da `__Host-fleet_sess=<id>; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200; Secure`. Faqat joriy rejimga mos nom qabul qilinadi. Sessiya — xotiradagi tasodifiy id (12 soat).

"Kirish" URL'i: `new URL("/", enter_url)` + `?office=<office>` + `#c=<kod>`. Kod fragment'da turadi, shuning uchun server loglariga tushmaydi.

## Panel (`public/`)

Bundler yo'q, ES modullar: `index.html`, `app.js` (ro'yxat, Kirish), `pair.js` (noutbuk qo'shish/o'chirish), `lib.js` (api, DOM), `style.css`, `tokens.css` (`public/styles/tokens.css` nusxasi — manba o'zgarsa shu yerga ham ko'chiring). Inline skript/stil yo'q (CSP), ma'lumot faqat `textContent` bilan chiqadi.

- Ochilganda `GET /fleet/api/me`: 401 bo'lsa kod formasi (`POST /fleet/api/login`), aks holda ro'yxat.
- `GET /fleet/api/devices` har 3 s da (tab yashirin bo'lsa to'xtaydi). 401 kelsa — kod formasi.
- "Kirish": tab bosish paytida sinxron ochiladi (popup bloker), keyin `POST /fleet/api/enter`. Faqat `http(s):` URL ochiladi; brauzer tabni to'ssa, bannerda havola chiqadi.
  `429 busy` — shu qurilma tugmalari 5 s o'chadi; `429 rate` — barcha tugmalar 1 daqiqa o'chadi; 403/404/409/502/504 — bannerda tushuntirish.
- Kirish tugmasi o'chiq: qurilma oflayn, `enter:false` (runner'da `CO_FLEET_ENTER=1` yoki enter_url yo'q), so'rov kutilmoqda yoki limit.
- "Noutbuk qo'shish" (`<dialog>`): kod (`XXXX-XXXX`, hub alifbosi bilan formatlanadi) + nom + ixtiyoriy Kirish manzili → `POST /fleet/api/pair/approve`; "Rad etish" → `/pair/deny`. Kutilayotgan so'rovlar (`GET /fleet/api/pair`, 3 s) faqat ishora bilan; kod ro'yxatdan to'ldirilmaydi (phishing), ishora bitta so'rovga mos kelsa so'ralgan nom taklif qilinadi. 404 — "noto'g'ri yoki eskirgan" (hub ularni ajratmaydi), 409 — nom band, 429 — tugmalar 1 daqiqa o'chiq.
- Kartadagi "O'chirish" → tasdiq oynasi (sukut fokus "Bekor qilish") → `POST /fleet/api/devices/revoke {deviceId}`; 200/404 dan keyin ro'yxat yangilanadi.

## Admin API: `/fleet/admin/*` (faqat lokal CLI)

Har endpoint: faqat loopback socket, Host `127.0.0.1|localhost|[::1]:<port>`; Origin, `X-Forwarded-*`, `Forwarded`, `X-Real-IP` yoki `Tailscale-*` sarlavhasi bo'lsa 403. `Authorization: Bearer <admin token>` (timingSafeEqual) yo'q yoki noto'g'ri — 401, minutiga 10 xatodan keyin 429 (to'g'ri token limiter'dan o'tadi). POST body — `Content-Type: application/json` (aks holda 415), ≤ 4 KB. Noma'lum yo'l 404, noto'g'ri metod 405.

| Yo'l | Javob |
|---|---|
| `POST /fleet/admin/code` | 200 `{code, ttlSec:60}` — panel uchun bir martalik kod |
| `POST /fleet/admin/devices` `{name, enterUrl?}` | 200 `{id, name, enter_url, token}` (token BIR marta) · 409 `{error:"exists", message}` (faol nom yoki tasdiqlangan juftlashda band) · 400 `{error:"invalid", message}` |
| `POST /fleet/admin/devices/revoke` `{name}` | 200 qator (token_hash'siz) · 404 `{error:"not-found", message}` |
| `POST /fleet/admin/devices/enter-url` `{name, enterUrl}` | 200 qator · 400 · 404 |
| `GET /fleet/admin/pair` | 200 `{pending:[{hint, ip, name, ageSec, expiresInSec, status}]}` — `hint` = `AB**-**YZ`, to'liq kod HECH QACHON |
| `POST /fleet/admin/pair/approve` `{user_code, name, enterUrl?}` | 200 `{name, ip}` · 400 `invalid` (nom/enter-url) · 404 `not-found` (noma'lum, muddati o'tgan yoki allaqachon hal qilingan kod) · 409 `exists` (nom faol yoki boshqa tasdiqlangan juftlashda band) · 429 `rate` |
| `POST /fleet/admin/pair/deny` `{user_code}` | 200 `{ok:true}` · 404 · 429 |

Noto'g'ri `user_code` approve va deny uchun umumiy (admin va panel): minutiga 5 ta, keyin 429. Kod kichik harf, bo'sh joy va `-` bilan terilishi mumkin.

## Juftlash (RFC 8628 device flow): `/fleet/v0/pair/*`

Noutbukdagi `npm run fleet:pair` (`server/fleet-pair.js`) uchun, auth'siz. Har so'rov: Host allowlist'da (aks holda 421), Origin sarlavhasi bo'lmasin (brauzer API emas — 403), `Content-Type: application/json` (415), body ≤ 4 KB. Klient IP — socket loopback va `X-Forwarded-For` bor bo'lsa (tailscale serve) uning oxirgi yozuvi, aks holda socket manzili.

```
POST /fleet/v0/pair/start  {name?}
  200 {device_code, user_code:"XXXX-XXXX", interval:5, expires_in:600, verification_uri:"<birinchi origin>/fleet/"}
  400 {error:"invalid_request"} (name noto'g'ri) · 429 {error:"rate"} (IP boshiga > 5/daq yoki shu IP'dan tirik ≥ 3) · 503 {error:"busy"} (tirik ≥ 16)

POST /fleet/v0/pair/poll   {device_code}
  200 {token, device_id, name}                       — BIR marta; registry qatori shu paytda yaratiladi
  400 {error:"authorization_pending"}                — admin hali tasdiqlamagan
  400 {error:"slow_down", interval}                  — interval'dan tez so'raldi: interval += 5
  400 {error:"expired_token"} · {error:"access_denied"} (rad etilgan yoki nom band bo'lib qolgan)
  400 {error:"invalid_grant"}                        — noma'lum (yoki allaqachon olingan) device_code
  429 {error:"rate"}                                 — noma'lum device_code IP boshiga > 10/daq
```

Holatlar: `pending → approved → consumed` | `pending → denied` | `pending/approved → expired` (10 daq). `approved → consumed` bitta sinxron qadam: yozuv o'chadi va shu zahoti registry qatori yaratiladi — ikkinchi poll `invalid_grant` oladi. `denied`/`expired` yozuvi poll'da bir marta ko'rsatiladi va o'chadi (muddati o'tgani yana 10 daq saqlanadi, hisoblarga kirmaydi).

- `device_code` — 32 bayt base64url (43 belgi); `user_code` — `23456789ABCDEFGHJKMNPQRSTVWXYZ` alifbosidan 8 belgi (0 O 1 I L U yo'q), rad etish usuli bilan (modul og'ishi yo'q), tirik juftlashlar orasida yagona.
- Xotirada faqat xeshlar: sha256(device_code) → yozuv, sha256(user_code) → indeks; to'liq kodlar saqlanmaydi va hech qayerda ko'rsatilmaydi. Admin kodni noutbuk ekranidan teradi — ro'yxatdan ko'r-ko'rona tasdiqlab bo'lmaydi (phishing'ga qarshi).
- Tasdiqda nom band qilinadi: registry'da faol nom yoki boshqa tasdiqlangan (olinmagan) juftlash nomi — 409; admin `devices` ham band nomni 409 bilan rad etadi.
- Audit: `pair-start {ip, name, result}`, `pair-approve {name, ip, result, via}`, `pair-deny {ip, result, via}`, `pair-poll {deviceId?, name, result}` (faqat consumed/denied/expired/name-conflict).
- Limitlar va vaqtlar `createHub({pair: {interval, expiresIn, perIpPerMin, maxLive, maxLivePerIp, pollFailsPerMin, wrongCodePerMin}})` bilan almashtiriladi (testlar uchun).

## Runner WS: `/fleet/v0/runner`

Auth upgrade'da, `handleUpgrade` dan oldin bajariladi: `Authorization: Bearer <token>` sarlavhasi bilan. Token yo'q, noto'g'ri yoki bekor qilingan bo'lsa 401. Query bor bo'lsa 400, Host begona bo'lsa 421, Origin bo'lsa 403. Hello'gacha bo'lgan ulanishlar 16 tadan oshsa 503. Boshqa yo'llarda socket uziladi. Har qurilmaga bitta ulanish: yangisi eskisini 4409 bilan yopadi. `deviceId` faqat tokendan olinadi, kadr ichidan hech qachon.

| Yo'nalish | `t` | Maydonlar |
|---|---|---|
| runner → hub | `hello` | `v:3, proto:"fleet/0", runnerVersion, enter:bool` (birinchi kadr, ≤ 10 s; `enterUrl` e'tiborsiz) |
| runner → hub | `fleet-state` | `offices:[{office, name, agents:[{agentId, role, status, model}]}]` — ≤ 50 ofis × 64 xodim, satrlar ≤ 128, `status` ∈ busy/waiting/idle/off. Ortiqcha maydonlar (pane, text) tashlab yuboriladi. Fail-soft: yaroqsiz `name`/`role`/`model` → null (`name` → office), yaroqsiz `office`/`agentId`/`status` → faqat shu yozuv tashlanadi; tuzilma buzilsa (massiv emas, chegaradan oshdi) — 1008 |
| runner → hub | `heartbeat` | — |
| runner → hub | `login` | `reqId, code` yoki `reqId, err` — faqat shu ulanishda kutilayotgan reqId; noma'lum yoki takror reqId tashlanadi |
| hub → runner | `mint_login` | `reqId` (randomUUID), `office` |

Noma'lum `t` e'tiborsiz qoldiriladi va logga yoziladi. Hub har 10 s da ping yuboradi. 20 s ichida na kadr, na pong kelsa, socket terminate qilinadi. Onlayn = ulangan VA oxirgi kadr ≤ 20 s oldin. Kadrlar 1 s oynada 2 tadan oshmasligi kerak; kutilgan `login` javobi bu hisobga kirmaydi.

| Yopilish kodi | Sabab |
|---|---|
| 1008 | yaroqsiz kadr, tezlik (> 2 kadr/s), birinchi kadr hello emas, hello 10 s da kelmadi |
| 1009 | kadr > 64 KB |
| 4401 | token bekor qilindi (registry qayta o'qilganda) |
| 4409 | shu qurilmadan yangi ulanish keldi |

## Demo

`tools/fleet-demo.sh` — prod'siz lokal sinov: hub `127.0.0.1:7861` va ikkita QA sandbox runner'i (`laptop-a` 7862, "Kirish" yoqilgan; `laptop-b` 7863, o'chiq), xodim holatlari har ~4 s o'zgaradi. Hammasi `/tmp/co-fleet-demo*` da, haqiqiy `~/.config` ga tegilmaydi.
Oxirida panel manzili va bir martalik kod chiqadi. Kod 60 s amal qiladi; eskirsa, chiqarilgan `( . /tmp/co-fleet-demo/fleet.env && node …/cli.js login )` buyrug'ini qayta ishga tushiring.
`tools/fleet-demo.sh --status` — pid'lar, portlar va shu buyruq; `--stop` — hammasini o'chiradi.

## Testlar

```sh
node --require ./test/setup.js --test test/hub/fleet
```
