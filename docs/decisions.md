# Qarorlar jurnali

Bir qaror — bir qator. Format:

`YYYY-MM-DD · kim · qaror · qaytarish mumkinmi · havola`

- Bu yerga foydalanuvchi qarori kerak bo'lmagan ishlar yoziladi: tavsiya etilgan variant tanlangan va ish davom etgan holatlar. Yozuv "qaytarish mumkin" deb belgilanadi, team-lead ularni yig'ib foydalanuvchiga bir marta ko'rsatadi.
- Foydalanuvchi tasdig'i kerak bo'lgan yoki uni olgan qarorlar ham shu yerga yoziladi. Unda "kim" maydonida kim tasdiqlagani ko'rsatiladi.
- Qaror o'zgarsa eski qator o'chirilmaydi. Yangi qator yoziladi va unda eskisi "almashtiradi: <sana>" deb eslatiladi.
- Batafsil asos (kontekst, muqobillar) faqat zarur bo'lsa beriladi: havola orqali (architecture.md, design/*, docs/tasks/*).

## 2026-12-03

- 2026-12-03 · foydalanuvchi (team-lead orqali) · Phase 1: server (stage1), klient skeleti (stage2), UI (stage3), sahna pipeline (stage4) parallel ishlaydi; integratsiya egasi SA; protokol v2 orqaga mos; bundler yo'q (importmap + build.sh) · qaytarish qiyin (arxitektura) · docs/architecture.md §6.1
- 2026-12-03 · foydalanuvchi (team-lead orqali) · GTAO butunlay olib tashlanadi, "high" darajasida ham; o'rniga bake qilingan kontakt-AO (artefakt bergan va 2× qimmat edi) · qaytarish mumkin · docs/scene-plan.md
- 2026-12-03 · foydalanuvchi (team-lead orqali) · Accent rangi clay #F0916B; kun/kech rejimi avtomatik, qo'lda ham almashtiriladi · qaytarish mumkin · design/art-direction.md, design/tokens.css
- 2026-12-03 · foydalanuvchi (team-lead orqali) · Ruxsat dialoglari: permission {id, prompt, detail, options[]} → answer_permission {pane, id, choice} → permission-result; yuborishdan oldin pane qayta capture qilinadi (stale-guard) · qaytarish qiyin (protokol) · docs/architecture.md §3.6.1
- 2026-12-03 · team-lead · Sahna ustidagi panellarda backdrop-filter yo'q; blur faqat modal scrim va sahna pauzada bo'ladi (blur GPU'ni 4–5× ko'proq yuklardi) · qaytarish mumkin · docs/qa/perf-report.md
- 2026-12-03 · foydalanuvchi (team-lead orqali) · Reliz D = personajlar (TA-1) + ish joyi qurilmalari (TA-2), alohida `reliz-d` branch; C ni bloklamaydi; sahna kontrakti §3.4 o'zgarmaydi, idle'da 0 fps, asset'lar oflayn, build ≤20 MB, seed = role · qaytarish mumkin · branch docs-characters (docs/tasks/characters-investigation.md)

## 2026-12-04

