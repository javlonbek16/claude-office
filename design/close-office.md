# Ofisni yopish — UI spec (reliz C)

Muallif: ui-ux-designer · 2026-12-03 · Kontrakt: `docs/tasks/close-office.md` (main dc20dc4), §2 server, §3 UI.
Ijrochi: frontend-developer-2. Matnlar faqat `ui3/strings.js` da (§8). Ranglar va o'lchamlar faqat tokenlar orqali. backdrop-filter yo'q (DS v1.2).

## 0. Ma'no — foydalanuvchiga qanday aytiladi
"Yopish" ofisdagi barcha xodimlar va servislarni to'xtatadi. **Repo, git, suhbatlar saqlanadi.** Ofisni keyin «Ofis ochish» bilan qayta ochish mumkin, team-lead suhbatni davom ettiradi.
UI hech qayerda "o'chirish" so'zini ishlatmaydi, faqat "yopish". Bu so'z foydalanuvchida ma'lumot yo'qoladi degan qo'rquv uyg'otmasin.

## 1. Kirish nuqtasi — ofis menyusi
| Qayer | Qanday ochiladi |
|---|---|
| Faol tab (≥720) | tab ichida, o'ngda `⋯` tugmasi `.co-tab__more`. Doim ko'rinadi, faqat faol tabda bo'ladi, shuning uchun hover'da tab kengligi o'zgarmaydi |
| Har qanday tab (≥720) | o'ng tugma / Android'da uzoq bosish / `ContextMenu` tugmasi / `Shift+F10` — barchasi `contextmenu` hodisasi. Menyu shu tab ofisi uchun ochiladi, ofis almashmaydi |
| <720 | ofis `<select>` yonida `⋯` iconbtn, 44×44, `aria-label="{nom} ofisi amallari"` |

- DOM: tab ichida tugma ichma-ich bo'lmaydi. Faol tab `div.co-tabgroup` ga o'raladi: `[button.co-tab][button.co-tab__more]`. Ko'rinishda ikkalasi bitta pill bo'ladi.
- `⋯` vizual 24×24, ikonka 16. `@media (pointer: coarse)` da `::before` orqali bosish zonasi 44×44.
- Menyu — `.co-popover.co-solid.co-menu`, tab ostida chapdan tekislanadi, kengligi 240px. Ichida:
  - sarlavha — ofis nomi (mono, muted);
  - bitta band: `⏻ Ofisni yopish…` — `--co-error` rang. Uch nuqta modal ochilishini bildiradi.
- **Mehmon:** `⋯` yo'q, `contextmenu` ham ishlov berilmaydi (brauzer menyusi chiqadi).
- `cp-javlonbek` (shaxsiy ofis, egasining ro'yxatida ko'rinadi): band `disabled`, ostida izoh va `title` "Shaxsiy ofis — UI'dan yopilmaydi". Server ham rad etadi (`err:"personal"`).
- Klaviatura: menyu `role="menu"`, band `role="menuitem"`. Ochilganda fokus bandga o'tadi. ↑/↓, Enter yoki Space — tanlash. Esc yoki tashqariga bosish yopadi va fokus ochgan elementga qaytadi. `rackmenu.js` naqshidan foydalaning.

## 2. Tasdiq modali — ikki bosqich
1-bosqich — menyudan tanlash. 2-bosqich — modalda ofis nomini yozish, kerak bo'lsa majburiy to'xtatishni ham alohida tasdiqlash.

`.co-scrim > .co-modal` (DS §7.9). Destruktiv amal bo'lgani uchun `role="alertdialog"`. Kenglik 480px, <720 da to'liq kenglik.

