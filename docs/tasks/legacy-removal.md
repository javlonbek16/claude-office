# Eski 3D sahnani olib tashlash — tayyorgarlik

> 2026-12-03 · branch `docs-legacy-removal` (main 9980a6e) · faqat tayyorgarlik: `public/`, `server/`, `build.sh` o'zgarmagan.
> **Yakuniy ro'yxatni system-architect tasdiqlaydi.** Pastdagi ro'yxat — graf natijasi, qaror emas.

## 1. Boshlash shartlari (hammasi bajarilishi kerak)

1. Reliz A (`reliz-a.1`) jonli nusxada **kamida 1 kun** ishlagan va bu vaqtda eski sahnaga fallback bo'lmagan.
2. TA-1 startup branch'i va fe Reliz B UI branch'lari main'ga merge qilingan (graf o'shandan keyin qayta ishga tushiriladi).
3. Jonli log/konsolda `[scene] yangi sahna yuklanmadi` ogohlantirishi yo'q.

Olib tashlash — bitta branch'da, bitta PR.

## 2. Usul

Mezon: `public/` dagi fayl **faqat faol kirish nuqtalaridan erishilmasa** o'chiriladi.

Skript `tools/legacy-graph.cjs` (faqat fs o'qiydi, bog'liqliksiz):
- **Kirish nuqtalari:** build.sh tarqatadigan `public/*.html` (hozir faqat `index.html`), `server/login.html`, `server/owner.html`, `server/*.js` dagi `"/styles/…"` kabi public yo'llar (`auth.js` PREAUTH).
- **Dev sahifalar kirish emas:** `public/ui-dev.html`, `public/ui-dev-permit.html` (+ `src/ui3/dev/`) — build.sh ularni o'chiradi; ular alohida "dev" graf sifatida ko'rsatiladi.
- **Chetlar:** `<script src>`, importmap (`three` → `vendor/three/…` → `server/config.js` `THREE_FILES` kaliti), inline module, `<link>`/`<use>`/`<img>`, CSS `url()`/`@import`, statik `import`/`export … from`, `import("…")`, JS satrlaridagi asset URL'lar (`.glb .json .svg .woff2 …`), yuklangan JSON ichidagi URL'lar. three ichidagi o'zaro import'lar ham URL bo'yicha kuzatiladi.
- **Shablon URL'lar** (`${base}${n}.glb`) `BASE_HINTS` jadvali orqali hal qilinadi; har hint uchun manbada dalil satri tekshiriladi (masalan `new.js` da `` `${assetsBase}humans/` ``). Dalil yo'qolsa — xato, natijaga ishonilmaydi.
- **Ikki rejim:** `full` — hamma chet; `active` — `scene/legacy/` ga olib boruvchi chetlar chiqarilgan. Hozir chiqarilgan chet bitta: `src/scene/index.js:2` `"./legacy/adapter.js"` (`?scene=legacy` va yangi sahna yuklanmasa fallback).
- **Grep fallback:** har nomzod faol fayllarda va `server/` da satr sifatida (yo'l bo'yicha hal qilib) qidiriladi; topilsa — chiqish kodi 1. Chiqarilgan legacy import satri hisobga olinmaydi.

Qayta ishga tushirish:
```
node tools/legacy-graph.cjs                       # jadval
node tools/legacy-graph.cjs --json                # JSON (stdout)
node tools/legacy-graph.cjs --out /tmp/lg.json    # jadval + JSON faylga
node tools/legacy-graph.cjs --three-dir /tmp/co-build-reliz-a1/node_modules/three   # node_modules/three o'qilmasa — build'dagi nusxa
```
Olib tashlangandan keyin kutilgan natija: chiqarilgan chet 0, "faqat legacy" nomzod 0, THREE_FILES'da "legacy/unused" 0, chiqish kodi 0.

2026-12-03 natijasi: active 135 tugun, full 143, chiqish kodi 0 (grep fallback toza, hal bo'lmagan dinamik import yo'q).

## 3. Nomzodlar

### 3.1 JS modullar — 149.2 KB
| Fayl | Hajm | Nega erishilmaydi |
|---|---|---|
| `public/src/scene/legacy/adapter.js` | 2.8 KB | faqat `scene/index.js` → chiqarilgan chet (`?scene=legacy` / fallback) |
| `public/src/scene/legacy/office3d.js` | 117.2 KB | faqat `adapter.js` dan |
| `public/src/scene/legacy/humans.js` | 29.2 KB | faqat `office3d.js` dan |