- 2026-12-04 · team-lead (foydalanuvchi C deploy'ida tasdiqlaydi) · Egasi tokeni Reliz C dan standart ON; OFFICE_OWNER_TOKEN=off faqat dev/QA uchun; eski bookmark'lar ishlamay qoladi, ofis cpanel-office havolasi bilan ochiladi · qaytarish mumkin (rollback: oldingi reliz token'siz ishlaydi) · branch relb1-owner-default-on, docs/release-notes-C.md
- 2026-12-04 · backend-developer (security tasdiqlagan) · OFFICE_CSP standarti enforce; report/off faqat env orqali; noma'lum qiymat ham enforce (fail-closed), off tanlansa ogohlantirish chiqadi; sabab: OSS uchun xavfsiz standart, xato yozilgan env himoyani susaytirmasin · qaytarish mumkin (OFFICE_CSP=report) · branch relc-csp-enforce, server/README.md
- 2026-12-04 · frontend-developer-2 · Ofisni yopish matnlari (S.closeOffice.personal, pendingNote, errPersonal) design §8 bo'yicha: "Shaxsiy ofis — UI'dan yopilmaydi", kutish matnida soniya ko'rsatilmaydi · qaytarish mumkin · design/close-office.md §8
- 2026-12-04 · technical-artist-2 · Ish joyi qurilmalari real o'lchamda (monitor ×0.8, sichqoncha ×0.68, noutbuk ×0.7), sichqoncha klaviaturaning o'ng tomonida; personajlar uchun kontakt nuqtalari kontrakti: layout.js stationAnchors() → st.anchors {kbL, kbR, mouse, screen, seat} (three.js'siz, sof ma'lumot) · qaytarish mumkin · branch devices-proto 490200b
- 2026-12-04 · team-lead · Ish tartibi CLAUDE.local.md da (repoga kirmaydi): relay yo'q, QA o'tgan branch darhol merge bo'ladi, hisobot ≤8 qator, hech kim 15 daqiqadan ko'p kutmaydi, asosiy papka doim main'da · qaytarish mumkin · CLAUDE.local.md
- 2026-12-04 · system-architect (foydalanuvchi tasdiqladi) · Reliz D bitta oqim: characters-proto (ichida devices-proto) main bilan yangilanadi → QA → main'ga merge → teg reliz-d (C.1 bilan); ikki bosqichli variant rad etildi (characters devices anchors'ga bog'liq, QA ikki marta) · qaytarish mumkin (teg reliz-c) · branch characters-proto afda7ad
- 2026-12-04 · technical-artist (foydalanuvchi (a) ni tasdiqladi) · TA-1 · personaj LOD0 = meshopt zonali dekimatsiya (bosh 0.6, tana 0.26; ~5.2–5.4k tri/odam, oldin ~19–20k), yuz ifodasi shader'da (qovoq/qosh, morph yo'q), IK barmoq uchi st.anchors'ga; barcha xodimlarga (erkak/ayol), seed = role "fe'li" (yuz tinch holati, yozish tezligi, engashish, nigoh); soch/kiyim — keyingi bosqich · qaytarish mumkin · characters-proto
- 2026-12-04 · technical-artist-2 · Reliz E kiyimlari (C yo'li): ofis kiyimlari Blender headless'da protsedurali yasaladi (tools/assets/blender/garments.py): blazer, xudi + kapyushon, uzun yeng, futbolka, shim + kamar, krossovka, ko'ylak yoqasi; UBC (CC0) tanasi/skeletiga moslangan, LOD1 bilan, jami ~120 KB/jins. Begona kiyim paketi olinmadi. Quaternius Modular Character Outfits – Fantasy [Standard] (itch'da va zip ichidagi License_Standard.txt'da CC0 1.0, 2026-12-04 yuklandi, zip sha256 c3468b18871cc8c8f05ab14df7712baf22cb9f389cbd870babf130e595187f70) sinab ko'rildi va rad etildi: o'rta asr uslubi. Quaternius sayt bo'yicha QAL v1.0 (2026-08-28) yangi yuklamalarda qayta tarqatishni cheklashi mumkin, shuning uchun repoga Quaternius'dan yangi fayl qo'shilmadi · qaytarish mumkin · branch reliz-e-assets
- 2026-12-04 · technical-artist-2 · Reliz E sochlari: 7 turmak (quiff, kalta jingalak, afro, kare, uzun, dumcha, tepa tugun) Blender'da protsedurali yasaldi (tools/assets/blender/hair.py: bosh sirtiga ray-cast + qalinlik maydoni, uzunlarda parda, Head suyagiga bog'langan), erkak/ayol boshiga alohida, LOD1 bilan, ~80 KB/jins; rang runtime tint (looks.json hairColors). Mos sifatli CC0 soch paketi topilmadi (bepul/CC0 lari boshqa skelet/uslub yoki AI-generatsiya) · qaytarish mumkin · branch reliz-e-assets
