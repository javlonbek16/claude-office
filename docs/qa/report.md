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

## Reliz B

Rejalashtirilgan: yangi sahna budjeti (PF-C/PF-L, SC-*), ruxsat paneli (SEC-14, SEC-16), kun/kech, owner token (`tools/qa` moslanadi), BUG-P1/P2 qayta o'lchovi.
