# ui3 — yangi UI komponentlari (3-bosqich, A faza)

Vanilla ES modullar, framework yo'q. Dizayn: `design/design-system.md`, `design/screens.md`, `design/handoff-frontend.md`.
Klasslar — `styles/components.css` (`.co-*`), qiymatlar — `styles/tokens.css` (`var(--co-*)`). JS'da hex/px/ms literal yo'q.

## Komponentlar

| Fayl | Nima | Spec |
|---|---|---|
| `topbar.js` | brend, ofis tablari (amber nuqta — o'qilmagan warn), branch/token chip (+ boy tooltip), ulanish pill, bell + son, "Ofis ochish", mehmon chipi | DS §7.1, §7.11 |
| `roster.js` | rail: guruhlar (Sizni kutyapti → To'xtagan → Ishlayapti → Bo'sh → Servislar), qatorlar role bo'yicha saqlanadi, hover → `highlight`, `1–9`, `[` | DS §7.3 |
| `sheet.js` | pastki sheet: grip (sudrash/↑↓ → 40/64/92vh), header (pill, joriy ish, kontekst o'lchagich, token chip, model select, ⤢, ✕), yordamchilar, terminal joyi, composer; servis varianti; mehmon varianti | DS §7.6 |
| `dom.js` | `h(tag, attrs, ...children)`, `icon(id)`, `setText/setAttr`, `isEditable` | — |
| `tooltip.js` | `richTip(wrap, anchor, build)` — `.co-tip--rich` | — |
| `strings.js` | barcha o'zbekcha matnlar + holat lug'ati (DS §6) | DS §6, §9 |
| `util.js` | sof yordamchilar: `fmtTok`, `initials`, `personVar` (tmux rang → `--co-person-*`), `ctxInfo` (200k / `[1m]` → 1M; 70% warn, 90% high) | — |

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
- `sheet.mount()` qaytargan obyektda `terminalSlot` bor (`.co-sheet__body[data-slot="terminal"]`) — xterm shu yerga joylanadi. `el.dataset.sheet = open|closed`, `el.dataset.snap = 40|64|92`.
- Sheet ochiq = `store.current != null`. Balandlik = `ui.sheetMax ? 92 : ui.sheetSnap`.
- Rail sheet ≥64vh da o'zi yig'iladi (store'ga yozmaydi, `data-sheet` atributi bilan sheet ustiga ko'tariladi).

## Harness

```sh
cd public && python3 -m http.server 7793 --bind 127.0.0.1
# http://127.0.0.1:7793/ui-dev.html
```

- `dev/store.js`, `dev/bus.js` — stage2 `core/store.js`, `core/bus.js` nusxasi (@62ba2cb). `dev/actions.js` — soxta actions (nomlar `core/actions.js` bilan bir xil, server javoblarini taqlid qiladi), `dev/ws.js` — soxta WS, `dev/fixtures.js` — demo holatlar, `dev/harness.js` — "main.js" roli.
- O'ng chetdagi **DEV** yorlig'i: stsenariy, mehmon, aloqa, xodim holati, sheet ochish, bildirishnoma qo'shish va jurnal (har `action`, `bus`, `ws→/ws←`, `scene` chaqiruvi).
- URL: `?scenario=normal|guest|empty|no-agents|disconnected|all-busy|many`, `&open=<role>` yoki `&open=service:<name>`, `&snap=40|64|92`, `&max=1`, `&rail=0`, `&devopen=1`, `&dev=0`.
- DevTools: `window.__ui3` (`store`, `actions`, `mounted`).
