# Claude Office — Reliz C: nima o'zgardi

> 2026-12-03 · Javlonbek uchun qisqa sharh · Teg: `reliz-c` (qo'yilganda commit yoziladi) · **Qoralama**: server qismi

## Qisqacha

- Ofisni brauzerdan yopish mumkin: tasdiq bilan, band xodimlar haqida ogohlantirish bilan, shaxsiy ofis himoyalangan.
- Ofis endi faqat `cpanel-office` orqali ochiladi: egasi tokeni standart holatda yoqiq.
- Server o'z holatini aytadi: `/health` `ok` / `degraded` / `fail`, loglar JSON'da va aylantiriladi, mehmonlar harakati alohida faylga yoziladi.

## Interfeys (dizayner qo'shadi)

_Bu bo'limni ui-ux-designer to'ldiradi (ofisni yopish menyusi, sahna yorliqlari, yuklanish kartasi)._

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
- **Yangilangandan keyin:** eski ochiq tablar "Sessiya eskirgan" ko'rsatadi — ofisni `cpanel-office` orqali bir marta qayta oching.

### Kuzatuv (observability)

- **`/health`** poller holatini aytadi: `ok`, `degraded` (30 s dan beri holat olinmadi) yoki `fail` (120 s dan beri). Oddiy `/health` doim 200 qaytaradi, matnda holat.
  - `/health?full=1` (faqat egasi) — JSON: oxirgi muvaffaqiyatli so'rov, ketma-ket xatolar, `--serve` qayta ishga tushishlari, so'rov davomiyligi (oxirgi va p95), WS klientlar soni, xotira, event loop kechikishi. `fail` bo'lsa 503.
  - `cpanel-office start/restart` `ok` ni kutadi — endi bu haqiqiy tekshiruv.
- **Loglar** JSON formatda (`ts`, `level`, `mod`, `msg` + maydonlar). Daraja va format env bilan o'zgaradi. `OFFICE_LOG_FILE` berilsa server faylni o'zi yozadi va 5 MB da aylantiradi (3 ta nusxa). Parol, token va cookie logga tushmaydi.
- **Bildirishnomalar:** har yozuvda `office`, `kind`, `key`; servis to'xtasa (`running` → yo'q) xato bildirishnomasi keladi. Ruxsat dialogida `permission.since` — dialog qachon paydo bo'lgani.

### Xavfsizlik va barqarorlik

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

## Yangi sozlamalar (env)

| O'zgaruvchi | Standart | Nima uchun |
|---|---|---|
| `OFFICE_OWNER_TOKEN` | **yoqiq** (B'da o'chiq edi) | `off` — o'chiradi (tavsiya etilmaydi) |
| `OFFICE_CLOSE_CMD` | `cpanel-office` | Ofisni yopish buyrug'i |
| `OFFICE_STATE_SERVE_FIRST_MS` | 1500 | `--serve` birinchi javobini kutish, ms |
| `OFFICE_LOG_LEVEL` | `info` | `debug` / `info` / `warn` / `error` |
| `OFFICE_LOG_FORMAT` | `json` | `text` — odam o'qiydigan ko'rinish |
| `OFFICE_LOG_FILE` | yo'q | Server logini o'zi yozadigan fayl (aylantiriladi) |
| `OFFICE_LOG_MAX_BYTES` / `OFFICE_LOG_KEEP` | 5 MB / 3 | Aylantirish chegarasi va nusxalar soni |
| `OFFICE_GUEST_AUDIT` | `~/.cache/cpanel/guest-audit.jsonl` | Mehmon audit izi |

To'liq ro'yxat: `docs/ops.md`.

## Yangilash (migratsiya)

1. `tools/deploy.sh --ref reliz-c --dry-run --with-smoke --with-guest` — avval faqat tekshiruv.
2. Siz "ha" desangiz: shu buyruq `--apply` bilan.
3. Ochiq tablar "Sessiya eskirgan" ko'rsatadi — ofisni `cpanel-office` orqali qayta oching (egasi tokeni).
4. `cpanel-office` log/health integratsiyasi (system-architect, `docs/ops.md` "Reliz C: cpanel-office integratsiyasi") shu reliz bilan birga yangilanadi.
5. Orqaga qaytarish: `tools/deploy.sh --rollback <zaxira> --apply`. Reliz B serveri tokenni talab qilmaydi, cookie qolsa ham zarari yo'q.
