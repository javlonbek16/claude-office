# Handoff: yangi UI → frontend-developer

> Sana: 2026-12-03 · Muallif: ui-ux-designer · Migratsiya: **3-bosqich** (`docs/architecture.md` §5). 2-bosqichda hozirgi UI yangi modul tuzilmasiga ko'chiriladi (`docs/tasks/stage2-client-skeleton.md`, system-architect). Bu hujjat — 3-bosqichda shu modullarga yangi dizaynni kiyintirish tartibi.
> Savollar: claude-office-ui-ux-designer. Biznes-qaror talab qiladigan narsa — team-lead orqali.

## 0. Manbalar (o'qish tartibi)

1. `design/mockup/index.html` — mockup'larni oching (`cd design && python3 -m http.server 7796 --bind 127.0.0.1` → http://127.0.0.1:7796/mockup/). Har sahifada `N` — menyu, `?…` — variantlar.
2. `design/design-system.md` — komponentlar, holatlar, holat lug'ati (§6), a11y (§10), **eski → yangi xarita (§12)**.
3. `design/screens.md` — har ekran: layout, wireframe, **QA qabul mezonlari**.
4. `design/tokens.css`, `design/components.css`, `design/fonts.css`, `design/icons.svg` — tayyor fayllar.
5. `design/mockup/assets/shell.js` — mockup markup'i (template literal'lar): DOM tuzilmasi va klasslar uchun namuna. **Production kodiga ko'chirilmaydi**, faqat markup namunasi.
6. `design/art-direction.md` §6–8 — kamera insets, yorliq LOD/to'qnashuv, sahna bilan kelishuv.

## 1. Fayllarni joylash

| Manba (`design/`) | Joyi (`public/`) | Izoh |
|---|---|---|
| `tokens.css` | `styles/tokens.css` | o'zgarishsiz ko'chiring. Kodda hex/px/ms o'rniga `var(--co-*)` |
| `components.css` | `styles/components.css` | asos; komponentga xos qo'shimchalar shu faylga, `.co-` prefiksi bilan |
| `fonts.css` | `styles/fonts.css` | Shriftlarni yuklashga ruxsat bor (2026-12-03). Fayllarni frontend-developer 2-bosqichda `public/vendor/fonts/` ga qo'yadi. Shundan keyin `fonts.css` `tokens.css` dan oldin ulanadi |
| `icons.svg` | `icons.svg` | 46 ikonka; `<svg class="co-icon"><use href="icons.svg#i-bell"/></svg>` |
| `mockup/assets/scene-*.jpg` | — | ko'chirilmaydi (vaqtinchalik) |

`index.html` `<head>` tartibi:
```
<link rel="stylesheet" href="vendor/xterm.css">
<link rel="stylesheet" href="styles/fonts.css">   <!-- vendor/fonts/ to'lgach -->
<link rel="stylesheet" href="styles/tokens.css">
<link rel="stylesheet" href="styles/components.css">
```
Favicon: emoji o'rniga SVG (brend kvadrati, `--co-accent` rangi; mockup `<head>` dagi data-URI'ni namuna sifatida oling).

**Server:** `.woff2`/`.jpg`/`.webp` MIME turlari 1-bosqichda backend tomonidan `server/http.js` ga qo'shiladi, frontend tegmaydi. `build.sh` `public/` ni to'liq ko'chiradi, `styles/` va `icons.svg` avtomatik kiradi.

**Shrift fallback:** fayllar bo'lmasa `--co-font-sans` → "Noto Sans" / system-ui, `--co-font-mono` → "MesloLGS NF" / ui-monospace. Tashqi so'rov yo'q, 404 yo'q. xterm `fontFamily` ham `getComputedStyle(document.documentElement).getPropertyValue('--co-font-mono')` dan olinadi.

## 2. Fayl chegaralari (system-architect bilan kelishiladi)

