# Fleet v0 — QA test-plan

- Muallif: qa-engineer · Sana: 2026-12-07 · Holat: v1 (branch'lar kelmasdan oldin yozildi).
- Test asosi: `docs/saas/fleet-v0.md` (main 10b99ad, ayniqsa §3 protokol, §4 auth, §4a security talablari H1/H2/M1–M3, §7 qabul), SA vazifa kartasi (07.12).
- Branch'lar: `feat-fleet-hub` (be-1), `feat-fleet-link` (be-2, security ko'rigidan keyin), `feat-fleet-ui` + `fix-office-query` (fe-1).
- Hujjat, karta va kod bir-biriga zid bo'lsa, QA o'zi bittasini tanlamaydi: farq SA'ga va team-lead'ga yuboriladi.
- Belgilar: **[Q]** — §7 qabul mezoni (majburiy), **[S]** — xavfsizlik, **[R]** — regress. Qolganlari chegaraviy holatlar.

## 0. Muhit

| Nima | Qiymat |
|---|---|
| Integratsiya worktree | `git worktree add --detach /tmp/qa-fleet main` → 4 branch'ni ketma-ket `git merge --no-commit` (decisions.md ziddiyati — ikkala qator qoladi), node_modules symlink (`[ -e node_modules ] \|\| ln -s ...`) |
| Hub | 127.0.0.1:**7845**, HOME=`/tmp/qa-fl/hub-home` (registry, admin token, audit log shu yerda) |
| Runner A | 127.0.0.1:**7850**, HOME=`/tmp/qa-fl/a-home`, `QA_SANDBOX_ROOT=/tmp/qa-fl/a` `QA_TMUX_SOCK=qafla`, `CO_FLEET_ENTER=1` |
| Runner B | 127.0.0.1:**7851**, HOME=`/tmp/qa-fl/b-home`, `QA_SANDBOX_ROOT=/tmp/qa-fl/b` `QA_TMUX_SOCK=qaflb`, `CO_FLEET_ENTER` yo'q (sukut) |
| Soxta hub | 127.0.0.1:7845 o'rniga (hub to'xtatilgan holda) — har kadrni faylga yozadigan kichik WS server (G8 tekshiruvi uchun) |
| Brauzer | `/usr/bin/google-chrome` headless, bir vaqtda bitta; `tools/qa/ws-guard.js` har skriptda |

- Portlar: hub 7845, runner'lar 7850/7851 (`docs/saas/fleet-v0.md` §5, main 01d6c81; 7846/7847 — TA-2 statik serverlari, tegilmaydi). 7845 avval DB-engineer PG'si bo'lgan. Har ishga tushirishdan oldin `ss -ltnp | grep -E ':(7845|785[01])'`; band bo'lsa egasiga yoziladi, o'ldirilmaydi.
- 7788/7799 va Funnel portlari (443, 3200, 3410, 3500, 3600, 7890, 8443, 10000) — tegilmaydi. Runner'lar faqat sandbox tmux socket'ini ko'radi: jonli `cp-*` ofislariga hech narsa yozilmaydi.
- Ikkala runner versiyasi bir xil bo'lsa (bitta package.json), "versiya to'g'ri" = har birida `package.json` versiyasi. Farqni ko'rish uchun B runner'ni boshqa versiya bilan yurgizish imkoni bo'lsa (env/override), u ham tekshiriladi.

## 1. Qurilma reyestri va CLI (FL-C)

