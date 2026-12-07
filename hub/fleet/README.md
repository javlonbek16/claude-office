# hub/fleet — Fleet v0 hub

Barcha noutbuklardagi runner'lar uchun markaziy panel. Dizayn: [docs/saas/fleet-v0.md](../../docs/saas/fleet-v0.md).
Alohida jarayon, faqat `127.0.0.1` da tinglaydi. Tailnet'ga faqat `tailscale serve` orqali chiqariladi (Funnel emas).
Panel faqat o'qiydi. Yagona amal — "Kirish" (bir martalik login kodi).

## Ishga tushirish

```sh
node hub/fleet/index.js                                        # 127.0.0.1:7841, admin token faylini yaratadi
node hub/fleet/cli.js add mac --enter-url https://mac.tail-abc.ts.net:8444   # tokenni BIR marta chiqaradi
node hub/fleet/cli.js set-enter-url mac http://127.0.0.1:7788
node hub/fleet/cli.js list                                     # jadval: tokensiz, xeshsiz
node hub/fleet/cli.js revoke mac                               # hub ulanishni ≤ 1 s da 4401 bilan uzadi
node hub/fleet/cli.js login                                    # panel uchun kod (60 s, bir martalik)
```

Token runner'da `~/.config/claude-office/fleet.token` ga (0600) saqlanadi. Hub faqat uning sha256 xeshini saqlaydi.

**enter_url** — "Kirish" bosilganda ochiladigan runner manzili. Uni faqat CLI yozadi (`add --enter-url` yoki `set-enter-url`); runner hello'sidagi `enterUrl` e'tiborsiz qoldiriladi. Ruxsat etilganlar: `https://<host>.ts.net[:port]` yoki `http://127.0.0.1[:port]`, `http://localhost[:port]`. Login/parol, yo'l, query va fragment bo'lmasligi kerak. Boshqa qiymatda CLI nol bo'lmagan kod bilan chiqadi. enter_url yo'q qurilmada "Kirish" o'chiq (403).

## Fayllar (har birining yagona yozuvchisi bor)

| Fayl | Yozuvchi | Ichida |
|---|---|---|
| `registry.json` | faqat CLI (tmp + rename) | id, name, token_hash, enter_url, created_at, revoked_at |
| `state.json` | faqat hub (≤ 1 marta / 10 s) | runner_version, last_seen_at |
| `admin.token` | hub (ishga tushganda, 0600, symlink emas) | 32 bayt hex |
| `audit.log` | hub va CLI (JSON qatorlar, 0600) | login, enter, device connect/disconnect/auth-fail, add/revoke |

Hub registry'ni mtime o'zgarganda qayta o'qiydi (har auth'da va kamida 1 s da bir marta). Audit va loglarga token, kod, cookie va URL yozilmaydi.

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
| `POST /fleet/admin/code` | faqat loopback, `Authorization: Bearer <admin token>`. Origin, `X-Forwarded-*`, `Forwarded`, `X-Real-IP` yoki `Tailscale-*` sarlavhasi bo'lsa 403. Token yo'q yoki noto'g'ri bo'lsa 401. Muvaffaqiyatda 200 `{code}` |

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

## Testlar

```sh
node --require ./test/setup.js --test test/hub/fleet
```
