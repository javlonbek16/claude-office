# Claude Office — Reliz C: nima o'zgardi

> 2026-12-04 · Javlonbek uchun qisqa sharh · Teg: `reliz-c` (commit TBD — teg qo'yilganda yoziladi) · Jonli hozir: `reliz-b.2.1`

## Qisqacha

- Ofisni brauzerdan yopish mumkin: tasdiq bilan, band xodimlar haqida ogohlantirish bilan, shaxsiy ofis himoyalangan.
- Ofis endi faqat `cpanel-office` orqali ochiladi: egasi tokeni standart holatda yoqiq.
- Server o'z holatini aytadi: `/health` `ok` / `degraded` / `fail`, loglar JSON'da va aylantiriladi, mehmonlar harakati alohida faylga yoziladi.
- Xavfsizlik: `ws` 8.23.1 (GHSA-37g9-w4hg-h9qr), CSP endi bloklaydi (enforce), deploy eski `node_modules` ni jonliga chiqarmaydi.
- Telefon (< 720 px) uchun interfeys tuzatildi.

## Interfeys

### Ofisni yopish (fe-2, spec `design/close-office.md`)

- Ofis tabida "⋯" (yoki sichqonchaning o'ng tugmasi) → "Ofisni yopish". Mehmonda menyu yo'q.
- Ikki bosqichli tasdiq: modalda ofis nomi, ishlayotgan/kutayotgan xodimlar va servislar soni. "Yopish" tugmasi ofis nomi (`cp-` siz) yozilmaguncha faol emas.
- Band yoki ruxsat kutayotgan xodim bo'lsa — ogohlantirish va "Baribir yopish".
- Jarayon: tugmada spinner, 20 s chegara; boshqa ochiq tablarda ham "yopilmoqda" holati ko'rinadi. Natija — toast.
- Yopilgach tab yo'qoladi; joriy ofis yopilgan bo'lsa boshqasi ochiladi. `cp-claude-office` yopilsa alohida ogohlantirish (jamoa xodimlari to'xtaydi, UI serveri ishlayveradi).

### Telefon (< 720 px) va boshqa tuzatishlar

- Topbar'da ofis tanlash (torayadi, max 40vw) va "Xodimlar" tugmasi — ro'yxat pastdan chiquvchi panelda.
- Ikonka tugmalar ≥ 44 px, sheet sarlavhasi 2 qatorda, banner va HUD ixcham; modal ekranga sig'adi, HUD'da Q/E yashirin.
- 720–1100 px: sheet sarlavhasida nom siqilmaydi.
- Sahna yuklanish kartasi: progress, 15 s da "sekin" matni va "Sahnasiz davom etish"; WebGL xatosi kartada ko'rinadi.
- Ruxsat dialogi: variantsiz dialog faqat terminalda ko'rsatiladi; panel ochiqligida tugmalar sakramaydi.
- Maslahatlar (onboarding) banner/toast bilan ustma-ust tushmaydi.
- Qaysi UI tuzatishlari `reliz-c` ga kirishi — TBD (teg qo'yilganda aniqlanadi).

## Server

### Ofisni yopish (`close_office`)

- Brauzer `close_office` yuboradi, server `cpanel-office close <ofis> [--force]` ni chaqiradi (20 s chegara). Xodimlar `/exit` bilan yumshoq yopiladi.
- Javob shu klientga `close-result`, boshqa ochiq tablarga `office-closing` (`closing` → `closed` yoki `error`) — hamma bir xil holatni ko'radi.
- `force` siz, ofisda ishlayotgan yoki ruxsat kutayotgan xodim bo'lsa yopilmaydi, javobda ularning rollari keladi. UI ularni ko'rsatib qayta so'raydi.
- Rad etiladi: mehmon (`guest`), shaxsiy ofis `cp-javlonbek` (`personal` — server buyruqni umuman chaqirmaydi), allaqachon yopilgan ofis (`unknown`), shu ofisni boshqa tab yopayotgan bo'lsa (`busy-request`).
- Xato kodlari va ma'nosi: `docs/protocol-v2.md` §5.

### Egasi tokeni — standart holatda yoqiq

- Reliz B'da tayyorlangan himoya endi standart: WS ulanishi `cpanel-office` bergan cookie (`co_owner`, 30 kun) yoki `X-Office-Token` sarlavhasini talab qiladi.
- Token fayli `~/.config/cpanel/office-owner.token` (0600) server ishga tushishidan oldin yaratiladi.
- O'chirish faqat aniq `OFFICE_OWNER_TOKEN=off` bilan (ogohlantirish yoziladi). Noma'lum qiymat — yoqiq + ogohlantirish.
- Mehmon serverida egasi tokeni ishlamaydi; `OFFICE_OWNER_TOKEN=on` va mehmon rejimi birga berilsa server ishga tushmaydi.
- **Yangilangandan keyin:** eski ochiq tablar va eski bookmark'lar ishlamaydi ("Sessiya eskirgan"). Ofisni `cpanel-office` bergan havola bilan bir marta qayta oching — keyin 30 kunlik cookie ishlaydi.
- Deploy: smoke va `--rollback` ham WS hello'ni jonli token bilan tekshiradi; 403 bo'lsa sababi (token fayli yo'q yoki eskirgan) yoziladi.
- Holat: branch `relb1-owner-default-on` — main'ga hali merge qilinmagan (TBD).

### Kuzatuv (observability)

- **`/health`** poller holatini aytadi: `ok`, `degraded` (30 s dan beri holat olinmadi) yoki `fail` (120 s dan beri). Oddiy `/health` doim 200 qaytaradi, matnda holat.
  - `/health?full=1` (faqat egasi) — JSON: oxirgi muvaffaqiyatli so'rov, ketma-ket xatolar, `--serve` qayta ishga tushishlari, so'rov davomiyligi (oxirgi va p95), WS klientlar soni, xotira, event loop kechikishi. `fail` bo'lsa 503.
  - `cpanel-office start/restart` `ok` ni kutadi — endi bu haqiqiy tekshiruv.
- **Loglar** JSON formatda (`ts`, `level`, `mod`, `msg` + maydonlar). Daraja va format env bilan o'zgaradi. `OFFICE_LOG_FILE` berilsa server faylni o'zi yozadi va 5 MB da aylantiradi (3 ta nusxa). Parol, token va cookie logga tushmaydi.
- **Bildirishnomalar:** har yozuvda `office`, `kind`, `key`; servis to'xtasa (`running` → yo'q) xato bildirishnomasi keladi. Ruxsat dialogida `permission.since` — dialog qachon paydo bo'lgani.

### Xavfsizlik va barqarorlik

- **`ws` 8.23.1** — GHSA-37g9-w4hg-h9qr (pong orqali DoS) yopildi. Jonliga `reliz-b.2.1` hotfix sifatida 2026-12-03 da chiqdi, C'da main orqali saqlanadi.
- **CSP endi bloklaydi (enforce).** Reliz B'da faqat kuzatish (`report`) edi; endi standart — enforce, buzilish bloklanadi. `OFFICE_CSP=report` bilan eski rejimga qaytish — TBD (backend-developer, branch `relc-csp-enforce`, tafsilotlar tayyor bo'lganda).
- **Kiruvchi kadr tekshiruvi.** Har WS xabari router'dan oldin bitta joyda tekshiriladi: ma'lum tur, maydon turi va uzunligi, chuqurlik ≤ 4, kalitlar ≤ 64, noma'lum maydon yo'q. Buzilgan kadr jim tashlanadi. Qoida: yangi xabar turi = `server/ws-validate.js` + `docs/protocol-v2.md` + `test/protocol` bitta commit'da.
- **Mehmon audit izi** (faqat mehmon serveri): `~/.cache/cpanel/guest-audit.jsonl` (0600, 1 MB da aylanadi). Yoziladi: kirish (muvaffaqiyatli/xato), WS rad etish va yopilish, ruxsatsiz ofis so'rovi, ofisni yopish urinishi, token muddati tugashi. Parol, token, pane matni yozilmaydi. Ko'rish: `docs/ops.md` 3-bo'lim.
- **Mehmonga vaqt signali yo'q:** ruxsat etilmagan ofislardagi o'zgarishlar mehmonga hech qanday kadr yubormaydi.
- **`cpanel-state --serve`:**
  - (Qayta) ishga tushgandan keyingi birinchi holat 1.5 s da kelmasa, shu tik bir martalik yo'l bilan olinadi — UI 5 s bo'sh turmaydi.
  - O'lgan, osilgan yoki buzuq javob bergan bola qayta ishga tushiriladi (backoff); SIGTERM'ga quloq solmasa SIGKILL.
  - Chaos/soak testi: bola o'ldirilganda, osilganda, buzuq javob berganda server ishlayveradi, xotira o'smaydi (`docs/qa/perf-report.md`).
- **Bildirishnomalar fayli:** 16 KiB dan uzun qator tashlanadi, satr maydonlari 2 KiB gacha qisqartiriladi.

### Deploy

- Tartib o'zgardi: build va smoke → nusxa → **eski serverni to'xtatish** → zaxira va almashtirish (ikkita rename, soniyadan kam) → ishga tushirish → tekshiruv. Eski server SIGTERM'ga 10 s javob bermasa, deploy almashtirishdan oldin to'xtaydi.
- Jonli tekshiruv `claude-office.log` dagi `Error` va JSON server logidagi `"level":"error"` ni qidiradi; belgilar restart'dan oldin olinadi, ishga tushishdagi xatolar ham ushlanadi.
- Egasi tokeni yoqiq bo'lsa smoke va jonli WS tekshiruvi tokenni o'zi o'qiydi. Token topilmasa yoki mos kelmasa 403 sababi aniq yoziladi.
- `tools/deploy.sh` uchun sandbox testlar (`test/deploy`, egasi tokeni yoqiq holat ham): dry-run, apply, avtomatik rollback, `--rollback`, `--with-guest`, `--ref`.
- `DEPLOY_*` sozlamalari va `--print-config` — test va boshqa muhit uchun.
- **Bog'liqlik tekshiruvi (depcheck/buildcheck).** Preflight `tools/depcheck.cjs` bilan o'rnatilgan har runtime paket versiyasini `package-lock.json` bilan, lock'ni esa `package.json` bilan solishtiradi. Farq bo'lsa (masalan, xavfsizlik yangilanishidan keyin eski `ws` qolgan) deploy to'xtaydi — `npm ci` qiling. `tools/buildcheck.cjs` build'dagi paketlarni ham lock bilan tekshiradi. Test: `node --test test/deploy/depcheck.test.js`.

## Yangi sozlamalar (env)

| O'zgaruvchi | Standart | Nima uchun |
|---|---|---|
| `OFFICE_OWNER_TOKEN` | **yoqiq** (B'da o'chiq edi) | `off` — o'chiradi (tavsiya etilmaydi) |
| `OFFICE_CSP` | **enforce** (B'da `report`) | CSP rejimi; qiymatlar — TBD |
| `OFFICE_CLOSE_CMD` | `cpanel-office` | Ofisni yopish buyrug'i |
| `OFFICE_STATE_SERVE_FIRST_MS` | 1500 | `--serve` birinchi javobini kutish, ms |
| `OFFICE_LOG_LEVEL` | `info` | `debug` / `info` / `warn` / `error` |
| `OFFICE_LOG_FORMAT` | `json` | `text` — odam o'qiydigan ko'rinish |
| `OFFICE_LOG_FILE` | yo'q | Server logini o'zi yozadigan fayl (aylantiriladi) |
| `OFFICE_LOG_MAX_BYTES` / `OFFICE_LOG_KEEP` | 5 MB / 3 | Aylantirish chegarasi va nusxalar soni |
| `OFFICE_GUEST_AUDIT` | `~/.cache/cpanel/guest-audit.jsonl` | Mehmon audit izi |

To'liq ro'yxat: `docs/ops.md`.

## Yangilash (migratsiya)

1. `tools/deploy.sh --ref reliz-c --dry-run --with-smoke --with-guest` — avval faqat tekshiruv. depcheck xato bersa — `npm ci`, keyin qayta.
2. Siz "ha" desangiz: shu buyruq `--apply` bilan.
3. Ochiq tablar va eski bookmark'lar "Sessiya eskirgan" ko'rsatadi — ofisni `cpanel-office` havolasi orqali qayta oching (egasi tokeni).
4. `cpanel-office` log/health integratsiyasi (system-architect, `docs/ops.md` "Reliz C: cpanel-office integratsiyasi") shu reliz bilan birga yangilanadi.
5. Brauzer konsolida CSP xatosi chiqsa — QA'ga yozing; vaqtincha `OFFICE_CSP=report` (TBD).
6. Orqaga qaytarish: `tools/deploy.sh --rollback <zaxira> --apply`. Reliz B serveri tokenni talab qilmaydi, cookie qolsa ham zarari yo'q.
