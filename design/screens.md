# Ekranlar spetsifikatsiyasi — Claude Office v1

> Sana: 2026-12-03 · Muallif: ui-ux-designer. Komponent tafsilotlari: `design-system.md` §7. Tokenlar: `tokens.css`.
> **Mockup'lar:** `design/mockup/index.html` (galereya). Ko'rish: `cd design && python3 -m http.server 7796 --bind 127.0.0.1` → http://127.0.0.1:7796/mockup/ yoki faylni to'g'ridan-to'g'ri brauzerda oching. Har sahifada `N` — sahifalar menyusi.
> Mockup'dagi sahna — eski 3D'dan olingan vaqtinchalik rasm (technical-artist yangisini beradi).

| # | Ekran | Mockup | Variantlar |
|---|---|---|---|
| S1 | Ofis ko'rinishi | `mockup/office.html` | `?t=evening`, `?lod=1|3`, `?rail=0` |
| S2 | Drawer (xodim) ochiq | `mockup/drawer.html` | `?state=busy`, `?max=1` |
| S3 | Bildirishnomalar | `mockup/notifications.html` | `?empty=1` |
| S4 | "Ofis ochish" modal | `mockup/open-office.html` | `?step=1`, `?loading=1`, `?err=1` |
| S5 | Mehmon rejimi | `mockup/guest.html` | — |
| S6 | Bo'sh ofis / aloqa yo'q | `mockup/empty.html` | `?conn=1` |
| S7 | Login (mehmon) | `mockup/login.html` | `?err=1`, `?lock=1` |
| — | Komponentlar katalogi | `mockup/components.html` | — |

---

## S1. Ofis ko'rinishi (asosiy ekran)

