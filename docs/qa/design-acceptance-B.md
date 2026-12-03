# Reliz B — dizayn qabul chek-listi

> 2026-12-03 · ui-ux-designer. Bu ro'yxat bo'yicha QA va team-lead qabul qiladi. Har band — bitta tekshiruv: **nima** → **qanday tekshiriladi**. Batafsil spec'lar: `design/design-system.md` (DS), `design/handoff-frontend.md` (HF), `design/qa-fe2-harness.md`, `design/qa-main-integration.md`.
> Muhit: sandbox (`tools/qa/sandbox.sh`), Chrome. O'lchamlar: 1920×967, 1366×768, 390×844 (DevTools device mode). Belgilar: ☐ — tekshirilmagan, ✅ — o'tdi, ❌ — o'tmadi (bug havolasi bilan).

## 0. Umumiy (har ekranda)
- ☐ Konsolda error/warning yo'q → DevTools Console, sahifa qayta yuklanadi.
- ☐ Hex/px/emoji yangi kodda yo'q → `git grep -nP '#[0-9a-fA-F]{3,6}\b|[\x{1F300}-\x{1FAFF}]' -- public/src/ui3` (faqat tokens.css istisno).
- ☐ Fokus halqasi faqat klaviatura bilan ko'rinadi → Tab bilan yurish, sichqoncha bosishda halqa yo'q.
- ☐ `prefers-reduced-motion` da puls, ping va animatsiya yo'q → DevTools Rendering → Emulate reduced motion.
- ☐ 1366×768 da gorizontal scroll yo'q → `document.documentElement.scrollWidth === innerWidth`.

## 1. Ruxsat paneli (HF §7, P1–P19)
- ☐ Waiting + tanilgan `type` → sheet'da terminal va composer orasida panel bor; noma'lum type'da panel yo'q → sandbox'da tool/plan/trust/question dialoglari.
- ☐ `Ha` bir marta bosilganda WS'ga aynan bitta `answer_permission` ketadi → DevTools Network → WS frames.
- ☐ "Ha, doim": 1-bosish yoki `2` faqat qurollaydi; qayta bosish va yana `2` hech narsa yubormaydi → WS frames bo'sh.
- ☐ Tasdiq tugmasi alohida qatorda, "Ha, doim" dan ≥36px pastda; 500 ms xira; Enter/Space/`2` tasdiqlamaydi → tugmaga Tab bilan borib Enter bosiladi, WS'da hech narsa yo'q.
- ☐ Qurollanganda tugmalarning x/kengligi o'zgarmaydi → getBoundingClientRect oldin/keyin.
- ☐ Truncated label → qurollanish ko'rinishi yo'q, "Variant matni to'liq emas — terminalda ko'ring", "Terminalda ko'rish" bitta.
- ☐ Esc qurollanishni bekor qiladi, hech qachon "Yo'q" yubormaydi; 6 s harakatsizlikda ham bekor bo'ladi.
- ☐ Composer/terminalda fokus bo'lsa `1/2/3/Y/N` matnga yoziladi, kbd belgilari yashirin.
- ☐ Panel ko'rinib turganda `1–3` xodim almashtirmaydi, `4–9` almashtiradi.
- ☐ `question` turida savol variantlar ustida; variantlar ustun ko'rinishida.
- ☐ Banner: faqat `tool` da `Ha / Yo'q / Ochish`; boshqa turlarda faqat `Ochish`; "Ha, doim" bannerda yo'q.
- ☐ Rail'dagi "Javob berish" sheet'ni ochadi va fokus `Ha` ga o'tadi.
- ☐ Mehmonda `.co-permit` DOM'da yo'q, buyruq matni hech qayerda ko'rinmaydi.

## 2. Topbar
- ☐ Uzun ofis nomi tabda ≤200px, ellipsis, to'liq nomi `title` da (E3) → 60 belgili sessiya.
- ☐ Tablar sig'masa scroll + fade, faol tab ko'rinishda.
- ☐ Mehmon chipi bir qatorda (M2) → 1024–1920.
- ☐ Aloqa uzilganda amber `Qayta ulanmoqda…` pill → server to'xtatiladi.

## 3. Xodimlar paneli (rail)
- ☐ Guruh tartibi: Sizni kutyapti → To'xtagan → Ishlayapti → Bo'sh → Servislar; xulosa pill'larida 0 lar yashirin, sonlar tabular (L1, I3).
- ☐ Waiting qatorida nom boshqa qatorlardagidek kesiladi; hover'da "Javob berish" faqat o'ng ustun o'rnida, qator balandligi o'zgarmaydi (M3, E2).
- ☐ 10+ xodimda `/` qidiruv inputga fokus beradi, Esc tozalaydi (M4).
- ☐ Sheet 64/92 da yig'ilgan rail to'liq balandlikda, ≤9 avatar scroll'siz, sheet bilan ustma-ust emas (M5) → 1366×768.
- ☐ `1–9` va `[` ishlaydi, matn maydonida ishlamaydi.

