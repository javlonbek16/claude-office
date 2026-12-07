# Fleet v0 — barcha noutbuklar uchun markaziy panel (Tailscale ustida)

Holat: **tasdiqlangan dizayn** (system-architect, 2026-12-07; foydalanuvchi "ha" team-lead orqali). ADR-0028 (connector + hub) va ADR-0030 (operator) ning 1-bosqichi. Muddat ~2–3 kun.

## 1. Maqsad va chegara
- Bitta panel: runner o'rnatilgan har noutbuk — onlayn/oflayn, oxirgi ko'rinish, runner versiyasi; har birida ofislar va xodimlar holati (busy/waiting/idle/off); "Kirish" tugmasi o'sha noutbukdagi ofisni yangi tabda ochadi.
- Kirmaydi: terminal ko'zgusi, topshiriq yuborish, bildirishnoma matni, mehmon, billing, Postgres. Panel faqat **o'qiydi**; yagona amal — "Kirish" (bir martalik login kodi).

## 2. Tarkib
- **Runner** = har noutbukdagi `server/` (yangi modul `server/fleet-link.js`). `CO_FLEET_HUB_URL` va device token fayli (`~/.config/claude-office/fleet.token`, 0600, symlink emas) bo'lsagina ishga tushadi; aks holda butunlay o'chiq (bugungi xulq o'zgarmaydi). Faqat **chiquvchi** WS hub'ga — runner'da yangi port yo'q.
- **Hub** = `hub/fleet/` (alohida jarayon, `@co/hub` ichida; lokal mahsulot build'iga kirmaydi). Registry — JSON fayl (`~/.config/claude-office/fleet/registry.json`, 07.12 dan yagona yozuvchi — hub, CLI hub'ning loopback admin API'si orqali; last_seen/versiya — alohida `state.json`), ustunlari db-schema `app.devices` dan olingan (id, name, token_hash, runner_version, last_seen_at, revoked_at), keyin Postgres'ga 1:1 ko'chadi. Snapshotlar faqat xotirada.
- **Panel** = hub beradigan statik sahifa (`hub/fleet/public/`, bundler yo'q, design tokenlari `public/` dan nusxa). Brauzer hub API'ni 3 s da poll qiladi (v0 da brauzer WS yo'q — yuzani kichik tutish uchun).

## 3. Protokol `fleet/0` (v3 ning qism-to'plami)
- Runner → hub: `hello {v:3, proto:"fleet/0", runnerVersion, enter:bool}` (enterUrl hello'dan OLINMAYDI — H1); keyin `fleet-state {offices:[{office, name, agents:[{agentId, role, status, model}]}]}` — o'zgarganda (debounce 1 s) va har 15 s da heartbeat. `pane`, terminal matni, yo'llar, notif matni **yo'q** — allowlist bilan yig'iladi (G8). `status` ∈ busy|waiting|idle|off.
- `agentId` — runner'ning mavjud v3 id'si (`(office, role)` dan); hub kaliti `deviceId + "/" + agentId` (protocol-v3 §2 dagi hub shakli), klient parse qilmaydi. `status` va `model` — runner'ning hozirgi `state.office.agents[]` maydonlaridan (state-source.js), yangi hisob yo'q.
- Hub → runner yagona buyruq: `mint_login {reqId, office}` → runner egasi kodini (owner.js'ga yangi eksport `mintCode()` — o'sha xotiradagi 60 s, bir martalik kod do'koni, ikkinchi do'kon yo'q) qaytaradi: `login {reqId, code}` yoki `{reqId, err}`. Boshqa har qanday kadr e'tiborsiz + log. Runner'da `CO_FLEET_ENTER=1` bo'lmasa `mint_login` rad etiladi (**sukut: faqat o'qish**).
- Kadr nomlari, `t` maydoni va WS yopish kodlari (4401 revoke, 4409 qayta ulan va h.k.) — batafsil `hub/fleet/README.md` (be-1).
- Cheklovlar: kadr ≤ 64 KB, ≤ 2 kadr/s, ≤ 50 ofis × 64 xodim; oshsa uziladi. Qayta ulanish 1→60 s eksponensial + jitter.

## 4. Auth (tailnet ichida ham)
- Device token: `node hub/fleet/cli.js add <name>` 32 bayt tasodifiy tokenni BIR marta chiqaradi, hub faqat sha256 saqlaydi; `revoke <name>`, `list`. Runner WS `Authorization: Bearer` bilan ulanadi (URL'da emas), solishtirish timingSafeEqual.
- Panel (admin) kirishi: alohida admin token fayli (owner.js andozasi) → `cli.js login` bir martalik kod (60 s) → `HttpOnly; SameSite=Strict; Secure`(https'da) cookie, 12 soat. Barcha POST: cookie + `Origin` allowlist + `Content-Type: application/json`. CSP: `default-src 'self'`, inline skript yo'q.
- "Kirish": `POST /fleet/api/enter {deviceId, office}` → hub `mint_login` (≤ 5 s kutadi) → `{url: enterUrl + "/?office=<office>#c=<code>"}`. Kod fragment'da (loglarga tushmaydi); login'siz `/` owner.html'ni beradi, u `#c=` ni qabul qiladi (`GET /owner` 405 — ishlatilmaydi). Klient `?office=` ni ochilishda tanlashi kerak (yo'q bo'lsa qo'shiladi, last-office prefs'dan ustun). Har "Kirish" hub audit logida (vaqt, device, office).
- **Ochiq aytilgan xavf:** `CO_FLEET_ENTER=1` = hub'ga masofadan EGASI huquqini berish. Hub buzilsa — shu runner'larga egasi sifatida kirish (T1). v0 da qabul qilinadi (shaxsiy tailnet, bitta egasi); bulut bosqichida relay + imzolangan buyruqlar bilan almashtiriladi. Kod butun runner uchun egasi cookie beradi (faqat bitta ofis emas).
- **Masofaviy kirish invarianti:** bugun egasi serveri proxy orqali kelgan har so'rovni rad etadi (http.js `isLocalRequest`, ws.js `isLocalOrigin`). Masofaviy "Kirish" uchun runner'da yangi bayroq `CO_FLEET_REMOTE_ORIGIN=https://<host>.ts.net:<port>` (sukut yo'q): faqat shu bitta Origin/Host, faqat `tailscale serve` (Funnel bo'lsa ishga tushmaydi), `Tailscale-User-Login` sozlangan egasi login'iga teng bo'lsa, va baribir egasi cookie talab qilinadi; bu holda cookie `Secure`. Bayroqsiz runner bugungidek — masofadan faqat holat ko'rinadi, "Kirish" faqat shu mashinadagi runner uchun (enterUrl 127.0.0.1). Bu o'zgarish security ko'rigisiz merge qilinmaydi.

## 4a. Security ko'rigi talablari (2026-12-07, Critical yo'q, v0 shular bilan qabul)
- H1 (hub/fe): enterUrl faqat `cli.js add <name> --enter-url` da qayd etiladi; ruxsat: `https://*.ts.net[:port]` yoki `http://127.0.0.1|localhost:port`, userinfo yo'q. URL `new URL` + `encodeURIComponent(office)` bilan yig'iladi, `window.open(…, "noopener")`; panel matnni faqat `textContent` bilan chizadi.
- H2 (runner): `CO_FLEET_REMOTE_ORIGIN` faqat server 127.0.0.1 da va mehmon rejimi emas bo'lsa ishga tushadi. Har so'rovda: `Tailscale-Funnel-Request` bor → 403; `Tailscale-User-Login` yo'q (tagged node) → 403; login aniq `CO_FLEET_OWNER_LOGIN` ga teng (majburiy, sukutsiz); Host va Origin aniq REMOTE_ORIGIN. Masofadan faqat `/`, WS va `POST /owner`; `POST /owner/code` faqat lokal.
- M1 (runner): har mint lokal log'ga (vaqt, office, reqId — kodsiz) va ofis UI'da bildirishnoma; ≤ 5/daq; office runner ro'yxatida bo'lishi shart.
- M2 (runner): fleet kodi bilan olingan egasi cookie Max-Age 12 soat. Bekor qilish = egasi tokenini almashtirish (cookie HMAC(token)).
- M3 (hub): deviceId faqat tokendan; `login` faqat shu device'ga berilgan reqId bilan; revoke jonli WS'ni darhol uzadi; har device'ga 1 ulanish; auth upgrade'dan oldin (401 + destroy); `maxPayload` 65536, handshake/pong timeout, auth'siz ulanishlar soni cheklangan. Admin cookie = xotiradagi tasodifiy sessiya id (logout bor), tokendan HMAC emas. Login xatolari rate-limit, Host allowlist, CORS yo'q, `/enter` ≤ 10/daq. Audit/log'da kod, url, Authorization yo'q.
- Low: runner → hub faqat `wss://` (yoki loopback `ws://`), TLS tekshiruvi o'chirilmaydi; cookie'lar portga bo'linmaydi (`host.ts.net:8444` va Funnel mehmoni bir site) → CSRF himoyasi Origin'ning aniq mosligi, `__Host-` prefiksi tavsiya.
- Tailscale header xulqi upstream manbadan; lokal serve bilan tasdiqlash — QA (prod yoqishdan oldin).

## 5. Tarmoq va portlar
- Prod (foydalanuvchi "ha"si bilan): hub matrix'da 127.0.0.1:7841, tailnet'ga faqat `tailscale serve` (Funnel EMAS) bilan. Har runner'ning `enterUrl` i — o'z `tailscale serve` tailnet-only HTTPS manzili (masalan `:8444 → 127.0.0.1:7788`). 443/8443/10000 Funnel band — tegilmaydi. Jonli 7788/7799 qayta ishga tushirilmaydi.
- Dev/QA: hub 7841 (be-1), runner sandbox 7842 (be-2), QA: hub 7845 + runner'lar 7850, 7851 (sandbox HOME, haqiqiy tmux'ga yozmaydi — tools/qa/ws-guard).

## 6. Bulutga ko'chish (keyin, runner kodi deyarli o'zgarmaydi)
JSON registry → Postgres `app.devices` (RLS, v0 = bitta tenant); qo'lda token → device-code pairing (RFC 8628); tailnet → ommaviy WSS + TLS; "Kirish" deep-link → hub orqali relay (runner'ga kiruvchi yo'l umuman yo'q) + imzolangan buyruqlar (security T1); admin token → operator akkaunti + TOTP (ADR-0030).

## 7. Qabul (QA)
2 runner + hub: ro'yxatda 2 qurilma, versiyalar to'g'ri; runner to'xtatilsa ≤ 20 s da oflayn, qayta yoqilsa avtomatik onlayn; holat o'zgarishi ≤ 5 s da panelda; "Kirish" `CO_FLEET_ENTER=1` da ofisni ochadi, sukutda rad; noto'g'ri/bekor qilingan token, cookie'siz API, begona Origin — rad; kadrlarda `pane`/terminal matni yo'q; `CO_FLEET_HUB_URL` siz server bugungidek (mavjud testlar yashil).

## 8. Device-code juftlash (M-3 birinchi bo'lagi, 2026-12-07)
Yangi noutbuk token faylini qo'lda nusxalamasdan ulanadi (RFC 8628 andozasi). Batafsil kadrlar va holatlar — `hub/fleet/README.md`.
- Runner: `npm run fleet:pair -- [hubUrl] [--name <n>]` (`server/fleet-pair.js`) — hub'dan kod so'raydi, `XXXX-XXXX` ni ko'rsatadi, `interval` bilan poll qiladi, token kelganda `~/.config/claude-office/fleet.token` ga atomik yozadi (0600, oddiy fayl). Ishlab turgan fleet-link uni ≤ 5 s da sezib ulanadi — server token faylisiz ishga tushgan bo'lsa ham (`CO_FLEET_HUB_URL` bo'lsa fayl paydo bo'lishini tarmoqsiz kutadi).
- Hub: `POST /fleet/v0/pair/start` (auth'siz; IP boshiga ≤ 5/daq va tirik ≤ 3, jami tirik ≤ 16; 10 daq amal qiladi) va `POST /fleet/v0/pair/poll` (`authorization_pending | slow_down | expired_token | access_denied | invalid_grant | {token}`). Xotirada faqat xeshlar; token BIR marta beriladi (approved → consumed bitta sinxron qadamda), registry qatori shu paytda yaratiladi.
- Tasdiq hozircha CLI'dan: `cli.js pending` (to'liq kod emas, faqat `AB**-**YZ` ishorasi, IP, nom, yosh), `cli.js approve <kod> --name <n> [--enter-url <u>]`, `cli.js deny <kod>`. Admin kodni noutbuk ekranidan o'zi teradi — ro'yxatdan ko'r-ko'rona tasdiqlab bo'lmaydi (phishing'ga qarshi). Noto'g'ri kod ≤ 5/daq. Panel API (`/fleet/api/pair*`, cookie sessiya) keyingi kartadagi "Qurilma qo'shish" ekrani uchun tayyor.
- Arxitektura (SA qarori, qaytarish mumkin): `registry.json` ning yagona yozuvchisi endi hub. CLI `add/revoke/set-enter-url/approve/deny` hub'ning loopback admin API'si orqali ishlaydi (trulyLocal + admin token, `login` kabi); hub ishlamasa CLI aniq xato beradi. Bulutda shu hub `app.devices` ning egasi bo'ladi.