```
┌──────────────────────────────────────────────────────────────────────────────────────┐
│ ╭──────────────────────────────────────────────────────────────────────────────────╮ │
│ │ [▣] Claude Office │ auth-service• chatbot  •claude-office  javlonbek 2 … │ ⎇ main  ◎ bugun 8.6M │ 🔔3 [+ Ofis ochish] │
│ ╰──────────────────────────────────────────────────────────────────────────────────╯ │
│ ╭──────────────╮          ╭───────────────────────────────────────────╮              │
│ │ Xodimlar   ◧ │          │ ⚠ frontend-developer ruxsat kutyapti:     │              │
│ │ 10 ta        │          │   Bash npm install · 1 daq     [Ochish ›] │              │
│ │ ●1 ●7 ●2     │          ╰───────────────────────────────────────────╯              │
│ │ SIZNI KUTYAPTI│                                                                     │
│ │ ▌FE frontend… │              ┌─ 3D izometrik ofis (diorama) ─┐                      │
│ │ ISHLAYAPTI·7 │              │   ● 1 team-lead opus           │                      │
│ │  TL team-lead│              │       ⚠ Bash npm install…      │                      │
│ │  SA sys-arch │              │   ● 6 frontend-developer       │                      │
│ │  …           │              │   ● 7 qa-engineer   …          │                      │
│ │ BO'SH · 2    │              └────────────────────────────────┘                      │
│ │ SERVISLAR    │                                                   [◐][☀][☾]          │
│ │ 1–9 · /      │  [⌨ Boshqaruv ?]                                  [+][−][⟲][⟳][⌂]    │
│ ╰──────────────╯                                                                      │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

- **Layout:** sahna (canvas + labelLayer) `position: fixed; inset: 0`. Ustida: topbar (top 12, h 52), rail (top 76, left 12, w 288, bottom 12), banner (top 76, markaz), HUD (o'ng past), "Boshqaruv" (rail yonida past), toast (o'ng yuqori, top 76).
- **Kamera insets:** sahnaga `setViewportInsets({ top: 76, left: 312, right: 12, bottom: 12 })` — diorama bo'sh qismda markazlanadi.
- **Yorliqlar:** LOD-2 default; waiting bubble har doim; busy bubble hover/tanlanganda yoki LOD-3.
- **Kun/kech:** HUD → `setTimeOfDay`; tanlov `localStorage` da.
- **Interaksiyalar:** label/rail qatori bosilsa → S2. Banner "Ochish" → o'sha xodim S2. Tab → ofis almashadi. Bell → S3. "Ofis ochish" → S4.

**Qabul mezonlari (QA):**
1. Topbar, rail, HUD, banner sahna ustida suzadi, ekran chetidan 12px; orqada sahna ko'rinadi (blur).
2. Waiting xodim bo'lsa banner ko'rinadi, matnda rol + buyruq + vaqt; "Ochish" o'sha xodimning drawer'ini ochadi. Waiting yo'q bo'lsa banner yo'q.
3. Rail guruhlari tartibi: Sizni kutyapti → Ishlayapti → Bo'sh → Servislar; waiting qator amber fonli.
4. Rail qatoriga hover → sahnada o'sha xodim halqasi ajraladi; bosish → drawer.
5. `1`–`9` tugmalari mos xodimni ochadi (input fokusda bo'lmasa).
6. Bitta holat hamma joyda bir xil nomlanadi (§6 lug'at), "ishlamayapti" so'zi yo'q.
7. 2D/3D tugmasi yo'q.
8. Boshqa ofisda o'qilmagan ruxsat bildirishnomasi bo'lsa — o'sha tabda amber nuqta.
9. Barcha ranglar `var(--co-*)` dan (DevTools'da hex inline yo'q).

---

## S2. Drawer (sheet) ochiq

```
┌──────────────────────────────────────────────────────────────────────────────────────┐
│ ╭ topbar ──────────────────────────────────────────────────────────────────────────╮ │
│ ╭──╮      ┌──── sahna: tanlangan xodim ko'rinadigan qism markazida ────┐  [◐☀☾]     │
│ │FE│      │        ⚠ Bash npm install — ruxsat?                         │  [+−⟲⟳⌂]  │
│ │TL│      │        ● 6 frontend-developer (accent halqa)                │            │
│ ╰──╯      └─────────────────────────────────────────────────────────────┘            │
│ ╭────────────────────────────────── ═══ ─────────────────────────────────────────╮   │
│ │ [FE] frontend-developer (⚠ sizni kutyapti · 1m)   kontekst 76k/200k ▬▬▭  ◎ 410k  [opus▾] │ ⤢ ✕ │
│ │      Bash npm install — ruxsat so'rayapti                                         │   │
│ │ ┌───────────────────────────────────────────────────────────────────────────────┐ │   │
│ │ │ ⏺ package.json'ga … qo'shildi.                                                 │ │   │
│ │ │ ╭ Bash command ─────────────╮                                                  │ │   │
│ │ │ │ npm install  …  ❯ 1. Yes  │                    [↓ 128 qator yuqoridasiz]      │ │   │
│ │ └───────────────────────────────────────────────────────────────────────────────┘ │   │
│ │ ⚠ Ruxsat so'ralyapti: npm install            [Ha 1] [Ha, doim 2] [Yo'q Esc]      │   │
│ │ ╭───────────────────────────────────────────────────────────╮ Enter ⇧Enter ↑     │   │
│ │ │ frontend-developer ga topshiriq yozing…               [➤] │                    │   │
│ ╰─────────────────────────────────────────────────────────────────────────────────╯   │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

