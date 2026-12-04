# Jonli nusxani yangilash: checklist

Kim uchun: team-lead (bajartiradi), operator · Muallif: security-engineer · Sana: 2026-12-03

Jonli nusxa — `~/.local/share/claude-office`, port 7788 (`cpanel-office`). Mehmon serveri (7799, Funnel `/office`) ham shu papkadan ishlaydi. Yangilash faqat QA'dan o'tgan main commit bilan va **foydalanuvchi tasdig'i** bilan qilinadi. Foydalanuvchi ma'lumotlari (`~/.config/cpanel`, `~/.cache/cpanel`, `~/.claude`) jonli papkada emas, yangilash ularga tegmaydi.

`docs/ops.md` §7 dagi `./build.sh ~/.local/share/claude-office` ishlatilmasin: u jonli papkani zaxirasiz `rm -rf` qiladi. Build yarmida yiqilsa, qaytarib bo'lmaydi.

## 0. Oldindan

- [ ] Qaysi commit chiqayotgani yozib olinsin: `git -C ~/Desktop/claude-office log -1 --format='%h %s'`. QA va security sign-off shu commit uchun berilgan bo'lsin.
- [ ] `build.sh` `server/config.js` `THREE_FILES` dagi hamma faylni ko'chirsin. a991288 da 3 ta fayl yo'q (`meshopt_decoder`, `UnrealBloomPass`, `LuminosityHighPassShader`) — tuzatilmasa yangi 3D sahna o'rniga eski (legacy) sahna ochiladi — yangi sahna chiqishi kerak bo'lsa, avval tuzatilsin.
- [ ] Vaqt belgisi: `TS=$(date +%Y%m%d-%H%M)`
- [ ] **Majburiy (egasi tokeni standart yoqilgan reliz):** deploydan oldin jonli `cpanel-office` egasi tokenini qo'llab-quvvatlaydigan versiyada bo'lishi shart: `cpanel-office owner-token` buyrug'i mavjud va brauzerni `/owner/code` → `/#c=<kod>` orqali ochadi. Aks holda yangi server cookie'siz brauzerga faqat egasi sahifasini ("Ofisni cpanel-office orqali oching") beradi va ofisga kirib bo'lmaydi — deploy qilinmasin.
- [ ] Deploydan keyin ochiq turgan brauzer oynalari "Sessiya eskirgan" bannerini oladi (WS 403) — ularni yopib, `cpanel-office` orqali qayta oching. Foydalanuvchi oldindan ogohlantirilsin.
- [ ] Jonli muhitda `OFFICE_OWNER_TOKEN=off` berilmagan bo'lsin (`off` — faqat dev/QA).
- [ ] Jonli va mehmon serverlari `OFFICE_PROTECTED=<shaxsiy ofis nomi>` bilan ishga tushadi (`cpanel-office` start env'i, repodan tashqarida) — aks holda shaxsiy ofis server tomonidagi `personal` himoyasini yo'qotadi (`docs/ops.md` §2, §7).

## 1. Staging build

- [ ] `./build.sh /tmp/co-build-$TS`
- [ ] Dev fayllar build'da yo'q: `public/ui-dev*.html` va `public/src/ui3/dev/` bo'lmasligi kerak (fixture'larda lokal yo'llar bor).
- [ ] Test, fixture, `tools/`, `docs/`, `.playwright-mcp`, `*.map`, `*.jsonl` yo'q.

## 2. Staging smoke (7801+ port, sandbox bilan)

- [ ] `tools/qa/sandbox.sh up` (sandbox band bo'lsa, egasidan so'rang), `eval "$(tools/qa/sandbox.sh env)"`, `OFFICE_PORT=7802 node /tmp/co-build-$TS/server.js &`
- [ ] `curl -s 127.0.0.1:7802/health` → `ok`
- [ ] `curl -s -o /dev/null -w '%{http_code}' -H 'Host: evil.test:7802' 127.0.0.1:7802/` → 403. `-H 'X-Forwarded-For: 1.2.3.4'` → 403
- [ ] `THREE_FILES` dagi har bir `/vendor/three/<kalit>` → 200 (hech biri 404 emas)
- [ ] Brauzerda `http://127.0.0.1:7802/` ni oching: sandbox ofisi va 3D sahna ochiladi, konsolda 404/modul xatosi yo'q. Egasi tokeni yoqilgan: sandbox HOME'da token fayli o'zi yaratiladi (`$HOME/.config/cpanel/office-owner.token`, sandbox env'dagi `HOME`), cookie'siz egasi sahifasi chiqadi — kirish uchun QA vositasi (`tools/qa/owner.js` `ownerGoto`) yoki `X-Office-Token` bilan `/owner/code` → `/#c=<kod>`. QA vositalari `X-Office-Token` ni o'zi yuboradi. `tools/deploy.sh --with-smoke` WS tekshiruviga sandbox tokenini o'zi qo'shadi.
- [ ] Serverni to'xtating, `tools/qa/sandbox.sh down` bajaring.

