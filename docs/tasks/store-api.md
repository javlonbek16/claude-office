# Klient store / actions / bus API (2- va 3-bosqich uchun kelishuv)

- Egasi: frontend-developer (2-bosqich: `core/*`, `net/*`, `main.js`). Foydalanuvchi: frontend-developer-2 (3-bosqich `ui/*`).
- Ko'rib chiquvchi: system-architect.
- Holat: taklif, 2026-12-03. O'zgartirish faqat ikkala tomon kelishgach.
- Kod: `public/src/core/store.js`, `core/actions.js`, `core/bus.js`, `net/ws.js`, `net/protocol.js` (typedef'lar shu yerda).

## 1. Komponent qanday ulanadi

Har UI komponenti bitta funksiya eksport qiladi:

```
export function mount(el, ctx) → { destroy?() }
ctx = { store, bus, ws, actions, scene? }
```

- `el` — komponent ildizi (index.html'dagi konteyner). Komponent faqat shu `el` ichini boshqaradi (toast/popover qatlamlari — o'z konteyneri bilan).
- Komponent **store'ni yozmaydi**. O'zgartirish faqat `actions.*` orqali. Bitta istisno yo'q.
- `ws.send` ni UI to'g'ridan-to'g'ri chaqirmaydi — `actions` ichida. `ws.on(type, cb)` ni o'qish uchun ishlatish mumkin (terminal `screen`, natija xabarlari).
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
  conn:    'connecting' | 'open' | 'closed',
  proto:   1 | 2,                 // server hello.v (yo'q bo'lsa 1)
  guest:   boolean,
  offices: string[],              // tmux sessiya nomlari, "cp-<repo>"
  office:  Office | null,         // joriy ofis
  current: Current | null,        // ochiq sheet
  notifs:  Notif[],               // eskidan yangiga, ≤ 200
  readIds: Set<string>,           // o'zgarganda yangi Set
  ui: {
    quality: 'low' | 'med' | 'high',   // prefs, standart 'med'
    sheetMax: boolean,                 // 2-bosqich: ⤢ tugmasi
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
            permission?: { id, prompt, detail, options: [{ key, label }] } }   // arch §3.6.1, faqat v2 server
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
| `answerPermission(pane, id, choice)` | `{t:"answer_permission", pane, id, choice}` (3-bosqichdan keyin, security ko'rigidan so'ng yoqiladi; mehmonda no-op). Natija — `ws.on('permission-result')` |
| `markRead(ids)` / `markAllRead()` | `readIds` + prefs |
| `openNotif(notif)` | o'qilgan qiladi; boshqa ofisda bo'lsa avval ofisni almashtiradi, kelgach xodimni ochadi |
| `loadConvos(dir)` / `openOffice(dir, resume)` | modal: suhbatlar ro'yxati va ofis ochish |
| `toast(text, { warn, ms, onClick })` | bus `toast` |
| `setQuality(level)` | `ui.quality` + prefs + `scene.setQuality` |
| `setUi(patch)` | `ui` bo'limi (sheetMax, keyinchalik sheetSnap/railCollapsed) + prefs |
| `highlight(target \| null)` | `scene.setHighlight` (roster hover) |
| `setTimeOfDay(mode)` | `ui.timeOfDay` + prefs + `scene.setTimeOfDay` |
| `camera(action)` | HUD: `'rotate-left'\|'rotate-right'\|'zoom-in'\|'zoom-out'\|'home'` → sahna (kontraktdan tashqari, ixtiyoriy metod `scene.cameraCommand`) |
| `taskHistory()` | ↑/↓ uchun saqlangan topshiriqlar (massiv nusxasi) |

## 4. Bus (`core/bus.js`): `bus.on(name, cb) → off`, `bus.emit(name, payload)`

UI ↔ UI va sahna → UI xabarlari (store'ga tegmaydi):

| Hodisa | Payload | Kim chiqaradi → kim tinglaydi |
|---|---|---|
| `select` | `{kind:'agent', role} \| {kind:'rack'} \| null` | sahna → main (openAgent/openRack/closeSheet) |
| `hover` | `{kind, role} \| null` | sahna → UI (ixtiyoriy) |
| `toast` | `{ text, warn?, ms?, onClick? }` | hamma → notify |
| `rack-menu` | `Service[]` | actions.openRack → UI menyu |
| `scene-view` | `{ zoom, azimuth, pxPerUnit? }` | sahna `view` → labels |
| `scene-activity` | `{ role, doing, game, talkTo, listenTo, walking }` | eski sahna (2-bosqich) → labels. Yangi sahna chiqarmasa — yorliq "☕ tayyor" |

## 5. WS (`net/ws.js`)

- `ws.on(type, cb) → off` — server xabari turi bo'yicha (`screen`, `model-result`, `convos`, `opened`, `toast`, `permission-result`, `notifs`, `notif-add`). `state`/`hello`/`notifs` store'ga ws.js o'zi yozadi.
- `screen` store orqali o'tmaydi (tez yo'l) — `ui/terminal.js` `ws.on('screen')` bilan oladi.
- Ulanish holati — `store.conn`.

## 6. Fayl chegarasi

- 2-bosqich (frontend-developer, branch `stage2-client`): `public/src/{main.js,core/*,net/*,scene/index.js,scene/legacy/*}`, `public/src/ui/*` (hozirgi UI'ning ko'rinishi o'zgarmagan porti), `index.html`, `office.css`, `styles/fonts.css`, `vendor/fonts/*`.
- 3-bosqich (frontend-developer-2, branch `stage3-ui`): `public/src/ui3/*`, `public/styles/{tokens,components}.css`, `public/icons.svg`, `public/ui-dev.html`, `public/src/ui3/dev/*`.
- Integratsiya (2-bosqich main'ga tushgach, birga): `ui3/*` → `ui/*`, eski port o'chadi, `mount(el, ctx)` imzosi va §2–5 o'zgarmaydi.
- Terminal: mantiq (fit, selection-copy, wheel→scroll, `charSize`) — `ui/terminal.js` (2-bosqich); konteyner, scroll pill, xterm temasi — 3-bosqich.