## 4. Sheet (xodim paneli)
- ☐ Aloqa uzilganda composer va model select xira, placeholder sababni aytadi (M1).
- ☐ `F` kattalashtiradi/kichraytiradi; title'dagi "(F)" haqiqatan ishlaydi.
- ☐ Servis sheet'ida model/composer/ajratgich yo'q, log pastdan joy qoldiradi (L2).
- ☐ Kontekst o'lchagichi: <70% yashil, 70–90% amber, >90% qizil, `aria-valuetext` bor.

## 5. Sahna yorliqlari (DS §7.5)
- ☐ Standart zoom'da 12 xodimda birorta chip boshqasini yopmaydi; ustma-ust tushganda past ustuvorlikdagisi nuqtaga qisqaradi.
- ☐ Waiting yorlig'i hech qachon qisqarmaydi (hover/selected uni yopmaydi), anchor romb ustida.
- ☐ LOD-1: nuqta + qisqa nom, faqat waiting bubble; LOD-2: busy bubble faqat hover/selected; LOD-3: to'liq + token + yordamchilar → zoom bilan.
- ☐ Off va idle'da bubble yo'q; off chip 72% xira.
- ☐ Yorliqlar sheet, modal va popover ustiga chiqmaydi.

## 6. Sahna (art-direction §12)
- ☐ Waiting rombi amber (oq dog' emas), to'q konturi ko'rinadi → kunduz va kech closeup.
- ☐ Yordamchi robotlar porlamaydi (bloom yo'q).
- ☐ 1600×900 umumiy kadrda waiting signali bir qarashda topiladi.

## 7. HUD va kun/kech (DS §7.4)
- ☐ O'ng pastda [Avto | Kunduz | Kech] (`aria-pressed`) va kamera tugmalari; har birida `title` + qisqa yo'l.
- ☐ Eski uzun `.view-help` matni yo'q; "Boshqaruv ?" popover'i `?` bilan ochiladi.
- ☐ Sheet 40/64 da HUD sheet ustiga ko'tariladi; 92 da yashirin, lekin `Q/E`, `+/−`, `Home`, `?` ishlaydi.
- ☐ Servislar menyusida emoji yo'q: `.co-dot` + `ishlayapti` / `to'xtagan · kod N` (I1).

## 8. Bildirishnomalar va toast
- ☐ Uzun ofis nomi chipda ellipsis bilan, popover'da gorizontal scroll yo'q (E1).
- ☐ Model toast'ida ✓/✗ yo'q, matn DS bo'yicha (I2).
- ☐ 0 ta — bo'sh holat; 100 ta — "99+", "Oldingilarini ko'rsatish (50)".

## 9. Birinchi ochilish maslahatlari (DS §7.13)
- ☐ Toza localStorage → faqat 1-maslahat; "Tushunarli" dan keyin qayta yuklansa chiqmaydi.
- ☐ "Hammasini o'tkazish" → hech biri chiqmaydi; "Maslahatlarni qayta ko'rsatish" → tiklaydi.
- ☐ Modal ochiq paytda maslahat chiqmaydi; fokus o'g'irlanmaydi; mehmonda faqat 1 va 4.

## 10. Telefon <720 (H1)
- ☐ 390×844 da gorizontal overflow yo'q; bell, "Ofis ochish" va ofis select ko'rinadi (≥44px).
- ☐ Sheet header 2 qator: nom va pill to'liq, ustma-ust emas; token chip va meter yashirin.
- ☐ Maslahatlar ko'rsatilmaydi.

## 11. Mehmon va login
- ☐ Login xatosi: "Parol noto'g'ri. Qayta urinib ko'ring." (B-6); 429 da input va tugma disabled.
- ☐ Mehmonda bell, "Ofis ochish", model, composer, terminal, ruxsat tugmalari yo'q; "Mehmon · faqat ko'rish" chipi doim ko'rinadi.
- ☐ Mehmon faqat ulashilgan ofis(lar)ni ko'radi; 1 ofisda tablar o'rnida nom matni; 0 ofisda "Egasi hali ofis ulashmagan"; branch chipi yo'q (guest-mode.md §1) → WS frames'da boshqa sess nomlari yo'q.
