# Claude Office — Reliz F.1: egasi tokeni standart holatda yoqiq

> 2026-12-04 · Teg: `reliz-f.1` · Asos: `reliz-f` + `relb1-owner-default-on` · Qaror: foydalanuvchi 2026-12-04 ("ha"), `docs/adr.md` ADR-0011

## Muhim: eski bookmark'lar ishlamaydi

- Ofis endi faqat `cpanel-office` bergan havola bilan ochiladi (bir martalik `#c=<kod>`). Cookie'siz eski bookmark ilovani ochmaydi va "Ofisni cpanel-office orqali oching" deb ko'rsatadi. Ochiq tabda cookie eskirsa "Sessiya eskirgan" belgisi chiqadi. Ikkala holatda ham ofisni `cpanel-office` havolasi bilan qayta oching.
- Token'siz rejim faqat dev/QA uchun: `OFFICE_OWNER_TOKEN=off`. Noma'lum qiymat bo'lsa token yoqiq qoladi (fail closed).

## Nima o'zgardi

- Server: egasi tokeni standart holatda yoqiq (avval o'chiq edi).
- Deploy: smoke va jonli WS tekshiruvi `X-Office-Token` bilan o'tadi. Token fayli yo'q yoki eskirgan bo'lsa 403 xatosining sababi aytiladi va reliz avtomatik orqaga qaytariladi. `--rollback` ham jonli token bilan WS hello'ni tekshiradi.

## Qaytarish

- `tools/deploy.sh --rollback` yoki `--ref reliz-f`: oldingi reliz token'siz ishlaydi.

## QA (2026-12-04, e3df836)

- test/server 348/348, test/deploy 39/39 ("live server stopped" testi bir marta yiqilib, qayta yurgizilganda o'tdi — beqaror test). SEC 45 PASS, page-smoke 0 xato.
- Tekshirilmadi: haqiqiy `cpanel-office` skripti (`/owner/code` bilan simulyatsiya qilindi), ochiq tabda cookie eskirganda chiqadigan "Sessiya eskirgan" belgisi — deploy'dan keyingi smoke'da ko'riladi.
