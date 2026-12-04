# F-3: npm workspaces (papkalar joyida)

> 2026-12-05 · branch `f0-f3-workspaces` · Faza 0, F-3.

## Maqsad
Repo'ni paketlarga bo'lishga tayyorlash: har qatlam (server, klient, runner) o'z `package.json` i va bog'liqliklari bilan.
Kod mantig'i o'zgarmaydi, papkalar ko'chirilmaydi.

## SA qarori
- Papkalar ko'chirilmaydi: workspaces joyida e'lon qilinadi — ildiz `package.json` da `"workspaces": ["server", "public", "runner", "domain"]`.
- Nomlar `@co/<papka>` — vaqtinchalik scope (`private: true`, `0.1.0`). Yakuniy nom keyin tanlanadi.
- `domain` — F-1 merge'dan keyin qo'shildi (`@co/domain`, ESM, bog'liqliksiz; server hali talab qilmaydi — artefaktga
  kirmaydi). `protocol` workspace'i keyin qo'shiladi.
- `packages/` ga ko'chirish keyinroq, sof rename sifatida (mantiq o'zgarmaydi).

## Nima o'zgardi
- Ildiz `package.json`: `workspaces`, `start` skripti saqlandi, runtime bog'liqliklar yo'q.
  `ws` → `server/package.json`, `three` va `@xterm/xterm` → `public/package.json`. `runner/package.json` — bog'liqliksiz.
- `package-lock.json` (lockfileVersion 3) `npm install --offline` bilan qayta yaratildi: paket versiyalari o'zgarmadi,
  `packages["server"|"public"|"runner"]` va `node_modules/@co/*` link yozuvlari qo'shildi. node_modules ildizda hoist qilingan.
- `public/package.json` da `"type": "module"` (public/src — ES modullar; `node --test test/client` shu bilan o'tadi).
  `domain/package.json` da ham `"type": "module"` (F-1 dagidek). `server/` va `runner/` — `type` yo'q (CommonJS).
- `build.sh`: `public/package.json` artefaktga olinmaydi (public/ statik xizmat qilinadi). `node_modules/@co` ko'chirilmaydi.
- `tools/depcheck.cjs`: ildiz + har workspace `package.json` dependencies ↔ lock `packages[""]`/`packages["<ws>"]`;
  workspaces ro'yxati lock'dagidek; `<ws>/node_modules/*` (hoist qilinmagan) — xato. Workspace'siz eski lock avvalgidek.
- `tools/buildcheck.cjs`: runtime paketlar = build `package.json` + lock'dagi ildiz va workspace dependencies birlashmasi.
- `tools/deploy.sh`: `--ref` eksportida `package.json`/lock bayt-ma-bayt `cmp` o'rniga semantik tekshiruv —
  `tools/lockcheck.cjs` (teg lock'idagi runtime paketlar nom → versiya = `$SRC/node_modules`, `@co/*` link'lar e'tiborsiz);
  `git status` ro'yxatiga `package-lock.json`, `runner/package.json` qo'shildi.
- `test/deploy`: workspace lock va eski lock uchun depcheck/buildcheck/lockcheck testlari; `--ref reliz-f.1` (o'tadi), `--ref reliz-b.2` (rad).

## Xavflar
- `node_modules/@co/*` — nisbiy symlinklar (`../../server`). deploy `--ref` eksportida node_modules `$SRC` dan symlink
  qilinadi, shuning uchun `@co/*` eksportga emas, `$SRC` ishchi daraxtiga olib boradi. Build/deploy kodni `@co` orqali
  o'qimaydi (build.sh papkalarni to'g'ridan-to'g'ri ko'chiradi) — yangi kod ham `require("@co/...")` ishlatmasin, toki
  build shunga moslanmaguncha.
- `public/package.json` repo'dan ishga tushirilgan dev serverda `/package.json` sifatida ochiq (faqat egasi yoki parol
  ortida). O'rnatilgan nusxada yo'q.
- Lock formati o'zgardi: workspace'siz eski teglar `--ref` bilan faqat runtime versiyalari o'rnatilganiga mos bo'lsa
  chiqariladi (`reliz-f.1` — ha; `reliz-b.2`, ws 8.22.2 — yo'q, `MOS EMAS` bilan to'xtaydi, unga `--rollback` bilan qaytiladi).
  `test/deploy/ref.test.js` ikkalasini tekshiradi.
- Artefaktda `server/package.json` bor (zararsiz, xizmat qilinmaydi), ildiz `package.json` da `runner` workspace'i
  ko'rsatilgan, lekin runner artefaktda yo'q — jonli `node server.js` bilan ishlaydi, npm chaqirilmaydi.

## Tekshirish
- `npm install --offline` → `node_modules/ws|three|@xterm/xterm` ildizda haqiqiy papka, `node_modules/@co/*` — symlink.
- `node tools/depcheck.cjs .` → OK (3 ta paket).
- Artefakt: main va branch build'lari `diff -r` — farq faqat `package.json` va qo'shilgan `server/package.json`.
- `node --test test/deploy`, `test/server`, `test/client`, `test/protocol`, `test/runner` — yashil.

- `test/arch` (F-1): `server` ↛ `public` (server-web) va `domain` hech narsani import qilmaydi (domain-pure) — F-1 da bor;
  qo'shildi: `workspace-pkg` — `@co/*` nomi bilan import yo'q (build.sh `node_modules/@co` ni ko'chirmaydi).

## Keyingi qadam
Build `@co/*` importlarini qo'llay boshlasa (yoki `packages/` ga ko'chirilsa) — `workspace-pkg` qoidasini yumshatish.
