# Claude Office refactor — QA hisoboti

Muallif: qa-engineer · Test asosi: `docs/qa/test-plan.md` · Vositalar: `tools/qa/` (sandbox `tmux -L qa-co`, ws-guard).
Har bo'lim oxirida commit va sharoit yozilgan. Raqamlar umumiy noutbukda olingan (load 7–17), shu sabab ±1–2 p.p. shovqin bor.

---

## Reliz A (2026-12-03)

**Xulosa: QABUL.** Critical/High ochiq bug yo'q.
- Ochiq Medium: BUG-P1 (server CPU ≤12 % maqsadi → Reliz B), BUG-P2 (3 xil ofisda 21.8 %, perf-source-batch kelgach qayta test).
- Ochiq Low: SEC-12 (WS proxy/Host sarlavhasi 403 o'rniga 401), build hajmi 13 MB (legacy odamlar hali bor), mehmonga `pane` id'lari ochiq (amallar yopiq — Info).
- Deploy oldidan: `reliz-a` tegidan olingan yakuniy build alohida tekshiriladi (D-bo'limi qayta).

### Tekshirilgan commit'lar
- Brauzer regressi: main `6ddfea9`. Server/SEC/mehmon: main `194a28b` … `421fc5e`. Build: `/tmp/co-build` (14:22) va main `5c3dd4b` build'i.

### Funksional regress (brauzer, headless Chromium, sandbox 12 rol, ws-guard `sandbox: true`) — 26/26

| Test | Natija |
|---|---|
| F-01 ochilish, F-07 `1` drawer ochadi, raqam terminalga ketmaydi (BUG-1) | PASS |
| F-08 servis logi, F-09 Esc (terminal fokusda yopmaydi / tashqarida yopadi) | PASS |
| F-10 ekran ko'zgusi, F-11 terminalga yozish | PASS |
| F-15 task, F-16 tarix, F-17 uyg'otish | PASS |
| F-18 model almashtirish | PASS |
| F-19 bildirishnoma | PASS |
| F-21/22 uzilish va qayta ulanish (ofis + drawer saqlanadi, BUG-2) | PASS |
| F-25 `?demo` | PASS |
| PF-C1 jim 0 fps — yangi sahna (idle, 89 call, 12 agent), legacy sahna; PF-C6 yashirin 0 fps | PASS |
| D-03 tashqi so'rov yo'q, D-04 4xx/5xx yo'q, konsol xatosi yo'q, server stderr toza | PASS |

### Server va protokol

| Test | Natija |
|---|---|
| P-01 hello v2 | PASS |
| P-03 o'zgarishsiz 20 s — `state` 1 ta (ulanishda), keyin 0 | PASS |
| P-14 ETag → 304 | PASS |
| BUG-S1 offices[0] holati olinmasa ham `state` keladi | PASS (fix b5aa28f, qayta test) |

### Server CPU (`tools/qa/srvcpu.js`, 20 s, haqiqiy HOME, 7 jonli ofis, faqat o'qish)

| Holat | baseline `af71e4d` | main `6ddfea9` | Reliz A chegarasi |
|---|---|---|---|
| 0 klient | — | 0.4 % | ≈0 ✅ |
| 1 klient | 19.7 % | **13.8 %** | ≤20 % ✅ (Reliz B: ≤12 %) |
| 3 klient, bir ofis | 49.5 % | **13.9 %** | farq ≤2 p.p. (0.1) ✅ |
| 5 klient, bir ofis | 86.8 % | **14.0 %** | farq ≤2 p.p. (0.2) ✅ |
| 5 klient, 3 xil ofis | — | 21.8 % | BUG-P2 (Medium) |
| 1 klient, yashirin | — | 0.1 % | ≤1 % ✅ |

main: bola jarayonlar 11.3 % (`cpanel-state --all --json` har 1 s), node 2.5 %.

### Xavfsizlik smoke

| Test | Natija |
|---|---|
| SEC-01 begona pane'ga input/watch/fit… | rad, `console.warn` — PASS (baseline'da o'tib ketardi) |
| SEC-02 boshqa ofis pane'i | rad — PASS |
| SEC-03 soxta pane id'lar | rad, server tirik — PASS |
| SEC-04 XFF bilan rate-limit chetlab o'tish | XFF e'tiborsiz, 6-urinish 429 — PASS |
| SEC-06 path traversal, SEC-10 prototip kalitlari | 404 — PASS |
| SEC-07 egasi rejimi faqat 127.0.0.1 | PASS |
| SEC-08 1 MB WS xabar, buzilgan JSON | close 1009, server tirik — PASS |
| SEC-09 mehmon `null`, `Origin: null/x` | 403, server tirik — PASS |
| SEC-11 parallel 15 noto'g'ri login | 14 ta 429 — PASS |
| SEC-12 proxy/Host sarlavhalari | HTTP 403 ✅; WS 401 (403 kutilgan) — Low |
| SEC-13 begona Origin (localhost:5173, evil, null) | WS rad — PASS |
| SEC-15 mehmonga `permission` maydoni | yo'q — PASS |

### Mehmon rejimi

| Test | Natija |
|---|---|
| G-01 parolsiz: `/` login sahifasi, `/src/*`, `/models/*`, `/ws` → 401; login tashqi resurs so'ramaydi | PASS |
| G-02 cookie `HttpOnly; SameSite=Strict`, 303 | PASS |
| G-03 5 xatodan keyin 429, blokda to'g'ri parol ham 429 | PASS |
| G-04 `guestView` (joriy ish qisqartirilgan) | PASS |
| G-05 input/task/model/fit/scroll/watch/open/convos/answer_permission | hammasi rad, pane va model o'zgarmadi, cpanel chaqirilmadi — PASS |
| G-07 mehmonga bildirishnoma yo'q | PASS |
| Mehmon standart holatda 127.0.0.1 da (M8) | PASS |

### Tarqatish (build)

| Test | Natija |
|---|---|
| D-01 build toza papkadan ishga tushadi | PASS |
| D-02/03 index.html → importmap → JS import'lar → CSS → models/styles/vendor: 154/154 lokal 200, tashqi so'rov va CDN yo'q | PASS (`unshare` ruxsat etilmagani uchun tarmoq fizik uzilmadi; resurslar to'liq aylanib chiqildi) |
| PF-L5 hajm | 13 MB (baseline 9.8 MB; modellar 9.5 MB, legacy odamlar bor) — Low |
| Eslatma | `/tmp/co-build` main build'idan farq qilardi (boshqa branch). Yakuniy deploy build'i `reliz-a` tegidan qayta tekshiriladi |

### Bosqichlar davomida topilgan va yopilgan bug'lar

| Bug | Jiddiylik | Egasi | Holat |
|---|---|---|---|
| BUG-1 raqam tugmasi xodimni ochganda raqam terminalga `input` bo'lib ketadi (ruxsat dialogida variantni tanlaydi) | High | frontend | yopildi 507af4b |
| BUG-2 qayta ulanishda `office` qayta yuborilmaydi | High | frontend | yopildi 507af4b |
| BUG-3 test/client 76/77 (visibility dedupe) | Low | frontend | yopildi |
| BUG-S1 offices[0] holati olinmasa hech kimga `state` kelmaydi | High | backend | yopildi b5aa28f |
| BUG-P1 server CPU 13.8 % > 12 % | Medium | backend/cpanel | Reliz B |
| BUG-P2 3 xil ofisda 21.8 % | Medium | backend | perf-source-batch |
| SEC-12 WS 401 o'rniga 403 | Low | backend | mehmon limitlari branch'i |
| `node --test test/server` Node 22'da papka bilan ishlamaydi | Low | backend | yopildi (test/server/index.js) |

### Jarayon hodisalari
- Bitta `1` belgisi jonli `cp-auth-service` team-lead pane'iga tushdi (BUG-1 orqali, Claude uxlab yotgan edi). Belgi o'chirildi. Natijada `tools/qa/ws-guard.js` qo'shildi.
- Umumiy sandbox boshqa birov tomonidan `down` qilindi, sandbox env'li server haqiqiy tmux'ni ko'rdi (kiritish yuborilmagan, guard bloklagan). Natijada sandbox alohida tmux socket katalogiga o'tkazildi, `down` ishlab turgan server bo'lsa rad etadi, sandbox ishlamasa `env` serverni ishga tushirmaydi.

---

## Reliz B (2026-12-03)

**Xulosa: QA O'TDI** (kod `7e89c8d`, main `61544b6`). Critical/High ochiq bug yo'q.
- Ochiq Medium: UI1 (ruxsat paneli qurollanganda tugmalar kengayib siljiydi, DA-1.5), UI2 (panel ko'rinib turganda `3` xodimni almashtiradi, DA-1.9) — team-lead qarori bilan Reliz B'dan keyin.
- Yopildi (Low): `cpanel-state --serve` javob bermasa birinchi state 5 s kechikardi — 0e45783 dan keyin 1.75 s (1.5 s kutish + bir martalik `--all --json`), oddiy holatda 0.24 s; log matni dbc202e da aniqlashtirildi.

### Funksional regress (brauzer, sandbox 12 rol, ws-guard) — 26/26
Reliz A to'plami to'liq (F-01…F-25, PF-C1/C6 yangi va legacy sahna, D-03/04, konsol). Egasi tokeni yoqilgan serverlar uchun `tools/qa/owner.js` (`ownerGoto`).

### Server CPU (`tools/qa/srvcpu.js`, 20 s, haqiqiy HOME, tirik `cpanel-state --serve` bola CPU'si ham hisoblangan)

| Holat | baseline `af71e4d` | Reliz A `6ddfea9` | Reliz B `61544b6` | Chegara |
|---|---|---|---|---|
| 0 klient | — | 0.4 % | 0.1 % | ≈0 ✅ |
| 1 klient | 19.7 % | 13.8 % | **2.5 %** | ≤12 % ✅ |
| 3 klient, bir ofis | 49.5 % | 13.9 % | **2.7 %** | farq ≤2 p.p. ✅ |
| 5 klient, bir ofis | 86.8 % | 14.0 % | **2.4 %** | farq ≤2 p.p. ✅ |
| 5 klient, 3 xil ofis | — | 21.8 % | **5.4 %** | ≤12 % ✅ (BUG-P2 yopildi) |
| 1 klient, yashirin | — | 0.1 % | 0.1 % | ≤1 % ✅ |

Metodika eslatmasi: Reliz B'da `cpanel-state` uzoq yashovchi bola jarayon; uning CPU'si u tugamaguncha `cutime` ga tushmaydi. srvcpu.js tirik avlodlarni alohida qo'shadi (`0a03f97`).

### Sahna
| Test | Natija |
|---|---|
| PF-C1 jim 0 fps (WebGL draw'lar to'xtaydi; `stats()` = idle/0, fix 19dad26) | PASS |
| Bitta canvas (yangi va `?scene=legacy`) | PASS |
| idle → busy 0.5 s ichida uyg'onadi, busy → off yana 0 fps | PASS |

### Ruxsat paneli (sandbox fixture: `sandbox.sh permission`, `keys`)
| Test | Natija |
|---|---|
| Detektor fixture'dan `permission` beradi (id, type, variantlar) | PASS |
| SEC-14 auto-mode varianti → `err:"choice"`, pane'ga hech narsa | PASS |
| M7 "Ha, doim" tasdiqsiz → `err:"choice"`; tasdiq bilan → `confirm:"always"`, pane'ga aynan "2" | PASS |
| DA-1.1/1.2/1.3/1.4/1.7, SEC-16 (500 ms himoya, Enter/Space/`2` tasdiqlamaydi, Esc va 6 s bekor qiladi) | PASS |
| DA-1.5 qurollanganda tugmalar siljimaydi | FAIL — UI1 (Medium) |
| DA-1.9 panel ko'rinib turganda `1–3` xodim almashtirmaydi | FAIL — UI2 (Medium) |
| Audit log (sandbox HOME) | PASS |

### Mehmon
| Test | Natija |
|---|---|
| `OFFICE_GUEST_OFFICES` = bitta ofis: faqat u ko'rinadi, branch/dir bo'sh, boshqa ofisga o'tish rad, WS kadrlarida boshqa nom yo'q | PASS |
| Berilmagan: offices=[], office=null | PASS |
| Noto'g'ri nomlar bitta ogohlantirish bilan tashlanadi | PASS |
| guestShare faqat egasiga (0.6 s da yangilanadi, ortiqcha maydonlar o'tmaydi, buzilgan fayl → null); mehmonda yo'q | PASS |

### Deploy (reliz-a.1, 7788)
- Build: 154/154 resurs lokal, tashqi so'rov yo'q.
- Jonli 7788 faqat ko'rish smoke'i (ws-guard live): 1 canvas, tablar, drawer ochildi/yopildi, idle 0 draw/s, konsol/4xx yo'q; faqat hello+watch yuborildi — PASS.

### QA vositalari bo'yicha o'zgarishlar (Reliz B davomida)
- Har jamoa uchun alohida sandbox (`QA_SANDBOX_ROOT`, `QA_TMUX_SOCK`), `down` ishlab turgan serverni himoya qiladi, `env` sandbox'siz serverni ishga tushirmaydi.
- `sandbox.sh permission/keys` — Claude'siz ruxsat dialoglari.
- `owner.js` — egasi tokeni; shim `--serve` ni qo'llaydi; srvcpu tirik bolalarni sanaydi.