- **Ochilish:** 320 ms pastdan; kamera 600 ms xodimga (zoom ~2.2), `bottomInset = sheet balandligi`. Rail avtomatik yig'iladi (60px), HUD sheet ustiga ko'tariladi.
- **O'lcham:** grip'ni sudrash → 40/64/92vh ga snap (spring). `F` yoki ⤢ — 64 ↔ 92. Oxirgi o'lcham saqlanadi. `requestFit()` har snap'dan keyin chaqiriladi (mavjud mantiq).
- **Header:** ism + holat pill; ostida joriy ish (mono). O'ngda kontekst o'lchagich, token chip (hover — batafsil tooltip: bugun/yordamchilar/kirish/kesh yozish/kesh o'qish/chiqish/butun suhbat), model select (busy — disabled), ⤢, ✕.
- **Yordamchilar qatori:** faqat busy va yordamchi bo'lsa: `Yordamchilar: [🤖 coder · 40s] [🤖 runner]`.
- **Terminal:** chetlardan 12px ichkarida, radius 12, ichki padding 12/16. Fokus — ichiga bosish; g'ildirak — tarix; tarixda bo'lsa `.co-scrollpill`.
- **Composer:** textarea 1–6 qator; bo'sh bo'lsa yuborish disabled; `Enter` yuborish, `Shift+Enter` yangi qator, `↑/↓` tarix (kursor chetida).
- **Servis sheet:** sarlavha `servis: worker`, pill `to'xtagan · kod 1` (error) yoki `ishlayapti`; composer yo'q.
- **Ruxsat paneli:** `.co-permit`, waiting holatida. Spec va qabul mezonlari (P1–P19): `handoff-frontend.md` §7.
- **Busy variant** (`?state=busy`): pill yashil, model select disabled, yordamchilar qatori, scroll pill.

**Qabul mezonlari:**
1. Drawer ochilganda tanlangan xodim sahnaning ko'rinadigan qismida (sheet ustida) va accent halqa bilan.
2. Grip sudralganda sheet 40/64/92vh dan biriga to'xtaydi; qayta ochilganda oxirgi o'lcham.
3. Busy xodimda model select disabled, title'da sabab.
4. Kontekst ≥70% — amber, ≥90% — qizil.
5. Bo'sh composer'da yuborish tugmasi disabled; Shift+Enter yangi qator qo'shadi, Enter yuboradi va toast chiqadi.
6. `Esc` (terminal fokusda bo'lmasa) yoki ✕ — yopadi, kamera oldingi ko'rinishga qaytadi, rail qayta ochiladi.
7. Sheet ochiq paytda yorliqlar sheet ustiga chiqmaydi.

---

## S3. Bildirishnomalar

```
                                              ╭───────────────────────────────────╮
                                              │ Bildirishnomalar   ✓✓ Hammasi o'qildi │
                                              │ [Hammasi][Ruxsat 2][Tugatdi][Xato]  │
                                              │ BUGUN                               │
                                              │ [⚠] frontend-developer ruxsat …  •  │
                                              │     auth-service · 11:27            │
                                              │ [✓] qa-engineer ishini tugatdi   •  │
                                              │     mms · 11:22                     │
                                              │ [▤] worker servisi to'xtadi (kod 1) │
                                              │ KECHA                               │
                                              │ …                                   │
                                              │      Oldingilarini ko'rsatish (192) │
                                              ╰───────────────────────────────────╯
```

- Popover bell ostida (top 70, right 12), 400px, max 72vh, solid sirt.
- Yangi bildirishnoma kelganda: toast (S1/S3 mockup), beep, bell soni pop animatsiya.
- **Qabul:** filtr "Ruxsat" faqat `warn` yozuvlarni ko'rsatadi; "Hammasi o'qildi" barcha nuqtalarni olib tashlaydi va bell sonini 0 qiladi; qator bosilsa ofis almashadi + xodim ochiladi + popover yopiladi; 50 tadan ortiq bo'lsa footer tugmasi; bo'sh holatda izohli matn; Esc/tashqariga bosish yopadi; mehmonda bell yo'q.

---

## S4. "Ofis ochish" modal

```
          ╭──────────────────────────────────────────────────────╮
          │ [📁] Ofis ochish                                  ✕  │
          │      Loyiha papkasini tanlang — u yerda jamoa …      │
          │ Loyiha papkasi                                        │
          │ ┌──────────────────────────────────────────────────┐ │
          │ │ 📁 /home/everlast/Desktop/…/auth-service [🔍 Suhbatlarni ko'rish] │
          │ └──────────────────────────────────────────────────┘ │
          │ Oxirgi: auth-service · warehouse-backend · mms       │
          │ Suhbat — team-lead qaysi suhbatdan davom etadi       │
          │ (◉) + Yangi suhbat                   toza kontekst   │
          │ ( ) Login sahifasini qayta dizayn …     bugun 10:42  │
          │ ( ) Refresh token muddati bug'i         kecha 16:05  │
          │ ⌘ yoki terminalda: cpanel ~/loyiha  [Bekor] [Ofisni ochish] │
          ╰──────────────────────────────────────────────────────╯
```

- Holatlar: bo'sh (primary va "Suhbatlarni ko'rish" disabled) → yuklanmoqda (3 skeleton) → ro'yxat → xato (input qizil + matn, primary disabled).
- "Oxirgi" — `localStorage` dagi oxirgi 3 papka (klient).
- **Qabul:** modal ochilganda fokus papka inputida; Enter suhbatlarni yuklaydi; papka topilmasa xato matni ko'rinadi (server javobi bo'yicha); "Yangi suhbat" default tanlangan; Esc yopadi; yorliqlar va sahna scrim ostida (H1 tuzatilgan); "Ofisni ochish" bosilgach toast "Ofis ochilmoqda…".

---

## S5. Mehmon rejimi

- Topbar: bell va "Ofis ochish" yo'q → `Mehmon · faqat ko'rish` chip. Tablar, branch, token — bor.
- Rail va sahna — bir xil, joriy ish qisqartirilgan (server `guestView`).
- Xodim bosilsa → pastda markazda **mehmon kartasi** (620px, sheet emas): avatar, rol, holat pill, qisqa ish + yordamchilar, token, model, ✕; ostida 🔒 izoh.
- Banner ko'rinadi; "Ochish" mehmon kartasini ochadi.
- **Qabul:** mehmonda terminal, composer, model select, ⤢, bell, "Ofis ochish" DOM'da ko'rinmaydi (`.co-owner-only`); karta Esc/✕ bilan yopiladi; mehmon kartasi HUD'ni yopmaydi (HUD ko'tariladi).

---

## S6. Bo'sh ofis / aloqa yo'q

```
      ╭─────────────────────────────────────╮
      │               [👥]                  │
      │          Ofis hali bo'sh            │
      │ Loyiha papkasini ochsangiz, team-lead │
      │   va jamoa shu yerda ishga tushadi.  │
      │ [        + Ofis ochish            ]  │
      │ ───────── yoki terminalda ─────────  │
      │ $ cpanel ~/loyiha               [⧉]  │
      ╰─────────────────────────────────────╯
```

- Sahna xodimsiz, xira, sekin "attract" aylanish (reduced-motion'da yo'q). Rail yo'q.
- Aloqa uzilgan (`?conn=1`): topbar'da amber `Qayta ulanmoqda… (N)`; composer/boshqaruv disabled.
- **Qabul:** "Ofis ochish" S4'ni ochadi; nusxa tugmasi buyruqni clipboard'ga oladi va toast "Nusxa olindi"; WS uzilganda pill 1 s ichida paydo bo'ladi, tiklanganda yo'qoladi.

---

## S7. Login (mehmon)

- Shablon: `server/login.html` (1-bosqichda `LOGIN_HTML` dan chiqariladi); 3-bosqichda frontend faqat shu faylni o'zgartiradi. **Resurslar:** Pre-auth allowlist (backend ochadi, security-engineer tasdiqlaydi): `/styles/fonts.css`, `/styles/tokens.css`, `/styles/components.css`, `/styles/login.css`, `/icons.svg`, `/vendor/fonts/*.woff2`. Login faqat shularni ulaydi. Rasm, JS va tashqi domen yo'q, fon CSS gradient. Xato matnini server escape qilib `<!--ERR-->` o'rniga qo'yadi.
- Holatlar: default · xato (401) · bloklangan (429, input+tugma disabled).
- **Qabul:** parol maydonida ko'rsatish/yashirish tugmasi ishlaydi; xato matni input ostida qizil, `role="alert"`; bloklanganda tugma bosilmaydi; 380px kenglikdagi telefonda karta to'liq ko'rinadi; autofocus parolda.

---

## Umumiy qabul mezonlari (barcha ekranlar)

1. Kontrast: asosiy matn ≥ 4.5:1 (DevTools/axe tekshiruvi).
2. Barcha ikonka-tugmalarda `aria-label`; Tab bilan yurganda fokus halqasi ko'rinadi.
3. `prefers-reduced-motion: reduce` — puls, tebranish, slide animatsiyalari yo'q.
4. Emoji ikonkalar UI elementlarida yo'q (faqat SVG sprite).
5. Shriftlar va ikonkalar lokal (Network'da tashqi domen so'rovi yo'q).
6. 1280×800, 1440×900, 1920×1080 da elementlar ustma-ust tushmaydi; 1024 da rail yig'ilgan; 390 kenglikda (mehmon) S1/S5/S7 ishlaydi.