| Kim | Fayllar |
|---|---|
| UI (frontend, shu spec) | `public/styles/*`, `public/icons.svg`, `public/src/ui/*.js` (topbar, roster, attention, sheet, terminal, notify, modal-open, labels, hud) + yangi `ui/empty.js`, `ui/guestcard.js`, `ui/tooltip.js` (kerak bo'lsa), `index.html` qobiq markup'i |
| Sahna (technical-artist) | `public/src/scene/*`. UI chaqiradi: `attachLabel/detachLabel` (labelLayer konteyneri UI'niki), `focus(target)` (roster/banner/notif'dan tanlaganda), `setHighlight(target \| null)` (roster hover), `setViewportInsets({top,left,right,bottom})`, `setTimeOfDay(mode)`, `setQuality('low'\|'med'\|'high')`. Sahna chiqaradigan hodisalar: `select`, `hover`, `view` (zoom → LOD), `ready`, `error` (architecture §3.4) |
| Umumiy | `core/format.js` (fmtTok, vaqt), `core/roles.js` (rang/qisqa nom — tmux rangi → `--co-person-*` xaritasi shu yerda), `core/prefs.js` (UI-prefs) |
| Server | `server/login.html` — login shabloni (1-bosqichda backend chiqaradi; 3-bosqichda frontend **faqat shu faylda** dizaynni o'zgartiradi). `server/http.js` — backend |

Taklif: UI matnlarini `core/strings.js` ga to'plash (o'zbekcha, bitta joy; design-system §9 ro'yxati). Hozir loyihada i18n yo'q. Bu ixtiyoriy, lekin holat lug'ati (§6) bir joyda turishi shart.

## 3. Implementatsiya tartibi

Har qadam alohida commit, har qadamdan keyin S-ekranning qabul mezonlari tekshiriladi. Qadamlar o'zidan oldingilariga tayanadi.

| # | Qadam | Modul | Spec | Mockup | Nega shu tartibda |
|---|---|---|---|---|---|
| 1 | **Poydevor:** tokens/components/icons ulash, `body` asoslari, z-qatlamlar, eski `office.css` dan rang/o'lchamlarni tokenlarga almashtirish, 2D rejimni olib tashlash (`btn-view`, `#scene` canvas, `.tag/.bubble`) | `index.html`, `styles/*` | DS §2–5, §12 | `components.html` | hamma narsa shunga tayanadi; z-qatlam H1 bug'ini (yorliqlar modal ustida) shu yerda yopadi |
| 2 | **Topbar** — glass, brend, tablar (faol + amber nuqta), branch/token chiplar, bell+count, primary, mehmon chipi, ulanish pill | `ui/topbar.js` | DS §7.1, §7.11 | `office.html`, `empty.html?conn=1` | doim ko'rinadigan, oddiy |
| 3 | **Sahna yorliqlari** — `.co-label` markup, LOD 1/2/3 (sahna zoom hodisasi), selected/hover, to'qnashuvda qisqarish | `ui/labels.js` | DS §7.5, AD §8 | `office.html?lod=1/2/3` | H2; sahna kontrakti (`attachLabel`) bilan birga |
| 4 | **Xodimlar paneli (rail)** — guruhlar, qator holatlari, hover→`scene.setHighlight(role)` (chiqishda `null`), bosish→`scene.focus(role)` + `open-agent`, `1–9`, `[` yig'ish, prefs | `ui/roster.js` | DS §7.3 | `office.html`, `?rail=0` | H4 |
| 5 | **Diqqat banneri** — joriy ofis waiting agentlari, 1 / N variant, sheet ochiq bo'lsa yashirin | `ui/attention.js` | DS §7.2 | `office.html` | H3 — eng qimmat holat |
| 6 | **Sheet** — grip + 3 snap (40/64/92vh, prefs), header (avatar, pill, joriy ish, kontekst o'lchagich, token chip + tooltip, model select), yordamchilar qatori, terminal konteyneri, scroll pill, composer textarea; servis varianti; kamera `bottomInset`; ochiqda rail avto-yig'iladi, HUD ko'tariladi | `ui/sheet.js`, `ui/terminal.js` | DS §7.6 | `drawer.html`, `?state=busy`, `?max=1` | H5; eng ko'p ishlatiladigan ekran |
| 6b | **Ruxsat paneli** — sheet ichida `.co-permit`, banner va rail'da ko'rinishi, klaviatura, "Ha, doim" tasdiqlash, mehmonda faqat ko'rish | `ui/permit.js` (+ sheet, attention, roster) | shu hujjat §7 | `drawer.html`, `?arm=1` | foydalanuvchi qarori: 3-bosqich ichida |
| 7 | **Bildirishnomalar + toast** — popover, segment filtr, kun guruhlari, 50 + "Oldingilarini…", bo'sh holat; toast max 3, timer, hover'da pauza | `ui/notify.js` | DS §7.7–7.8 | `notifications.html`, `?empty=1` | M3 |
| 8 | **"Ofis ochish" modal** — scrim, fokus tuzog'i, oxirgi papkalar (prefs), skeleton, inline xato, disabled holatlar | `ui/modal-open.js` | DS §7.9 | `open-office.html`, `?step=1/loading=1/err=1` | M4 |
| 9 | **HUD** — kun/kech (`setTimeOfDay`, prefs), kamera tugmalari, "Boshqaruv ?" popover | `ui/hud.js` | DS §7.4 | `office.html` | M6 |
| 10 | **Bo'sh ofis va aloqa yo'q** | `ui/empty.js`, topbar | DS §7.10–7.11 | `empty.html`, `?conn=1` | L4, L5 |
| 11 | **Mehmon** — `body.is-guest`, `.co-owner-only`, mehmon kartasi | `ui/guestcard.js` | DS §7.6 (oxiri), S5 | `guest.html` | |
| 12 | **Login** — `server/login.html` shablonini yangilash: faqat pre-auth allowlist'dagi fayllar ulanadi (`styles/{fonts,tokens,components,login}.css`, `icons.svg`, `vendor/fonts`), fon gradient, rasm/JS yo'q; ko'z tugmasi, 401/429 holatlari. Dizayn `public/ui-dev-login.html` preview'da qilinadi, stage1 merge'dan keyin `server/login.html` ga ko'chiriladi | `server/login.html`, `styles/login.css` | DS §7.12, S7 | `login.html`, `?err=1`, `?lock=1` | alohida, mustaqil |
| 13 | **Responsive + a11y o'tishi** — 1100/720 breakpoint'lar, `aria-*`, fokus, reduced-motion, kontrast tekshiruvi | hammasi | DS §10–11 | brauzer o'lchamini o'zgartiring | yakuniy |

**Qilinmaydi (bu bosqichda):**
- Sahna (3D) kodiga tegish.

## 4. Ma'lumot → UI (server o'zgarishsiz)

| UI | Manba |
|---|---|
| Rail guruhlari, banner | `office.agents[].state` (`waiting` → banner + "Sizni kutyapti"), `when`, `what`, `model`, `helpers`, `color` |
| Tabdagi amber nuqta | `notifs` dan: `warn && !readIds.has(id)`, `sess` bo'yicha |
| Tabdagi busy soni | ixtiyoriy — server `offices` ga summary bersa; bo'lmasa ko'rsatilmaydi |
| Kontekst o'lchagich | `tokens.ctx` / limit. Limit model bo'yicha klient jadvalida (`core/roles.js`): 200k, `[1m]` modellar uchun 1M. 70% → warn, 90% → high |
| Token chip tooltip | `tokens.today/helpers/parts[4]/total/ctx` (hozirgi `tokPill.title` matni, `.co-tip--rich` ko'rinishida) |
| Notif filtri | `n.warn` → Ruxsat, aks holda Tugatdi; `n.kind === "error"` → Xato (server bersa; bo'lmasa "Xato" segmenti yashirin) |
| Mehmon joriy ishi | server `guestView` allaqachon qisqartiradi |
| Holat matni | faqat design-system §6 lug'ati; "ishlamayapti" ishlatilmaydi |

## 5. Komponent → klass (tezkor)

To'liq xarita: design-system.md §12. Holat — har doim `data-state="busy|waiting|idle|off|error|talk"` atributi bilan (klass emas). Tanlangan/faol — `is-selected` / `is-active` + `aria-*`. Shaxsiy rang — `style="--person: var(--co-person-…)"`.

Terminal (xterm) temasi: background `--co-terminal-bg`, foreground `--co-ink-200`, cursor `--co-ink-200`, selectionBackground `--co-accent-soft`. ANSI: green `--co-busy`, yellow `--co-waiting`, blue `--co-idle`, red `--co-error`, magenta `--co-talk`, brightBlack `--co-ink-400`. Qiymatlarni JS'da `getComputedStyle` bilan tokenlardan o'qing.

## 6. Qabul mezonlari

Har ekran uchun to'liq ro'yxat: **screens.md** (S1–S7 va "Umumiy"). Har qadamni qabul qilishdan oldin quyidagilar majburiy:

1. Mockup bilan vizual taqqoslash 1440×900 da (sahna foni farq qilishi mumkin).
2. Yangi kodda hex/rgb, `px` (1px chiziqdan tashqari) va `ms` literal yo'q: `grep -nE '#[0-9a-fA-F]{3,6}|[0-9]+ms' public/src/ui` bo'sh chiqadi (tokens.css bundan mustasno).
3. Emoji UI elementlarida yo'q (foydalanuvchi matni bundan mustasno).
4. Network'da tashqi domen va 404 yo'q.
5. Yorliqlar modal, sheet, popover ustiga chiqmaydi.
6. `prefers-reduced-motion` da animatsiya yo'q.
7. Mehmon rejimida egasiga xos elementlar ko'rinmaydi.
8. Ruxsat paneli: §7.9 dagi P1–P19.

QA uchun: qa-engineer screens.md dagi mezonlarni test-case sifatida ishlatadi.

## 7. Ruxsat paneli ("Ha / Ha, doim / Yo'q")

> Foydalanuvchi qarori (2026-12-03): 3-bosqich ichida qilinadi. Server tomoni — architecture §3.6.1 (1-bosqich, backend); security-engineer ko'radi. Bu bo'lim faqat UI.
> Eski yozuvlar (`prompt: {kind, options}`, `{t:'answer', pane, option}`, `[Yo'q Esc]`) bekor. Amaldagi spec shu bo'lim.

### 7.1 Ma'lumot (manba — `docs/architecture.md` §3.6.1; farq bo'lsa o'sha ustun)

- Server: `agents[i].permission = { id, type, prompt, detail, options: [{ key, kind, label }] }`. Maydon bo'lmasa, panel yo'q. Server naqshni aniq topmasa ham shunday (fail closed).
  - `type`: `tool | trust | question | plan`. **Noma'lum `type` umuman ko'rsatilmaydi**: na panel, na banner tugmalari chiqadi, faqat oddiy waiting.
  - `kind` (server beradi, klient `label` ni **parse qilmaydi**): `allow` → **Ha**, `allow_always` → **Ha, doim**, `deny` → **Yo'q**, `other` → asl `label`. Har tugmada asl `label` `title` da turadi.
  - `key` — bitta belgi: `1`–`9`, `y` yoki `n`. `.co-kbd` da katta harf bilan chiqadi (`Y`, `N`).
  - `detail` — asbob/buyruq sarlavhasi, `""` bo'lishi mumkin. `prompt` — savol matni.
- Klient → server: `{ t: "answer_permission", pane, id, choice }`, bunda `choice` = tanlangan `key`.
- Server → klient: `permission-result { ok, pane, id, choice, err? }`, `err`: `guest | pane | stale | choice | tmux`.
- `prompt`, `detail`, `label` — ishonchsiz matn. Ular faqat `textContent` bilan chiqadi, hech qachon `innerHTML` bilan emas.

#### 7.1a `type` bo'yicha farqlar

| `type` | Sarlavha | Tugmalar joylashuvi | Ikki bosqichli tasdiq | Banner tezkor tugmalari |
|---|---|---|---|---|
| `tool` | `Ruxsat so'ralyapti` + asbob chip | bir qatorda, o'ngda | `allow_always` va `other` (masalan auto mode — undan ham kengroq ruxsat) | `Ha` · `Yo'q` · `Ochish` |
| `plan` | `Rejani tasdiqlash` | bir qatorda; sig'masa ustun | `allow_always`, `other` | faqat `Ochish`. Rejani o'qimasdan tasdiqlanmaydi |
| `trust` | `Papkaga ishonch` + `detail` (yo'l) | bir qatorda | **`deny`**: Claude Code'da "No" sessiyadan chiqadi. Tugma `Yo'q, chiqish` (`.co-btn--danger`), ogohlantirish: `Xodim sessiyasi yopiladi` | faqat `Ochish` |
| `question` | `Savol` | **ustun**: har variant to'liq kenglikdagi chapga tekislangan `.co-btn`, chapda `.co-kbd` key. Odatda hammasi `other` → asl `label` | yo'q | faqat `Ochish`. Javob kontekst talab qiladi |

Ikki bosqichli tasdiqning ogohlantirish matni: `Keyingi safar so'ralmaydi: {label}` (`allow_always`). `other` uchun `Tasdiqlang: {label}`. `trust/deny` uchun `Xodim sessiyasi yopiladi`. Matnda butun asl `label` chiqadi, scope ajratilmaydi.

### 7.2 Qayerda ko'rinadi

| Joy | Egasi | Mehmon |
|---|---|---|
| **Sheet** (asosiy joy) | to'liq panel: detail + prompt + barcha variantlar + klaviatura | mehmonda sheet yo'q |
| **Diqqat banneri** | `{rol} ruxsat kutyapti: {detail} · {vaqt}`. Tezkor tugmalar faqat `type: tool` da bor: `[Ha] [Yo'q] [Ochish]`. "Ha, doim" va `other` bannerda **yo'q**, chunki kontekstsiz keng ruxsat berilmaydi. Boshqa type'larda va `permission` yo'q waiting'da faqat `Ochish` | o'zgarishsiz (§7.7) |
| **Rail qatori** (waiting) | `what` o'rnida `detail` (amber, mono, ellipsis); qator hover/fokusda o'ngda `Javob berish` ghost-sm. Bosilsa sheet ochiladi va fokus panelning `Ha` tugmasiga o'tadi | o'zgarishsiz |
| **Yig'ilgan rail / sahna yorlig'i** | o'zgarishsiz: amber nuqta, ping, waiting bubble | o'zgarishsiz |
| **Mehmon kartasi** | — | o'zgarishsiz (holat `sizni kutyapti`) |

Bannerda 2+ xodim kutayotgan bo'lsa, `Ko'rish ▾` ro'yxatining har qatori: avatar · rol · prompt (1 qator) · `[Ha] [Yo'q] [Ochish]`. Banner va rail tugmalari faqat sichqoncha/Tab bilan ishlaydi, global klaviatura yo'q.

### 7.3 Sheet'dagi panel `.co-permit`

Joyi: terminal (`.co-sheet__body`) va composer orasida (mockup `drawer.html`; "Ha, doim" qurollangan holati — `drawer.html?arm=1`). CSS: `components.css` → `.co-permit*`.

```
╭──────────────────────────────────────────────────────────────────────────────╮
│ ⚠  RUXSAT SO'RALYAPTI · Bash · 1m                                            │
│    npm install --save three@0.170 && npm run build                [Batafsil ▾]│
│                                         [ Ha  1 ] [ Ha, doim  2 ] [ Yo'q  3 ]│
╰──────────────────────────────────────────────────────────────────────────────╯
```

- Fon `--co-waiting-soft`, chegara `--co-waiting-line`, radius `--co-radius-md`, sheet chetlaridan 12px. Ikonka `i-alert` (`--co-waiting`).
- 1-qator (caption, 600): `Ruxsat so'ralyapti` · asbob nomi (`detail` ning birinchi so'zi: `Bash`/`Edit`/`Write`/`WebFetch`…, `.co-chip` ichida; ajratib bo'lmasa chip yo'q) · kutish vaqti (`when`).
- 2-qator: `detail` (asbob so'zisiz), mono-sm, `--co-text`. 2 qatorgacha ko'rinadi, keyin ellipsis va `Batafsil ▾` (ghost-sm). Ochilganda 8 qatorgacha, keyin ichki scroll; `Yig'ish ▴`. `detail` bo'sh bo'lsa shu qatorda `prompt`.
- 3-qator (agar `detail` bor bo'lsa): `prompt`, caption, `--co-text-muted` (masalan `Do you want to make this edit to scene.js?` — fayl nomi shu yerda).
- Tugmalar o'ngda, terminaldagi tartibda (1, 2, 3). Balandlik `--co-control-sm`, har birida `.co-kbd` raqami.
  - `allow` → **Ha** — `.co-btn--warning`
  - `allow_always` → **Ha, doim** — `.co-btn` (oddiy), ikki bosqichli (§7.5)
  - `other` → asl `label` (40 belgigacha, keyin ellipsis) — `.co-btn`, `tool/plan` da ikki bosqichli
  - `deny` → **Yo'q** — `.co-btn--ghost` (`trust` da `Yo'q, chiqish`, `.co-btn--danger`, ikki bosqichli)
- Variantlar server tartibida chiqadi. 2 ta bo'lsa (allow/deny), "Ha, doim" yo'q. 4 ta bo'lsa (Yes / don't ask again / auto mode / No), hammasi o'z key'i bilan chiqadi. Kenglik yetmasa (<720 yoki sheet tor) tugmalar prompt ostiga, o'ngga tekislangan qatorga tushadi.
- Panel paydo bo'lganda: 200 ms tushish (`--co-ease-out`, reduced-motion'da yo'q). Fokus **o'g'irlanmaydi**: composer'da yozayotgan foydalanuvchi yozishda davom etadi.
- `role="group"`, `aria-labelledby` sarlavhaga. Panel konteyneri `aria-live="polite"` bilan bir marta e'lon qiladi: `{rol} ruxsat so'rayapti: {detail}`.

### 7.4 Tugma holatlari

| Holat | Qachon | Ko'rinishi |
|---|---|---|
| default | panel ko'rindi | yuqoridagicha |
| hover / focus-visible | — | `.co-btn` standart hover; fokus `--co-focus-ring` |
| **himoya (guard)** | panel paydo bo'lgandan yoki `permission.id` o'zgargandan keyin 400 ms | tugmalar `aria-disabled="true"`, opacity 60%. Bosish va klaviatura e'tiborsiz qoldiriladi. Boshqa narsaga mo'ljallangan bosish yoki tugma tasodifan javob bo'lib ketmasin |
| **"Ha, doim" qurollangan** | "Ha, doim" birinchi marta bosildi (yoki `2`) | §7.5 — tasdiq tugmasi alohida, ogohlantirish qatorida |
| yuborilmoqda | variant tanlandi, `permission-result` kutilyapti | tanlangan tugmada spinner va matn o'rniga `Yuborilmoqda…`. Qolgan tugmalar `disabled`. Panel joyida qoladi |
| qabul qilindi | `permission-result {ok: true}` | Toast: `{rol}: ruxsat berildi` / `{rol}: doimiy ruxsat berildi` / `{rol}: rad etildi` (`data-state` busy/waiting/idle). Panel keyingi `state` da `permission` yo'qolganda 200 ms da yig'iladi; shu orada tugmalar disabled qoladi |
| eskirgan | `err: "stale"` | toast `Dialog yopilgan — terminalni tekshiring`; panel keyingi `state` gacha disabled |
| xato | `err: "tmux" \| "pane" \| "choice"` yoki 5 s ichida javob yo'q | panel ostida `co-field__error`: `Javob yetib bormadi. Terminalni tekshirib, qayta urinib ko'ring.` Tugmalar qayta faol (guard'siz). `err: "guest"` — egasida bo'lmasligi kerak; chiqsa shu xato matni |
| boshqa joydan javob berildi | yuborilmasdan `permission` yo'qoldi (terminalda, boshqa tabda) | panel jim yig'iladi, toast yo'q |
| dialog almashdi | qurollangan paytda `permission.id` o'zgardi | qurollanish bekor, yangi dialog guard bilan ko'rsatiladi. Eski tanlov **yuborilmaydi** (yuborilgan bo'lsa server `stale` qaytaradi) |
| aloqa yo'q | `conn !== "open"` | hamma tugma `disabled`, `title="Aloqa tiklanganda javob berish mumkin"`. Prompt ko'rinib turadi |
| noma'lum `type` | `type` 4 ta tanilgandan biri emas | panel yo'q, banner va rail oddiy waiting |

### 7.5 Ikki bosqichli tasdiq ("Ha, doim", `other`, `trust`→Yo'q)

Bu variantlar keyingi buyruqlarga ham ta'sir qiladi yoki sessiyani yopadi. Shuning uchun bitta bosish yetmaydi. Quyida "Ha, doim" misolida ko'rsatilgan, qolganlari shu tartibda ishlaydi, faqat matn §7.1a dan olinadi:

> 2026-12-03 yangilanish: security-engineer M7 shartlari. Bu bo'lim §7.4, §7.6, P4, P7 dagi avvalgi "ikkinchi bosish / `2` / `Enter` — yuborish" qoidasidan **ustun**.

1. **Qurollash.** Birinchi bosish yoki `2`: tugma **qurollanadi**. Chegarasi `--co-error-line` bo'ladi, matni `Ha, doim` qoladi, chapda `i-alert` ikonka chiqadi, `aria-pressed="true"`. Bu tugmani qayta bosish **hech narsa yubormaydi** (no-op), shuning uchun tez ikki marta bosish ham yubormaydi. Fokus joyida qoladi.
2. **Ogohlantirish qatori** panel ostida chiqadi (`.co-permit__note`, caption, `--co-waiting`):
   `⚠ Keyingi safar so'ralmaydi: {label}` → keyingi qatorda `Tasdiqlash uchun tugmani bosing · Esc — bekor` → o'ngda tasdiq tugmasi `[⚠ Tasdiqlash: doim]` (`.co-btn--sm`, chegara `--co-error-line`).
   - `{label}` — butun asl matn, scope bilan. **Ellipsis yoki line-clamp yo'q**: matn to'liq o'raladi (`overflow-wrap: anywhere`). Klient undan scope ajratmaydi.
   - Tasdiq tugmasi birinchi tugma turgan joyda chiqmaydi. U doim ogohlantirish qatorida, "Ha, doim" tugmasidan pastda va boshqa ustunda turadi, shuning uchun bir nuqtaga ikki marta bosish tasdiq bo'lib ketmaydi.
   - Tasdiq tugmasi paydo bo'lgandan keyin **500 ms** `aria-disabled="true"` (opacity 60%) holatida turadi.
3. **Tasdiq faqat sichqoncha yoki tap bilan** bo'ladi. `2`, `Enter`, `Space` va boshqa klaviatura tugmalari tasdiqlamaydi. Fokus tasdiq tugmasiga avtomatik o'tmaydi. Tugma `Tab` bilan fokuslanishi mumkin, lekin klaviatura bilan faollashtirib bo'lmaydi (`click` hodisasida `event.detail === 0` bo'lsa e'tiborsiz qoldiriladi). Faqat klaviaturadan foydalanuvchi "Ha, doim"ni terminalda tanlaydi. Bu xavfsizlik uchun qasddan qilingan cheklov.
4. **Qisqartirilgan label.** Server `label` yoki `prompt` ni qisqartirgan bo'lsa (truncated belgisi), qurollash **yo'q**. "Ha, doim" bosilganda ogohlantirish qatorida `Variant matni to'liq emas — terminalda ko'ring` chiqadi, tasdiq tugmasi chiqmaydi.
5. **Bekor qilish:** `Esc`, 6 s harakatsizlik, boshqa variant bosilishi, sheet yopilishi va `permission.id` almashishi. `permission.id` almashsa, bekor qilish **darhol, o'sha render'da** bo'ladi: tasdiq tugmasi DOM'dan olinadi, eski tanlov yuborilmaydi. Bekor bo'lganda holat jim default'ga qaytadi.
6. Bu variantlar bannerda va rail'da yo'q (§7.2).

### 7.6 Klaviatura

Faqat sheet ochiq, panel ko'rinib turgan va guard o'tgan paytda ishlaydi. **Fokus tahrirlanadigan joyda bo'lsa ishlamaydi**: composer textarea, input, xterm. U yerda raqam va harflar oddiy matn bo'lib qoladi. Shu holatda tugmalardagi `.co-kbd` belgilari yashiriladi, shunda maslahat yolg'on bo'lib qolmaydi.

| Tugma | Amal |
|---|---|
| `1`–`9` | `key` si shu raqam bo'lgan variant. Ikki bosqichli variantda faqat **qurollaydi**, qayta bosish hech narsa qilmaydi. Tasdiq — faqat sichqoncha/tap (§7.5) |
| `Y` | `key: y` bo'lsa o'sha. Aks holda yagona `allow` varianti |
| `N` | `key: n` bo'lsa o'sha. Aks holda `deny` varianti (`trust` da qurollaydi) |
| `Enter` | fokusdagi tugmani bosadi (brauzer standarti). Istisno: tasdiq tugmasi `[Tasdiqlash: doim]` Enter/Space'ga javob bermaydi |
| `Esc` | qurollanganni bekor qiladi. Qurollanmagan bo'lsa — eski xulq (sheet yopiladi). **Esc hech qachon "Yo'q" emas** |
| `Tab` | Ha → Ha, doim → Yo'q → Batafsil |

- `event.code` bo'yicha tekshiriladi (`Digit1`/`Numpad1`, `KeyY`, `KeyN`), shunda ru/uz klaviatura tartibida ham ishlaydi. `ctrlKey/metaKey/altKey` bilan bosilsa ishlamaydi. `event.repeat` e'tiborsiz qoldiriladi.
- Panel ko'rinib turganda variantlar raqamlari (odatda `1`–`3`) rail'ning `1–9` (xodim tanlash) yorlig'idan ustun. Qolgan raqamlar rail uchun ishlayveradi.
- Tugmalarda `aria-keyshortcuts` bor, masalan `"1 Y"`, `"2"`, `"3 N"`. `type: question` da `Y/N` ishlamaydi, faqat key'lar.
- "Boshqaruv ?" popover'idagi klaviatura jadvaliga qator qo'shiladi: `1 / 2 / 3, Y / N — ruxsatga javob (sheet ochiq bo'lsa)`.

### 7.7 Mehmon rejimi

- Server `guestView` da `permission` ni olib tashlaydi (architecture §3.6.1). Mehmon prompt'ni ham, tugmalarni ham ko'rmaydi: banner, rail, mehmon kartasi hozirgidek (`ruxsat kutyapti`, buyruqsiz).
- Shunga qaramay klientda himoya: `body.is-guest` da `ui/permit.js` mount qilinmaydi, `answer_permission` yuboradigan kod chaqirilmaydi.

### 7.8 Matnlar (`core/strings.js`)

`Ruxsat so'ralyapti` · `Ha` · `Ha, doim` · `Yo'q` · `Tasdiqlash: doim` · `Keyingi safar so'ralmaydi: {label}` · `Tasdiqlash uchun tugmani bosing · Esc — bekor` · `Variant matni to'liq emas — terminalda ko'ring` · `Yuborilmoqda…` · `Javob yetib bormadi. Terminalni tekshirib, qayta urinib ko'ring.` · `Aloqa tiklanganda javob berish mumkin` · `Javob berish` · `Batafsil` · `Yig'ish` · `{rol}: ruxsat berildi` · `{rol}: doimiy ruxsat berildi` · `{rol}: rad etildi` · `Dialog yopilgan — terminalni tekshiring` · `Rejani tasdiqlash` · `Papkaga ishonch` · `Savol` · `Yo'q, chiqish` · `Xodim sessiyasi yopiladi` · `Tasdiqlang: {label}`. Ustun ko'rinish: `.co-permit--column` (`question`, sig'magan `plan`).

### 7.9 Qabul mezonlari (QA)

- P1. Xodim holatida tanilgan `type` li `permission` bo'lsa, sheet'da terminal va composer orasida panel bor: sarlavha (§7.1a), detail, prompt, variantlar server tartibida, har birida key. Tugma nomi `kind` bo'yicha, asl `label` `title` da. Noma'lum `type` bo'lsa panel yo'q.
- P2. `permission` bo'lmasa yoki `null` bo'lsa, panel DOM'da yo'q.
- P3. `Ha` bosilsa, aynan bitta `{t:"answer_permission", pane, id, choice}` ketadi (Network → WS), `choice` — `allow` variantining `key` i, `id` — joriy `permission.id`. Ikki marta tez bosilsa ham bitta xabar ketadi.
- P4. "Ha, doim", `tool/plan` dagi `other` va `trust` dagi `Yo'q, chiqish` birinchi bosishda **yubormaydi**: tugma qurollanadi (§7.5), ogohlantirish qatorida to'liq asl `label` (ellipsis yo'q) va alohida `[Tasdiqlash: doim]` tugmasi chiqadi. Qurollangan tugmani qayta bosish yoki ikki marta tez bosish hech narsa yubormaydi. Tasdiq tugmasi birinchi 500 ms ichida bosilsa ham hech narsa yubormaydi, keyin sichqoncha bilan bosilsa aynan bitta xabar ketadi. Esc yoki 6 s dan keyin holat default'ga qaytadi va hech narsa yuborilmaydi.
- P4a. Tasdiq tugmasi fokusda bo'lsa ham `Enter`, `Space` va `2` yubormaydi. Qurollangandan keyin fokus tasdiq tugmasiga o'tmaydi.
- P4b. Server `label`/`prompt` ni qisqartirgan (truncated) bo'lsa, "Ha, doim" qurollanmaydi va `Variant matni to'liq emas — terminalda ko'ring` chiqadi. Tasdiq tugmasi chiqmaydi.
- P5. Panel paydo bo'lgandan keyingi 400 ms ichida bosish yoki `1` hech narsa yubormaydi.
- P6. Composer'da yoki terminalda fokus turganda `1`, `2`, `3`, `Y`, `N` matnga yoziladi, javob ketmaydi. `.co-kbd` belgilari yashirin.
- P7. Fokus sheet'da bo'lib, lekin tahrirlanadigan joyda bo'lmasa: `1`/`Y` → Ha, `3`/`N` → Yo'q, `2` → faqat qurollash (yana `2` hech narsa yubormaydi). Rus tartibida ham ishlaydi. `Ctrl+1` ishlamaydi.
- P8. `Esc` hech qachon "Yo'q" yubormaydi.
- P9. Panel ko'rinib turganda `1–3` xodim almashtirmaydi, `4–9` almashtiradi. Panel yo'q bo'lsa `1–9` odatdagidek ishlaydi.
- P10. Yuborilgandan keyin tugmalar disabled va spinner ko'rinadi. `permission-result ok` → mos toast, `permission` yo'qolganda panel yig'iladi. `err: stale` → `Dialog yopilgan` toast. `tmux/pane/choice` yoki 5 s jim → xato qatori, tugmalar qayta faol.
- P11. Terminalda qo'lda javob berilsa, panel toast'siz yo'qoladi.
- P12. `permission.id` almashsa, qurollanish darhol (o'sha render'da) bekor bo'ladi: tasdiq tugmasi DOM'dan yo'qoladi va eski tanlov yuborilmaydi.
- P13. Aloqa uzilganda tugmalar disabled, `title` da sabab yoziladi.
- P14. Bannerda (1 xodim yoki `Ko'rish ▾` ro'yxati) `type: tool` uchun `Ha`, `Yo'q`, `Ochish` bor, "Ha, doim" va `other` yo'q. `plan/trust/question` uchun faqat `Ochish`. Bannerda global klaviatura ishlamaydi.
- P15. Rail'dagi waiting qatorida `detail` ko'rinadi. `Javob berish` sheet'ni ochadi va fokus `Ha` ga o'tadi.
- P16. Mehmonda: `.co-permit` DOM'da yo'q, banner/rail/kartada buyruq matni yo'q, WS'ga `answer_permission` ketmaydi.
- P17. `detail`/`prompt`/`label` dagi `<b>x</b>` yoki `<img onerror>` matn sifatida chiqadi (XSS yo'q). 2 qatordan uzun `detail` `Batafsil` bilan ochiladi. `kind: other` asl `label` bilan chiqadi.
- P19. `type: question` da variantlar ustun bo'lib chiqadi, `Y/N` ishlamaydi. `key: y/n` li dialogda kbd'da `Y`/`N` ko'rinadi va shu tugmalar ishlaydi.
- P18. Hex, px va ms literal yo'q (tokenlar ishlatilgan). `prefers-reduced-motion` da animatsiya yo'q. Panel kontrasti AA: amber fon ustidagi matn ≥ 4.5:1.

## 8. Ofisni yopish (reliz C)
To'liq spec: `design/close-office.md`, kontrakt: `docs/tasks/close-office.md`. Ijrochi: frontend-developer-2.
- Kirish: faol tabdagi `⋯` va har qanday tabda `contextmenu`. <720 da ofis select yonidagi `⋯`. Mehmonda yo'q.
- Modal `role="alertdialog"`: ofis nomini yozish shart. busy bo'lsa qo'shimcha checkbox kerak va `force:true` yuboriladi. `cp-claude-office` uchun alohida ogohlantirish bor.
- Pending: tugmada va tabda spinner, Esc ishlamaydi, klient timeout 25 s. Muvaffaqiyat toast'da ko'rsatiladi, xatolar modal ichida (§4 jadvali).
- Yangi klasslar va matnlar ro'yxati — spec §7–§8. Qabul mezonlari — §9.