## 3. Almashtirish

Jonli server ishlayotganda papkani almashtirish xavfsiz (Linux'da ochiq fayllar saqlanadi), lekin almashtirish restart bilan birga bajarilsin.

```
cp -a /tmp/co-build-$TS ~/.local/share/claude-office.new-$TS \
 && mv ~/.local/share/claude-office ~/.local/share/claude-office.bak-$TS \
 && mv ~/.local/share/claude-office.new-$TS ~/.local/share/claude-office
```

- [ ] Zaxira mavjud: `ls -d ~/.local/share/claude-office.bak-$TS`

## 4. Restart

- [ ] `cpanel-office restart`, keyin `cpanel-office status` → "Ishlayapti"
- [ ] Mehmon ishlayotgan edimi: `cpanel-office guest status`. Ishlayotgan bo'lsa, `cpanel-office guest start` bilan qayta ishga tushiring (eski kod bilan qolmasin).
- [ ] Skript bilan: `tools/deploy.sh ... --with-guest` buni o'zi qiladi — `~/.cache/claude-office-guest.json` dagi ofislar va `--show-branch` bilan `guest start`, keyin pid/127.0.0.1/`GET /`/`/health` tekshiruvi (rollback'da ham); ishlamayotgan mehmon ishga tushirilmaydi.

## 5. Jonli tekshiruv

- [ ] `curl -s 127.0.0.1:7788/health` → `ok`
- [ ] Host-guard: `curl -s -o /dev/null -w '%{http_code}' -H 'Host: evil.test:7788' 127.0.0.1:7788/` → 403. `-H 'X-Forwarded-For: 1.2.3.4'` → 403. `-H 'Tailscale-Funnel-Request: ?1'` → 403
- [ ] Brauzer: `cpanel-office` (egasi sahifasi emas, ofis ochilishi kerak — kod orqali kirish ishladi). **Bitta** ofis ochilsin, agentlar va 3D sahna ko'rinsin, drawer'da bitta agent ekrani ochilsin. **Hech narsa yozmang** va raqam tugmalarini bosmang.
- [ ] Log: `tail -20 ~/.cache/claude-office.log` — `Error`/`TypeError` yo'q.
- [ ] Mehmon yoqilgan bo'lsa:
  - `curl -s -o /dev/null -w '%{http_code}' 127.0.0.1:7799/` → 200 (login sahifasi);
  - noto'g'ri parol → 401;
  - `tailscale funnel status` da `/office` faqat mehmon server ishlayotganda bor.
- [ ] Natija va commit hash team-lead'ga yozilsin.

## 6. Rollback (bitta buyruq)

Biror tekshiruv o'tmasa:

```
cpanel-office stop; mv ~/.local/share/claude-office ~/.local/share/claude-office.failed-$TS && mv ~/.local/share/claude-office.bak-$TS ~/.local/share/claude-office && cpanel-office start
```

Mehmon ishlayotgan bo'lsa, keyin `cpanel-office guest start`. Muvaffaqiyatsiz nusxa (`.failed-$TS`) tahlil uchun qoladi.

## 7. Tozalash

- [ ] Yangi nusxa bir kun muammosiz ishlagach: `rm -rf ~/.local/share/claude-office.bak-$TS /tmp/co-build-$TS`. Oxirgi bitta zaxira qolsin.