```
┌──────────────────────────────────────────────────┐
│ [⏻]  claude-office ofisini yopish            ✕  │  ← ikonka-kvadrat error-soft fon, --co-error
│      Xodimlar va servislar to'xtaydi. Repo, git  │
│      va suhbatlar saqlanadi — keyin «Ofis ochish»│
│      bilan qayta ochasiz.                        │
├──────────────────────────────────────────────────┤
│  Xodimlar  12   · 3 ishlayapti · 1 kutyapti      │  ← jonli, store'dan
│  Servislar  2   ishlayapti                       │
│                                                  │
│ ┌ ⚠ 4 xodim hozir band ─────────────────────────┐│  ← faqat busy+waiting > 0 (amber blok)
│ │ backend-2 · frontend · QA  ⋯ +1 (kutyapti)    ││
│ │ Ularning joriy ishi uziladi. Saqlanmagan      ││
│ │ o'zgarishlar repo'da qoladi.                  ││
│ │ [☐] Ishlayotgan xodimlarni to'xtatishga        ││  ← "alohida tasdiq" (force)
│ │     roziman                                   ││
│ └───────────────────────────────────────────────┘│
│ ┌ ⓘ Bu — shu jamoaning ofisi ───────────────────┐│  ← faqat cp-claude-office (error-soft blok)
│ │ Shu oynani boshqarayotgan xodimlar ham        ││
│ │ to'xtaydi. UI serveri ishlayveradi.           ││
│ └───────────────────────────────────────────────┘│
│                                                  │
│  Tasdiqlash uchun ofis nomini yozing:            │
│  claude-office                                   │  ← mono, nusxalanadigan matn
│  ┌────────────────────────────────────────────┐  │
│  │                                            │  │  ← mono input
│  └────────────────────────────────────────────┘  │
├──────────────────────────────────────────────────┤
│                  [Bekor qilish] [Ofisni yopish]  │  ← danger; force bo'lsa "Baribir yopish"
└──────────────────────────────────────────────────┘
```

### 2.1 Qoidalar
- **Input:**
  - `autocomplete="off" autocapitalize="none" spellcheck="false"`. Paste'ga ruxsat bor.
  - Taqqoslash: `value.trim() === officeName(sess)` (`cp-` siz, katta-kichik harf farqlanadi).
  - Mos kelganda o'ng tomonda ✓ (`--co-busy`) chiqadi.
  - Xato matni ko'rsatilmaydi — tugma faol emasligi yetarli.
  - Ochilganda fokus inputga tushadi, danger tugmaga **emas**.
- **Busy bloki** — busy yoki waiting xodimlar soni > 0 bo'lsa chiqadi:
  - ro'yxat: qisqa nomlar (labels-compact `shortRole`), 5 tagacha, keyin "+N"; waiting'lar oxirida "(kutyapti)" bilan;
  - checkbox `☐ Ishlayotgan xodimlarni to'xtatishga roziman`, standartda belgilanmagan.
- **Tugma faolligi:**
  - busy yo'q: nom mos kelsa faol bo'ladi; matni "Ofisni yopish", `force:false`.
  - busy bor: nom mos **va** checkbox belgilangan bo'lsa faol bo'ladi; matni "Baribir yopish", `force:true`.
  - Faol emas paytida `disabled` va DS §8 bo'yicha xira ko'rinishda.
- **Soni jonli yangilanadi**, modal ochiq turganda ham.
  - busy 0 ga tushsa: blok va checkbox yo'qoladi, tugma "Ofisni yopish" ga qaytadi.
  - busy paydo bo'lsa: blok chiqadi, checkbox belgilanmagan holda turadi, tugma faolligini yo'qotadi. Bu foydalanuvchi bilmagan busy'ni tasodifan majburlashning oldini oladi.
- **Joriy bo'lmagan ofis** (contextmenu orqali): klientda o'sha ofis xodimlarining holati yo'q.
  - "Xodimlar" / "Servislar" qatorlari umuman chiqmaydi. `0` yoki `—` ko'rsatilmaydi, chunki bu "hech kim ishlamayapti" deb o'qiladi.
  - Busy bloki faqat server `err:"busy"` va rollar ro'yxatini qaytargandan keyin chiqadi (§4). Shu paytgacha `force:false` yuboriladi, ya'ni server himoyasi saqlanadi.
- **Shu jamoa ofisi:** `sess === "cp-claude-office"` bo'lsa (konstanta, `strings`/config) — error-soft blok, ikonka `alert`.
- **Yopish yo'llari** (pending emas): ✕, "Bekor qilish", `Esc`, scrim'ga bosish — fokus `⋯` ga yoki tabga qaytadi.
- Fokus modal ichida aylanadi (mavjud modal-open naqshi).
- Enter inputda: tugma faol bo'lsa submit, aks holda hech narsa qilmaydi.

