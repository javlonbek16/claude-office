# Sahna yorliqlari — ixcham ko'rinish (reliz-b.2)

Muallif: ui-ux-designer · 2026-12-03 · DS §7.5 ning shu qismlarini almashtiradi: anatomiya, bubble va LOD.
Ijrochilar: fe-1 — `public/src/ui/labels.js` va yorliq CSS'i (`design/components.css` §co-label). TA-1 — `public/src/scene/fx/indicators.js`.
Server va protokol o'zgarmaydi. Faqat mavjud maydonlar ishlatiladi: `role`, `model`, `tokens`, `what`, `state`, `when`.

## Muammo (foydalanuvchi shikoyati)
Sahnani yaqinlashtirib, 12 xodim bilan ko'rilganda har xodim ustida 2–3 qatlam paydo bo'ladi:
- chip: `15 backend-developer-2 · opus · 161.3M`;
- busy bubble: `2m · Bash cd /home/everlast/Desktop/claude…` — fayl yo'li ham ko'rinadi;
- idle bubble: `☕ tayyor · 3m`.

Ular bir-birini va qo'shni xodimlarni yopadi, raqamlar katta ko'rinadi, yaqin zoom'da esa yorliqlar sahnani bosib ketadi.

## Asosiy qoida
**Bir xodim — bitta element.** Odatiy holatda xodim ustida faqat ixcham chip turadi: holat nuqtasi va qisqa nom.
Qolgan hamma narsa — faoliyat, model, token, vaqt — faqat hover, tanlangan holat, rail yoki sheet'da ko'rinadi.

## 1. Odatiy chip
```
 ●  backend-2
```
- Tarkibi: `.co-dot` (holat rangi) + qisqa nom. **Raqam, model va token sahnada yo'q** — hech bir LOD'da ko'rinmaydi.
- Balandlik 22px, padding `0 8px 0 6px`, gap 5px, shrift `--co-text-label` (12px). `max-width: 140px`.
- Uzun nom ellipsis bilan qisqaradi, lekin oxiridagi `-N` raqami hech qachon kesilmaydi. Buning uchun nom ikki span'ga bo'linadi: asos span `min-width:0; overflow:hidden; text-overflow:ellipsis`, raqam span `flex:none`.
- Fon to'q va bir tusli: `--co-glass-bg-strong` yoki `--co-ink-800` 92%. **backdrop-filter yo'q** (SA talabi). Chegara `--co-glass-border`. Soya `--co-shadow-1` (`-2` emas).
- Tick (8px chiziq) qoladi.
- Xodimning shaxsiy rangi (`--person`) nuqta atrofida 1px halqa sifatida ko'rinadi. Raqamning o'rnini shu bosadi: rail bilan bog'lanish rang orqali bo'ladi.

### Qisqa nom — `shortRole(role)`, sof funksiya, test qilinadi
1. Oxiridagi `-N` ajratib olinadi (`backend-developer-2` → asos `backend-developer`, raqam `-2`).
2. Asos lug'at orqali qisqaradi. Lug'at matnlari `ui3/strings.js` da, i18n qoidasi bo'yicha:

| role asosi | qisqa |
|---|---|
| team-lead | team-lead |
| system-architect | architect |
| project-manager | PM |
| business-analyst | analyst |
| backend-developer | backend |
| frontend-developer | frontend |
| qa-engineer | QA |
| database-engineer | DB-eng |
| database-architect | DB-arch |
| security-engineer | security |
| ui-ux-designer | UI/UX |
| technical-artist | artist |
| devops-engineer | devops |
| mobile-developer | mobile |
| game-designer | game |

3. Lug'atda yo'q asos bo'lsa, oxiridagi `-developer|-engineer|-designer|-manager` olib tashlanadi. Natija bo'sh qolsa, to'liq asos ishlatiladi.
4. Natija: asos + raqam (`frontend-2`, `artist-2`).
5. `aria-label` va `title` to'liq rolni saqlaydi: `"{to'liq rol}, {holat}"`.

## 2. Faoliyat matni (busy)
- Odatiy holatda sahnada **ko'rinmaydi**, hech bir LOD'da.
- Faqat **hover** yoki **tanlangan** xodimda chip ustida bitta qator chiqadi: `Bash · 2m`.
- Matn `toolOf(what)` bilan olinadi. Bu sof funksiya, test qilinadi:
  - `what` ning birinchi so'zi ma'lum vositalardan biri bo'lsa (`permit.js` dagi TOOLS to'plami + `Agent`, `TodoWrite`, `SendMessage`, `Skill`, `ToolSearch`), shu so'z qaytadi.
  - `Agent`/`Task` uchun ikkinchi so'z — subagent turi — ham qo'shiladi, agar u `^[a-z-]{1,20}$` ga mos kelsa: `Agent · coder`.
  - `mcp__srv__tool` → `MCP`.
  - Boshqa hollarda: `ishlayapti`.
  - **Natijada `/`, `~`, `.`, bo'sh joydan keyingi argument hech qachon bo'lmaydi.** Yo'llar va argumentlar faqat sheet header'ida va rail'da qoladi.
- Vaqt (`when`) shu qatorning boshida, muted rangda turadi.
- Bu qator alohida bubble emas: chip bilan bitta blok, uning ustida, `max-width: 140px`, ellipsis.
- Yordamchilar (`helpers`) sahnada chip ko'rinishida chiqmaydi. Hover qatoriga son qo'shiladi: `Agent · coder +2`.

