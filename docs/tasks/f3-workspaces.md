# F-3: npm workspaces (papkalar joyida)

> 2026-12-05 · branch `f0-f3-workspaces` · Faza 0, F-3.

## Maqsad
Repo'ni paketlarga bo'lishga tayyorlash: har qatlam (server, klient, runner) o'z `package.json` i va bog'liqliklari bilan.
Kod mantig'i o'zgarmaydi, papkalar ko'chirilmaydi.

## SA qarori
- Papkalar ko'chirilmaydi: workspaces joyida e'lon qilinadi — ildiz `package.json` da `"workspaces": ["server", "public", "runner"]`.
- Nomlar `@co/<papka>` — vaqtinchalik scope (`private: true`, `0.1.0`). Yakuniy nom keyin tanlanadi.
- `domain` va `protocol` workspace'lari keyin (F-1 va boshqalar) qo'shiladi — bu ishda yaratilmaydi.
- `packages/` ga ko'chirish keyinroq, sof rename sifatida (mantiq o'zgarmaydi).

## Nima o'zgardi
- Ildiz `package.json`: `workspaces`, `start` skripti saqlandi, runtime bog'liqliklar yo'q.
  `ws` → `server/package.json`, `three` va `@xterm/xterm` → `public/package.json`. `runner/package.json` — bog'liqliksiz.
- `package-lock.json` (lockfileVersion 3) `npm install --offline` bilan qayta yaratildi: paket versiyalari o'zgarmadi,
  `packages["server"|"public"|"runner"]` va `node_modules/@co/*` link yozuvlari qo'shildi. node_modules ildizda hoist qilingan.
- `public/package.json` da `"type": "module"` (public/src — ES modullar; `node --test test/client` shu bilan o'tadi).
  `server/` va `runner/` — `type` yo'q (CommonJS).
- `build.sh`: `public/package.json` artefaktga olinmaydi (public/ statik xizmat qilinadi). `node_modules/@co` ko'chirilmaydi.
- `tools/depcheck.cjs`: ildiz + har workspace `package.json` dependencies ↔ lock `packages[""]`/`packages["<ws>"]`;
  workspaces ro'yxati lock'dagidek; `<ws>/node_modules/*` (hoist qilinmagan) — xato. Workspace'siz eski lock avvalgidek.
- `tools/buildcheck.cjs`: runtime paketlar = build `package.json` + lock'dagi ildiz va workspace dependencies birlashmasi.
- `tools/deploy.sh`: `--ref` eksportida `server|public|runner/package.json` ham solishtiriladi; `git status` ro'yxatiga
  `package-lock.json`, `runner/package.json` qo'shildi.
- `test/deploy`: workspace lock va eski lock uchun depcheck/buildcheck testlari.

## Xavflar
- `node_modules/@co/*` — nisbiy symlinklar (`../../server`). deploy `--ref` eksportida node_modules `$SRC` dan symlink
  qilinadi, shuning uchun `@co/*` eksportga emas, `$SRC` ishchi daraxtiga olib boradi. Build/deploy kodni `@co` orqali
  o'qimaydi (build.sh papkalarni to'g'ridan-to'g'ri ko'chiradi) — yangi kod ham `require("@co/...")` ishlatmasin, toki
  build shunga moslanmaguncha.
- `public/package.json` repo'dan ishga tushirilgan dev serverda `/package.json` sifatida ochiq (faqat egasi yoki parol
  ortida). O'rnatilgan nusxada yo'q.
- Lock formati o'zgardi: workspace'siz eski reliz teglarini yangi `$SRC` dan `--ref` bilan chiqarib bo'lmaydi
  (package.json farq qiladi — avvalgidek xato bilan to'xtaydi). Yangi reliz tegi chiqmaguncha `test/deploy/ref.test.js`
  dagi `--ref` muvaffaqiyatli yo'li o'tkazib yuboriladi (skip).
- Artefaktda `server/package.json` bor (zararsiz, xizmat qilinmaydi), ildiz `package.json` da `runner` workspace'i
  ko'rsatilgan, lekin runner artefaktda yo'q — jonli `node server.js` bilan ishlaydi, npm chaqirilmaydi.

## Tekshirish
- `npm install --offline` → `node_modules/ws|three|@xterm/xterm` ildizda haqiqiy papka, `node_modules/@co/*` — symlink.
- `node tools/depcheck.cjs .` → OK (3 ta paket).
- Artefakt: main va branch build'lari `diff -r` — farq faqat `package.json` va qo'shilgan `server/package.json`.
- `node --test test/deploy`, `test/server`, `test/client`, `test/protocol`, `test/runner` — yashil.

## Keyingi qadam
F-1 merge bo'lgach `test/arch` ga paket chegaralari qoidalari: `server` ↛ `public`, `domain` hech narsani import qilmaydi.