## 3. Jarayon (pending → closing)
Bosilganda klient `close_office {office, confirm:"close", force}` yuboradi va modal **pending** holatiga o'tadi:
- Danger tugma: spinner + "Yopilmoqda…", `aria-busy="true"`. Input, checkbox, "Bekor qilish", ✕ `disabled`. Esc va scrim ishlamaydi — so'rovni orqaga qaytarib bo'lmaydi.
- Modal footer chap tomonida izoh: "Xodimlar va servislar to'xtatilyapti — bu biroz vaqt oladi". Matnda soniya raqami bo'lmaydi: server va klient timeout'lari farq qiladi.
- **Tab:** nuqta o'rnida 12px spinner, nomi muted, `aria-busy="true"`.
  - Shu ofis tabiga bosish ishlaydi (ko'rish mumkin).
  - Composer, permit tugmalari va ruxsat banneridagi tugmalar `disabled` bo'ladi. Server ularni baribir rad etadi.
  - Ko'rinadigan izoh "Ofis yopilmoqda" faqat composer'da bo'ladi (placeholder yoki izoh qatori). Bannerda alohida izoh shart emas: sabab `title` da yoziladi, ekranda esa composer izohi va tab spinneri ko'rinib turadi. `title` ning o'zi yetmaydi, chunki telefonda hover yo'q va disabled tugma fokus olmaydi.
- Spinner: yangi `.co-spin` (14px, 2px chegara, `--co-text-muted` / `currentColor`, aylanish 0.8 s). `prefers-reduced-motion` da aylanmaydi — o'rniga "…" opacity pulsi.
- **Ikki bosqichli holat (server `office-closing`):**
  - *pending* — klient yuborgandan to `{t:"office-closing", office, state:"closing"}` kelguncha. Faqat so'rovchi modalida.
  - *closing* — `office-closing` kelgandan keyin. Tab holati **barcha egasi klientlarida** shu ofis tabida ko'rinadi (boshqa oyna yoki qurilmada ham): spinner, composer `disabled`, izoh "Ofis yopilmoqda".
  - Oxirida `state:"closed"` keladi (tab poller bilan yo'qoladi) yoki `state:"error"` + `err` keladi (tab spinneri yo'qoladi). So'rovchi bundan tashqari `close-result` oladi, §4 jadvali shunga qarab ishlaydi.
  - Boshqa klientda `closed` kelsa — info toast "{nom} ofisi yopildi", `error` kelsa — toast yo'q, faqat spinner yo'qoladi.
- **Klient timeout:** 25 s ichida `close-result` kelmasa `timeout` sifatida ko'rsatiladi. Server o'zi 20 s da timeout beradi, shuning uchun klient keyinroq ishlaydi.

## 4. Natija
| `close-result` | Nima bo'ladi |
|---|---|
| `ok:true` | Modal yopiladi. Toast (`role="status"`, 6 s, ikonka `check`): **"claude-office yopildi"**, meta "Qayta ochish — «Ofis ochish»". Tab poller yangilanishi kelganda darhol yo'qoladi, fade shart emas: natijani toast tasdiqlaydi. Joriy ofis yopilgan bo'lsa, server qoidasiga ko'ra birinchi ofis ochiladi va toast meta'si "→ {boshqa} ofisiga o'tdingiz" bo'ladi. Ofis qolmasa — bo'sh holat (DS §7.10) |
| `err:"busy"` (`busy:[rollar]`) | Modal ochiq qoladi, pending tugaydi. Busy bloki server ro'yxati bilan chiqadi, checkbox belgilanmagan, fokus checkbox'ga tushadi. Yozilgan nom saqlanadi |
| `err:"refused"` | Modal ichida xato (`.co-field__error`, `role="alert"`): "Bu ofisni UI'dan yopib bo'lmaydi." Tugma faol emas |
| `err:"personal"` | Faqat poyga holatida keladi (menyu bandi baribir `disabled`). Modal ichida xato, xuddi `refused` kabi, lekin matni `S.closeOffice.personal`: "Shaxsiy ofis — UI'dan yopilmaydi". Tugma faol emas |
| `err:"busy-request"` | Modal ichida: "Boshqa yopish so'rovi bajarilyapti — tugashini kuting." Tugma faol, qayta urinish mumkin |
| `err:"failed"` | Modal ichida: "Ofisni yopib bo'lmadi. Terminalda tekshiring:" + mono `cpanel-office close cp-…` + nusxa tugmasi. Tugma matni "Qayta urinish" |
| `err:"timeout"` yoki klient 25 s | Modal ichida: "Javob o'z vaqtida kelmadi. Yopilgan bo'lsa tab o'zi yo'qoladi." Tugma "Qayta urinish". Tab spinneri yo'qoladi |
| `err:"unknown"` | Modal yopiladi, info toast: "Ofis allaqachon yopilgan". Ikki holatda keladi: ofis server ro'yxatida yo'q yoki `cpanel-office` kod 2 qaytardi — matn ikkalasiga mos |
| `err:"guest"` | UI'da bo'lmasligi kerak, faqat log |
| pending paytida aloqa uzildi | Modal ichida: "Aloqa uzildi — natija noma'lum. Ulangach tablarni tekshiring." Tugma aloqa tiklanmaguncha `disabled` |

- Xato kelganda tab spinneri ham yo'qoladi.
- Xatolar modal ichida ko'rsatiladi, toast'da emas: foydalanuvchi qayerga qarab turgan bo'lsa, javob o'sha yerda chiqsin. Natija toast'i faqat muvaffaqiyat va `unknown` uchun.
- **Ofis boshqa joydan yopildi** (boshqa oyna yoki CLI), modal pending emas: ofis `offices` dan chiqsa, modal yopiladi va info toast chiqadi: "{nom} ofisi yopildi".

## 5. a11y
- `⋯`: `aria-haspopup="menu"`, `aria-expanded`, `aria-label="{nom} ofisi amallari"`.
- Modal: `role="alertdialog"`, `aria-labelledby` (sarlavha), `aria-describedby` (tavsif + busy bloki).
- Pending o'zgarishi `aria-live="polite"` bilan e'lon qilinadi: "Yopilmoqda…". Xatolar `role="alert"`.
- Checkbox label'ning hammasi bosiladi, bosish zonasi ≥44px balandlikda.
- Kontrast: error matni surface-2 ustida AA (DS §2.2). Amber blok matni `--co-text-strong`.

## 6. Responsive
- <720: modal to'liq kenglikda, chetdan 8px. Footer tugmalari teng kenglikda: [Bekor qilish] [Ofisni yopish].
- Klaviatura ochilganda input ko'rinib turishi kerak (`scrollIntoView({block:"center"})`).
- Barcha tugmalar coarse pointer'da ≥44.
- Menyu <720 da `⋯` ostida, o'ngdan tekislanadi, kengligi `min(240px, 100vw - 16px)`.

## 7. Yangi klasslar (`design/components.css` ga)
- `.co-tabgroup` — faol tab va `⋯` ni bitta pill qiladi.
- `.co-tab__more` — `⋯` tugmasi.
- `.co-tab.is-closing` — tabning yopilish holati.
- `.co-menu`, `.co-menu__item`, `.co-menu__item--danger`, `.co-menu__note` — menyu va bandlari.
- `.co-modal__icon--danger` — `--co-error-soft` fon, `--co-error` rang.
- `.co-check` — checkbox. 18px quti, 2px `--co-border-strong`; belgilanganda `--co-waiting` fon, label `--co-text-strong`.
- `.co-callout[data-tone="waiting"|"error"]` — busy va shu-jamoa bloklari. soft fon + line chegara (mavjud `--st-soft`/`--st-line` tokenlari), radius md, padding `--co-space-5`.
- `.co-spin` — spinner.
- `.co-btn--danger-solid` — modal tugmasi. `--co-error` fon, `--co-text-on-signal` matn. Mavjud `.co-btn--danger` soft, u menyu bandiga mos.
- Ikonka: `i-power` (⏻) — `icons.svg` ga qo'shiladi, 24 viewBox, stroke 2.

## 8. Matnlar (`strings.js` → `S.closeOffice`)
`S.close` modal ✕ tugmasi ("Yopish (Esc)") uchun band, shuning uchun kalit `S.closeOffice`.
| kalit | matn |
|---|---|
| more | `{nom} ofisi amallari` |
| item | `Ofisni yopish…` |
| personal | `Shaxsiy ofis — UI'dan yopilmaydi` |
| title | `{nom} ofisini yopish` |
| desc | `Xodimlar va servislar to'xtaydi. Repo, git va suhbatlar saqlanadi — keyin «Ofis ochish» bilan qayta ochasiz.` |
| staff | `Xodimlar` · `{n} ishlayapti` · `{n} kutyapti` |
| services | `Servislar` · `{n} ishlayapti` |
| busyTitle | `{n} xodim hozir band` |
| busyText | `Ularning joriy ishi uziladi. Saqlanmagan o'zgarishlar repo'da qoladi.` |
| force | `Ishlayotgan xodimlarni to'xtatishga roziman` |
| selfTitle | `Bu — shu jamoaning ofisi` |
| selfText | `Shu oynani boshqarayotgan xodimlar ham to'xtaydi. UI serveri ishlayveradi.` |
| typeLabel | `Tasdiqlash uchun ofis nomini yozing:` |
| cancel | `Bekor qilish` |
| submit | `Ofisni yopish` |
| submitForce | `Baribir yopish` |
| pending | `Yopilmoqda…` |
| pendingNote | `Xodimlar va servislar to'xtatilyapti — bu biroz vaqt oladi` |
| closingTab | `Ofis yopilmoqda` |
| retry | `Qayta urinish` |
| ok | `{nom} yopildi` |
| okMeta | `Qayta ochish — «Ofis ochish»` |
| okSwitched | `→ {boshqa} ofisiga o'tdingiz` |
| errRefused | `Bu ofisni UI'dan yopib bo'lmaydi.` |
| errBusyReq | `Boshqa yopish so'rovi bajarilyapti — tugashini kuting.` |
| errFailed | `Ofisni yopib bo'lmadi. Terminalda tekshiring:` |
| errTimeout | `Javob o'z vaqtida kelmadi. Yopilgan bo'lsa tab o'zi yo'qoladi.` |
| errConn | `Aloqa uzildi — natija noma'lum. Ulangach tablarni tekshiring.` |
| gone | `{nom} ofisi yopildi` |
| already | `Ofis allaqachon yopilgan` |

## 9. Qabul mezonlari (QA — faqat sandbox, kontrakt §4)
1. Mehmonda `⋯` yo'q, tabda o'ng tugma bosilganda ilova menyusi chiqmaydi.
2. Faol tabda `⋯` bor, boshqa tablarda yo'q. Hover'da tab kengligi o'zgarmaydi. O'ng tugma ofisni almashtirmasdan menyuni shu ofis uchun ochadi.
3. Klaviatura: Tab → `⋯` → Enter → ↓/Enter → modal, fokus inputda. Esc menyu va modalni yopadi, fokus ochgan elementga qaytadi.
4. Nom yozilmaguncha (yoki `cp-claude-office` yozilganda) tugma `disabled`. To'g'ri nom yozilganda ✓ chiqadi va tugma faollashadi.
5. busy > 0: blok, ro'yxat va checkbox chiqadi. Checkbox belgilanmaguncha "Baribir yopish" faol emas. Yuborilgan kadrda `force:true`.
6. Modal ochiq turganda xodim busy bo'lib qolsa, blok paydo bo'ladi va tugma faolligini yo'qotadi.
7. Pending: tugmada spinner, boshqa boshqaruvlar va Esc ishlamaydi, tabda spinner bor.
8. ok: toast chiqadi, tab yo'qoladi. Joriy ofis yopilgan bo'lsa, boshqa ofis ochiladi va toast'da qayerga o'tilgani aytiladi.
9. `busy` / `refused` / `personal` / `failed` / `timeout` / `busy-request` / aloqa uzilishi: §4 jadvalidagi matn modal ichida chiqadi, tab spinneri yo'qoladi.
10. `cp-claude-office` uchun shu-jamoa bloki chiqadi. `cp-javlonbek` uchun menyu bandi `disabled` va izohli.
11. 390px: modal va menyu ekranga sig'adi, gorizontal scroll yo'q, barcha bosiladigan zonalar ≥44.
12. Hech bir yangi elementda `backdrop-filter` yo'q. Barcha matnlar `strings.js` dan olinadi.
