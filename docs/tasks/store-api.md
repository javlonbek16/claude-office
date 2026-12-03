# Klient store / actions / bus API (2- va 3-bosqich uchun kelishuv)

- Egasi: frontend-developer (2-bosqich: `core/*`, `net/*`, `main.js`). Foydalanuvchi: frontend-developer-2 (3-bosqich `ui/*`).
- Ko'rib chiquvchi: system-architect.
- Holat: tasdiqlangan 2026-12-03 (system-architect). O'zgartirish faqat ikkala tomon kelishgach.
- Kod: `public/src/core/store.js`, `core/actions.js`, `core/bus.js`, `net/ws.js`, `net/protocol.js` (typedef'lar shu yerda).

## 1. Komponent qanday ulanadi

Har UI komponenti bitta funksiya eksport qiladi:

```
export function mount(el, ctx) → { destroy?() }
ctx = { store, bus, ws /* faqat { on } */, actions, scene? }
```

- `el` — komponent ildizi (index.html'dagi konteyner). Komponent faqat shu `el` ichini boshqaradi (toast/popover qatlamlari — o'z konteyneri bilan).
- Komponent **store'ni yozmaydi**. O'zgartirish faqat `actions.*` orqali. Bitta istisno yo'q.
- `ctx.ws` — faqat `{ on }` fasadi, `send` yo'q: server xabarlari faqat `actions` orqali ketadi. `ws.on(type, cb)` — o'qish uchun (terminal `screen`, natija xabarlari).
- `scene` faqat `labels.js` va `hud.js` ga beriladi (yorliq va kamera tugmalari uchun).

## 2. Store

```
store.get() → State
store.set(patch)                      // faqat core/actions.js va net/ws.js chaqiradi
store.subscribe(selector, cb, eq?) → unsubscribe
  // cb(next, prev) faqat selector natijasi o'zgarganda; boshlang'ich chaqiruv yo'q —
  // komponent mount paytida o'zi bir marta chizadi.
  // eq standart: Object.is, massivlar uchun sayoz taqqoslash.
```

Normalizatsiya (WS → store): mazmuni o'zgarmagan agent/servis/ofis obyekti **eski nusxa bo'lib qoladi**. Shuning uchun `prev === next` tekshiruvi yetarli. Store obyektlarini mutatsiya qilmang.

### State shakli

```
State = {
  conn:    'connecting' | 'open' | 'closed' | 'denied',
           // 'denied': ketma-ket 2 ta onopen'siz yopilishdan keyin GET /auth/status → {ok:false}; qayta ulanish to'xtaydi.
           // UI banner: authMode 'owner' → "Ofisni cpanel-office bilan qayta oching", 'guest' → "Parol bilan qayta kiring"
  authMode: null | 'owner' | 'guest',
  proto:   1 | 2,                 // server hello.v (yo'q bo'lsa 1)
  guest:   boolean,
  offices: string[],              // tmux sessiya nomlari, "cp-<repo>"
  office:  Office | null,         // joriy ofis
  current: Current | null,        // ochiq sheet
  notifs:  Notif[],               // eskidan yangiga, ≤ 200
  readIds: Set<string>,           // o'zgarganda yangi Set
  permPending: { [pane]: id },    // answerPermission yuborilgan, javob kutilyapti
  guestShare: null | { enabled: boolean, offices: string[], showBranch: boolean },
           // mehmonga ulashish (arch §3.6.2): faqat egasi klientida state.guestShare dan; mehmon rejimida doim null.
           // UI: ulashilgan ofis tabida eye belgisi, topbar'da "Mehmon · N ofis" pill. Toggle yo'q (C bosqichi).
  ui: {
    quality: 'low' | 'med' | 'high',   // prefs, standart 'med'
    sheetMax: boolean,                 // 2-bosqich: ⤢ tugmasi
    sceneState: 'loading' | 'ready' | 'error' | 'off',   // sahna 'ready'/'error' hodisalaridan; 'off' — skipScene()
    // 3-bosqich (frontend-developer-2 bilan kelishilgan):
    sheetSnap: 40 | 64 | 92,           // prefs
    railCollapsed: boolean,            // prefs
    timeOfDay: 'auto' | 'day' | 'night',   // prefs, standart 'auto'
    notifOpen: boolean,                // vaqtinchalik
    modal: null | 'open-office',       // vaqtinchalik
  },
}

Office  = { sess, repo, dir, branch, agents: Agent[], services: Service[] }
Agent   = { role, pane, state: 'busy'|'waiting'|'idle'|'off', when, what, model,
            color /* tmux rang nomi; hex uchun roles.colorOf(agent) */,
            helpers: [{ type, desc }],
            tokens: { today, total, ctx, helpers, parts: [in, cacheWrite, cacheRead, out] },
            permission?: { id, type: 'tool'|'trust'|'question'|'plan', prompt, detail,
                           options: [{ key /* '1'-'9'|'y'|'n' */, label, kind: 'allow'|'allow_always'|'deny'|'other' }] } }
            // arch §3.6.1, faqat v2 server. Noma'lum type ko'rsatilmaydi; tarjima faqat kind bo'yicha, label parse qilinmaydi
Service = { name, pane, running, code }
Current = { kind: 'agent', role, pane } | { kind: 'service', name, pane }
Notif   = { id, ts /* sek */, sess, pane, role, msg, warn, kind? /* 'permission'|'done'|'error' */ }
```

Mehmon rejimida (`guest: true`) server `dir`, `pane`, `permission` ni bo'sh/yo'q qilib yuboradi.

### Tayyor selektorlar (`core/store.js` dan eksport)

- `selAgent(role)(state)` → Agent | undefined
- `selCurrentAgent(state)` → ochiq agent obyekti (yo'q bo'lsa undefined)
- `selUnread(state)` → o'qilmagan bildirishnomalar soni
- `selWaiting(state)` → `waiting` holatdagi agentlar (roster/banner uchun)

## 3. Actions (`core/actions.js`, main.js yaratadi)

| Funksiya | Nima qiladi |
|---|---|
| `openAgent(role)` | `current` = agent, sahna `focus`, server `watch` |
| `openService(name)` | `current` = servis, sahna `focus({kind:'rack'})` |
| `openRack()` | servis 0 ta → toast; 1 ta → `openService`; ko'p → bus `rack-menu` (ro'yxatni UI chizadi) |
| `closeSheet()` | `current = null`, `watch null`, sahna `focus(null)` |
| `switchOffice(sess)` | sheet yopiladi, server `office` |
| `sendTask(text)` | joriy pane'ga topshiriq, task tarixiga yozadi, toast |
| `setModel(model)` | joriy agent modelini almashtirish; natija — `ws.on('model-result')` |
| `answerPermission(pane, id, choice, {confirm?})` | `{t:"answer_permission", pane, id, choice, confirm?}` (`confirm:"always"` — allow_always uchun majburiy) (security ko'rigidan so'ng yoqiladi). `proto < 2` yoki mehmon bo'lsa no-op. Javob kelguncha (`permission-result` yoki `state`da shu pane'da `permission.id` o'zgarguncha) `permPending[pane] = id`. Natija — `ws.on('permission-result')` |
| `markRead(ids)` / `markAllRead()` | `readIds` + prefs |
| `openNotif(notif)` | o'qilgan qiladi; boshqa ofisda bo'lsa avval ofisni almashtiradi, kelgach xodimni ochadi |
| `loadConvos(dir)` / `openOffice(dir, resume)` | modal: suhbatlar ro'yxati va ofis ochish |
| `toast(text, { warn, ms, onClick })` | bus `toast` |
| `setQuality(level, {save?})` | `ui.quality` + prefs (`save:false` — avtomatik tanlov, yozilmaydi) + `scene.setQuality`. Sifat tanlanmagan bo'lsa: touch (`pointer: coarse`) va mehmon — `'low'` |
| `skipScene()` | "Sahnasiz davom etish": `scene.dispose()`, `ui.sceneState = 'off'`; UI (rail, sheet, terminal) ishlayveradi |
| `setUi(patch)` | `ui` bo'limi (sheetMax, keyinchalik sheetSnap/railCollapsed) + prefs |
| `highlight(target \| null)` | `scene.setHighlight` (roster hover) |
| `setTimeOfDay(mode)` | `ui.timeOfDay` + prefs + `scene.setTimeOfDay` |
| `camera(action)` | HUD: `'rotate-left'\|'rotate-right'\|'zoom-in'\|'zoom-out'\|'home'` → sahna (kontraktdan tashqari, ixtiyoriy metod `scene.cameraCommand`) |
| `taskHistory()` | ↑/↓ uchun saqlangan topshiriqlar (massiv nusxasi) |
| `termInput(data)` / `termScroll({up, n, x, y})` / `termFit(cols, rows)` | terminal ko'zgusi → joriy pane (`input`, `scroll`, `fit`) |

