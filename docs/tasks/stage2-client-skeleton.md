# 2-bosqich: klient skeleti (ES modullar, store, eski sahna adapter orqali)

- Kim uchun: **frontend-developer**.
- Hajm: ~2–3 kun.
- Asos: `docs/architecture.md` §1.2, §1.5, §3.1–3.5, §4.
- Holat: tasdiqlangan ("bundler yo'q, importmap" va protokol v2 — team-lead, 2026-12-03). Ish foydalanuvchi "boshla" degandan keyin boshlanadi. 1-bosqich (server) bilan parallel ketadi.

## Maqsad

Ko'rinishni **o'zgartirmasdan** klientni toza modul tuzilmasiga o'tkazish:

- **UI qatlami:** store + event bus + `net/ws` + `ui/*` komponentlari.
- **Sahna:** `createScene` kontrakti (§3.4) orqali ulanadi.
- **Eski 3D sahna:** adapter ichida yashaydi, render-on-demand oladi.
- **2D piksel rejim:** butunlay o'chiriladi.

Shundan keyin 3-bosqich (yangi UI) va 4-bosqich (yangi sahna) bir-biriga xalal bermay parallel ishlay oladi.

## Hozirgi raqamlar

O'lchov sanasi 2026-12-03, vosita `tools/perf/measure.js`, ofisda 12 xodim.

