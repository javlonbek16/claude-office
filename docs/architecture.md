# Claude Office — arxitektura auditi va maqsadli arxitektura

Muallif: system-architect · Sana: 2026-12-03 · Holat: **Phase 0 (faqat tahlil). Foydalanuvchi tasdiqlashi kutilmoqda.**
Baseline: git `af71e4d` (main). Rollback qilish uchun: `git checkout af71e4d -- .`

Kelishilganlar: sahna API kontrakti technical-artist bilan (§3.4), UI chegaralari ui-ux-designer bilan (§3.5).
Foydalanuvchi qarori (Javlonbek): 3D sahna va butun HTML UI yangi dizaynga o'tadi, 2D piksel rejim olib tashlanadi, ilova tezroq ishlashi kerak.

---

## 1. Hozirgi holat

### 1.1 Tarkibi

| Fayl | Qator | Vazifasi |
|---|---|---|
| `server.js` | 528 | Bitta faylda: HTTP statik server, mehmon rejimi (parol, cookie), WebSocket, tmux/cpanel so'rovlari, ekran ko'zgusi, model almashtirish, ofis ochish, bildirishnomalar |
| `public/office.js` | 952 | Klassik skript (modul emas). 2D piksel sahna, holat (`office`, `offices`, `current`), drawer, xterm ko'zgusi, modal, bildirishnomalar, WS, klaviatura |
| `public/office3d.js` | 2189 | ES modul. three.js izometrik sahna. Geometriya, teksturalar (canvas'da chiziladi), xodimlar xulqi (yurish, ping-pong, o'yinlar), kamera, yorliqlar (CSS2D) |
| `public/humans.js` | 543 | GLB odamlar: yuklash, ishga tushganda mesh'ni qayta ishlash (kiyim, silliqlash), animatsiya, IK |
| `public/office.css` | 154 | Hammasi bitta faylda: 2D, 3D va mehmon rejimi uslublari |
| `public/models/*.glb` | 7.2 MB | Quaternius CC0: anims 4.9 MB, male/female/hair taxminan 0.8 MB'dan |
| `build.sh` | — | node_modules'dan kerakli fayllarni nusxalaydi (bundler yo'q). Natija: 9.8 MB |

"pty" yo'q: terminal haqiqiy pty emas. Server `tmux capture-pane` ni so'rov orqali o'qiydi (polling), klaviaturani esa `send-keys -H` bilan yuboradi.

### 1.2 Modul chegaralari va global holat

- Modullar bir-biriga `window` orqali bog'langan. `office.js` `window.officeApi` ni (openAgent, openRack, closeDrawer, fmtTok, toast, rang jadvallari) va `window.setView3d` ni e'lon qiladi. `office3d.js` ulardan import vaqtida foydalanadi (`const api = window.officeApi`), shuning uchun skriptlarning yuklanish tartibi muhim.
- `window.__office3d` debug uchun ochiq va ichki obyektlarni ko'rsatadi.
- Holat bitta joyda saqlanmaydi. `office` o'zgaruvchisi office.js'da yashaydi, 3D esa uning nusxasini `update(o)` orqali oladi. Rollar jadvallari ikki joyda takrorlangan: `LAYOUT`/`LOOK` 2D va 3D'da alohida.
- Store, event bus va diff yo'q. Har bir `state` xabarida hammasi qaytadan chiziladi.

### 1.3 WebSocket protokoli (hozirgi)

Server → klient:

| t | Qachon | Hajmi |
|---|---|---|
| `hello {guest}` | ulanganda | 27 B |
| `state {offices, office}` | **har 1 s, har bir klient uchun alohida**, o'zgarmagan bo'lsa ham | ~2.2 KB |
| `notifs {items, initial}` | ulanganda va fayl o'zgarganda, **har safar 200 tasi to'liq** | ~31 KB |
| `screen {pane, screen, cols, rows, cx, cy, cursor, dead, back}` | drawer ochiq bo'lsa, 150 ms poll, ekran o'zgarganda | ~4.2 KB |
| `model-result`, `convos`, `opened`, `toast` | amal javobi | kichik |

Klient → server: `office`, `watch`, `fit`, `scroll`, `input`, `task`, `model`, `convos`, `open`. Protokolda versiya ham, xabar id/ack ham yo'q.

### 1.4 Server oqimi

- Har bir ulanishning o'z `setInterval(pushState, 1000)` taymeri bor. Har tikda quyidagilar bajariladi:
  - `tmux list-sessions`;
  - `cpanel-state` (Python skript, ~0.13 s CPU);
  - 3 ta tmux chaqiruvi va `git branch`;
  - `liveSessions()` va `activeHelpers()` ichida sinxron `readdirSync`/`readFileSync`/`statSync` (event loop'ni bloklaydi).
- Ekran ko'zgusi: har 150 ms'da 2 ta `tmux` exec (display + capture-pane).
- Bildirishnomalar: 1 s'lik poll. Fayl o'zgarsa 105 KB'lik fayl to'liq o'qiladi va hammaga 200 ta yozuv qayta yuboriladi.
- HTTP: `Cache-Control: no-cache`, lekin ETag/Last-Modified yo'q. Natijada har yuklashda 9.5 MB qayta yuklanadi va gzip ishlatilmaydi.

### 1.5 Render sikli (3D)

- `requestAnimationFrame` doim aylanadi. Kadr tezligi moslashuvchan: kiritish bo'lsa 60, 4 s jimlikdan keyin 24, 60 s'dan keyin 12, oyna fokusda bo'lmasa 8. **Render-on-demand yo'q**: hech narsa qimirlamasa ham sahna to'liq qayta chiziladi.
- Har kadr: EffectComposer + **GTAO** (AO) pass, PCFSoft shadow map 2048², 12 ta PointLight (kunduzi intensity 0, lekin shader'da baribir hisoblanadi), CSS2DRenderer (25 ta yorliq har kadr DOM'ga yoziladi).
- Canvas teksturalari:
  - har busy stol monitori, TV va arkada 4 Hz'da qayta chiziladi va GPU'ga yuklanadi;
  - soat 1 Hz'da yangilanadi;
  - vivеска (1024×192) **har `state` xabarida shartsiz** qayta chiziladi.
- Har `state` kelganda har bir xodim yorlig'i `innerHTML=""` bilan noldan quriladi.

### 1.6 O'lchovlar (2026-12-03)

Sharoit: Intel Arrow Lake iGPU (ANGLE/OpenGL ES 3.2), Chrome headed, viewport 1600×900, pixelRatio 1. Test serveri repo nusxasi 7799-portda ishladi, ishlab turgan nusxaga tegilmadi. Noutbuk yuklamasi o'lchov paytida load average 6–7 edi. Skriptlar: `tools/perf/` (README bor).

**Yuklanish**

| Ko'rsatkich | Qiymat |
|---|---|
| DOMContentLoaded / load | 2.6–3.5 s (localhost) |
| Birinchi 3D kadr | 2.6–3.6 s |
| GLB'lar tugashi | 3.2–4.2 s |
| Uzatilgan hajm | 9.5 MB, 32 so'rov (JS 2.2 MB, minify yo'q) |
| Ishga tushishdagi long task'lar | 7–12 ta, **eng uzuni 2.4–3.3 s**, jami 4.6–5.7 s. Asosiy sabab humans.js `prepBody` (kiyim va silliqlash, 40 iteratsiya) har yuklashda qayta ishlashi va shader kompilyatsiyasi |
| Build hajmi (`build.sh`) | 9.8 MB (modellar 7.2 MB) |

**Kadr / CPU**. `renderer` va `GPU` ustunlaridagi raqamlar Chrome jarayonlarining 1 yadroga nisbatan CPU ulushi. Main thread band ulushi CDP `TaskDuration` bo'yicha o'lchangan.

| Holat | fps | draw call/kadr | uchburchak/kadr | main thread band | renderer CPU | GPU jarayoni CPU | JS heap |
|---|---|---|---|---|---|---|---|
| 12 xodim, faol (kiritish bor, maqsad 60) | **49** | **4174** | **1.57 M** | **84 %** | **138 %** | **143 %** | 50 MB |
| 12 xodim, jim (24 fps rejim) | 24 | 4174 | 1.57 M | 68 % | 107 % | 101 % | 50 MB |
| 12 xodim, drawer ochiq, jim | 26 | 2538 | 1.33 M | 68 % | 99 % | 82 % | 27–79 MB |
| 1 xodim, faol | 54 | 3802 | 0.61 M | 81 % | 139 % | 138 % | 41 MB |
| 1 xodim, jim | 24 | 3799 | 0.61 M | 64 % | 101 % | 92 % | 44 MB |
| 12 xodim, AO o'chiq, faol | 54 | 2082 | 0.78 M | 79 % | 121 % | 114 % | 72 MB |
| 12 xodim, AO o'chiq, jim | 24 | 2083 | 0.78 M | 65 % | 89 % | 72 % | 75 MB |

