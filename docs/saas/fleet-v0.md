# Fleet v0 — barcha noutbuklar uchun markaziy panel (Tailscale ustida)

Holat: **tasdiqlangan dizayn** (system-architect, 2026-12-07; foydalanuvchi "ha" team-lead orqali). ADR-0028 (connector + hub) va ADR-0030 (operator) ning 1-bosqichi. Muddat ~2–3 kun.

## 1. Maqsad va chegara
- Bitta panel: runner o'rnatilgan har noutbuk — onlayn/oflayn, oxirgi ko'rinish, runner versiyasi; har birida ofislar va xodimlar holati (busy/waiting/idle/off); "Kirish" tugmasi o'sha noutbukdagi ofisni yangi tabda ochadi.
- Kirmaydi: terminal ko'zgusi, topshiriq yuborish, bildirishnoma matni, mehmon, billing, Postgres. Panel faqat **o'qiydi**; yagona amal — "Kirish" (bir martalik login kodi).

## 2. Tarkib
- **Runner** = har noutbukdagi `server/` (yangi modul `server/fleet-link.js`). `CO_FLEET_HUB_URL` va device token fayli (`~/.config/claude-office/fleet.token`, 0600, symlink emas) bo'lsagina ishga tushadi; aks holda butunlay o'chiq (bugungi xulq o'zgarmaydi). Faqat **chiquvchi** WS hub'ga — runner'da yangi port yo'q.
- **Hub** = `hub/fleet/` (alohida jarayon, `@co/hub` ichida; lokal mahsulot build'iga kirmaydi). Registry — JSON fayl (`~/.config/claude-office/fleet/registry.json`, faqat CLI yozadi; hub yozadigan last_seen/versiya — alohida `state.json`, ikki yozuvchi poygasi bo'lmasin), ustunlari db-schema `app.devices` dan olingan (id, name, token_hash, runner_version, last_seen_at, revoked_at), keyin Postgres'ga 1:1 ko'chadi. Snapshotlar faqat xotirada.
- **Panel** = hub beradigan statik sahifa (`hub/fleet/public/`, bundler yo'q, design tokenlari `public/` dan nusxa). Brauzer hub API'ni 3 s da poll qiladi (v0 da brauzer WS yo'q — yuzani kichik tutish uchun).

## 3. Protokol `fleet/0` (v3 ning qism-to'plami)
- Runner → hub: `hello {v:3, proto:"fleet/0", runnerVersion, enterUrl, enter:bool}`; keyin `fleet-state {offices:[{office, name, agents:[{agentId, role, status, model}]}]}` — o'zgarganda (debounce 1 s) va har 15 s da heartbeat. `pane`, terminal matni, yo'llar, notif matni **yo'q** — allowlist bilan yig'iladi (G8). `status` ∈ busy|waiting|idle|off.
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

## 5. Tarmoq va portlar
- Prod (foydalanuvchi "ha"si bilan): hub matrix'da 127.0.0.1:7841, tailnet'ga faqat `tailscale serve` (Funnel EMAS) bilan. Har runner'ning `enterUrl` i — o'z `tailscale serve` tailnet-only HTTPS manzili (masalan `:8444 → 127.0.0.1:7788`). 443/8443/10000 Funnel band — tegilmaydi. Jonli 7788/7799 qayta ishga tushirilmaydi.
- Dev/QA: hub 7841 (be-1), runner sandbox 7842 (be-2), QA: hub 7845 + runner'lar 7846, 7847 (sandbox HOME, haqiqiy tmux'ga yozmaydi — tools/qa/ws-guard).

## 6. Bulutga ko'chish (keyin, runner kodi deyarli o'zgarmaydi)
JSON registry → Postgres `app.devices` (RLS, v0 = bitta tenant); qo'lda token → device-code pairing (RFC 8628); tailnet → ommaviy WSS + TLS; "Kirish" deep-link → hub orqali relay (runner'ga kiruvchi yo'l umuman yo'q) + imzolangan buyruqlar (security T1); admin token → operator akkaunti + TOTP (ADR-0030).

## 7. Qabul (QA)
2 runner + hub: ro'yxatda 2 qurilma, versiyalar to'g'ri; runner to'xtatilsa ≤ 20 s da oflayn, qayta yoqilsa avtomatik onlayn; holat o'zgarishi ≤ 5 s da panelda; "Kirish" `CO_FLEET_ENTER=1` da ofisni ochadi, sukutda rad; noto'g'ri/bekor qilingan token, cookie'siz API, begona Origin — rad; kadrlarda `pane`/terminal matni yo'q; `CO_FLEET_HUB_URL` siz server bugungidek (mavjud testlar yashil).
