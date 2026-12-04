# ui3 — yangi UI komponentlari (3-bosqich, A faza)

Vanilla ES modullar, framework yo'q. Dizayn: `design/design-system.md`, `design/screens.md`, `design/handoff-frontend.md`.
Klasslar — `styles/components.css` (`.co-*`), qiymatlar — `styles/tokens.css` (`var(--co-*)`). JS'da hex/px/ms literal yo'q.

## Komponentlar

| Fayl | Nima | Spec |
|---|---|---|
| `topbar.js` | brend, ofis tablari (amber nuqta — o'qilmagan warn; egasida `guestShare` bo'lsa ulashilgan tabda `eye` + "Mehmon · N ofis" pill va tooltip; mehmonda 1 ofis — tablar o'rnida nom; <720 — tablar o'rnida ofis `<select>`, "Xodimlar" tugmasi, brend/branch/token/tugma matnlari yashirin), branch/token chip (+ boy tooltip), ulanish pill, bell + son, "Ofis ochish", mehmon chipi | DS §7.1, §7.11 |
| `roster.js` | rail (<720 — yashirin, topbar "Xodimlar" → `ui.railDrawer` pastdan drawer; Esc / fon / xodim tanlash yopadi): xulosa pill'lari (0 — yashirin), guruhlar (Sizni kutyapti → To'xtagan → Ishlayapti → Bo'sh → Servislar), qatorlar role bo'yicha saqlanadi, hover/fokus → `highlight`, `1–9`, `[`; 10+ xodimda qidiruv (`/` fokus, Esc tozalaydi, Enter — birinchisi); "Javob berish" faqat o'ng ustun joyida | DS §7.3 |
| `sheet.js` | pastki sheet: grip (sudrash/↑↓ → 40/64/92vh, `F` — max), header (pill, joriy ish, kontekst o'lchagich, token chip, model select, ⤢, ✕), yordamchilar, terminal joyi, composer; servis varianti; mehmon varianti | DS §7.6 |
| `notify.js` | bildirishnomalar popover (`ui.notifOpen`): filtr Hammasi / Ruxsat (`warn` yoki `kind=permission`) / Tugatdi / Xato (faqat `kind=error` bo'lsa), Bugun / Kecha / sana guruhlari, 50 tadan + "Oldingilarini ko'rsatish", "Hammasi o'qildi", sukut tugmasi (1 soat / Bugun oxirigacha / O'chirish, "Tugatganda ham signal", "Brauzer bildirishnomalari"); Esc / tashqariga bosish yopadi. `notify-alerts.js` va `tabsignal.js` ni o'zi ulaydi | DS §7.7, S3, notifications-spec |
| `notify-alerts.js` | yangi bildirishnoma (ws `notif-add`, `notifs` initial emas): hodisa matritsasi (boshqa ofisdagi "tugatdi" — faqat bell soni; 10 s ichida 2+ "tugatdi" — bitta guruh toast → popover "Tugatdi"), bir xodim — bitta toast (`key`), javob/sheet ochilsa ruxsat toast'i yopiladi, takroriy eslatma 2/5/15/25 daqiqa (bir nechta xodim — bitta toast, bosilsa bus `attention-open`), OS bildirishnomasi (tab yashirin, faqat ruxsat/xato); sukut va mehmonda jim | notifications-spec §2, §5 |
| `notify-sound.js` | WebAudio signal (ruxsat 880→1175, xato 520→330, tugatdi 660), faqat `userActivation` dan keyin; tablar `BroadcastChannel("co-notify")` orqali kelishadi — signalni oxirgi fokus olgan tab beradi | notifications-spec §3 |
| `notify-prefs.js` | `localStorage["co.notify.v1"]` = `{ quietUntil, doneSound, os }`, boshqa tab bilan `storage` orqali sinxron; `devClock` (harness soxta soati) | notifications-spec §4 |
| `tabsignal.js` | tab yashirin: sarlavha `(N)` / `⚠ (N)`, kutayotgan ruxsat bo'lsa favicon'da amber nuqta (canvas); ko'rinsa — asl holat | notifications-spec §6 |
| `toast.js` | bus `toast` + ws `toast`: max 3 (info ruxsat/xato toast'ini siqib chiqarmaydi), `key` — almashtirish, bus `toast-dismiss {key}` — yopish, muddat `ms` yoki CSS (`--co-toast-dur` 6s / `--co-toast-dur-warn` 12s, xato ham), hover/fokus — pauza, ✕, bosish → `onClick` ("Ochish") | DS §7.8 |
| `modal-open.js` | "Ofis ochish" (`ui.modal === 'open-office'`, faqat egasi): papka, "Oxirgi" (localStorage `claude-office-recent-dirs`, 3 ta), suhbatlar (`loadConvos` → ws `convos`, 3 skeleton), "Yangi suhbat" standart, `openOffice` → ws `opened` (ok — yopiladi + toast; xato — input qizil + matn), fokus tuzog'i, Esc | DS §7.9, S4 |
| `empty.js` | ofis yo'q — "Ofis hali bo'sh" + CTA + `cpanel ~/loyiha` nusxa; ofisda xodim yo'q; aloqa tiklanganda toast; `conn === 'denied'` — doimiy xato banneri (`authMode` owner: `cpanel-office` + nusxa, guest: "Parol bilan qayta kiring" → `./`). `el.dataset.empty = none|office|agents`, `el.dataset.denied = 0|1` | DS §7.10–7.11, S6 |
| `guestcard.js` | mehmon: sheet o'rnida ixcham karta (holat, qisqa ish, yordamchilar, token, model, 🔒), Esc/✕; `body.is-guest` ni boshqaradi. `el.dataset.guestcard = open|closed` | DS §7.6, S5 |
| `attention.js` | diqqat banneri: joriy ofisdagi waiting xodimlar; 1 ta — "{rol} ruxsat kutyapti: {detail} · {vaqt}" + permit `banner` (tool: Ha / Yo'q / Ochish, boshqa type: Ochish); 2+ — "N xodim ruxsat kutyapti" + "Ko'rish ▾" ro'yxati (Esc / tashqariga bosish yopadi). Sheet ochiq yoki `conn === 'denied'` — yashirin; mehmon — faqat Ochish (guestcard) | DS §7.2, handoff §7.2 |
| `permit.js` | ruxsat paneli `mountPermit(el, ctx, { variant: 'sheet'|'banner'|'rail', role, onShowTerminal, scope })`: sheet (sheet.js ulaydi), banner (attention.js); bus `permit-focus {role}` → sheet panelidagi Ha ga fokus | handoff §7 |
| `closeoffice.js` | ofisni yopish (topbar o'z el'iga mount qiladi, `openMenu(sess, anchor)`): menyu `.co-menu` (faol tabdagi ⋯ / tabda contextmenu / <720 select yonidagi ⋯; `cp-javlonbek` — disabled) → alertdialog (`ui.modal === 'close-office'`): ofis nomini yozish, busy/waiting bo'lsa amber blok + "roziman" (`force:true`; yangi band xodim — qayta belgilash), `cp-claude-office` bloki; `closeOffice` → pending (Esc/scrim/Bekor yo'q, 25 s klient timeout) → ws `close-result` (office bo'yicha): ok/unknown — toast, xatolar modal ichida; boshqa joydan yopilsa — modal yopiladi + toast | design/close-office.md |
| `closing.js` | `closingTracker(ws, store)` — ofis yopilish holati (`pending` lokal, `closing`/`closed` — ws `office-closing`); store'ga yozilmaydi, ws facade bo'yicha bitta nusxa. topbar (tab spinneri), sheet (composer), permit (tugmalar) o'qiydi | close-office.md §3 |
| `rackmenu.js` | servislar menyusi: bus `rack-menu` (core `openRack()`, 2+ servis) → popover (nom, `data-state` busy/error, kod; holat jonli), bosish/Enter → `openService(name)`, ↑/↓/Home/End, Esc / tashqariga bosish yopadi | store-api §4 |
| `hints.js` | birinchi ochilish maslahatlari: 1 rail · 2 waiting · 3 sheet · 4 camera (anchor — `[data-hint-anchor]`); bittadan, jimlikdan keyin, modal/popover/yozish paytida emas, sessiyada ≤2, anchor amali yopadi; `localStorage["co.hints.v1"]`, bus `hints-reset` (HUD "Maslahatlarni qayta ko'rsatish"); mehmon — 1 va 4; <720 — yo'q | DS §7.13 |
| `loading.js` | sahna yuklanish kartasi: `ui.sceneState` loading → "Ofis yuklanmoqda…" + progress (`scene.on('progress', {ratio})`, bo'lmasa noaniq), 15 s dan keyin sekin + "Sahnasiz davom etish" (`skipScene`); error varianti; empty.js kartasi ustun | guest-mode.md G2 |
| `hud.js` | sahna HUD: [Avto / Kunduz / Kech] (`ui.timeOfDay` `auto|day|night` → `setTimeOfDay`), kamera (`camera('zoom-in'|'zoom-out'|'rotate-left'|'rotate-right'|'home')`, `Q/E`, `+/−`, `Home`; strelkalar/WASD → `camera('pan', { dx, dy })`) — faqat `ctx.scene.cameraCommand` bo'lsa; "Boshqaruv ?" popover (`?`, Esc, tashqariga bosish). Sheet ochiq — `data-sheet` bilan ko'tariladi, 92vh da yashirin | DS §7.4, S1 |
| `credits.js` | "Mualliflar va litsenziyalar" (`ui.modal === 'credits'`; hud.js "Boshqaruv" popover tugmasi → `open()`, hud el ichiga mount qiladi): "Asset paketlari" — `packs/index.json` → `packs/<id>/pack.json` (parallel, birinchi ochilishda, keshlanadi; 404 paket jim o'tkaziladi; index xatosi — "Qayta urinish"): nom, Personajlar/Jihozlar, SPDX, "faol" (index.active personaj paketi), "shaxsiy" (`commercial:false`), muallif · versiya · litsenziya fayli, `license.notes`, atributsiya (nom — muallif havola, litsenziya, o'zgartirishlar); "Platforma" — statik (three.js, xterm.js, ws, Inter, JetBrains Mono); to'liq matnlar — `THIRD_PARTY_NOTICES`. Manifest sanitizatsiyasi: id `[a-z0-9-]`, havola faqat http(s), `license.file` nisbiy (`..`/`/`/`:` yo'q), 32 paket × 32 atributsiya. Sof `normalizePack` / `loadCredits(fetch)`; ctx'da ixtiyoriy `fetch` (sukut `window.fetch`). Esc / ✕ / scrim, fokus tuzog'i, fokus ochgan joyga qaytadi | ADR-0029, F-6 |
| `dom.js` | `h(tag, attrs, ...children)`, `icon(id)`, `setText/setAttr`, `isEditable` | — |
| `tooltip.js` | `richTip(wrap, anchor, build)` — `.co-tip--rich`; `[label, qiymat, true]` — ichki qator; `refresh()` — ochiq bo'lsa yangilaydi | — |
| `strings.js` | barcha o'zbekcha matnlar + holat lug'ati (DS §6) | DS §6, §9 |
| `util.js` | sof yordamchilar: `fmtTok`, `initials` / `initialsFor` (to'qnashuvda DE → DV), `personVar` (tmux rang → `--co-person-*`), `ctxInfo` (cpanel-team bilan bir xil: sonnet/haiku → 200k, opus/fable/`[1m]` → 1M; 70% warn, 90% high) | — |

## Mount kontrakti (`docs/tasks/store-api.md`)

```js
const c = mount(el, { store, bus, ws /* faqat { on } */, actions });
c.destroy();
```

- Komponent `el` ichida o'z ildizini yaratadi; boshqa global id'larga tayanmaydi.
- O'qish: `store.get()` / `store.subscribe(sel, cb(next, prev), eq?)` (boshlang'ich chaqiruv yo'q — mount paytida o'zi chizadi).
- Yozish yo'q: o'zgarish faqat `ctx.actions.*` orqali.
  - topbar: `switchOffice(sess)`, `setUi({ notifOpen })`, `setUi({ modal: 'open-office' })`
  - roster: `openAgent(role)`, `openService(name)`, `highlight(target | null)`, `setUi({ railCollapsed })`
  - sheet: `closeSheet()`, `sendTask(text)`, `setModel(model)`, `setUi({ sheetSnap, sheetMax })`
  - notify: `openNotif(n)`, `markAllRead()`, `setUi({ notifOpen: false })`, `toast(text, opts)`
  - modal-open: `loadConvos(dir)`, `openOffice(dir, resume)`, `setUi({ modal: null })`, `toast()`; ws: `convos`, `opened`
  - closeoffice: `closeOffice(sess, { force })`, `setUi({ modal: 'close-office' | null })`, `setUi({ notifOpen: false })`, `toast()`; ws: `close-result`, `office-closing` (closing.js)
  - empty: `setUi({ modal: 'open-office' })`, `toast()`; guestcard: `closeSheet()`
  - hud: `setTimeOfDay(mode)`, `camera(action)`, `camera('pan', { dx, dy })` (core `camera` 2-argumentni `cameraCommand` ga uzatishi kerak); ctx'da ixtiyoriy `scene` (faqat `cameraCommand` borligi tekshiriladi) va `fetch` (credits.js uchun)
  - credits: `setUi({ modal: 'credits' | null })`
- Toast payload (bus `toast`): `{ text, warn?, ms?, onClick?, meta?, state?, key? }` — `meta` (ikkinchi qator), `state` (`busy|waiting|error|idle`, ikonka/rang) va `key` (shu kalitli toast almashtiriladi) ixtiyoriy kengaytma. Bus `toast-dismiss { key }` — yopish; bus `attention-open` — eslatma guruh toast'i bosilganda (banner ro'yxatini ochish uchun).
- Mehmonda sheet ochilmaydi (`store.current` bo'lsa ham) — guestcard ko'rsatadi.
- `sheet.mount()` qaytargan obyektda `terminalSlot` bor (`.co-sheet__body[data-slot="terminal"]`) — xterm shu yerga joylanadi. `el.dataset.sheet = open|closed`, `el.dataset.snap = 40|64|92`.
- Sheet ochiq = `store.current != null`. Balandlik = `ui.sheetMax ? 92 : ui.sheetSnap`.
- Rail sheet ≥64vh da o'zi yig'iladi (store'ga yozmaydi, `data-sheet` atributi qo'yadi). Yig'ilgan rail sheet ochiq bo'lsa ham to'liq balandlikda, sheet uning yonidan boshlanadi (CSS `body:has(.co-rail…)`); to'liq rail 40vh da sheet ustiga ko'tariladi.

## Harness

```sh
cd public && python3 -m http.server 7793 --bind 127.0.0.1
# http://127.0.0.1:7793/ui-dev.html
```

- `dev/store.js`, `dev/bus.js` — stage2 `core/store.js`, `core/bus.js` nusxasi (@62ba2cb). `dev/actions.js` — soxta actions (nomlar `core/actions.js` bilan bir xil, server javoblarini taqlid qiladi), `dev/ws.js` — soxta WS, `dev/fixtures.js` — demo holatlar, `dev/harness.js` — "main.js" roli.
- O'ng chetdagi **DEV** yorlig'i: stsenariy, mehmon, aloqa, xodim holati, sheet ochish, bildirishnoma qo'shish va jurnal (har `action`, `bus`, `ws→/ws←`, `scene` chaqiruvi).
- URL: `?scenario=normal|guest|empty|no-agents|disconnected|denied-owner|denied-guest|all-busy|many|edge|guest-one-office|guest-no-office|owner-sharing|loading|slow-loading|scene-error` (loading — soxta sahna ~3 s progress, slow-loading — 15 s dan keyin sekin matni; edge — 60 belgili ofis nomi, 9 tab, 20 xodim, aloqa uzilgan), `&open=<role>` yoki `&open=service:<name>`, `&snap=40|64|92`, `&max=1`, `&rail=0`, `&devopen=1`, `&dev=0`, `&notif=1` (popover ochiq), `&modal=open-office`, `&modalerr=1` (ofis ochilmaydi) yoki `&modalerr=hang` (suhbatlar javobi kelmaydi — skeleton), `&camera=0` (sahnada `cameraCommand` yo'q — HUD kamera tugmalari yashirin), `&keys=1` ("Boshqaruv" popover ochiq), `&rack=1` (servislar menyusi; DEV panel → Sahna → "rack-menu"), `&hints=reset` (ko'rilgan maslahatlarni tozalash) yoki `&hints=0` (maslahatlarsiz), `&scenario=close` (joriy — `cp-claude-office`), `&close=auto|ok|busy|refused|personal|failed|timeout|busy-request|unknown|guest|hang|conn-drop` (soxta `close_office` javobi; DEV panel → "Yopish"), `&closemenu=1` / `&closemodal=1`, `&credits=1|empty|error|hang` (mualliflar oynasi ochiq; harness'da haqiqiy `packs/` yo'q — `hud` ctx'iga soxta `fetch` beriladi, ma'lumot `fixtures.creditsFiles`: 404 paket, filtrlanadigan id, xavfli url/file; DEV panel → "Mualliflar"). DEV panel "Boshqa klient" — ikkinchi egasi klienti joriy ofisni yopyapti (faqat `office-closing` keladi) yoki CLI yopdi.
- Soxta server: `dev/ws.js` `respond(type, fn)` — `convos` va `open` ga `ws.delay` dan keyin `convos` / `opened` javobi (papka `/` bilan boshlanmasa yoki "Modal" = error — xato). DEV panel: "+ ruxsat / + tugatdi / + xato" (ws `notif-add` → toast), "Popover", "Toast", "Modal".
- Bildirishnoma UX (DEV panel): "Joriy ofis" — `+ ruxsat (xodim)` (tanlangan xodim waiting + notif), `Javob berildi`, `+5 tugatdi`; "Boshqa ofis" — tugatdi / ruxsat / xato; "Soat" — `+1m/+3m/+10m/+60m` (soxta soat: eslatma va sukut muddati); "Tab yashirin" — `document.hidden` stub + `visibilitychange`, yonida signal beruvchi tab holati; jurnalda `sound` yozuvlari.
- DevTools: `window.__ui3` (`store`, `actions`, `mounted`).
