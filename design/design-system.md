# Claude Office — dizayn tizimi v1

> Sana: 2026-12-03 · Muallif: ui-ux-designer · Holat: v1.2 (glass blur'siz) — 3-bosqich implementatsiyasi bilan moslangan (fe-2 harness design QA: `qa-fe2-harness.md`; ruxsat paneli: `handoff-frontend.md` §7, security M7).
> Fayllar: **`design/tokens.css`** (barcha tokenlar, CSS custom properties) · **`design/components.css`** (komponent klasslari) · `design/mockup/components.html` (vizual katalog) · `design/art-direction.md` (3D sahna).

## 1. Tamoyillar

1. **Sahna — qahramon, UI — shisha.** 3D ofis butun ekranni egallaydi; UI elementlari chetlardan 12px ichkarida suzuvchi qorong'i yarim shaffof panellar (blur'siz — §2.1 v1.2). Hech qanday to'liq kenglikdagi "polosa" yo'q.
2. **Diqqat bitta joyda.** Eng muhim holat — `waiting` (ruxsat kutyapti). U har doim: banner, rail tepasi, sahnada amber mayoq, tabdagi nuqta. Boshqa holatlar sokin.
3. **Bir holat — bir nom — bir rang.** Holat lug'ati (§6) UI, sahna, bildirishnoma va toast'da bir xil.
4. **Rang yagona belgi emas.** Har holatda matn yoki ikonka ham bor (rang ko'rlik, kunduz/kech).
5. **Token'siz qiymat yo'q.** Kodda hex, px (1px chiziqdan tashqari), ms yozilmaydi — faqat `var(--co-*)`.
6. **Tezlik > bezak.** Animatsiyalar 120–320 ms, `prefers-reduced-motion` da o'chadi; past FPS'da sahna sifati `low` ga tushadi.

## 2. Ranglar

Hamma qiymatlar `tokens.css` da. Bu yerda — ishlatish qoidalari.

### 2.1 Sirtlar

| Token | Qiymat | Qayerda |
|---|---|---|
| `--co-bg` | `#0B0D12` | sahna orqasi, terminal foni |
| `--co-bg-app` | `#11141B` | sahifa foni (login, katalog) |
| `--co-surface-1` | `#161A23` | input, segment foni, sheet ichki bloklari |
| `--co-surface-2` | `#1C212C` | modal, popover (solid) |
| `--co-surface-3` | `#212734` | secondary tugma, chip, composer |
| `--co-surface-hover` / `-press` | `#272E3C` / `#343C4D` | hover / bosilgan |
| `--co-glass-bg` | `rgba(17,20,27,.86)`, blur yo'q (v1.2) | topbar, rail, HUD, toast, label chip |
| `--co-glass-bg-strong` | `rgba(17,20,27,.93)` | sheet, banner, label chip (o'qilishi uchun) |
| `--co-scrim` | `rgba(6,8,12,.74)`; blur 4 faqat sahna to'xtatilganda (`body[data-scene="paused"]`) | modal orqasi |

Qoida: sahna ustidagi panel → `.co-glass`; sahna ustida bo'lmagan yoki ko'p matnli panel (modal, bildirishnomalar) → `.co-solid`.

**v1.2 (2026-12-03, GPU):** sahna ustida `backdrop-filter` **ishlatilmaydi**. Sahna har kadrda chiziladi, blur esa har kadrda butun ekranni qayta xiralashtirib, GPU'ni 92–119% ga, FPS'ni ~25 ga tushirgan edi. A/B o'lchovi (`docs/qa/perf-report.md` §2): blur o'chirilgach jim yoki ambient holatda GPU 96 → 54% va 74 → 52% ga tushdi, FPS ikkala holatda ham 30 da qoldi. "Shisha" hissi zich yarim shaffof fon, `--co-glass-border`, yuqori ichki chiziq va soya hisobiga beriladi. Blurni sahna rejimiga qarab yoqib-o'chirish taqiqlanadi, chunki rejim almashganda panel "lip" etib o'zgaradi.

### 2.2 Matn va accent — kontrast (`--co-surface-2` ustida, WCAG)

| Token | Hex | Kontrast | Ishlatish |
|---|---|---|---|
| `--co-text` | `#E6E9F0` | 13.3:1 | asosiy matn |
| `--co-text-strong` | `#F5F7FA` | 15:1 | sarlavha, nom |
| `--co-text-muted` | `#98A0B3` | 6.2:1 | ikkilamchi matn, meta, placeholder |
| `--co-text-subtle` | `#6B7488` | 3.4:1 | **faqat** ikonka/dekor — matn uchun emas |
| `--co-accent` | `#F0916B` (clay) | 6.9:1 | primary tugma foni, faol tab, tanlov |
| `--co-accent-text` | `#F6B497` | 9.1:1 | qorong'i fonda accent matn/link |
| `--co-text-on-accent` | `#0B0D12` | 8.3:1 (clay ustida) | primary tugma matni — **oq emas** |

### 2.3 Holat ranglari

| Holat | Token | Hex | Kontrast | Soft fon / chiziq |
|---|---|---|---|---|
| busy | `--co-busy` | `#3FD08A` | 8.1:1 | `--co-busy-soft` / `--co-busy-line` |
| waiting | `--co-waiting` | `#FFB84D` | 9.4:1 | `--co-waiting-soft` / `-line` |
| idle | `--co-idle` | `#6CB6FF` | 7.5:1 | `--co-idle-soft` / `-line` |
| off | `--co-off` | `#868EA1` | 4.9:1 | `--co-off-soft` / `-line` |
| error | `--co-error` | `#FF6B6B` | 5.8:1 | `--co-error-soft` / `-line` |
| talk | `--co-talk` | `#B592FF` | 6.5:1 | `--co-talk-soft` |

CSS'da holat `data-state="busy|waiting|idle|off|error|talk"` atributi bilan beriladi — u `--st`, `--st-soft`, `--st-line` lokal o'zgaruvchilarini o'rnatadi; komponentlar shularni ishlatadi (`.co-pill`, `.co-dot`, `.co-notif__icon`, `.co-toast__icon`).

### 2.4 Xodim shaxsiy ranglari

tmux `@color` → `--co-person-{yellow|blue|green|purple|orange|magenta|cyan|red}`. Element `style="--person: var(--co-person-blue)"` oladi. Ishlatiladi: avatar foni/matni, label raqami, sheet avatar. **Holat ko'rsatish uchun ishlatilmaydi.** `office.js` dagi `TMUX_COLORS` (19 ta rang) → 8 ta tokenga yaqinlashtiriladi (`colour141→purple`, `colour208→orange`, `colour39/45→blue`, `colour118→green` va h.k.; jadval frontend tomonida).

## 3. Tipografiya

Shriftlar lokal (`public/vendor/fonts/`, SIL OFL; `@font-face` — `design/fonts.css`, fayllar qo'yilgach ulanadi): **Inter Variable** (UI), **JetBrains Mono Variable** (terminal, raqam, buyruq). CDN yo'q. Fallback: Noto Sans / system-ui; MesloLGS / ui-monospace.

| Token | Spec | Qayerda |
|---|---|---|
| `--co-text-display` | 600 24/32 | login sarlavhasi |
| `--co-text-title` | 600 18/26 | modal sarlavhasi, bo'sh holat |
| `--co-text-heading` | 600 15/22 | panel sarlavhasi, sheet'da xodim nomi, brend |
| `--co-text-body` / `-strong` | 400/600 14/20 | asosiy matn, tugma |
| `--co-text-small` | 400 13/18 | bildirishnoma, tab, maslahat |
| `--co-text-caption` | 500 12/16 | meta, pill, field label |
| `--co-text-micro` | 600 11/14, UPPERCASE, +0.06em | guruh sarlavhalari ("SIZNI KUTYAPTI · 1") |
| `--co-text-mono` | 400 13/18 mono | terminal (xterm `fontSize: 13`) |
| `--co-text-mono-sm` | 500 12/16 mono | chip, branch, token, joriy ish |
| `--co-text-label` | 600 12/16 | sahna yorlig'i |

Raqamlar (token, vaqt, son) — `font-variant-numeric: tabular-nums` (`.co-num`). Token formati: `8.6M`, `410k`, `920` (mavjud `fmtTok`).

## 4. O'lcham, radius, soya, harakat

- **Spacing** 4px shkala: `--co-space-1..11` = 2, 4, 6, 8, 12, 16, 20, 24, 32, 40, 48.
- **Radius:** xs 6 (chip, kichik tugma) · sm 8 (tugma, input) · md 12 (qator, toast, terminal) · lg 16 (topbar, rail, popover) · xl 20 (sheet, modal, karta) · pill.
- **Boshqaruv balandligi:** sm 28 · md 36 · lg 44; `pointer: coarse` da 36/44/48 (touch target ≥ 44).
- **Layout:** `--co-inset` 12 (≤720px: 8) · `--co-topbar-h` 52 · `--co-rail-w` 288 / yig'ilgan 60 · sheet snap 40/64/92vh · popover 400 · modal 560.
- **Soya:** `--co-shadow-1` (tugma), `-2` (panel, chip), `-3` (sheet, modal); har shisha panelda `--co-shadow-inset-top` (yuqori 1px yorug' chiziq — "shisha qirrasi"). `--co-shadow-glow-accent` (tanlangan), `-glow-waiting` (banner).
- **Fokus:** `--co-focus-ring` = 2px fon + 4px accent. Faqat `:focus-visible`. Input'larda halqa wrapper'da (`:focus-within`).
- **Harakat:** fast 120 (hover), base 200 (popover), slow 320 (sheet, modal, banner), camera 600. Easing: `--co-ease-out` (asosiy), `--co-ease-spring` (badge, banner tushishi). Puls: busy 2.4s nafas, waiting 1s "ping".
- **Z-qatlamlar:** scene 0 < labels 10 < hud 20 < rail 30 < topbar 40 < sheet 50 < banner 55 < popover 60 < modal 70 < toast 80 < tooltip 90. Sahna yorliqlari konteyneri (labelLayer) UI tomonidan beriladi va `--co-z-labels` oladi — **modal/sheet ustiga hech qachon chiqmaydi** (hozirgi bug H1).

## 5. Ikonkalar

Lokal SVG sprite `public/icons.svg` (Lucide uslubi: 24×24, stroke 1.75, round), `<svg class="co-icon"><use href="icons.svg#i-bell"/></svg>`. O'lcham: sm 14 · md 16 · lg 20. Rang — `currentColor`. Tayyor sprite: `design/icons.svg` (mockup'da xuddi shu ro'yxat `design/mockup/assets/icons.js` orqali) (logo, bell, plus, branch, token, eye, x, expand, send, chevdown, rotl/rotr, zoomin/out, home, sun, moon, auto, folder, search, check, checkall, alert, clock, users, panel, keyboard, copy, lock, server, terminal, robot, wifi, zzz, message …). Emoji ikonkalar (🏢 🔔 👁 💤 ☕ ⚠ 🗄) **olib tashlanadi**; faqat foydalanuvchi matni ichida qolishi mumkin.

## 6. Holat lug'ati (yagona)

| `state` | Pill/rail matni | Sahna bubble | Bildirishnoma | Ikonka |
|---|---|---|---|---|
| busy | `ishlayapti · 4m` | `4m · Agent coder` | — | terminal |
| waiting | `sizni kutyapti · 1m` | `⚠ Bash npm install — ruxsat?` | `{rol} ruxsat kutyapti` | alert |
| idle | `tayyor · 5m` | (yo'q; LOD-3 da `☕ tayyor`) | `{rol} ishini tugatdi` | check |
| off | `uxlayapti` | (yo'q; sahnada "z z") | — | zzz |
| error (servis) | `to'xtagan · kod 1` | — | `{servis} servisi to'xtadi (kod N)` | server/alert |
| talk (hosila) | `gaplashyapti` | `💬 {rol} bilan gaplashyapti` | — | message |

"ishlamayapti" so'zi ishlatilmaydi. Server inglizcha matn yuborsa (masalan "Claude needs your permission"), UI o'zbekcha shablonni ko'rsatadi, asl matn — meta qatorida yoki tooltip'da.

## 7. Komponentlar

Har komponent: anatomiya → holatlar → xatti-harakat. Klasslar `components.css` da; vizual — `mockup/components.html`.

### 7.1 Topbar `.co-topbar.co-glass`
- **Anatomiya (chapdan):** brend (`.co-brand__mark` 30px clay gradient + "Claude Office") · ajratgich · ofis tablari `.co-tabs` · bo'sh joy · meta: [ulanish pill] branch chip · token chip · ajratgich · bell `.co-iconbtn` + `.co-count` · primary "Ofis ochish".
- **Tab** `.co-tab`: default muted · hover surface-hover · faol `is-active` (accent-soft fon, matn strong 600, 2px accent pastki chiziq, `aria-current="page"`) · amber nuqta (shu ofisda o'qilmagan warn bildirishnoma) · ixtiyoriy busy soni. Tablar ko'p bo'lsa gorizontal scroll + o'ngda fade mask.
- **Bosish:** tab → ofis almashadi (sheet yopiladi). Bell → popover (qayta bosish/Esc/tashqariga bosish — yopadi). Token chip hover → boy tooltip (bugun/kirish/kesh/chiqish).
- **Mehmon:** bell va "Ofis ochish" yo'q; o'rnida `.co-guest-chip` "Mehmon · faqat ko'rish" (bir qatorda, `nowrap`).
- `btn-view` (2D/3D) **olib tashlanadi**.

### 7.2 Diqqat banneri `.co-attention`
- Topbar ostida markazda, 40px pill, amber.
- Matn: `{rol} ruxsat kutyapti: {buyruq} · {vaqt}` + `Ochish` (warning sm). 2+ bo'lsa: `2 xodim ruxsat kutyapti` + `Ko'rish ▾` (ro'yxat dropdown).
- Faqat **joriy ofis** uchun. Yopish tugmasi yo'q — holat o'zgarsa yo'qoladi. `role="status" aria-live="polite"`.
- Agar o'sha xodimning sheet'i ochiq bo'lsa — banner yashiriladi (ma'lumot sheet'da).
- Mehmon: ko'rinadi, lekin `Ochish` → mehmon kartasi.

### 7.3 Xodimlar paneli (rail) `.co-rail.co-glass`
- **Anatomiya:** sarlavha "Xodimlar" + "10 ta · {ofis}" + yig'ish tugmasi · xulosa pill'lari (N kutyapti · N to'xtagan · N ishlayapti · N bo'sh; 0 bo'lgani yashirin) · guruhlar: SIZNI KUTYAPTI → TO'XTAGAN (xodim jarayoni xato bilan tugagan) → ISHLAYAPTI → BO'SH → SERVISLAR (`N/M` ishlayapti) · footer: klaviatura maslahati.
- **Raqam:** qatordagi `1–9` raqami xodimning ofisdagi tartibi (sahna yorlig'idagi raqam bilan bir xil), guruh tartibi emas. 10+ xodimda raqam yo'q.
- **"Javob berish"** (waiting + `permission` bo'lsa, egasiga): ghost-sm, qator hover/fokusda faqat o'ng meta ustuni (`.co-agent__side`) joyida chiqadi, nom ustiga chiqmaydi. Bosilsa sheet ochiladi, fokus `Ha` ga o'tadi.
- **Qator** `.co-agent`: avatar (initsial, shaxsiy rang, burchakda holat nuqtasi) · rol (600) · joriy ish (mono, 1 qator ellipsis; waiting — amber; idle — `tayyor · 5m bo'sh`; off — `uxlayapti — xabar kelsa uyg'onadi`) · busy'da yordamchi chiplar · o'ngda vaqt + model.
- **Holatlar:** hover (surface-hover; sahnada shu xodim halqasi ajraladi — `scene.setHighlight(role)`, chiqishda `null`) · selected (accent-soft + accent chegara) · waiting (amber-soft fon, doim tepada) · off (60% opacity).
- **Bosish:** sahnada tanlash + sheet ochish (= label bosish). Klaviatura: `1–9` — tartib raqami bo'yicha xodim, `/` — qidiruv (10+ xodimda filter input paydo bo'ladi), `[` — yig'ish.
- **Yig'ilgan (60px):** faqat avatarlar + nuqta; hover → tooltip (rol + holat); initsiallar to'qnashsa ikkinchisiga keyingi harf (`DE` / `DV`). Sheet 64vh+ ochilganda avtomatik yig'iladi va **to'liq balandlikda qoladi** — sheet `left: calc(var(--co-inset) * 2 + var(--co-rail-w-collapsed))` dan boshlanadi; sheet 40vh da to'liq rail sheet ustida qoladi. Yopilganda qaytadi. ≤1100px — standart yig'ilgan; ≤720px — yashirin (topbar'dagi ofis select yonida "Xodimlar" tugmasi bottom-sheet ochadi).
- Mehmon: bir xil, faqat joriy ish qisqartirilgan (server `guestView`).

### 7.4 Sahna HUD `.co-hud`
- O'ng pastda ikki shisha guruh: [Avto | Kunduz | Kech] (`aria-pressed`) va [zoom+ | zoom− | ⟲ | ⟳ | ⌂]. Har tugma `title` da qisqa yo'l: `+ − Q E Home`.
- Chap pastda (rail yonida) "Boshqaruv ?" — popover: sichqoncha/touchpad/klaviatura jadvali (hozirgi uzun `.view-help` matni o'rniga).
- Sheet 40/64 da HUD sheet ustiga ko'tariladi (`bottom: sheet-h + 12`); sheet 92 da HUD yashiriladi (sahna ~8vh), lekin klaviatura (`Q/E`, `+/−`, `Home`, `?`) ishlayveradi.

### 7.5 Sahna yorlig'i `.co-label` (CSS2D / labelLayer)
> **reliz-b.2:** anatomiya, bubble va LOD `labels-compact.md` bilan almashtirildi (bir xodim — bitta chip, raqam/model/token sahnada yo'q). Quyidagi qatorlar tarix uchun.
- **Anatomiya (pastdan yuqoriga):** tick (8px chiziq anchor'gacha) → chip `.co-label__chip` (24px pill, glass-strong: holat nuqtasi · raqam (shaxsiy rang) · rol · model · token) → bubble `.co-bubble` (joriy ish).
- **Bubble turlari:** busy — oq, mono, `4m Agent coder`; waiting — amber to'ldirilgan, 700, tebranish; talk — binafsha tint.
- **LOD** (`.co-labels.lod-1|2|3`) nisbiy zoom bo'yicha: `r = zoom / homeZoom` (homeZoom — `Home` ko'rinishidagi zoom, sahna `view` hodisasida beradi). 1 (r < 0.75): nuqta + qisqa nom, faqat waiting bubble · 2 (0.75 ≤ r ≤ 1.5, **standart ko'rinish**): chip, faqat waiting/talk bubble (busy — hover/selected'da) · 3 (r > 1.5): to'liq + token + yordamchilar + busy bubble.
- **Qisqa nom** (LOD-1) = rail avatar initsiallari (`initials()`: TL, SA, PM, BA, BE, FE, QA, DE, DA, SE, UU→UX, TA…; to'qnashsa ikkinchisi keyingi harf). Rail va sahnada bir xodim bitta belgi bilan tanilsin.
- **Holatlar:** hover (chip ko'tariladi 1px, fon ink-700) · selected (accent chegara + glow) · off (72% opacity).
- **To'qnashuv:** ustuvorlik waiting > selected > busy > talk > idle > off; pastroq ustuvorlikdagi chip nuqtaga qisqaradi (`.is-collapsed`), bubble yashiriladi.
- Bosish → tanlash + sheet. Chip `<button>`, `aria-label="{rol}, {holat}"`.

### 7.6 Sheet (drawer) `.co-sheet`
- Pastdan chiqadi, chetlardan 12px, yuqori burchaklar 20px, glass-strong.
- **Anatomiya:** grip (sudrash; ikki marta bosish — max/md) · header: avatar-lg + rol + holat pill + joriy ish (mono) | kontekst o'lchagich `.co-meter` · token chip · model select · ajratgich · kattalashtirish · yopish · [yordamchilar qatori] · terminal `.co-sheet__body` (ichki radius 12, `--co-terminal-bg`) · [ruxsat paneli — P2] · composer.
- **Snap:** 40 / 64 (default) / 92 vh. O'lcham `localStorage` da saqlanadi. Kamera tanlangan xodimni sheet ustidagi ko'rinadigan qism markaziga oladi.
- **Model select:** busy paytda `disabled` (title: "xodim bo'sh bo'lganda almashtiriladi"), aloqa yo'q paytda `disabled` (title: "Aloqa tiklanganda…"), almashayotganda spinner + toast. Disabled ko'rinishi §8 bo'yicha (xira), faqat atribut yetmaydi.
- **Kontekst o'lchagich:** `ctx / limit` (opus/sonnet 200k, 1M kontekstli model — 1M), <70% yashil, 70–90% amber, >90% qizil + tooltip "/compact tavsiya etiladi".
- **Terminal:** xterm `fontFamily: var(--co-font-mono)`, `fontSize 13`, tema: background `--co-terminal-bg`, foreground `--co-ink-200`, cursor `--co-ink-200`, selection `--co-accent-soft`; ANSI ranglari tokenlardan (green=busy, yellow=waiting, blue=idle, red=error, magenta=talk, accent=clay-300). Tarixda yuqoridaligi — terminal pastida markazda `.co-scrollpill` ("128 qator yuqoridasiz — oxiriga qaytish", bosilsa pastga).
- **Composer:** avto-o'suvchi textarea (1–6 qator), placeholder `{rol} ga topshiriq yozing…`, yuborish tugmasi (bo'sh — disabled), maslahat kbd: `Enter` yuborish · `⇧ Enter` yangi qator · `↑` tarix (kursor 1-qatorda bo'lsa). Yuborilganda toast `→ {rol} ga yuborildi`. Aloqa yo'q: maydon xira (§8), placeholder `Aloqa yo'q — qayta ulanganda yozish mumkin`.
- **Ruxsat paneli `.co-permit`** (3-bosqich, foydalanuvchi qarori 2026-12-03): waiting holatida, terminal va composer orasida amber panel. Unda prompt va [Ha 1] [Ha, doim 2] [Yo'q 3] tugmalari bor. "Ha, doim" ikki bosqichli: birinchi bosish/`2` faqat qurollaydi; tasdiq — ogohlantirish qatoridagi alohida `[Tasdiqlash: doim]` tugmasi, faqat sichqoncha/tap, 500 ms kechikish bilan; to'liq label, ellipsis yo'q (security M7). Mehmonga ko'rinmaydi (server `guestView` da olib tashlaydi). To'liq spec: `handoff-frontend.md` §7.
- **Servis (rack) sheet:** sarlavha `servis: {nom}`, pill `ishlayapti` / `to'xtagan · kod N` (error), model/token/composer va ularning ajratgichi yo'q; log bloki pastdan `--co-space-5` joy qoldiradi.
- **Yopish:** ✕, `Esc` (terminal fokusda bo'lmasa), sahnada bo'sh joyga bosish.
- **Mehmon:** sheet o'rniga `.co-guestcard` — ixcham karta: avatar, rol, holat, qisqa ish, token, model, 🔒 "Terminal va boshqaruv faqat ofis egasiga ochiq…".

### 7.7 Bildirishnomalar popover `.co-popover.co-solid`
- Bell ostida o'ngda, 400px, max 72vh.
- **Anatomiya:** sarlavha + "Hammasi o'qildi" (ghost sm, o'qilmagan bo'lmasa disabled) · segment filtr: Hammasi · Ruxsat (son) · Tugatdi · Xato · ro'yxat (guruh: Bugun / Kecha / sana) · footer "Oldingilarini ko'rsatish (N)" (birinchi 50 ta).
- **Qator** `.co-notif`: holat ikonkasi (30px, soft fon) · xabar (`<b>rol</b> ruxsat kutyapti` + mono buyruq) · meta: ofis chip + vaqt · o'qilmagan — o'ngda accent nuqta va to'liq kontrast; o'qilgan — muted.
- **Bosish:** o'qilgan bo'ladi, popover yopiladi, kerak bo'lsa ofis almashadi va xodim ochiladi (mavjud `openNotif`).
- Bo'sh: ikonka + "Hozircha bildirishnoma yo'q" + izoh.
- Filtr klientda: `n.warn` → Ruxsat; aks holda Tugatdi; Xato — server `kind: "error"` bersa (ixtiyoriy).

### 7.8 Toast `.co-toast.co-glass`
- O'ng yuqorida (topbar ostida), 360px, max 3 ta (ortig'i — eng eskisi yo'qoladi).
- Ikonka · sarlavha (`qa-engineer ishini tugatdi`) · meta (`mms · hozir`) · [Ochish] · pastda timer chizig'i. busy/info 6 s, waiting 12 s; hover — timer to'xtaydi.
- `role="status"` (waiting — `role="alert"`). Bosish → `openNotif`. Ovoz (beep) saqlanadi.

### 7.9 Modal `.co-scrim > .co-modal`
- 560px, radius 20, solid. Header: 40px ikonka-kvadrat (accent-soft) · sarlavha (title) · tavsif · ✕. Body · footer: chapda izoh, o'ngda ghost "Bekor qilish" + primary.
- **"Ofis ochish":** maydon "Loyiha papkasi" (folder ikonka, mono input, ichida "Suhbatlarni ko'rish" sm tugma; Enter = shu) · ostida "Oxirgi: a · b · c" (localStorage, bosilsa to'ldiradi) · "Suhbat" radio-kartalari (`.co-option`: "Yangi suhbat" birinchi va tanlangan; keyin sarlavha + vaqt) · yuklanayotganda 3 ta skeleton · xato: input `is-invalid` + `.co-field__error` · primary "Ofisni ochish" papka bo'sh/xato bo'lsa disabled · footer izohi `yoki terminalda: cpanel ~/loyiha`.
- Fokus modal ichida aylanadi, ochilganda papka inputiga; `Esc` — yopish; scrim bosilsa — yopish (forma o'zgarmagan bo'lsa).

### 7.10 Bo'sh holat `.co-empty`
- Ochiq ofis yo'q: sahna xodimsiz va xira, markazda shisha karta: ikonka · "Ofis hali bo'sh" · izoh · primary-lg "Ofis ochish" · "yoki terminalda" · `$ cpanel ~/loyiha` + nusxa tugmasi. Rail ko'rsatilmaydi, topbar'da tablar o'rnida "Ochiq ofis yo'q".

### 7.11 Ulanish holati `.co-conn`
- WebSocket uzilsa: topbar meta'da amber pill `Qayta ulanmoqda… (N)`, sahna 60% xira, composer disabled. Tiklanganda pill yo'qoladi + toast "Aloqa tiklandi".

### 7.12 Login (`server/login.html`)
- Fon: iliq radial gradient (clay/amber yorug'lik dog'lari, qorong'i ink fon). Sahna rasmi ishlatilmaydi — gate autentifikatsiyadan oldin rasm so'rovini yopadi. Markazda 380px shisha karta: 48px logo · "Claude Office" (display) · "Ofisni mehmon sifatida kuzatish uchun parolni kiriting" · "Parol" maydoni (qulf ikonka; ko'rsatish/yashirish tugmasi yo'q — login sahifasida JS yo'q) · primary-lg "Kirish" · izoh "Faqat ko'rish rejimi — terminal va boshqaruv yopiq".
- Xato (401): `is-invalid` + "Parol noto'g'ri. Qayta urinib ko'ring." · Bloklangan (429): input va tugma disabled, "Ko'p noto'g'ri urinish — 10 daqiqaga bloklandi."
- Resurslar: Pre-auth allowlist (backend ochadi, security-engineer tasdiqlaydi): `/styles/fonts.css`, `/styles/tokens.css`, `/styles/components.css`, `/styles/login.css`, `/icons.svg`, `/vendor/fonts/*.woff2`. Login faqat shularni ulaydi. Rasm, JS va tashqi domen yo'q, fon CSS gradient. Xato matnini server escape qilib `<!--ERR-->` o'rniga qo'yadi.

### 7.13 Birinchi ochilish maslahatlari `.co-hint` (Reliz B)
Mockup: `mockup/hints.html?h=1..4`. Maqsad — yangi foydalanuvchi 4 ta asosiy narsani bir marta ko'rsin, keyin hech qachon xalaqit bermasin.

| # | id | Qachon chiqadi | Anchor (tomoni) | Sarlavha · matn | O'zi yopiladi, agar… |
|---|---|---|---|---|---|
| 1 | `rail` | birinchi marta ofis ochilib, ≥1 xodim bo'lsa | rail xulosa pill'lari qatori `.co-rail__summary` (o'ngda) | "Xodimlar shu yerda" · ruxsat kutayotganlar tepada; qatorni bosing yoki `1–9`; `[` — yig'ish | xodim ochildi yoki `[` bosildi |
| 2 | `waiting` | birinchi marta joriy ofisda waiting paydo bo'lsa (faqat egasi) | diqqat banneri (ostida); banner yo'q bo'lsa rail'dagi waiting qatori | "Amber — sizni kutyapti" · banner va "!"; **Ochish** → panelda javob (`1` Ha · `3` Yo'q) | o'sha xodim ochildi yoki waiting tugadi |
| 3 | `sheet` | birinchi marta sheet ochilganda (egasi) | grip (ustida) | "Xodim paneli" · sudrab o'lcham, `F`, `Enter` yuboradi, `Esc` yopadi | grip sudraldi, topshiriq yuborildi yoki sheet yopildi |
| 4 | `camera` | birinchi sheet yopilgandan keyin yoki 2-tashrifda | HUD "Boshqaruv ?" (ustida) | "Kamera" · sudrash, g'ildirak, `Q/E`, `Home`, `?` | kamera harakatlandi yoki `?` bosildi |

- **Joylashuv:** maslahat diqqat banneri (`.co-attention`), toast, popover va sheet bilan **kesishmaydi**. Kesishsa, strelka anchor'da qolgan holda vertikal pastga suriladi (banner ostidan +8px).
- **Qoidalar:** bir vaqtda faqat bitta maslahat (navbat 1→4, shart bajarilganda). Shart bajarilgach 800 ms jimlikdan keyin chiqadi. Modal, popover, ruxsat qurollangan holat yoki composer'da yozish paytida chiqmaydi — kutadi. Bitta sessiyada eng ko'pi 2 ta, qolganlari keyingi tashrifga.
- **Yopish:** "Tushunarli" (primary sm) yoki `Esc` — shu maslahat; "Hammasini o'tkazish" (ghost sm) — hammasi; anchor'dagi amalni bajarish ham yopadi (jadvaldagi oxirgi ustun). Yopilgan maslahat qaytib chiqmaydi.
- **Saqlash:** `localStorage["co.hints.v1"] = ["rail","sheet",…]` (ko'rilgan id'lar). Kalit versiyali — yangi maslahat qo'shilsa `v2` qilinmaydi, faqat yangi id qo'shiladi. "Boshqaruv ?" popover'i pastida ghost link: "Maslahatlarni qayta ko'rsatish" (kalitni o'chiradi).
- **Ko'rinish:** 300px, solid `surface-2`, chap chegara 3px accent, strelka anchor tomonga; ustida `MASLAHAT · N/4` (micro, accent-text), sarlavha (body-strong), matn (small, muted, `.co-kbd` bilan). Anchor element `.co-hint__target` (accent halqa) oladi. z — popover qatlami. Ekran chetidan 12px ichkarida qoladi.
- **Mehmon:** faqat 1 (`rail`, matnida `[` bor, `1–9` mehmon kartasini ochadi) va 4 (`camera`). 2 va 3 chiqmaydi.
- **<720px:** maslahatlar ko'rsatilmaydi (mehmon telefonda — keyin alohida).
- **a11y:** `role="dialog"` (aria-modal emas), `aria-labelledby` — sarlavha. Fokus **o'g'irlanmaydi** (foydalanuvchi yozayotgan bo'lishi mumkin); `Tab` bilan maslahat tugmalariga yetish mumkin. `prefers-reduced-motion` — animatsiyasiz.
- **Qabul (QA):** toza localStorage bilan ofis ochilganda faqat 1-maslahat chiqadi; "Tushunarli" dan keyin sahifa yangilansa qayta chiqmaydi; "Hammasini o'tkazish" dan keyin hech biri chiqmaydi; modal ochiq paytda maslahat chiqmaydi; mehmonda 2 va 3 yo'q; `1` bosilganda 1-maslahat o'zi yopiladi; "Maslahatlarni qayta ko'rsatish" hammasini tiklaydi.

## 8. Holatlar matritsasi (interaktiv elementlar)

| Holat | Ko'rinish |
|---|---|
| default | token bo'yicha |
| hover | fon bir pog'ona yorug'roq (`surface-hover`), matn muted → text; primary → `accent-hover` |
| active/pressed | `surface-press`, `translateY(1px)`; primary → `accent-press` |
| focus-visible | `--co-focus-ring` |
| selected/current | `accent-soft` fon + accent chegara/chiziq, `aria-selected/current` |
| disabled | opacity .45, `cursor: not-allowed`, title'da sabab |
| loading | skeleton (`.co-skel`) yoki tugma ichida spinner, tugma disabled |
| guest | egasiga xos elementlar `.co-owner-only` → `body.is-guest` da yashirin |

## 9. Matnlar (o'zbekcha, lotin)

UI matnlari o'zbekcha qoladi; `ruxsat`, `topshiriq`, `xodim`, `ofis` terminlari saqlanadi. Asosiy satrlar: Ofis ochish · Ofisni ochish · Bekor qilish · Suhbatlarni ko'rish · Yangi suhbat · Loyiha papkasi · Bildirishnomalar · Hammasi o'qildi · Hammasi / Ruxsat / Tugatdi / Xato · Oldingilarini ko'rsatish · Xodimlar · Sizni kutyapti · To'xtagan · Ishlayapti · Bo'sh · Servislar · Javob berish · Ochish · Yuborish · Kattalashtirish · Yopish · Boshqaruv · Avto / Kunduz / Kech · Mehmon · faqat ko'rish · Qayta ulanmoqda… · Ofis hali bo'sh · Kirish · Parol. Tugma matnlari fe'l bilan, 1–3 so'z.

## 10. Kirish imkoniyati (a11y)

- Matn kontrasti ≥ 4.5:1 (yuqoridagi jadval), ikonka/chegara ≥ 3:1.
- Barcha ikonka-tugmalar: `aria-label` + `title` (qisqa yo'l bilan).
- Sheet/modal: `role="dialog"`, modal `aria-modal="true"`, fokus tuzog'i, yopilganda fokus chaqirgan elementga qaytadi.
- Toast/banner: `aria-live`. Rail: `<nav>`/`<aside aria-label="Xodimlar">`, qatorlar `<button>`.
- Klaviatura: `1–9` xodim · `/` qidiruv · `[` rail · `1/2/3`, `Y/N` ruxsat (sheet ochiq, fokus matn maydonida emas) · `Esc` yopish · `F` sheet max · `Q/E` burish · `+/−` zoom · `Home` boshiga · `?` boshqaruv.
- `prefers-reduced-motion`: barcha animatsiyalar va puls o'chadi, kamera sakraydi.

## 11. Responsive

| Kenglik | O'zgarish |
|---|---|
| ≥1280 | to'liq: rail 288, tablar, barcha meta |
| 1100–1279 | rail 288, composer maslahati yashirin |
| 720–1099 | rail yig'ilgan (60) — bosilsa overlay sifatida ochiladi; sheet header'da joriy ish qisqaradi |
| <720 (mehmon telefonda) | topbar: brend faqat mark, branch/token chiplar yashirin, tablar → ofis select, bell va "Ofis ochish" faqat ikonka (`aria-label`), mehmon chipi faqat ikonka; gorizontal overflow yo'q. Rail yashirin ("Xodimlar" tugmasi). Popover/toast to'liq kenglik. Sheet chetsiz, header 2 qator (avatar·nom·pill / model·⤢·✕), token chip va kontekst o'lchagich yashirin |

## 12. Eski → yangi (frontend uchun xarita)

| Hozir (`index.html`/`office.css`) | Yangi |
|---|---|
| `#topbar`, `.brand`, `#offices button` | `.co-topbar.co-glass`, `.co-brand`, `.co-tabs > .co-tab` |
| `#branch`, `#tok-total` | `.co-chip` (branch), `.co-chip--accent` (token) |
| `#btn-bell`, `#bell-n` | `.co-iconbtn` + `.co-count` |
| `#btn-view` | **olib tashlanadi** |
| `#guest-badge` | `.co-guest-chip` |
| `#btn-open .btn.primary` | `.co-btn.co-btn--primary` |
| — | **yangi:** `.co-rail`, `.co-attention`, `.co-hud`, `.co-conn` |
| `#drawer`, `.drawer-head`, `#d-dot`, `#d-state` | `.co-sheet`, `.co-sheet__head`, `.co-avatar`, `.co-pill[data-state]` |
| `#d-model` | `.co-select` |
| `#d-tok` | `.co-chip` + `.co-meter` |
| `#d-hist` | `.co-scrollpill` |
| `#task-form input` | `.co-composer` textarea |
| `#guest-note` | `.co-guestcard` |
| `#modal .card` | `.co-scrim > .co-modal` |
| `#m-convos label` | `.co-option` |
| `#toasts .toast` | `.co-toasts > .co-toast` |
| `#notif-panel`, `.notif` | `.co-popover`, `.co-notif` |
| `#empty` | `.co-empty` |
| `.l3-tag`, `.l3-bubble`, `.l3-chip`, `.l3-rack` | `.co-label__chip`, `.co-bubble`, `.co-helper`, `.co-label--rack` |
| `.view-ctl`, `.view-help` | `.co-hud`, `.co-hud__help` popover |
| `.tag`, `.bubble`, `#scene` 2D canvas | **olib tashlanadi** |