### 3.2 Modellar (GLB) — 7.46 MB
| Fayl | Hajm | Nega |
|---|---|---|
| `public/models/anims.glb` | 4.92 MB | faqat `legacy/humans.js` (`${base}${n}.glb`, base `models/`) |
| `public/models/female.glb` | 888.6 KB | shunday |
| `public/models/male.glb` | 830.7 KB | shunday |
| `public/models/hair.glb` | 828.3 KB | shunday |
| `public/models/LICENSE.txt` | 0.3 KB | papkadagi qolgan 4 fayl faqat legacy; matn `models/humans/LICENSE.txt` da bor |

Eslatma: yangi `characters/humans.js` ham `"male"`, `"female"`, `"hair"`, `"anims"` nomlarini ishlatadi, lekin base `models/humans/` (`new.js` `humansBase`). Skript buni "ehtimoliy dinamik nom" sifatida ko'rsatadi, xato emas.

### 3.3 Teksturalar
Yo'q: `public/` da alohida tekstura fayli yo'q (odamlar teksturasi GLB ichida, pol/devor — canvas).

### 3.4 Boshqa
Legacy bilan bog'liq boshqa fayl yo'q. `public/office.css` dagi `.labels3d` yangi sahna ham ishlatadi (`index.html`).

### 3.5 THREE_FILES (`server/config.js`) — 55.2 KB
| Kalit | Hajm | Holat | config.js |
|---|---|---|---|
| `addons/renderers/CSS2DRenderer.js` | 4.7 KB | faqat legacy (`office3d.js`) | 47-qator |
| `addons/postprocessing/GTAOPass.js` | 16.6 KB | **hech kim import qilmaydi** | 58 |
| `addons/shaders/GTAOShader.js` | 13.0 KB | hech kim | 61 |
| `addons/shaders/PoissonDenoiseShader.js` | 6.6 KB | hech kim | 62 |
| `addons/math/SimplexNoise.js` | 14.4 KB | hech kim | 64 |

Qolgan 19 kalit faol va §6 ro'yxatiga to'liq mos.

### 3.6 build.sh
O'zgartirish kerak emas: three fayllari ro'yxati `THREE_FILES` dan o'qiladi (qattiq yozilgan yo'l yo'q), legacy yo'llar yo'q. `THREE_FILES` qisqarsa build o'zi kichrayadi, `tools/buildcheck.cjs` ham shu ro'yxat bo'yicha tekshiradi.

### 3.7 Server kodi
Faqat `server/config.js` dagi yuqoridagi 5 qator. `server/http.js` three'ni whitelist bo'yicha beradi — o'zgarmaydi. Testlar (`test/server/http.test.js`) soxta `threeFiles` ishlatadi, `test/client` sahnani import qilmaydi — ta'sir yo'q.

## 4. Tasdiq kerak

**TA-1 (qaysi GLB'lar hali kerak):**
- `public/models/furniture/` dagi **24 ta GLB (106.3 KB)** hech qayerdan yuklanmaydi: `furniture.js` `MODELS` ro'yxatida yo'q, faqat `catalog.json` da metama'lumot sifatida bor. Legacy emas, lekin ishlatilmaydi. Ro'yxat: benchCushion, bookcaseClosed, bookcaseClosedDoors, cardboardBoxOpen, chair, chairRounded, coatRack, deskCorner, kitchenBarEnd, kitchenCabinetDrawer, kitchenCabinetUpper, kitchenFridgeSmall, kitchenMicrowave, kitchenSink, loungeSofaCorner, loungeSofaLong, pillowLong, radio, sideTable, sideTableDrawers, speaker, stoolBarSquare, tableCoffeeGlass, tableCross. Qaror: qoldirish (kelajakdagi zona/props uchun) yoki pipeline'dan chiqarish. Tavsiya: legacy PR'ga qo'shmaslik.
- `tools/assets/preview/compare.html` (`?mode=legacy`, `&anims=raw` → `/public/models/anims.glb`, `/public/humans.js`) va `proto-legacy.html`, `prototype/scene.js` eski yo'llarga tayanadi (`/public/humans.js` 2-bosqichdan beri yo'q). Tarqatishga kirmaydi; xom manba `tools/assets/src/humans/` ga yo'naltirish yoki o'chirish — TA-1.