| Holat | fps | Main thread | Renderer jarayoni | GPU jarayoni | Draw call/kadr |
|---|---|---|---|---|---|
| Jim | 24 | 68 % | ~107 % | ~101 % | 4174 |
| Faol (AO yoqilgan) | 49 | — | — | — | — |
| Faol (AO o'chirilgan) | 54 | — | — | — | 2082 |

## Tegadigan fayllar

- `public/index.html`:
  - qobiq va importmap qoladi;
  - `office.js` va `office3d.js` skriptlari o'rniga bitta `<script type="module" src="src/main.js">` qo'yiladi;
  - `#scene` canvas (2D), `#overlay` va `#btn-view` olib tashlanadi.
- Yangi papka `public/src/`:
  - `main.js`;
  - `core/{store,bus,format,roles,prefs}.js`;
  - `net/{ws,protocol}.js`;
  - `ui/{topbar,sheet,terminal,notify,modal-open,labels,hud}.js` (hozirgi drawer `sheet.js` nomi bilan, ko'rinishi o'zgarmaydi);
  - `scene/index.js` — kontrakt fasadi va JSDoc typedef'lar.
- `public/src/scene/legacy/` — `git mv` bilan ko'chiriladi:
  - `public/office3d.js` → `scene/legacy/office3d.js`;
  - `public/humans.js` → `scene/legacy/humans.js`;
  - `adapter.js` yangi yoziladi.
  - Ko'chirishda git tarixi saqlanishi kerak.
- `public/office.js` — mazmuni modullarga ko'chirilgach **o'chiriladi**.
- `public/office.css`:
  - 2D qoidalari olib tashlanadi: `#scene`, `#overlay`, `.tag`, `.bubble`, `.chips`, `.htag`, `image-rendering`;
  - qolgani o'zgarmaydi. Yangi dizayn 3-bosqichda keladi.
- `test/client/*.test.js` — sof modullar uchun `node:test`: store, prefs, `net/ws` dispatch (fake WebSocket bilan), format, roles.

## Ish joyi va port
- Alohida git worktree va branch: `git worktree add ../claude-office-stage2 -b stage2-client`.
- Portlar: **7795 — 2-bosqich**. Band portlar: 7802 (1-bosqich), **7799 va 7788 taqiqlangan** (§6.1), 7796 (mockup), 7790 (prototip), 7788 (ishlab turgan nusxa).

## Keyingi bosqichga tayyorlik (3-bosqich, `design/handoff-frontend.md`)
- Modul nomlari handoff'ning §2 bo'limiga mos.
- 3-bosqichda quyidagilar qo'shiladi:
  - `ui/empty.js`, `ui/guestcard.js`, `ui/tooltip.js`;
  - `core/strings.js` — UI matnlari bitta joyda;
  - `public/styles/*`, `public/icons.svg`.
- 2-bosqichda bularni yaratish shart emas. Lekin `#empty` va mehmon izohini alohida funksiyaga ajratib qo'ying.
- Shriftlar (`styles/fonts.css`, `vendor/fonts/`) foydalanuvchi qaroridan keyin ulanadi.

## Tegmaslik kerak (parallel ish bor)

- `server.js`, `server/**`, `build.sh` — 1-bosqich (backend-developer).
- `design/**` — ui-ux-designer.
- `prototype/**` — technical-artist.
- `docs/architecture.md`.
- `public/models/**`.
- `public/src/scene/` ichida faqat `index.js` va `legacy/` sizniki. Yangi sahna fayllari 4-bosqichda technical-artist tomonidan qo'shiladi.
- Ishlab turgan nusxa (7788).

## Talablar

### 1. Kompozitsiya va holat

**`main.js`** — yagona joy, u store, ws, ui va scene'ni bir-biriga ulaydi. `window.*` global o'zgaruvchilari bo'lmaydi. Istisno: debug uchun `window.__office = { store, scene }`, faqat `?debug` parametri bilan.

**`core/store.js`** (~60 qator, kutubxonasiz):

- API: `get()`, `set(patch)`, `subscribe(selector, cb, eq?)`.
- `cb` faqat selector natijasi o'zgarganda chaqiriladi.
- Agentlar normalizatsiya qilinadi: kelgan agent mazmuni avvalgisi bilan bir xil bo'lsa, **eski obyekt qaytariladi**. Shunda `prev === next` tekshiruvi ishlaydi.
- Holat shakli: `{ conn, guest, offices, office, current, notifs, readIds, ui }`.

**`core/bus.js`** — `on`/`emit`. Hodisalar: `select`, `open-agent`, `open-rack`, `close-sheet`, `toast`.

**`core/prefs.js`** — localStorage o'qish/yozish. Mavjud kalitlar foydalanuvchida saqlangani uchun nomlari **o'zgarmaydi**:

| Kalit | Nima uchun |
|---|---|
| `claude-office-task-history` | task tarixi |
| `claude-office-notif-read` | o'qilgan bildirishnomalar |
| `claude-office-ao` | `"0"` bo'lsa → `quality: 'med'` |

Qo'shimcha talablar:

- Yangi kalit: `claude-office-quality`. Standart qiymati `'med'`, ya'ni AO o'chiq.
- `claude-office-view` kaliti ishlatilmaydi va o'chiriladi.
- Store'ning `ui` bo'limi prefs'dan to'ldiriladi. Sheet snap qiymati va rail holati 3-bosqichda shu yerga qo'shiladi.

**`core/roles.js`** — `TMUX_COLORS`, `HELPER_COLORS`, `SHORT`, `ALIAS` yagona manbada turadi. Sahnaga rang hex ko'rinishida tayyor holda beriladi.

### 2. `net/ws.js`

- **Reconnect:** backoff bilan, 1.5 s dan boshlab 10 s gacha. Ulanish holati `store.conn` ga yoziladi.
- **Ochilganda:** `{t:"hello", v:2}` yuboriladi. Joriy pane ochiq bo'lsa, `watch` qayta yuboriladi.
- **Tabni yashirish:** `document.visibilitychange` bo'lganda `{t:"visibility", hidden}` yuboriladi.
- **Kelgan xabarlar** turiga qarab dispatch qilinadi:

| Xabar | Ishlov |
|---|---|
| `state` | store'ga yoziladi |
| `notifs` (to'liq ro'yxat) | v1 server bilan ham ishlaydi |
| `notif-add` (faqat yangilari) | v2 server bilan ishlaydi |
| `screen` | to'g'ridan-to'g'ri `ui/terminal.js` ga beriladi, store orqali **emas** (tez yo'l) |
| `model-result`, `convos`, `opened`, `toast` | tegishli ishlov |

- **Moslik:** klient eski (v1) serverda ham ishlashi shart. Eski server `hello`/`visibility` xabarlarini e'tiborsiz qoldiradi, `notif-add` esa umuman kelmaydi.

### 3. UI (ko'rinish o'zgarmaydi)

Hozirgi xulq `office.js` dan komponentlarga ko'chiriladi. Har bir komponent `mount(el, { store, bus, ws })` funksiyasini eksport qiladi.

- **`topbar`:**
  - ofislar ro'yxati, branch, tokenlar, qo'ng'iroqcha, mehmon belgisi;
  - ofis tugmalari faqat `offices` yoki joriy ofis o'zgarganda qayta quriladi.
- **`sheet`** (hozirgi drawer):
  - sarlavha: holat, model select, tokenlar va ularning tooltipi, kattalashtirish, yopish;
  - task formasi va ↑/↓ tarix;
  - sarlavha faqat joriy agent obyekti o'zgarganda yangilanadi.
- **`terminal`:** xterm ko'zgusi. `fitTerm`, `requestFit`, selection-copy, wheel→scroll, `charSize` keshi — **mantiq aynan saqlanadi**.
- **`notify`:** toast, beep, bildirishnomalar paneli, o'qilgan/o'qilmagan holati, boshqa ofisdagi xodimni ochish (`pendingOpen`).
- **`modal-open`:** papka tanlash, suhbatlar ro'yxati, ochish.
- **`labels`:**
  - xodim yorlig'i va pufakchasi DOM elementlarini UI yaratadi va `scene.attachLabel(role, el, {anchor})` orqali sahnaga beradi;
  - matn diff bilan yangilanadi (`textContent` faqat o'zgarganda). `innerHTML=""` bilan har soniya qayta qurish **yo'q**;
  - rack yorlig'i ham shu tartibda ishlaydi.
- **`hud`:** kamera tugmalari va yordam matni. Hozir office3d ichida bo'lsa, adapter orqali chaqiriladi.
- **Klaviatura:** 1..0 xodimni ochadi, Esc yopadi.
- **`?demo` rejimi:** saqlanadi, QA uchun kerak.

### 4. Sahna fasadi va eski sahna adapteri

**`scene/index.js`:**

- Barcha typedef'lar (Snapshot, Agent, Service, Target, hodisalar) va `createScene` eksporti shu yerda.
- Hozircha `createScene` legacy adapterni qaytaradi.
- 4-bosqichda `?scene=new` flag'i qo'shiladi. Bu ish technical-artist bilan birga qilinadi.

**`scene/legacy/adapter.js`** — `office3d.js` ni §3.4 kontraktiga o'raydi:

- **Kontrakt metodlari:** `setOffice`, `focus`, `resize`, `setQuality`, `invalidate`, `dispose`, `attachLabel`/`detachLabel`, `projectToScreen`, `on` (`select`, `hover`, `ready`, `view`), `stats()`.
- **`window` bog'liqligini olib tashlash:**
  - `office3d.js` ichidagi `window.officeApi`, `window.setView3d` va `window.__office3d` olib tashlanadi;
  - kerakli funksiyalar (fmtTok, rang jadvallari) parametr sifatida beriladi;
  - xodim bosilganda `openAgent` emas, `select` hodisasi chiqariladi.
- **Yorliqlar:** `attachLabel` mavjud CSS2D mexanizmi orqali ishlaydi — UI bergan `el` `CSS2DObject` ga o'raladi. Yorliqlar qatlami (`labelLayer`) UI'dan beriladi.
- **Bo'sh ofis:** ofisda xodim yo'q holatida `#empty` UI'da ko'rsatiladi. Sahna faqat bo'sh xonani chizadi.

### 5. Render-on-demand va arzon tezlashtirishlar (faqat legacy sahnada)

**Kadr rejimlari:**

| Rejim | Qachon | fps |
|---|---|---|
| `interactive` | kamera tween, OrbitControls damping yoki kursor harakati | 60 |
| `ambient` | birorta xodim yuryapti / busy animatsiyada, konvert uchyapti, pong yoki TV o'ynayapti | 30 |
| `idle` | yuqoridagilardan hech biri yo'q | **0** — rAF so'ralmaydi, faqat `invalidate()` uyg'otadi |

- `invalidate()` quyidagilardan keyin chaqiriladi: `setOffice`, `resize`, hover o'zgarishi, `focus`, soat daqiqasi o'zgarishi.
- `document.hidden` bo'lsa kadr chizilmaydi.

**Quality:**

- GTAO hech qaysi sifatda yo'q (2026-12-03 qarori): eski sahnadan GTAO pass'i olib tashlanadi. EffectComposer faqat GTAO uchun ishlatilgan bo'lsa, u ham olib tashlanadi (rang va tone mapping o'zgarmasligi kerak).
- `low` — pixelRatio 1, shadowMap 1024, PCFShadowMap.
- `med` (standart) — pixelRatio min(dpr, 1.5), shadowMap 2048, PCFSoftShadowMap.
- `high` — pixelRatio min(dpr, 2), shadowMap 2048, PCFSoftShadowMap (hozirgi ko'rinish). 1x ekranda med va high bir xil.

**Arzon tuzatishlar:**

- **Vivеска:** `signTex.redraw` faqat `repo` o'zgarganda chaqiriladi (hozir har soniya chaqirilyapti).
- **Kunduzgi chiroqlar:** kunduzi 12 ta PointLight `visible=false` qilinadi.
  - Kun/tun almashganda shader bir marta qayta kompilyatsiya qilinadi — bu qabul qilinadi.
- **Ekran teksturalari:** canvas ekranlar (monitor, TV, arkada) faqat `ambient` yoki `interactive` rejimdagi kadrlarda va ~4 Hz da yangilanadi, ya'ni hozirgidek.
- **`stats()`** quyidagilarni qaytaradi: `fps`, `calls`, `tris`, `frameMs`, `mode`. Qiymatlar `renderer.info` dan olinadi.

**Chegara:** eski sahnaga bundan ortiq vaqt sarflanmaydi. Uning o'rniga 4-bosqichda yangi sahna keladi.

## Qabul mezonlari

1. **Global o'zgaruvchilar:** `grep -rn "window\.\(officeApi\|setView3d\|__office3d\)" public` hech narsa topmaydi. 2D kod (`drawRoom`, `drawPerson`, `#scene`) qolmagan.
2. **Funksional regress yo'q.** Mehmon rejimidan tashqari QA ro'yxati `docs/tasks/stage1-server.md` qabul mezonlarining 1-bandi bilan bir xil. Qo'shimcha tekshiriladiganlar:
   - xodimni sahnadan yoki yorlig'idan ochish;
   - kamera fokus;
   - rack menyusi;
   - `?demo` rejimi;
   - qayta ulanish (serverni to'xtatib, qayta yoqish).
3. **Mehmon rejimi:** sahna va yorliqlar ko'rinadi, terminal va boshqaruv yopiq.
4. **O'lchovlar** (`tools/qa/measure.js` — WebGL'dan draw call sanaydi, `__office3d`/`setView3d`'ga bog'liq emas; ofisda 12 xodim, `quality=med`):

| Holat | Talab |
|---|---|
| Jim, barcha xodimlar off yoki o'tirgan idle, kamera turibdi | rendered fps **0**, renderer jarayoni CPU < 5 % |
| Jim, kimdir busy | ~30 fps, main thread < 60 % (hozir 68 % / 24 fps) |
| Faol (kursor harakati) | ≥ 55 fps |
| Draw call | ~2100 atrofida qoladi — bu normal, asosiy kamaytirish 4-bosqichda |
| `document.hidden` | 0 fps |
| `state` yangilanishi | o'rtacha ≤ 0.5 ms, long task yo'q |

   - `measure.js` "jim" senariysida 0 fps holatini ko'rsatish uchun `?demo` yoki xodimlari off bo'lgan ofis ishlatiladi.
5. **Unit testlar:** `node --test test/client` yashil.
6. **Eski server bilan moslik:** klient v1 serverda (hozirgi `server.js`) ham, v2 serverda (1-bosqich) ham ishlaydi.

## Tekshirish usuli

- **Ishga tushirish:** `OFFICE_PORT=7795 node server.js`. Server 1-bosqich tugaguncha eski, keyin yangi bo'ladi.
- **Brauzer:** Chrome'da `http://127.0.0.1:7795/`, `?demo` va `?debug` (`stats()` konsolda).
- **O'lchovlar:** `tools/qa/` (qa-engineer, `qa-tools` branch'i main'ga merge qilingach). `tools/perf/measure.js` stage2'dan keyin ishlamaydi, chunki `__office3d`'ga bog'langan. Bir vaqtda bitta o'lchov, oldin `uptime` bilan yuk tekshiriladi (load ≤ 16).
- **QA'ga topshirish:** oldin/keyin jadvali, qisqa video yoki screenshot (ko'rinish o'zgarmaganini tasdiqlash uchun) va diff tavsifi.

## Scope'dan tashqari

- Yangi dizayn: tokens, roster, banner, sheet snap — 3-bosqich.
- Yangi sahna, meshopt, instancing — 4-bosqich.
- `build.sh` o'zgarishlari — 5-bosqich. `public/` butunligicha nusxalanadi, shuning uchun hozircha o'zgarish kerak emas.
- Ruxsat paneli.
