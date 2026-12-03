# design/ — Claude Office yangi dizayni (Phase 0)

| Fayl | Nima |
|---|---|
| `ux-audit.md` | Hozirgi UI auditi (High/Medium/Low), skrinshotlar `audit/` da |
| `design-system.md` | Dizayn tizimi: tamoyillar, ranglar, tipografiya, komponentlar, holat lug'ati, a11y, eski→yangi xarita |
| `tokens.css` | Barcha tokenlar (`--co-*`) — → `public/styles/tokens.css` |
| `components.css` | Komponent klasslari (`.co-*`) — implementatsiya uchun asos |
| `fonts.css` | `@font-face` (Inter, JetBrains Mono) — woff2 fayllar qo'yilgandan keyin ulanadi |
| `icons.svg` | Statik ikonka sprite (46 ta) → `public/icons.svg` |
| `handoff-frontend.md` | frontend-developer uchun: fayl joylash, chegaralar, implementatsiya tartibi, qabul |
| `screens.md` | Ekranlar: layout, ASCII wireframe, QA qabul mezonlari |
| `art-direction.md` | 3D sahna uchun brief (technical-artist) |
| `mockup/` | Statik HTML mockup'lar — `mockup/index.html` dan boshlang |

Ko'rish: `python3 -m http.server 7796 --bind 127.0.0.1` (shu papkada) → http://127.0.0.1:7796/mockup/ — yoki `mockup/index.html` ni to'g'ridan-to'g'ri oching. Har sahifada `N` — sahifalar menyusi.

Eslatma: mockup'dagi sahna — eski 3D'dan olingan vaqtinchalik skrinshot; Inter/JetBrains Mono shriftlari hali yuklanmagan — `fonts.css` mockup'larda ulanmaydi (fallback: Noto Sans / Meslo).