| ID | Holat | Kutilgan natija |
|---|---|---|
| FL-C1 | `cli.js add laptop-a` | 32 baytli token faqat shu yerda bir marta chiqadi; `registry.json` da faqat sha256 (token matni fayl va logda yo'q — grep) |
| FL-C2 | `cli.js list` | nom, oxirgi ko'rinish, versiya, revoked; token/hash ko'rinmaydi |
| FL-C3 | bir xil nom bilan qayta `add`; bo'sh / juda uzun / `../` li nom | aniq xato, reyestr buzilmaydi |
| FL-C4 | `revoke laptop-b`, keyin `list` | `revoked_at` qo'yilgan |
| FL-C5 [S] | registry, admin token, runner `fleet.token` fayllari | ruxsat 0600; runner token fayli symlink yoki 0644 bo'lsa — fleet-link ishga tushmaydi (aniq log) |

## 2. Ulanish va jonlilik (FL-L)

| ID | Holat | Kutilgan natija |
|---|---|---|
| FL-L1 [Q] | Hub + A + B ishga tushadi | panelda 2 qurilma, ikkalasi onlayn, versiyalar to'g'ri |
| FL-L2 [Q] | A ni SIGTERM bilan, keyin alohida SIGKILL bilan to'xtatish | ≤ 20 s da panelda oflayn, "oxirgi ko'rinish" to'g'ri; B ga ta'sir yo'q |
| FL-L3 [Q] | A ni qayta yoqish | qo'lda hech narsa qilmasdan onlayn bo'ladi |
| FL-L4 | Hub'ni to'xtatib 2 daqiqadan keyin yoqish | runner'lar qayta ulanadi (1→60 s backoff + jitter: ≤ ~60 s), runner logida bo'ronsimon urinish yo'q |
| FL-L5 | Hub yo'qligida runner ishga tushadi | runner o'zi (UI, WS, owner) odatdagidek ishlaydi, faqat log'da qayta urinishlar |
| FL-L6 | 15 s heartbeat | holat o'zgarmasa ham `last_seen_at` yangilanadi, qurilma oflaynga o'tmaydi |

## 3. Holat (FL-S)

| ID | Holat | Kutilgan natija |
|---|---|---|
| FL-S1 [Q] | Sandbox'da xodim holatini busy → waiting → idle → off qilish (`sandbox.sh`) | panelda ≤ 5 s da ko'rinadi (poll 3 s + debounce 1 s); 10 marta o'lchab max yoziladi |
| FL-S2 | Ofis qo'shish/o'chirish, rol qo'shish | panelda ofis/xodim ro'yxati yangilanadi, eskisi qolib ketmaydi |
| FL-S3 | Ikki runner'da bir xil ofis/rol nomi | hub kaliti `deviceId/agentId` — aralashib ketmaydi |
| FL-S4 | Tez-tez o'zgarish (1 s ichida 10 marta) | debounce: ≤ 2 kadr/s, uzilish yo'q |
| FL-S5 | Cheklovlar: soxta runner'dan > 64 KB kadr, > 2 kadr/s, > 50 ofis yoki > 64 xodim | hub ulanishni uzadi, hub tirik, boshqa qurilmalar ta'sirlanmaydi |
| FL-S6 | Soxta runner'dan noma'lum kadr turi / buzuq JSON | e'tiborsiz + log, hub yiqilmaydi |
| FL-S7 | Hub'dan runner'ga `mint_login` dan boshqa kadr (soxta hub) | runner e'tiborsiz qoldiradi + log |

## 4. Maxfiylik G8 (FL-P)

| ID | Holat | Kutilgan natija |
|---|---|---|
| FL-P1 [Q][S] | Soxta hub barcha kadrlarni yozadi. Sandbox pane'iga noyob belgi (`QA-SENTINEL-<ts>`), `@what` ga, yo'llarga belgi qo'yiladi | kadrlarda belgi, `pane`, terminal matni, `/home/`, `/tmp/` yo'q; faqat hello + fleet-state maydonlari (allowlist) |
| FL-P2 [S] | Haqiqiy hub logi, `GET /fleet/api/*` javoblari | belgi va token/kod yo'q |
| FL-P3 [S] | Bildirishnoma (notif) yozilganda | notif matni kadrga tushmaydi |

## 5. "Kirish" (FL-E)

| ID | Holat | Kutilgan natija |
|---|---|---|
| FL-E1 [Q] | A (`CO_FLEET_ENTER=1`) da "Kirish" → `POST /fleet/api/enter {deviceId, office}` | `{url: enterUrl/?office=X#c=<kod>}`; yangi tab egasi sifatida ochiladi, **X ofisi** tanlangan |
| FL-E2 [Q] | B (sukut) da "Kirish" | rad (403 yoki aniq xato), UI'da tugma o'chiq yoki xabar |
| FL-E3 | `?office=` last-office prefs'dan boshqa ofis; mavjud bo'lmagan ofis | `?office` ustun (fix-office-query); yo'q ofis — xatosiz sukut ofisi |
| FL-E4 [S] | Kodni ikkinchi marta ishlatish; 60 s dan keyin ishlatish | ikkalasi rad |
| FL-E5 | Runner oflayn / javob bermaydi | hub ≤ 5 s da xato qaytaradi, osilmaydi |
| FL-E6 [S] | Kod hub/runner logida, URL query'da | yo'q (faqat fragment'da) |
| FL-E7 | Har "Kirish" | hub audit logida vaqt, device, office |
| FL-E8 [S] | Bayroqsiz runner'ga proxy Host/Origin bilan so'rov (`CO_FLEET_REMOTE_ORIGIN` yo'q) | bugungidek rad (isLocalRequest/isLocalOrigin) |

## 6. Panel auth va brauzer xavfsizligi (FL-A)

| ID | Holat | Kutilgan natija |
|---|---|---|
| FL-A1 [Q][S] | Noto'g'ri token bilan runner ulanishi; tokensiz; token URL'da | rad (401/close), log; ulanish o'rnatilmaydi |
| FL-A2 [Q][S] | Bekor qilingan (revoke) token: yangi ulanish va **mavjud ochiq** ulanish | yangi ulanish rad; ochiq ulanish darhol uziladi (4401, M3) |
| FL-A3 [Q][S] | Cookie'siz `/fleet/api/*` (GET va POST) | 401, ma'lumot yo'q |
| FL-A4 [Q][S] | Begona `Origin`, `Origin`siz POST, `Content-Type: text/plain` POST | 403/415, amal bajarilmaydi |
| FL-A5 [S] | `cli.js login` kodi: bir marta, 60 s | cookie `HttpOnly; SameSite=Strict`, https'da (tls-proxy) `Secure`; kodni qayta ishlatish rad |
| FL-A6 [S] | CSP | `default-src 'self'`, inline skript yo'q, konsolda CSP buzilishi 0 |
| FL-A7 | Logout / cookie muddati 12 soat | muddat o'tgan cookie rad (vaqtni surish imkoni bo'lmasa — unit test ko'riladi) |

## 6a. Security talablari §4a (FL-H)

Hammasi sandbox'da, Tailscale header'lari curl/soxta so'rov bilan qo'lda qo'yiladi; haqiqiy `tailscale serve`ga tegilmaydi. FL-H7 da "bitta token bilan 2 ulanish": kutilgan xulq — eski ulanish uziladi (yoki yangisi rad), qaysi biri bo'lsa ham hub'da device uchun faqat 1 jonli ulanish qoladi va panel holati sakramaydi.

| ID | Holat | Kutilgan natija |
|---|---|---|
| FL-H1 [S] | `cli.js add --enter-url` ga `javascript:`, `http://evil.com`, `https://user@x.ts.net`, `http://10.0.0.5:7850` | rad; faqat `https://*.ts.net[:port]` yoki `http://127.0.0.1\|localhost:port` |
| FL-H2 [S] | Runner `hello` da `enterUrl` yuboradi (soxta runner) | hub e'tiborsiz qoldiradi, "Kirish" URL'i faqat reyestrdagi qiymat |
| FL-H3 [S] | Ofis nomida `"><img onerror>`, `?`, `#`, `&`, bo'shliq | panelda matn sifatida (textContent), URL'da `encodeURIComponent`; yangi tab `noopener` |
| FL-H4 [S] | `CO_FLEET_REMOTE_ORIGIN` bor: `Tailscale-Funnel-Request` bilan; `Tailscale-User-Login` siz; boshqa login; boshqa Host/Origin; `CO_FLEET_OWNER_LOGIN` yo'q; mehmon rejimi yoki 0.0.0.0 | hammasi 403 yoki bayroq ishga tushmaydi; masofadan `POST /owner/code` — 403 |
| FL-H5 [S] | M1: har mint | runner lokal logida (vaqt, office, reqId, kodsiz), ofis UI'da bildirishnoma; 6-mint/daq rad; ro'yxatda yo'q office — rad |
| FL-H6 [S] | M2: fleet kodi bilan olingan cookie | Max-Age 12 soat; egasi tokeni almashtirilsa cookie yaroqsiz |
| FL-H7 [S] | M3: `login` kadri boshqa device'ning reqId'si bilan; bitta token bilan 2 ulanish; auth'siz upgrade (401 + destroy, WS ochilmaydi); 70 KB kadr; ko'p auth'siz ulanishlar | rad / eski ulanish uziladi / limit; hub tirik |
| FL-H8 [S] | Admin: logout'dan keyin eski cookie; login xatolari ketma-ket 20 marta; begona Host; CORS so'rovi | rad / rate-limit / 403 / `Access-Control-Allow-Origin` yo'q |
| FL-H10 [S] | `POST /fleet/api/enter` 1 daqiqada 11 marta (bitta admin sessiyasi) | 11-chi rad (429), hub tirik; daqiqadan keyin yana ishlaydi |
| FL-H9 [S] | Runner → hub `ws://` ni loopback bo'lmagan manzilga | rad (faqat `wss://` yoki loopback) |

**FL-H11 (prod oldidan, alohida band):** haqiqiy `tailscale serve` orqali `Tailscale-User-Login`/`Tailscale-Funnel-Request` header xulqini tasdiqlash — foydalanuvchi "ha"si bilan, jonli 7788/7799 ga tegmasdan. Fleet v0 QA'siga kirmaydi.

## 7. Panel UI (FL-U)

| ID | Holat | Kutilgan natija |
|---|---|---|
| FL-U1 | 0 qurilma; 1 oflayn qurilma | bo'sh holat matni, xato yo'q |
| FL-U2 | Onlayn/oflayn belgisi, oxirgi ko'rinish, versiya, ofis → xodim holatlari | to'g'ri, holat ranglari asosiy UI bilan bir xil (design tokenlari) |
| FL-U3 | Uzun nomlar, 20+ xodim, tor ekran (375 px) | matn sig'adi yoki qisqartiriladi, gorizontal scroll yo'q |
| FL-U4 | Hub to'xtasa panel | "aloqa yo'q" holati, sahifa yiqilmaydi, hub qaytsa o'zi tiklanadi |

## 8. Regress (FL-R)

| ID | Holat | Kutilgan natija |
|---|---|---|
| FL-R1 [Q][R] | `CO_FLEET_HUB_URL` yo'q | `npm test` (test/server, client, protocol, arch, runner) yashil; runner chiquvchi ulanish ochmaydi (`ss -tnp`) |
| FL-R2 [R] | `CO_FLEET_HUB_URL` bor, token fayli yo'q | fleet-link o'chiq, server odatdagidek |
| FL-R3 [R] | Egasi oqimi (owner.js `mintCode` qo'shilgan): tokensiz, `#c=kod`, qayta kod, cookie | o'zgarishsiz (`/tmp/qa-f1/man/flow.js` naqshi) |
| FL-R4 [R] | `build.sh` va `--commercial` natijasi | `hub/fleet` artefaktda yo'q; buildcheck/lockcheck yashil |
| FL-R5 [R] | Oddiy klient `?office=` siz | last-office prefs bugungidek ishlaydi |
| FL-R6 [R] | Mehmon server (7782) | fleet hech narsa o'zgartirmaydi, mehmon `?office=` bilan begona ofisga o'tolmaydi |

## 9. Ochiq savollar (SA'ga)

1. ~~Revoke va ochiq WS~~ — §4a M3 da javob: darhol uziladi.
2. FL-E2: sukutdagi runner'da UI tugma umuman ko'rinadimi yoki bosilganda xato beradimi? (`hello.enter:false` dan.)
3. "Oflayn ≤ 20 s" — heartbeat 15 s bo'lsa, SIGKILL'da (TCP close yo'q) hub qaysi taymer bilan aniqlaydi? QA SIGKILL holatini alohida o'lchaydi.

## 10. Tartib va vaqt

1. Branch'lar alohida kelsa: har biriga o'z qismi (hub → FL-C, FL-A3..A7, FL-U; link → FL-L5, FL-P, FL-R1..R3; ui/query → FL-U, FL-E3, FL-R5). Delta ≤ 15 daq.
2. Uchala branch kelgach integratsiya: FL-R1 avval (portsiz testlar), keyin [Q] qatorlari, keyin qolganlari. Taxminan 60–75 daq; har 10 daqiqada team-lead'ga holat.
3. Natija: dev'ga va SA'ga, bug — darhol dev'ga (team-lead'ga 1 qator).