## 4. Bus (`core/bus.js`): `bus.on(name, cb) → off`, `bus.emit(name, payload)`

UI ↔ UI va sahna → UI xabarlari (store'ga tegmaydi):

| Hodisa | Payload | Kim chiqaradi → kim tinglaydi |
|---|---|---|
| `select` | `{kind:'agent', role} \| {kind:'rack'} \| null` | sahna (main.js ko'prigi orqali) → main (openAgent/openRack/closeSheet) |
| `hover` | `{kind, role} \| null` | sahna (main.js ko'prigi orqali) → UI (ixtiyoriy) |
| `toast` | `{ text, warn?, ms?, onClick? }` | hamma → notify |
| `rack-menu` | `Service[]` | actions.openRack → UI menyu |
| `scene-view` | `{ zoom, azimuth, pxPerUnit? }` | sahna `view` (main.js ko'prigi orqali) → labels |
| `scene-activity` | `{ role, doing, game, talkTo, listenTo, walking }` | sahna ixtiyoriy `activity` hodisasi (main.js ko'prigi orqali) → labels. Chiqarilmasa — yorliq "☕ tayyor" |

Sahna bus'ni bilmaydi: `main.js` `scene.on('select'|'hover'|'view'|'activity')` ni bus'ga ko'prik qiladi. `scene.cameraCommand` bo'lmasa HUD kamera tugmalari yashiriladi.

## 5. WS (`net/ws.js`)

- `ws.on(type, cb) → off` — server xabari turi bo'yicha (`screen`, `model-result`, `convos`, `opened`, `toast`, `permission-result`, `notifs`, `notif-add`). `state`/`hello`/`notifs` store'ga ws.js o'zi yozadi.
- `screen` store orqali o'tmaydi (tez yo'l) — `ui/terminal.js` `ws.on('screen')` bilan oladi.
- Ulanish holati — `store.conn`.
- Ochilganda `{t:"hello", v:2}`; joriy pane bo'lsa `watch` qayta yuboriladi.
- Oxirgi ofis: `prefs.lastOffice()` (`claude-office-last-office`) `createWs({initialOffice})` ga beriladi. Birinchi `state` kelganda u `offices` ichida bo'lsa va server boshqa ofisni bergan bo'lsa, `office` so'raladi va standart ofis store'ga yozilmaydi. Ro'yxatda bo'lmasa server bergan ofis (offices[0]) qoladi. Egasi va mehmon uchun bir xil. `main.js` har ofis almashganda yozadi. Qayta ulanish backoff bilan 1.5 s → 10 s.
- `visibilitychange` da `{t:"visibility", hidden}` — faqat `proto === 2` da (server hello'si `v:2` bo'lsa; ulanganda tab yashirin bo'lsa hello kelgach darhol).

## 6. Fayl chegarasi

- 2-bosqich (frontend-developer, branch `stage2-client`): `public/src/{main.js,core/*,net/*,scene/index.js,scene/legacy/*}`, `public/src/ui/*` (hozirgi UI'ning ko'rinishi o'zgarmagan porti), `index.html`, `office.css`, `styles/fonts.css`, `vendor/fonts/*`.
- 3-bosqich (frontend-developer-2, branch `stage3-ui`): `public/src/ui3/*`, `public/styles/{tokens,components}.css`, `public/icons.svg`, `public/ui-dev.html`, `public/src/ui3/dev/*`.
- Integratsiya (2-bosqich main'ga tushgach, birga): `ui3/*` → `ui/*`, eski port o'chadi, `mount(el, ctx)` imzosi va §2–5 o'zgarmaydi.
- Terminal: mantiq (fit, selection-copy, wheel→scroll, `charSize`) — `ui/terminal.js` (2-bosqich); konteyner, scroll pill, xterm temasi — 3-bosqich.
