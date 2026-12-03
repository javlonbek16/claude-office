# Design QA — main integratsiyasi (Reliz A)

> Sana: 2026-12-03 · ui-ux-designer · Tekshirildi: main `92a9717` (keyingi `1f8f760..a1a5154` commitlarida UI fayllari o'zgarmagan). Sandbox: 7805, 12 rol, hammasi off. Mehmon login: 7809. Chrome 1920×967. Konsolda xato yo'q.

## High — Reliz A bloker

**H-INT-1. Off xodim yorlig'i ustidagi bo'sh blok rol nomini yopadi**
- Egasi: frontend-developer (fe-1).
- Fayllar: `public/src/ui/labels.js` (`.l3-bubble.off` render), `public/office.css:39-40`.
- Muammo: har bir off xodim yorlig'i ustida ~25px kulrang-ko'k bubble chiqadi, nom esa uning ostida kesiladi: "system-architect ▢et", "database-enginee▢", "ui-ux-designe▢". Hamma xodim uxlaganda ofis standart holda shunday ko'rinadi.
- Spec: DS §6 — off holatida bubble yo'q, sahnada "z z" ko'rinadi.
- Tuzatish: off holatida bubble render qilinmasin.
- Qabul: 12 xodimning hammasi off bo'lganda yorliqlar ustida blok yo'q, nomlar to'liq o'qiladi. Busy/waiting bubble'lari avvalgidek ishlaydi.

## Reliz B ga (Medium / Low)

| # | Daraja | Muammo | Egasi / joyi |
|---|---|---|---|
| B-1 | Medium | Sahna yorliqlari ustma-ust tushadi (backend-developer ↔ frontend-developer, database-architect ↔ security-engineer). DS §7.5 dagi to'qnashuv qoidasi va LOD yo'q | fe-1, `ui/labels.js` (yangi `.co-label` migratsiyasi) |
| B-2 | Medium | Pastda eski uzun boshqaruv matni (`.view-help`) va eski HUD qolgan, "Boshqaruv ?" popover yo'q | fe-2, HUD (kun/kech bilan birga) |
| B-3 | Medium | Sheet 64vh bo'lganda yig'ilgan rail faqat 3 avatar ko'rsatadi (qa-fe2-harness M5) | fe-2, fix o'tishida |
| B-4 | Medium | qa-fe2-harness.md dagi H1 (<720px), M1–M4, Low — main'da ham bor | fe-2, fix o'tishida |
| B-5 | Low | Rail'da "0 ishlayapti" pill'i ko'rinadi | fe-2, fix o'tishida |
| B-6 | Low | Login xatosi "Parol noto'g'ri" deb chiqadi, DS §7.12 da "Parol noto'g'ri. Qayta urinib ko'ring." | backend/fe-1, `server/login.html` |

## Yaxshi
Topbar, rail, sheet va terminal, bildirishnoma popover'i, "Ofis ochish" modali (yorliqlar scrim ostida, eski H1 tuzatilgan), login redesign (DS §7.12; JS yo'q, shuning uchun ko'rsatish/yashirish tugmasi yo'q — DS shunga moslandi).