**fe-1 (UI fayllari):**
- `public/src/ui3/permit.js` (23.9 KB) va `public/styles/permit.css` (3.1 KB) faqat `ui-dev-permit.html` dan erishiladi, lekin tarqatiladi. Bu Reliz B UI (hali `main.js` ga ulanmagan) — **o'chirilmaydi**, Reliz B merge'dan keyin graf qayta ishga tushirilsa faol bo'lishi kerak.
- `scene/index.js` dagi yangi xabar matni va ko'rinishi (5-bo'lim).

## 5. build-additions.md §6 bilan farq

| §6 da | Graf |
|---|---|
| `public/humans.js`, `public/office3d.js` | Endi `public/src/scene/legacy/{humans,office3d}.js` (2-bosqichda ko'chirilgan) + §6 da yo'q `legacy/adapter.js` |
| `public/models/{male,female,hair,anims}.glb`, `models/LICENSE.txt` | Mos (faqat legacy) |
| GTAO, GTAOShader, PoissonDenoise, SimplexNoise — "faqat eski office3d.js ishlatardi" | Endi **eski sahna ham ishlatmaydi** (office3d.js: "GTAO yo'q, 2026-12-03"). Legacy'ni kutmasdan ham chiqarish mumkin |
| CSS2DRenderer — faqat legacy | Mos |
| build.sh `for f in …` ro'yxatini almashtirish | Eskirgan: build.sh endi `THREE_FILES` dan o'qiydi; faqat `server/config.js` o'zgaradi |
| `prototype/` — ixtiyoriy | Graf `public/` dan tashqarini baholamaydi; tarqatishga kirmaydi |
| — | §6 da yo'q: 24 ta ishlatilmaydigan mebel GLB (TA-1), dev-only `permit.js`/`permit.css` (fe-1, saqlanadi) |

§6 ro'yxatidagi biror fayl graf bo'yicha faol emas — teskari ziddiyat yo'q.

## 6. Rejalashtirilgan kod o'zgarishlari (keyingi branch)

1. **`public/src/scene/index.js`:** `createLegacyScene` import'i va `?scene=legacy` tarmog'i olib tashlanadi. `import("./new.js")` xato bersa eski sahna o'rniga `container` ichida "Sahna yuklanmadi — sahifani yangilang" xabari ko'rsatiladi va `error` hodisasi (`stage: "init"`) yuboriladi; fasad (`createDeferredScene`) xuddi shunday sinxron qaytadi, chaqiruvlar no-op bo'ladi. Fayl boshidagi va JSDoc'dagi legacy eslatmalari yangilanadi. Xabar ko'rinishini fe-1 tasdiqlaydi (`main.js` dagi WebGL toast'i bilan takrorlanmasin).
2. **O'chiriladi:** `public/src/scene/legacy/` (3 fayl), `public/models/{male,female,hair,anims}.glb`, `public/models/LICENSE.txt`.
3. **`server/config.js` THREE_FILES:** 5 kalit olib tashlanadi (CSS2DRenderer, GTAOPass, GTAOShader, PoissonDenoiseShader, SimplexNoise). `http.js` va `build.sh` o'zgarmaydi.
4. **Tekshiruv:** `node tools/legacy-graph.cjs` (natija 2-bo'limdagidek toza), `node tools/buildcheck.cjs <build>`, testlar, `?scene=legacy` endi oddiy yangi sahnani ochadi.
5. **Yondosh (ixtiyoriy, alohida commit):** `tools/qa/measure.js` dagi `window.__office3d` tarmog'i, `tools/deploy.sh` 21-qator izohi, `docs/build-additions.md` §6 va `docs/architecture.md` legacy eslatmalari.

## 7. Hajm

| | Oldin | Keyin (legacy) | + 24 mebel GLB |
|---|---|---|---|
| `public/` (tarqatiladigan, dev sahifalarsiz) | 10.43 MB | 2.82 MB | 2.71 MB |
| THREE_FILES (24 → 19 fayl) | 1.63 MB | 1.57 MB | 1.57 MB |
| **public + three** | **12.06 MB** | **4.39 MB** (−7.67 MB) | 4.28 MB |
| Butun build (`/tmp/co-build-reliz-a1`, server + ws + xterm bilan) | 12.79 MB (~13 MB) | ≈ 5.12 MB | ≈ 5.02 MB |

Build qatori — taxmin: reliz-a1 build'idan graf hisoblagan baytlar ayirilgan (o'sha build'dagi kod hozirgi main'dan biroz farq qiladi).