Xulosa: xodimlar soni muammo emas. 1 xodimda ham 3800 draw call bor, ya'ni yuk **statik muhitdan** keladi. Ilova CPU tomonda draw call yuborishga tiqilib qolgan. `state` yangilanishining narxi kichik (o'rtacha 0.2–0.5 ms).

**Sahna tarkibi (12 xodim)**

| Ko'rsatkich | Qiymat |
|---|---|
| Mesh | 1343 (InstancedMesh **0**, SkinnedMesh 73) |
| Unikal geometriya | 1284 (deyarli har mesh o'z geometriyasiga ega) |
| Unikal material | 378 |
| Soya tashlovchi mesh | 1045 |
| Shader programma | 29 |
| GPU'dagi geometriya / tekstura | 1537 / 199 |
| Yorug'lik | 15 (12 tasi PointLight) |

**Server** (repo nusxasi, `/proc/<pid>/stat`, node va bola jarayonlar birga, 1 yadroga nisbatan)

| Ulangan klient | CPU |
|---|---|
| 0 | 0.1 % |
| 1 | **17.8 %** (16 % ni `cpanel-state`/tmux bola jarayonlari oladi) |
| 3 | 40.6 % |
| 5 | 55.5 % |
| 1 klient, drawer ochiq (ekran ko'zgusi) | 28.7 % |

Ishlab turgan nusxada (pid 1068794) o'lchov paytida 3 ta ulanish bor edi, ya'ni fonda doimo taxminan 40 % yadro sarflanadi. `cpanel-state` bir chaqiruvi 0.13 s davom etadi, CPU ~93 %.

**WS trafigi (1 klient):**
- `state`: 1.0 xabar/s, 2.2 KB/s. 31 ta xabardan 26 tasi unikal, chunki tokenlar va `when` tez o'zgaradi.
- `notifs`: 31 KB, har o'zgarishda.
- `screen`: 0.7 xabar/s, ~4.2 KB, ~3 KB/s.

Localhost'da trafik muammo emas. Muammo — har xabar ortidagi server CPU'si.

---

## 2. Muammolar (ustuvorlik bo'yicha)

| # | Muammo | Dalil | Ta'siri |
|---|---|---|---|
| P1 | Statik sahnada instancing/merge yo'q, AO va soya har kadr | 1343 mesh, 1284 geometriya, 0 instanced. 4174 draw call va 1.57 M uchburchak/kadr | Main thread 84 % band. Faol holatda 60 fps'ga yetmaydi (49) |
| P2 | Render-on-demand yo'q | Jim holatda ham 24 fps: renderer ~100 % va GPU ~100 % CPU | Noutbuk qiziydi, batareya tez tugaydi. Umumiy noutbukda boshqa ishlar sekinlashadi |
| P3 | Server har bir klient uchun alohida poll qiladi | Har tab +16–18 % yadro (5 tabda 55 %). Holat o'zgarmasa ham yuboriladi | Yashirin tablar ham CPU yeydi. Klientlar soniga qarab chiziqli o'sadi |
| P4 | Ishga tushish sekin | Birinchi kadr ~3 s. 2.4–3.3 s'lik long task (runtime mesh qayta ishlash). Har yuklashda kesh'siz 9.5 MB | UI 3 s davomida "qotib" turadi |
| P5 | Global bog'liqlik va takrorlangan holat | `window.officeApi`, `setView3d`, `__office3d`. Skript tartibiga bog'liq. LAYOUT/LOOK ikki joyda | Yangi UI/sahnani alohida yozib bo'lmaydi. Har o'zgarish 3 faylga tegadi |
| P6 | Ortiqcha qayta chizish | Vivеска har soniya shartsiz chiziladi. Monitorlar 4 Hz'da GPU'ga yuklanadi. Yorliqlar `innerHTML` bilan qayta quriladi. CSS2D har kadr DOM'ga yozadi | Kichik, lekin doimiy CPU va GC bosimi |
| P7 | Ekran ko'zgusi polling'ga asoslangan | Har 150 ms'da 2 exec. Drawer ochiq bo'lsa +11 % yadro | Kechikish 0–150 ms. CPU sarfi doimiy |
| P8 | Bildirishnomalar har o'zgarishda to'liq yuboriladi | Fayl to'liq o'qiladi, 31 KB hammaga ketadi | Kichik. Fayl o'sgani sari og'irlashadi |
| P9 | Xavfsizlik (security-engineer ko'rib chiqishi kerak, **tekshirilmagan**) | `input`/`task`/`model` mashinadagi istalgan tmux pane id'sini qabul qiladi (ofisga tegishlimi, tekshirilmaydi). Mehmon rejimidagi rate-limit `X-Forwarded-For` ga ishonadi | Faqat 127.0.0.1 bo'lgani uchun xavf past. Mehmon rejimi tarmoqqa ochiq |
| P10 | UI z-qatlami | CSS2D yorliqlari modal ustiga chiqib ketadi (ui-ux-designer topgan) | UX xatosi |

---

## 3. Maqsadli arxitektura

### 3.1 Tamoyillar
1. **Bir yo'nalishli ma'lumot oqimi**: WS → store → (UI, sahna). UI va sahna store'ni o'zi yozmaydi. Ular hodisa chiqaradi, hodisani `main.js` amalga aylantiradi.
2. **Sahna — qora quti**. U faqat kontrakt orqali ishlaydi (§3.4): DOM'ga (o'z canvas'i va yorliq qatlamidan tashqari), WS'ga va `window`'ga tegmaydi.
3. **Chizish faqat kerak bo'lganda** (render-on-demand), poll esa har ofis uchun bitta.
4. **Bundler majburiy emas**: native ES modullar va importmap. Internetsiz tarqatish va `build.sh` saqlanadi (§5).
5. Har bosqich alohida ishlaydigan holatda qoladi (§6).

### 3.2 Fayl tuzilmasi

```
server/
  index.js          — bootstrap: konfiguratsiya (PORT, GUEST), modullarni ulash
  config.js         — env, yo'llar, MODELS
  exec.js           — execFile o'rami: timeout, parallellik chegarasi (masalan 4), tmux yordamchilari
  http.js           — statik fayllar: ETag/Last-Modified + 304, vendor/three whitelist, gzip (ixtiyoriy)
  auth.js           — mehmon rejimi: login, token, rate-limit, guestView()
                      login sahifasi: server/login.html; pre-auth ochiq fayllar — faqat aniq allowlist (§6.1 izohi)
  ws.js             — ulanishlar, protokol (xabarlarni marshrutlash), broadcast, klient holati (office, watched, visible)
  state-poller.js   — **har ofis uchun bitta** poll (obunachi bo'lsa). JSON hash orqali diff, o'zgarganda broadcast
  sessions.js       — liveSessions/activeHelpers: async fs, mtime kesh
  pane-mirror.js    — capture/scroll/fit/input/restore. Bitta tmux exec. Moslashuvchan interval. Pane'lar umumiy
  actions.js        — model almashtirish, task (wake), open, convos. Pane ofisga tegishliligi tekshiriladi
  notifs.js         — fs.watch va oxiridan o'qish (tail), faqat yangi yozuvlar (delta) yuboriladi
server.js           — mos kelish uchun 1 qator: require("./server/index.js")

public/
  index.html        — faqat qobiq: topbar/sheet/modal konteynerlari va importmap
  src/
    main.js         — kompozitsiya ildizi: store, ws, ui va scene'ni ulaydi
    core/store.js   — kichik store: get(), set(patch), subscribe(selector, cb) (sayoz diff)
    core/bus.js     — hodisalar: select, hover, open-agent, toast, notify
    core/format.js  — fmtTok, vaqt formati
    core/roles.js   — TMUX_COLORS, HELPER_COLORS, SHORT, ALIAS, rol meta (bitta manba)
    net/ws.js       — ulanish, reconnect (backoff), send navbati, turi bo'yicha dispatch, visibility
    net/protocol.js — xabar turlari (JSDoc typedef), PROTOCOL_VERSION
    ui/topbar.js  ui/roster.js  ui/attention.js  ui/sheet.js  ui/terminal.js
    ui/notify.js  ui/modal-open.js  ui/labels.js  ui/hud.js
    scene/index.js  — createScene() fasadi (kontrakt)
    scene/render/   — renderer, loop (on-demand), quality, stats
    scene/world/    — xona va pod joylashuvi (data-driven)
    scene/props/    — stol, monitor, rack, kanban (InstancedMesh)
    scene/characters/ — GLB odamlar, animatsiya, IK (hozirgi humans.js shu yerga o'tadi)
    scene/fx/       — konvert, holat chirog'i (glow)
    scene/assets.js — GLTFLoader + MeshoptDecoder, kesh
  styles/tokens.css  styles/components.css   (ui-ux-designer, --co-* tokenlar)
  vendor/fonts/ (Inter, JetBrains Mono woff2)   icons.svg (Lucide sprite)
  models/ (GLB, meshopt)
tools/qa/            — sandbox.sh (soxta ofis), ws-probe.js, srvcpu.js, measure.js (WebGL draw call) — yagona o'lchov vositasi (qa-engineer)
(tools/perf — Phase 0 baseline skriptlari, stage2 merge'ida o'chirildi; tarixda: git show 3c22921:tools/perf/)
```

### 3.3 Holat boshqaruvi

> **Manba (2026-12-03 dan):** klient store/actions/bus/ws API'sining yagona manbasi — `docs/tasks/store-api.md` (frontend-developer + frontend-developer-2, SA tasdiqlagan). Shu bo'lim va §3.5 dagi farqli joylarda store-api.md ustun.

- **Store** (~60 qator, kutubxonasiz). Tarkibi: `{ conn, guest, offices, office, current, notifs, readIds, ui: { sheet, roster } }`.
  - `set()` sayoz birlashtiradi (merge).
  - `subscribe(sel, cb)` faqat `sel(state)` natijasi o'zgarganda chaqiriladi (`Object.is`, massivlar uchun `shallowEqual`).
- **Agentlar uchun normalizatsiya**. WS'dan kelgan `office.agents` `role` bo'yicha Map'ga aylantiriladi. Har agent obyekti faqat mazmuni o'zgarganda yangilanadi (eski nusxa saqlanadi). Natijada UI komponentlari va sahna diff'ni arzon qiladi: `prev !== next`.
- **Event bus** foydalanuvchi niyatlari uchun: `select(target)`, `open-agent(role)`, `toast(text)`. `main.js` ularni WS amallariga va store o'zgarishlariga aylantiradi.
- Persist: localStorage kalitlari bitta `core/prefs.js` da: task tarixi, o'qilgan bildirishnomalar, sifat, UI-prefs (sheet snap o'lchami 40/64/92vh, roster rail yig'ilganmi). Store'da `ui` bo'limi prefs'dan boshlanadi va o'zgarganda prefs'ga yoziladi. 2D/3D kaliti o'chiriladi.

### 3.4 Sahna API kontrakti (technical-artist bilan kelishilgan, 2026-12-03)

Kontrakt `public/src/scene/index.js` da yashaydi va JSDoc bilan hujjatlanadi. technical-artist prototipi va yakuniy sahnasi shu kontraktni amalga oshiradi. Eski `office3d.js` 2-bosqichda adapter orqali shu kontraktga o'raladi.

**Yaratish:** `createScene(container, opts)`. Natija — `Scene` (u Promise emas, asset'lar fonda yuklanadi).

`opts` maydonlari:
- `assetsBase: string` — `"models/"`;
- `quality: 'low' | 'med' | 'high'` — standart `'med'`;
- `labelLayer: HTMLElement` — UI bergan, z-index'i UI boshqaradigan konteyner;
- `reducedMotion?: boolean`.

**Ma'lumot kiritish:** `setOffice(snapshot)`. Snapshot obyekti:
- `sess`, `repo`;
- `agents: Agent[]`;
- `services: Service[]`.

`Agent` maydonlari:
- `role` (barqaror kalit), `state: 'busy' | 'waiting' | 'idle' | 'off'`;
- `color` (hex, UI rolelar jadvalidan hisoblab beradi), `model`;
- `helpers: { type }[]`, `what` (faqat SendMessage animatsiyasi uchun).

`Service` maydonlari: `name`, `running`.

`setOffice` qoidalari:
- Sahna ichida diff qiladi: rol qo'shildi, o'chdi yoki holati o'zgardi.
- Mavjud xodimning o'rni o'zgarmaydi.
- `sess` o'zgarsa sahna to'liq qayta quriladi.
- Bir xil snapshot kelsa — 0 ish.

**Boshqaruv:**
- `focus(target | null)` — `target`: `{kind:'agent', role}` yoki `{kind:'rack'}`. Kamera tween. UI roster'dan xodim tanlanganda ham shu metod chaqiriladi.
- `setHighlight(target | null)` — UI roster'da kursor biror xodim ustida turganda sahnada shu xodim belgilanadi. Sahnaning o'zida hover bo'lsa, u `hover` hodisasini chiqaradi.
- `setViewportInsets({top, left, right, bottom})` — piksel. UI paneli (rail, topbar, sheet) egallagan joy. Sahna kadrni va `focus` markazini qolgan bo'sh maydonda joylaydi. Rail yoki sheet o'lchami o'zgarganda UI qayta chaqiradi.
- `resize()`;
- `setQuality(level)`;
- `invalidate()` — tashqaridan bitta kadr so'rash.
- `setTimeOfDay('day' | 'night' | 'auto')` — HUD'dagi kun/kech tugmasi uchun; standart `auto` (soatga qarab).
- `dispose()` — geometry, material, texture, renderTarget va hodisa tinglovchilarini to'liq bo'shatadi.

**Yorliqlar** (UI DOM yaratadi, sahna faqat joylashtiradi):
- `attachLabel(key, el, { anchor: 'head' | 'desk', offsetY? })`. `key` — role yoki `'rack'`.
- `detachLabel(key)`.
- `projectToScreen(key) → {x, y, visible} | null` — bir martalik o'qish uchun (masalan popover'ni joylashtirish).

Sahna yorliqlar pozitsiyasini faqat chizilgan kadrlarda `transform` orqali yangilaydi. Shu sabab yorliq sahnadan orqada qolib "suzmaydi". Yorliq matnini UI o'zi `textContent` diff bilan yangilaydi.

**Hodisalar:** `on(name, cb) → off()`.
- `select` — `{kind:'agent', role} | {kind:'rack'} | null` (bo'sh joy bosilganda `null`);
- `hover` — `{kind, role} | null`;
- `ready` — asset'lar yuklandi;
- `error` — `{stage, err}`;
- `view` — `{zoom, azimuth, homeZoom}` (homeZoom 2026-12-03 qo'shildi: UI LOD'i nisbiy zoom/homeZoom bo'yicha, DS §7.5), faqat o'zgarganda (UI yorliqlarning LOD'i uchun: kichik zoom'da qisqa yorliq).
- `activity` (ixtiyoriy, 2026-12-03 qo'shildi) — `{role, doing, game, talkTo, listenTo, walking}`, faqat o'zgarganda. Yorliqdagi faoliyat matni uchun. Eski sahna adapteri chiqaradi; yangi sahna chiqarmasa, UI "☕ tayyor" ko'rsatadi.

**Ixtiyoriy metod:** `cameraCommand(action)` — `'rotate-left' | 'rotate-right' | 'zoom-in' | 'zoom-out' | 'home'` (HUD tugmalari). Bo'lmasa, HUD tugmalari yashiriladi.

Sahna har yorliqqa `--depth` CSS o'zgaruvchisini (0..1) beradi, UI uni masalan uzoqdagi yorliqni xira qilishda ishlatadi.

**Diagnostika:** `stats() → { fps, calls, tris, frameMs, mode }`.

**Render rejimlari** (sahna ichida, kontrakt kafolati):

| Rejim | Qachon | fps |
|---|---|---|
| `idle` | hech narsa qimirlamaydi (barchasi idle/off, kamera turibdi) | **0** (kadr chizilmaydi) |
| `ambient` | busy yozish animatsiyasi yoki yurish bor | 30 |
| `interactive` | kamera harakati yoki tween | 60 |

Qo'shimcha qoidalar:
- `document.hidden` bo'lsa — 0 fps.
- Monitor teksturalari ~4 Hz yoki UV-scroll orqali yangilanadi (har kadr emas).

**Sahna budjeti** (QA qabul mezoni, `stats()` bilan tekshiriladi, quality=med, 12 xodim). `high` sifat (AO, bloom, SMAA) faqat kuchli GPU uchun ixtiyoriy, uning chegarasi ≤ 650 draw call. Prototipda 5 xodim bilan ~420 call, mebel ~45 call. Asosiy narx odamlarda: skinned mesh va soch 3 pass'da chiziladi.

| Ko'rsatkich | Chegara |
|---|---|
| Draw call | ≤ 300 |
| Uchburchak | ≤ 500 k |
| Jim holat | 0 kadr/s, tab CPU < 5 % |
| Faol holat | barqaror 60 fps, main thread < 35 % |
| Birinchi kadr | < 1 s (asset'larsiz placeholder) |
| Asset'lar | GLB jami < 20 MB, odamlar 2–3 MB |
| Ishga tushishda long task | < 200 ms |

**Sahna ichidagi texnik yechimlar** (technical-artist javobgar):
- Asset'lar: GLB + `EXT_meshopt_compression` (gltfpack). Dekoder `three/examples/jsm/libs/meshopt_decoder.module.js` — bitta JS fayl, wasm ichiga joylangan. Draco/KTX2 ishlatilmaydi.
- Joylashuv: 4 kishilik pod'lar (2×2) va team-lead'ning alohida stoli. Mebel InstancedMesh bilan chiziladi.
- Statik geometriya material bo'yicha birlashtiriladi (merge).
- Soya: statik soya bir marta hisoblanadi (`shadowMap.autoUpdate = false`, faqat xodim harakatlanganda yangilanadi), yoki odamlarga blob soya beriladi.
- AO: faqat bake qilingan kontakt-AO (vertex color yoki lightmap). GTAO hech qaysi sifatda ishlatilmaydi (2026-12-03 qarori).
- Tungi chiroqlar: emissive va 1–2 ta haqiqiy yorug'lik, 12 ta PointLight emas.
- Odamlar mesh'i offline tayyorlanadi: `aCloth` atributi, silliqlash va kiyim shell'larini node skript oldindan hisoblab GLB'ga yozadi, meshopt siqish ham shu bosqichda. Runtime faqat clone qiladi (`docs/scene-plan.md` §Pipeline).
- Shader'lar `renderer.compileAsync` bilan oldindan tayyorlanadi.
- Holat sahnada ham ko'rinadi: stol chirog'i yoki monitor glow (busy — yashil-ko'k, waiting — sariq puls).

technical-artist taklif qilgan `projectAll()` + `camera` hodisasi o'rniga `attachLabel` tanlandi. Sababi: yorliq va kadr bitta joyda sinxronlanadi, UI har kadr 12+ ta pozitsiya Map'ini o'qishi shart emas. `projectToScreen` bir martalik ehtiyojlar uchun qoldirildi. technical-artist 2026-12-03 da tasdiqladi.

Nomlar bo'yicha kelishuv: `quality` qiymatlari faqat `'low' | 'med' | 'high'`. `art-direction.md` dagi `'eco'` — bu `'low'` degani. `select`/`hover` UI chaqiradigan metod emas, sahna chiqaradigan hodisa. UI tomondan chaqiriladigan metodlar — `focus` va `setHighlight`.

**Prototip va kontrakt orasidagi farqlar** (prototip: `prototype/`, `http://127.0.0.1:7790/prototype/index.html`). Prototip API'si: `createScene(canvas, opts)` → `{ setOffice, setTimeOfDay, projectToScreen, on('stats'), stats(), invalidate, dispose }`. 4-bosqichda kontraktga yetkaziladigan joylar:
- birinchi argument `canvas` emas, `container` bo'ladi — canvas'ni sahna o'zi yaratadi;
- `attachLabel`/`detachLabel`, `focus`, `setHighlight`, `setViewportInsets`, `resize`, `setQuality` qo'shiladi;
- `select`, `hover`, `ready`, `error`, `view` hodisalari qo'shiladi;
- `on('stats')` ixtiyoriy qoladi.

### 3.5 UI qatlami (ui-ux-designer bilan kelishilgan)

- Framework yo'q: vanilla ES modul komponentlari. Har komponent `mount(el, { store, bus })` funksiyasini eksport qiladi va o'z store obunalarini o'zi boshqaradi.
- Dizayn tizimi: `styles/tokens.css` (`--co-*` tokenlar, z-qatlam tokenlari ham shu yerda) va `components.css` (`.co-btn`, `.co-pill`, `.co-sheet` …).
- Shriftlar (Inter, JetBrains Mono, OFL) va ikonalar (Lucide, ISC, inline SVG sprite) — lokal fayllar, CDN yo'q.
- Yangi panellar:
  - roster rail — xodimlar ro'yxati, `waiting` holatdagilar tepada;
  - "Diqqat" banneri;
  - sheet drawer — 3 snap: 40 / 64 / 92 vh, kontekst o'lchagich;
  - bildirishnomalar filtri: hammasi / ruxsat / tugatdi;
  - sahna HUD.
- Serverdan yangi ma'lumot shart emas. Ixtiyoriy: bildirishnomaga `kind` maydoni (permission|done|error) — cpanel-hook yozadi, server o'zgarishsiz uzatadi.
- **Blur qoidasi (2026-12-03, team-lead yakuniy qarori, Reliz B):** sahna ustidagi panellarda (rail, topbar, sheet, HUD, banner) `backdrop-filter` ishlatilmaydi — o'rniga to'qroq yarim shaffof "shisha" fon. Blur faqat modal scrim'da va sahna pauzada bo'lgan holatda qoladi. Sabab: TA-2 o'lchovi — UI blur'i 12 xodimli sahnada GPU'ni 17–28 % dan 92–119 % ga ko'taradi (har sahna kadrida butun ekran qayta xiralashtiriladi). "Faqat idle'da blur" varianti rad etildi (rejim o'tishida vizual sakrash va murakkablik).
- Z-qatlam tartibi (`design/tokens.css`): scene 0 < labels 10 < hud 20 < rail 30 < topbar 40 < sheet 50 < banner 55 < popover 60 < modal 70 < toast 80 < tooltip 90.
- Spec fayllari: `design/design-system.md` (§12 — eski id/klass → yangi klass xaritasi, 2- va 3-bosqichlar uchun), `design/tokens.css`, `design/components.css`, `design/screens.md` (QA qabul mezonlari bilan).
- Ixtiyoriy P2 — waiting holatida "Ha / Ha, doim / Yo'q" ruxsat paneli (terminalga tugma yuboradi). Arxitektura sharti:
  - xabar formati endi §3.6.1 da (bu yerdagi dastlabki `prompt`/`answer` shakli eskirgan);
  - mehmon rejimida bu amal yopiq.
  - Bu ruxsat berish amali, shuning uchun amalga oshirishdan oldin security-engineer ko'rib chiqishi shart. Scope: 3-bosqichdan keyin, alohida qaror.
- Terminal (`ui/terminal.js`) hozirgi mantiqni saqlaydi: fit, selection-copy, wheel→scroll. U faqat `screen` xabarlarini oladi.

### 3.6 Yangi WS protokoli (orqaga mos, v2)

Joriy protokolning to'liq jadvali (frontend/QA uchun): `docs/protocol-v2.md`; bu bo'lim — qarorlar tarixi.

- `hello {guest, v: 2}`.
- `state` faqat holat o'zgarganda yuboriladi. Har ofis bo'yicha bitta poll; klient holati (`office`) bo'yicha serverda guruhlanadi. Yangi ulanishga oxirgi holat darhol beriladi.
- Yangi klient → server xabari: `visibility {hidden: bool}`.
  - Tab yashirin bo'lsa server shu klient uchun ekran ko'zgusini to'xtatadi.
  - Ofisda boshqa obunachi qolmasa, o'sha ofis poll'i ham to'xtaydi.
  - Tab qayta ko'ringanda oxirgi holat darhol yuboriladi.
- `notifs`: ulanganda `{items, initial: true}` (oxirgi 200 ta), keyin `notif-add {items: [...yangilari]}`.
- `screen` formati o'zgarmaydi. Capture bitta tmux chaqiruvi bilan olinadi: `display … \; capture-pane …`.
  - Interval moslashuvchan: kiritishdan keyin 2 s davomida 100 ms, ekran o'zgarib tursa 250 ms, o'zgarmasa 1 s.
  - Kelajakdagi variant (alohida qaror): `tmux -C` control mode orqali `%output` push. Hozircha kerak emas.
- Amallar uchun pane tekshiruvi: pane joriy ofisning agentlari/servislari ro'yxatida bo'lishi shart.
- Eski klient yangi server bilan ishlayveradi. Faqat `notif-add` uchun eski klientga to'liq `notifs` yuboriladi — buni `hello`'dagi `v` farqlaydi.

#### 3.6.0 Egasi tokeni va `/auth/status` (Reliz B, 2026-12-03 kelishilgan: backend-developer, frontend-developer, security-engineer, SA)
- Egasi rejimi: `~/.config/cpanel/office-owner.token` (0600). `POST /owner/code` (X-Office-Token, faqat JSON) → bir martalik kod (60 s). `GET /#c=<kod>` → `POST /owner` → `co_owner` cookie (HttpOnly, SameSite=Strict, 30 kun). WS uchun co_owner cookie yoki X-Office-Token shart, aks holda 403.
- cpanel-office orqaga mos: `/owner/code` 404 yoki 405 qaytarsa, oddiy URL bilan ochadi. Token argv'ga tushmaydi (`curl -H @fayl`).
- Flag (kodda, 2026-12-03): egasi tokeni faqat `OFFICE_OWNER_TOKEN=on` bilan yoqiladi, standart O'CHIQ (main bilan bir xil xulq: /owner* → 404, /auth/status → ok:true). `on` + GUEST=1 bo'lsa start rad etiladi. Mehmon serveri co_owner'ni qabul qilmaydi va logga yozmaydi. QA sandbox'i o'z HOME'idagi token faylidan foydalanadi. Standartni `on` qilish — jonli cpanel-office owner-token'ni qo'llab-quvvatlagach va brauzerda sinalgach (deploy-checklist §0). **Reja (2026-12-03, team-lead qarori, foydalanuvchiga ma'lum qilingan): C relizidan standart ON** (relb1-owner-default-on). Shart: foydalanuvchi C deploy so'rovini tasdiqlaydi. Natijada eski bookmark/tablar "Sessiya eskirgan" ko'rsatadi va ofis faqat `cpanel-office` havolasi (#c=) bilan ochiladi. Merge — reliz-b.1 jonli deploy'idan keyin, deploy.sh (X-Office-Token smoke) bilan birga.
- `GET /auth/status` → `{mode: 'owner'|'guest', ok}`, `no-store`, boshqa maydon yo'q. Klient 2 ta onopen'siz yopilishdan keyin bir marta so'raydi. `ok:false` bo'lsa `conn: 'denied'`, backoff to'xtaydi va banner chiqadi (egasi uchun: "cpanel-office bilan qayta oching", mehmon uchun: "parol bilan qayta kiring").

#### 3.6.2 Mehmonga ulashish (B9, Reliz B; 2026-12-03 kelishilgan: SA, security-engineer, ui-ux-designer, backend, fe)
- Ulashish faqat CLI orqali: `cpanel-office guest start <sess…> [--show-branch]`. Mehmon serveriga ro'yxat `OFFICE_GUEST_OFFICES`, branch sozlamasi `OFFICE_GUEST_SHOW_BRANCH=1` env'i bilan beriladi. Standartda 0 ofis ulashiladi, cp-javlonbek hech qachon ulashilmaydi. Filtr serverda ishlaydi: offices ro'yxati, office tanlash va har bir state; ulashilmagan sess nomlari mehmonga umuman yuborilmaydi.
- Egasi uchun faqat o'qiladigan holat: cpanel-office guest start/stop `~/.cache/claude-office-guest.json` ni atomik yozadi — `{enabled, port, offices: [sess], showBranch, since}`. Egasi serveri uni mtime keshi bilan o'qiydi va faqat egasi klientlariga `state.guestShare = {enabled, offices, showBranch} | null` yuboradi (fayl yo'q bo'lsa null). Mehmon klientiga bu maydon yuborilmaydi.
- Klient: `store.guestShare` (ulashilgan tabda `eye` belgisi, topbar'da "Mehmon · N ofis" pill). UI'da toggle yo'q — C bosqichida.
- Mehmon serveri tirikligini fayl emas, `cpanel-office guest status` (gours) belgilaydi. Fayl faqat ko'rsatish uchun ishlatiladi: guest yiqilib, fayl eskirib qolsa, egasi `enabled:true` ni ko'rishi mumkin. Buni qabul qilamiz, guard timer 5 daqiqada `guest status` orqali faylni ham tuzatadi.

#### 3.6.1 Ruxsat so'rovlari (permission) — 2026-12-03 kelishilgan (system-architect + backend-developer)

Server qismi 1-bosqichda, UI tugmalari ("Ha / Ha, doim / Yo'q") 3-bosqichda.

Aniqlash (server, state-poller):
- Faqat `cpanel-state` holati `waiting` bo'lgan agentlar uchun, poller tikida: pane'ning oxirgi 80 qatori capture qilinadi (kodda 80; M6) va Claude Code dialogi qidiriladi.
- Tanilgan turlar (`type`): `tool` ("Do you want …?" + `1. Yes / 2. Yes, and don't ask again … / 3. No …`, shuningdek y/n), `trust` (papkaga ishonch), `question` (AskUserQuestion, faqat bitta tanlovli; multiSelect va erkin matn varianti tanlanmaydi), `plan` (plan tasdig'i). Kod: `server/permission.js` (backend-developer-2), batafsil naqshlar `docs/tasks/permission-protocol.md`.
- Naqsh aniq mos kelmasa — `permission` maydoni qo'yilmaydi (fail closed). Foydalanuvchi baribir terminal drawer orqali javob bera oladi.

`state` ichida agent obyektiga ixtiyoriy maydon (yo'q bo'lsa maydon umuman yuborilmaydi, v1 klient e'tibor bermaydi):
- `agents[i].permission = {id, type, prompt, detail, options: [{key, label, kind}]}`
- `type`: `tool` | `trust` | `question` | `plan`. Klient noma'lum `type`'ni ko'rsatmaydi.
- `kind` (server label'dan aniqlaydi): `allow` | `allow_always` | `deny` | `other`. Klient tarjimani `kind` bo'yicha qiladi, label'ni parse qilmaydi.
- `id` — sha1(pane, type, kesilmagan to'liq dialog bloki, kursor belgisisiz) dan qisqa hash (M6). Bir dialog uchun barqaror, yangi dialogda boshqacha.
- `prompt` ≤ 200 belgi; `detail` — dialog ustidagi asbob/buyruq sarlavhasi, ≤ 200 belgi yoki `""`; `options` ≤ 9 ta, `key` — bitta belgi, faqat `1`–`9`, `y` yoki `n`; `label` ≤ 120 belgi.
- Mehmon rejimida (`guestView`) `permission` olib tashlanadi.
- `permission` paydo bo'lishi/yo'qolishi `state` hash'ini o'zgartiradi, ya'ni darhol broadcast bo'ladi.

Klient → server: `answer_permission {pane, id, choice}`.
- Tekshiruv: mehmon emas; `pane` joriy ofis allowlist'ida (`agents[].pane`); poller keshida shu pane'da `permission.id === id`; `choice` shu dialogning `options[].key` ichida.
- Yuborishdan oldin pane **qayta capture qilinadi** (kesh emas) va dialog hali ekranda, `id` o'sha ekanligi tekshiriladi. Sabab: poll 1 s kechikadi. Foydalanuvchi terminalda allaqachon javob bergan yoki dialog almashgan bo'lsa, raqam oddiy kiritish maydoniga yozilib ketardi. Ikki marta bosish ham shu tekshiruvda to'xtaydi.
- Bajarish: raqamli dialogda `tmux send-keys -t <pane> -l <key>` (Enter'siz); y/n dialogida belgi + Enter. Faqat server tasdiqlagan belgi yuboriladi, klient matni hech qachon to'g'ridan-to'g'ri yuborilmaydi), keyin `poller.kick(ofis)`. Raqam Enter'siz darhol tanlaydi (backend-developer tekshirdi: Claude Code v2.1.312, alohida test pane). Dialogda 4 variant bo'lishi mumkin (Yes / don't ask again / auto mode / No); auto mode varianti `kind: other`.
- Rad etilganda `console.warn` (sabab bilan), pane matni logga yozilmaydi.

Security-review qo'shimchalari (2026-12-03, Reliz A; M6/M7, backend-developer-2 va security-engineer):
- M7: trust dialogidagi allow varianti hamda auto mode / accept edits / auto-accept variantlari public `options[]` ga kirmaydi. Qolgan variantlar asl `key` raqamini saqlaydi (masalan tool dialogida 1, 2, 4). Bu variantlarni yuborgan `answer_permission` `err: 'choice'` bilan rad etiladi. Trust dialogi butunlay terminal orqali: `options: []` bilan keladi (security talabi). Klient faqat matn va "terminalda javob bering" ko'rsatadi, trust uchun `answer_permission` doim `err: 'choice'` (tekshiruv tartibi: guest → `guest`, begona pane → `pane`, id mos emas → `stale`, shundan keyin trust → `choice`).
- `answer_permission {pane, id, choice, confirm?}`: `kind: allow_always` bo'lsa `confirm: "always"` majburiy, bo'lmasa `err: 'choice'`. Klient bu qiymatni faqat to'liq label ko'rsatilgan tasdiq modalidan keyin yuboradi.
- `permission.truncated?: true` qo'yiladigan holatlar: matn kesilgan, dialog boshi ekranga sig'magan, yoki dialog Edit/Write (diff `detail`ga kirmaydi). UI bu holatda "terminalda ko'rish"ni taklif qiladi.
- M6: `id` kesilmagan to'liq dialog blokidan, kursor belgisisiz hisoblanadi. Capture 80 qator.

Server → klient: `permission-result {ok, pane, id, choice, err?}`. `err`: `guest` | `pane` | `stale` | `choice` | `tmux`. Nomlash `model-result` bilan bir xil.

Klient (3-bosqich):
- `prompt`, `detail`, `label` — pane'dan olingan ishonchsiz matn. Faqat `textContent` bilan chiziladi, `innerHTML` taqiqlanadi.
- Tugma nomlari `kind` bo'yicha: `allow` → "Ha", `allow_always` → "Ha, doim", `deny` → "Yo'q", `other` → asl `label`. Asl `label` tooltip'da ko'rsatiladi.
- Javob kelguncha tugmalar o'chiriladi. `stale` kelsa — "Dialog yopilgan" toast'i.

### 3.7 Server bo'linishi — qisqa qaror

| Variant | Plyus | Minus |
|---|---|---|
| A. server.js'ni shundayligicha qoldirish | — | P3, P7, P8 qoladi |
| B. **Modullarga bo'lish (`server/`) + umumiy poller** | kichik, dependency qo'shilmaydi, test qilish oson | ~1 kun ish |
| C. Express/Fastify'ga o'tish | marshrutlar qulay | dependency qo'shiladi, internetsiz o'rnatish qiyinlashadi, 5 ta marshrut uchun ortiqcha |

Tavsiya — **B**. Bundan tashqari `cpanel-state` narxi (0.13 s Python) cpanel tomonida — bu tashqi bog'liqlik. **Yangilanish 2026-12-03:** `cpanel-state --all --json` tayyor (javlonbek-team-lead). Chiqish: `{ts, offices: {"cp-<repo>": {agents: [{role, pane, state, since, what, tokens: {today, convo, ctx, helpers_today, split}}], error?}}, error?}`, har doim exit 0. 7 ofis uchun bitta chaqiruv ~0.10 s CPU (SA tekshirdi). Eskicha esa ofis boshiga 0.11–0.13 s ketardi. Token skani ≤ 1 marta / 5 s. Server poller'i bir tikda bitta `--all --json` chaqiradi (kamida 1 obunachi bo'lsa) va ofis bo'yicha diff qiladi. JSON xato bo'lsa eski `cpanel-state <sess>` formatiga qaytadi. Ofislar ro'yxati manbasi o'zgarmaydi: `--all` cp-javlonbek'ni ham qaytaradi, u ro'yxatga, ayniqsa mehmon rejimida, qo'shilmaydi.

---

## 4. Tezlik choralari (kutilgan samara bilan)

| Chora | Qayerda | Kutilgan samara |
|---|---|---|
| Statik geometriyani material bo'yicha merge qilish, mebel uchun InstancedMesh, bir xil geometriyalarni qayta ishlatish | sahna | 4174 → ≤300 draw call. Main thread 84 % → <35 % |
| Render-on-demand (idle/ambient/interactive), `document.hidden` bo'lsa 0 | sahna loop | Jim holatda renderer ~100 % va GPU ~100 % → ≈0 |
| GTAO'ni `med` sifatda o'chirish yoki bake qilish | sahna | Draw call ×2 kamayadi (AO normal pass yo'qoladi), GPU −20–30 % (o'lchovda 143 → 114 %) |
| Statik soya (autoUpdate=false), odamlarga blob soya | sahna | Shadow pass 1045 caster → faqat dinamik |
| 12 PointLight → emissive va 1–2 ta yorug'lik | sahna | Fragment shader yengillashadi |
| Odam mesh'larini offline tayyorlash, `compileAsync`, meshopt | asset'lar | 2.4–3.3 s long task → <200 ms. 7.2 → ~3 MB |
| Canvas teksturalarini faqat o'zgarganda yangilash, monitorlarda UV-scroll | sahna | GPU upload ~4 Hz × N → ≈0 |
| Yorliqlarni diff bilan yangilash, pozitsiyani faqat chizilgan kadrda | UI va sahna | DOM yozuvlari 25×60/s → faqat o'zgarganda |
| Umumiy poller va faqat o'zgarganda yuborish | server | 5 tab: 55 % → ~18 % yadro (1 tab narxi) |
| `visibility` xabari bilan yashirin tabni pauza qilish | server va klient | Yashirin tab ~0 % |
| Bitta tmux exec va moslashuvchan ekran intervali | server | Drawer ochiq bo'lsa +11 % → ~+3 % |
| Bildirishnomalar: fs.watch, tail, delta | server | Har o'zgarishda 31 KB → yuzlab bayt |
| HTTP: ETag/304, `models/` va `vendor/` uchun uzoq kesh | server | Qayta yuklashda 9.5 MB → ~0 (mehmon rejimida tarmoq orqali muhim) |
| sync fs → async, exec parallelligini cheklash | server | Event loop bloklanmaydi |

---

## 5. Build: bundler kerakmi?

| Variant | Plyus | Minus |
|---|---|---|
| **A. Native ESM + importmap (bundler yo'q)** | Dev = prod, build qadami yo'q, `build.sh` faqat nusxalaydi, internetsiz | Minify yo'q (JS 2.2 MB), localhost/HTTP/1.1 orqali ~40 ta modul so'rovi |
| B. esbuild (bitta binary, devDependency) | Minify va tree-shake: three 1.3 MB → ~0.6 MB. Bitta fayl | Platformaga bog'liq binary node_modules'da bo'lishi kerak (bir marta internet bilan o'rnatiladi). Build qadami qo'shiladi |
| C. Vite | HMR | Dev server va katta dependency daraxti. Bizga ortiqcha |

**Qaror taklifi: A.** O'lchov bo'yicha yuklanishdagi 3 s ning asosiy qismi JS hajmidan emas, runtime mesh qayta ishlash va shader'dan kelyapti (P4). Minify bu yerda ~100–200 ms beradi xolos. Shu sabab 5-bosqichda esbuild faqat **ixtiyoriy** `./build.sh --minify` sifatida qo'shiladi. esbuild bo'lmasa build oddiy nusxalash bilan ishlayveradi.

`build.sh` saqlanadi. Unga qo'shiladigan fayllar:
- `server/`, `public/src`, `styles`, `vendor/fonts`, `icons.svg`;
- three addon'lari: `meshopt_decoder.module.js`.

Olib tashlanadiganlar:
- GTAO butunlay olib tashlanadi, `high` sifatda ham (foydalanuvchi tasdiqladi, 2026-12-03; technical-artist dalili: artefakt beradi va 2× qimmat). O'rniga bake qilingan kontakt-AO;
- `RoundedBoxGeometry`, `SimplexNoise` (yangi sahnada kerak bo'lmasa).

---

## 6. Migratsiya rejasi

Har bosqich alohida git commit/branch, ishlaydigan holatda yakunlanadi va mustaqil tekshiriladi. Rollback: oldingi bosqich tegiga `git revert`/`checkout`. Ishlab turgan nusxa (`~/.local/share/claude-office`) faqat bosqich QA'dan o'tgach `build.sh` bilan yangilanadi.

| # | Bosqich | Kim | Hajm | Tekshirish (qabul) |
|---|---|---|---|---|
| 1 | **Server: bo'lish va samaradorlik.** `server/` modullari, umumiy state-poller, faqat o'zgarganda yuborish, `visibility`, bitta tmux exec, moslashuvchan ekran intervali, notifs delta (v2 da), ETag/304, async fs, pane ofisga tegishliligini tekshirish. Protokol orqaga mos | backend-developer (+ security-engineer pane va auth ko'rigi) | ~1–1.5 kun | `tools/qa/srvcpu.js`: Reliz A — 1 klient ≤ 20 % yadro, klientlar soniga bog'liq emas; Reliz B maqsadi ≤ 12 % (`cpanel-state --serve` va moslashuvchan interval). Team-lead qarori, 2026-12-03; BUG-P2 (3 ofis, 21.8 %) Reliz B'da yopiladi, yashirin tab ≈ 0, drawer ≤ +4 % yadro. Eski `office.js` o'zgarishsiz ishlaydi |
| 2 | **Klient skeleti.** `public/src/` (core/store, bus, net/ws, ui/*) — hozirgi UI ko'chiriladi, ko'rinish o'zgarmaydi. 2D piksel rejim o'chiriladi. `office3d.js` `scene/legacy/` ga o'tadi va kontrakt adapteri orqali ulanadi. Arzon tezlashtirishlar: render-on-demand loop, vivеска guard, AO standart bo'yicha o'chiq, yorliqlar diff | frontend-developer | ~2–3 kun | `window.officeApi`/`setView3d` yo'q. QA regress ro'yxati (ofis almashtirish, drawer, terminal, task, model, bildirishnoma, mehmon rejimi). Jim holatda 0 fps |
| 3 | **Yangi UI dizayni.** `tokens.css`/`components.css`, topbar, roster rail, diqqat banneri, sheet drawer, bildirishnomalar filtri, HUD, z-qatlamlar | frontend-developer (spec: ui-ux-designer) | ~3–4 kun | Dizayn spec bo'yicha QA. Yorliqlar modal ostida qoladi. Sahna kontraktiga tegilmaydi |
| 4 | **Yangi 3D sahna.** Prototip `prototype/` da, keyin `scene/` ga kontrakt bo'yicha. Asset'lar GLB+meshopt, pod joylashuvi, instancing, baked yorug'lik. Avval `?scene=new` flag ostida, keyin standart. Oxirida `scene/legacy`, `humans.js` (yoki uning yangi versiyasi) va GTAO o'chiriladi | technical-artist (integratsiya: frontend-developer) | ~4–6 kun | §3.4 budjeti `stats()` va `tools/perf/measure.js` orqali: ≤300 call, ≤500 k tri, jim holatda 0 fps, birinchi kadr <1 s |
| 5 | **Build va mustahkamlash.** `build.sh` yangilanadi (fonts, icons, meshopt, server/), ixtiyoriy `--minify` (esbuild), `tools/perf` budjet skripti, to'liq regress, ishlab turgan nusxani yangilash | frontend-developer + qa-engineer | ~1 kun | Internetsiz toza papkada `build.sh out && node out/server.js` ishlaydi. Budjet skripti yashil |

Parallellik:
- 1-bosqich 2-bosqich bilan parallel ketadi (protokol orqaga mos).
- 3- va 4-bosqichlar 2-bosqich kontraktni muzlatgandan keyin parallel ketadi. technical-artist prototipi hozirdan boshlanishi mumkin.

Jami taxminan 11–15 ish kuni.

### 6.1 Parallel ish chegaralari (2026-12-03, Phase 1 kengaytirildi; hakam — system-architect)

Har ishchi faqat o'z ustunidagi fayllarga yozadi. Boshqa fayl kerak bo'lsa — egasiga yoki SA'ga yoziladi. Merge tartibi: stage1 → stage1b → stage2 → stage3 → stage4-assets → stage4-scene. Merge'larni SA qiladi: qa-engineer tekshiruvidan keyin, lokal, har merge'dan keyin tezkor smoke bilan.

| Ishchi | Branch / worktree | Port | Yozadi | Tegmaydi |
|---|---|---|---|---|
| backend-developer | `stage1-server` / `../claude-office-stage1` | **7802** (mehmon sinovi 7797, build sinovi 7798) | `server.js`, `server/*` (permission.js, security.js dan tashqari), `server/login.html`, `test/server/*`. Pane oladigan hamma amallar (`input`, `task`, `model`, `scroll`, `fit`, `watch`, `answer_permission`) `ws.js`'da bitta tekshiruv nuqtasidan o'tadi: `authorizePane(client, pane)`. Stage1'da u haqiqiy tekshiruv qiladi — pane poller `lastState`'ning agents/services ro'yxatida bo'lishi shart. Stage1b funksiya ichini `security.isOfficePane` bilan almashtiradi. Poller'da `enrich(state, sess)` hook'i bo'ladi, exec.js'da `capture`/`sendKeysLiteral` yordamchilari | `public/*`, `server/permission.js`, `server/security.js` |
| backend-developer-2 | `stage1b-permission` / `../claude-office-stage1b` | **7792** (7797 band — stage1 mehmon sinovi) | `server/permission.js` (aniqlash + `answer_permission`), `server/security.js` (pane allowlist, XFF/ishonchli IP, `docs/security-review.md` fix'lari), ularning testlari, `docs/tasks/permission-protocol.md`. Modullar sof: tmux/state funksiyalari parametr sifatida beriladi (DI), stage1 modullari import qilinmaydi | `server.js` va boshqa `server/*`. Stage1 merge bo'lgach main ustiga rebase qilib, poller va `ws.js`'ga ulaydi |
| frontend-developer | `stage2-client` / `../claude-office-stage2` | 7795 | `public/index.html`, `public/office.js` (o'chiradi), `public/office.css` (2D qoidalari), `public/src/{main.js, core/*, net/*}`, `public/src/ui/*` (hozirgi UI ko'chirmasi), `public/src/scene/index.js` (fasad) va `scene/legacy/*` (`git mv`), `test/client/*`, `docs/tasks/store-api.md` (frontend-developer-2 bilan) | `public/src/ui3/*`, `public/styles/*`, `public/models/*`, `tools/assets/*` |
| frontend-developer-2 | `stage3-ui` / `../claude-office-stage3` | **7793** | `public/src/ui3/*` (yangi komponentlar), `public/styles/*`, `public/icons.svg`, `public/ui-dev.html` (mock harness), `public/src/core/strings.js`, `server/login.html` (faqat dizayn, stage1 merge bo'lgach; login sahifasi faqat shu yerda bo'ladi, `public/login.html` yaratilmaydi) | `index.html`, `office.js`, `office.css`, `src/main.js`, `src/core/*` (strings.js'dan tashqari), `src/net/*`, `src/ui/*.js`. Store/bus'dan faqat `store-api.md` orqali foydalanadi. Stage2 main'ga tushgach rebase qiladi va `ui3/*` ni `ui/*` o'rniga `git mv` qiladi, `main.js`'ni ulaydi |
| technical-artist-2 | `stage4-assets` / `../claude-office-stage4-assets` | **7794** (statik server kerak bo'lsa) | `tools/assets/*`, `public/models/*` dagi **yangi** fayllar, `docs/build-additions.md` | Mavjud `public/models/*` fayllari (legacy sahna ishlatadi), `public/src/*`, `build.sh` (o'zgarishi `build-additions.md` orqali, 5-bosqichda) |
| technical-artist | `stage4-scene` / `../claude-office-stage4` | 7790 (prototip), **7791** (repo serveri) | `prototype/*`, `docs/scene-plan.md`, yangi sahna `public/src/scene/{render,world,props,characters,fx}/*`, `public/src/scene/assets.js`, `public/src/scene/new.js` (kontrakt bo'yicha `createScene`) | `public/humans.js` va `public/office3d.js` (stage2 ularni `scene/legacy/` ga ko'chiradi; yangi odamlar `scene/characters/` da yoziladi), `scene/index.js` (fasad — stage2; `?scene=new` tanlovi fasadda) |

Ma'lum merge xavfi: main ish daraxtida `prototype/` va `design/` commit qilinmagan, `docs/scene-plan.md` o'zgartirilgan. stage4-scene'da `prototype/` va `scene-plan.md` commit qilingan. stage4-scene merge'idan oldin bu holat technical-artist bilan tozalanadi.

**Uzluksiz merge (2026-12-03, team-lead, foydalanuvchi "tezroq" degach):**
- Developer o'z qabul mezonlarini tekshiradi va SA'ga "tayyor" deydi.
- SA branch'ni main ustiga rebase qiladi va smoke o'tkazadi: server ko'tariladi, sahifa ochiladi, `tools/qa/ws-probe.js` va `tools/qa/srvcpu.js` 1 daqiqa ishlaydi. O'tsa — darhol `--no-ff` merge. QA kutilmaydi.
- Merge smoke ro'yxati (SA, 127.0.0.1:7801, sandbox env, load < 14 bo'lganda):
  1. server ko'tariladi, `/` → 200 (mehmonsiz rejim);
  2. Host-guard: `Host: evil.example` yoki `X-Forwarded-For` bilan so'rov → 403;
  3. mehmon rejimi (`OFFICE_GUEST=1`, 127.0.0.1): `Origin: null` bilan WS ulanishi server'ni yiqitmaydi (rad etiladi yoki login so'raydi, jarayon tirik qoladi);
  4. `tools/qa/ws-probe.js` — hello v2, state keladi;
  5. `tools/qa/srvcpu.js` 1 daqiqa — raqam team-lead'ga yuboriladi;
  6. klient bosqichlaridan keyin `tools/qa/measure.js` (ws-guard bilan) — draw call va fps.
- QA main'ni parallel tekshiradi. Bug egasiga to'g'ridan-to'g'ri beriladi, egasi main'da yoki qisqa fix branch'da tuzatadi.
- Ishlab turgan nusxa (7788) faqat `build.sh` bilan yangilanadi, shuning uchun main'dagi vaqtinchalik bug unga yetib bormaydi.
- Qisman merge mumkin, agar main ishlaydigan holatda qolsa (masalan stage2'da avval store/net qismi, sahna adapteri keyin).
- Bitta manba qoidasi: stage1b ulanganda `auth.clientIp`, `ws.authorizePane` va `http.isLocalRequest` ichi `security.js` ga topshiriladi. Ikki xil implementatsiya qolmaydi.
- Host-guard (security-engineer tasdiqlagan, 2026-12-03): mehmonsiz rejimda so'rov faqat proxy sarlavhalarisiz, aniq `Host: 127.0.0.1|localhost:<PORT>` va (WS uchun) aniq `Origin` bilan qabul qilinadi, aks holda 403. Sabab: Funnel/proxy orqali tasodifan ochilib qolgan port login'siz terminal bermasligi kerak. Mehmon rejimi (Funnel orqasida) bu guard'dan o'tmaydi — u login bilan himoyalangan.
- Sahna fayllari: technical-artist-2 — `scene/world/*`, `scene/props/*` (mebel batch'idan keyin). technical-artist — `scene/render/*` (yorug'lik shu yerda), `scene/fx/*`, `scene/characters/*`, `scene/new.js`, `scene/assets.js`.

**Login va pre-auth allowlist (2026-12-03).** Pre-auth statik allowlist (team-lead, 2026-12-03): autentifikatsiyadan oldin faqat aniq fayllar ochiq — `styles/fonts.css`, `styles/tokens.css`, `styles/components.css`, `styles/login.css`, `icons.svg` va `vendor/fonts/<nom>.woff2` (nom `^[A-Za-z0-9._-]+\.woff2$`). Butun papka ochilmaydi. Yo'l avval decode va normalize qilinadi, `..` yoki qo'shimcha `/` bo'lsa rad etiladi. Faqat GET/HEAD ishlaydi, Content-Type qat'iy belgilanadi. Ro'yxatdan tashqari hamma narsa auth'dan oldin yopiq: rasm, JS, WS va tashqi domen. Fayl yo'q bo'lsa 404 qaytadi. Ro'yxat bitta konstanta bo'lib turadi (`auth.js`), gate uni ishlatadi. `<!--ERR-->` matni serverda HTML-escape qilinadi. Ro'yxatni security-engineer security-review doirasida tasdiqlaydi.

**TAQIQLANGAN portlar (2026-12-03, security-engineer topilmasidan keyin):** 7788 — ishlab turgan nusxa. 7799 — cpanel-office mehmon porti, Tailscale Funnel `/office` orqali internetga ochiq. Shuningdek Funnel'dagi boshqa portlar ham taqiqlangan: 3200, 3410, 3500, 3600, 7890, 10000 (`tailscale serve status` bilan tekshirilgan). Bu portlarda dev/test server ishga tushirilmaydi. Phase 0'da 7799 noto'g'ri tanlangan edi (SA xatosi).

**Haqiqiy ofislarga tegmaslik (2026-12-03, QA hodisasidan keyin):** brauzer va WS testlari, perf o'lchovlari haqiqiy cp-* sessiyalarga kiritish yubormasligi shart. Bunga uch qoida bilan erishiladi:
- test serveri `eval "$(tools/qa/sandbox.sh env)"` muhitida ishga tushiriladi va faqat `cp-qa-sandbox` ni ko'radi;
- Playwright skriptlari `tools/qa/ws-guard.js` ni ulaydi: sandbox'dan tashqari pane'larga `input/task/model/fit/scroll/open/answer_permission` bloklanadi;
- haqiqiy ofis nomi bilan (masalan `measure.js auth-service`) faqat kiritishsiz, faqat ko'rish senariysi ishlatiladi.

Hodisa: drawer'ni raqam tugmasi bilan ochishda raqam terminalga ham ketgan (BUG-1). Natijada QA testida `1` auth-service team-lead pane'iga tushgan.

**Umumiy kataloglar (2026-12-03, ms-playwright hodisasidan keyin):** repo'dan tashqaridagi umumiy kataloglarni (`~/.cache`, `~/.local`, boshqalarning `/tmp` papkalari) o'chirish, tozalash yoki qayta o'rnatish faqat foydalanuvchi "ha" desa qilinadi. `playwright install` (`npx playwright install`, `playwright-core cli.js install` va boshqa ko'rinishlari) ham shu qoidaga kiradi, chunki u o'rnatishdan keyin boshqa versiyalarning brauzerlarini avtomatik o'chiradi (GC). Hodisa: Firefox o'rnatilganda chromium va headless-shell o'chib ketgan. Brauzer tekshiruvlari tizimdagi `/usr/bin/google-chrome` bilan qilinadi.

Dev server qoidalari: faqat `127.0.0.1` ga bind qilinadi. Mehmon rejimi sinovi (`OFFICE_GUEST=1`, HOST 0.0.0.0) qisqa bo'ladi va darhol to'xtatiladi. Yangi port olishdan oldin `ss -ltn` va `tailscale serve status` tekshiriladi.

Portlar: 7796 — dizayn mockup, 7781–7784 — QA sandbox. Bo'sh portlar (2026-12-03 tekshirildi): 7789.

**Xavflar:**
- `cpanel-state` narxi tashqi bog'liqlik (§3.7).
- Yangi sahna kechiksa, 2-bosqichdagi legacy adapter va arzon tezlashtirishlar baribir foyda beradi.
- Umumiy noutbuk qoidasi: perf o'lchovlari bitta-bitta, boshqa og'ir ish yo'qligida bajariladi.

---

## 7. Ochiq savollar (foydalanuvchi yoki team-lead uchun)
1. 1-bosqichda protokol v2 (`notif-add`, `visibility`) ma'qulmi, yoki faqat server ichki optimizatsiyalari bilan cheklanamizmi?
2. ~~GTAO~~ — **hal qilindi** (foydalanuvchi, 2026-12-03): butunlay olib tashlanadi, `high` sifatda ham. O'rniga bake qilingan kontakt-AO.
   Protokol v2 va "bundler yo'q" qarorlari ham team-lead tomonidan tasdiqlandi. P9 (xavfsizlik) bo'yicha security-engineer auditi buyurildi: natija `docs/security-review.md` da bo'ladi, fix'lar 1-bosqichga kiradi.
3. cpanel tomonida `cpanel-state --all/JSON` so'rovini kim ochadi? (cpanel bu repo'dan tashqarida)
4. Mehmon rejimi xavfsizligi (P9) — security-engineer'ga alohida topshiriq beriladimi?
5. Ixtiyoriy ruxsat paneli ("Ha / Ha, doim / Yo'q", §3.5) kerakmi? Kerak bo'lsa, u alohida bosqich bo'ladi va security-engineer ko'rigidan o'tadi.
