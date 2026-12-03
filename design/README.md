# design/ — Claude Office dizayni

> Holat: **DS v1.2** (2026-12-03; v1.2 — glass blur'siz). Reliz A `main` da. Reliz B spec'lari tayyor, implementatsiya ketyapti. Muallif: ui-ux-designer.
> Kod `public/styles/*` va `public/src/ui3/*` da. **Asl manba shu papka**: token yoki komponent avval shu yerda o'zgaradi, keyin frontend ko'chiradi.

## Keyingi dizayner — qayerdan boshlash (30 daqiqa)

1. `design-system.md` §1 (tamoyillar) va §6 (holat lug'ati) — eng muhim qoidalar.
2. `mockup/index.html` ni oching (pastdagi "Ko'rish" bo'limi) — barcha ekranlar va variantlari.
3. `handoff-frontend.md` — kod tuzilishi va kelishilgan qarorlar (ayniqsa §7: ruxsat paneli, security M7).
4. Ochiq ishlar: `../docs/qa/design-acceptance-B.md` (Reliz B chek-listi) va `qa-*.md` dagi Medium bandlar.

## Fayllar

### Asos
| Fayl | Nima | Versiya / holat |
|---|---|---|
| `design-system.md` | Tamoyillar, ranglar, tipografiya, o'lcham, ikonkalar, holat lug'ati, komponentlar §7.1–7.13, holatlar matritsasi, matnlar, a11y, responsive, eski→yangi xarita | v1.1 |
| `tokens.css` | Barcha `--co-*` tokenlar → `public/styles/tokens.css` | v1.2 |
| `components.css` | `.co-*` klasslar → `public/styles/components.css` (yangi: `.co-permit__confirm`, `.co-hint`, LOD-1 talk) | v1.1 |
| `icons.svg` | Lokal ikonka sprite (Lucide uslubi) → `public/icons.svg` | v1 |
| `fonts.css` | `@font-face` (Inter, JetBrains Mono); woff2 fayllar `public/vendor/fonts/` ga qo'yilgach ulanadi | kutilmoqda |
| `art-direction.md` | 3D sahna brief'i: palitra, yorug'lik, holat indikatorlari, yorliqlar; §11–12 — TA review'lari | v2.1 + §12 |

### Frontend uchun spec'lar
| Fayl | Nima |
|---|---|
| `handoff-frontend.md` | Fayllar joyi, chegaralar, tartib. §7 — ruxsat paneli (Ha / Ha, doim / Yo'q, ikki bosqichli tasdiq, klaviatura, P1–P19) |
| `screens.md` | Ekranlar: layout, ASCII wireframe, qabul mezonlari |
| `notifications-spec.md` | Reliz B: toast, signal, sukut rejimi, takroriy eslatma, orqa fondagi tab (N1–N10) |
| `guest-mode.md` | Reliz B: mehmon ko'radigan/ko'rmaydigan narsalar, yuklanish holati, "ruxsat kutyapti" matnlari (G1–G5) |

### Tekshiruv hisobotlari
| Fayl | Nima |
|---|---|
| `ux-audit.md` | Phase 0: eski UI auditi (skrinshotlar `audit/` da) |
| `qa-fe2-harness.md` | ui3 harness design QA (H1, M1–M6), ruxsat paneli (R1–R5), chekka holatlar (E1–E5) |
| `qa-main-integration.md` | main integratsiyasi (H-INT-1 yopildi), Reliz B ro'yxati (B-1…B-6), ikonka/tipografiya (I1–I5) |
| `../docs/qa/design-acceptance-B.md` | Reliz B qabul chek-listi (QA va team-lead uchun) |
| `../docs/release-notes-A.md` | Reliz A — foydalanuvchi uchun qisqa sharh |

### Mockup'lar (`mockup/`)
`index.html` (galereya) · `office.html` (`?t=evening`, `?lod=1|2|3`, `?rail=0`) · `drawer.html` (`?state=busy`, `?max=1`, `?arm=1`) · `notifications.html` (`?empty=1`) · `open-office.html` (`?step=1`, `?loading=1`, `?err=1`) · `guest.html` · `empty.html` (`?conn=1`) · `login.html` · `hints.html` (`?h=1..4`) · `components.html` (katalog). Umumiy qismlar: `assets/shell.js` (`CO.topbar/rail/scene/hud/label`), `assets/mockup.css`, sahna fonlari `assets/scene-*-v2.png`.

## Ko'rish

```sh
cd design && python3 -m http.server 7796 --bind 127.0.0.1
# http://127.0.0.1:7796/mockup/
```
Port 7796, faqat 127.0.0.1. **7799 va 7788 dan foydalanilmaydi**: ular Funnel orqali internetga ochiq (`docs/architecture.md` §6.1). `hints.html` iframe ishlatadi, shuning uchun faylni to'g'ridan-to'g'ri emas, server orqali oching. Har sahifada `N` — sahifalar menyusi.

## Ish tartibi

- Dizayn hujjatlari `docs-design` branch'ida (worktree `../claude-office-docs-design`) yuritiladi va merge uchun system-architect'ga beriladi. Main ish daraxtiga to'g'ridan-to'g'ri yozilmaydi. Kichik o'zgarishlar yig'ib, bitta commit qilinadi.
- Brauzer tekshiruvi faqat Chrome kengaytmasi orqali (foydalanuvchi qarori). Og'ir (WebGL) sahifalar uchun avval system-architect'dan navbat olinadi va yuklama ≤ 16 bo'lishi kerak.
- Yangi qoida avval `design-system.md` ga yoziladi, keyin `tokens.css` / `components.css` ga o'tadi.
- Kodda hex/px/ms qiymatlari va emoji yo'q (DS §1.5, §5); matnlar `strings.js` orqali.

## Ma'lum cheklovlar
- Mockup fonlari — prototip renderlari (v2). Yakuniy sahna skrinshotlari: `../docs/production/screenshots/final/`.
- Shriftlar hali qo'yilmagan, hozircha fallback ishlatiladi (Noto Sans / Meslo).
- Ruxsat panelining asl manbasi `handoff-frontend.md` §7.5. Mockup (`drawer.html?arm=1`) shunga moslangan.