## 3. Idle, off, talk, waiting
| holat | sahnada | bubble |
|---|---|---|
| idle | ko'k nuqta | **yo'q**. "tayyor · 3m" faqat rail/sheet'da |
| off | kulrang nuqta, chip 72% opacity | yo'q |
| talk | binafsha nuqta | yo'q. "X bilan gaplashyapti" — faqat hover/tanlanganda, §2 qatori o'rnida |
| waiting | chip to'liq amber (`--co-waiting` fon, `--co-text-on-signal` matn), nuqta o'rnida `!` | **bitta qisqa pufak ruxsat**: `ruxsat kutyapti` (yoki `what` ning §2 qoidasidan o'tgan vosita nomi: `⚠ Bash`), max 120px, chip ustida. Tebranish (`co-bob`) faqat shu pufakda, `prefers-reduced-motion` da o'chadi |

- `☕` va boshqa emoji sahna yorlig'ida ishlatilmaydi.
- Idle holat sahnada nuqta rangi va TA-1 halqasi orqali ko'rinadi (§6).

## 4. LOD va o'lcham
- Chip o'lchami **zoom'ga bog'liq emas** — barcha LOD'da 22px va 12px shrift. `--u` / `.near` yorliq o'lchamiga ta'sir qilmasin.
- LOD-1 (`r < 0.75`): faqat nuqta, 12px doira. waiting bo'lsa — amber nuqta va `!`. Nom yo'q.
- LOD-2 va LOD-3: §1 dagi chip. **LOD-3 endi qo'shimcha hech narsa ko'rsatmaydi** — token, yordamchilar va busy bubble olib tashlanadi.
- To'qnashuv **barcha LOD'da** ishlaydi. Hozirgi `:not(.lod-3)` istisnosi olib tashlanadi. Qisqargan chip 12px nuqtaga aylanadi.
- Ustuvorlik: waiting > selected > hover > busy > talk > idle > off.
- To'qnashuv qutisi faqat chipdan va ko'rinib turgan bitta qatordan/pufakdan iborat.
- Touch (`pointer: coarse`): ko'rinishi 12–22px bo'lsa ham, chip va nuqtaning bosish zonasi `::after` orqali ≥44×44 bo'ladi. Zonalar bir-birini qoplasa, ustuvorligi yuqorisi ustda turadi.

## 5. Raqam prefiksi
Sahnadan butunlay olib tashlanadi: `.co-label__num` yaratilmaydi. Raqam faqat rail'da qoladi, o'z o'lchamida.

## 6. TA-1 — `scene/fx/indicators.js`
- Sahna ustida 3D matn yoki sprite-pufak bo'lmaydi. Barcha matn faqat DOM yorliq qatlamida.
- Holat oyoq ostidagi halqa bilan ko'rsatiladi (mavjud RING). waiting rombi qoladi, lekin chip bilan ustma-ust tushmasin: romb boshdan pastroqda turadi yoki chip anchor'i romb balandligicha yuqoriga suriladi. TA-1 va fe-1 bitta `head` offset'ini kelishib oladi.
- "z z" faqat off holatida chiqadi, tanlangan xodimda esa yashiriladi.
- Yaqin zoom'da glyph'lar ekran o'lchamida kattalashmasin: yuqori chegara ≤ chip balandligi (22px ekvivalent).

## 7. Maket (yaqin zoom, 12 xodim)
```
Hozir:                                              Bo'ladi:
 ┌──────────────────────────────┐                   ● backend-2     ● frontend
 │2m · Bash cd /home/everlast/… │                        |               |
 └──────────────────────────────┘                      (odam)          (odam)
 ┌──────────────────────────────────┐
 │● 15 backend-developer-2 · opus · │              ┌─────────────┐
 │  161.3M                          │              │ruxsat kutyap│  ← yagona pufak
 └──────────────────────────────────┘              └─────────────┘
 ┌────────────────┐ ┌──────────────┐              [! security   ]   ← amber chip
 │☕ tayyor · 3m  │ │● 7 frontend-…│                    |
 └────────────────┘ └──────────────┘                  (odam)

Hover yoki tanlangan:                               Qisqargan (to'qnashuv):
   2m Bash                                           ●  ●   ● artist-2
 [● backend-2]                                      (nuqtalar — hover'da ochiladi)
```

## 8. Qabul mezonlari (QA)
1. LOD-1/2/3 ning hech birida, 12 xodim bilan, sahnada raqam, model yoki token ko'rinmaydi.
2. Odatiy holatda (hover/tanlov yo'q) har xodimda bitta element bor: chip. waiting xodimda chip + bitta pufak, boshqa hech narsa.
3. Sahnadagi hech bir yorliq yoki pufak matnida `/`, `~` yoki vosita argumenti yo'q. Tekshiruv: `what="Bash cd /home/x"` → hover'da `Bash`.
4. Chip kengligi ≤140px. `backend-developer-2` → `backend-2`, uzun noma'lum rolda `-N` raqami saqlanadi.
5. Zoom Home → ×3: chip ekrandagi o'lchami ±1px ichida o'zgarmaydi.
6. LOD-3 da ikki xodim yonma-yon tursa, pastroq ustuvorlikdagisi nuqtaga qisqaradi; hover'da ochiladi.
7. idle va off xodimda pufak yo'q, `☕` yo'q.
8. Chip'da `backdrop-filter` yo'q (computed style `none`).
9. `pointer: coarse` emulyatsiyasida chip va nuqtaning bosish zonasi ≥44×44.
10. Chip `aria-label` to'liq rolni o'qiydi. `shortRole` va `toolOf` uchun unit testlar bor.
