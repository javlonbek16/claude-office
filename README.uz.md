# Claude Office

**Claude Code agentlari jamoasi uchun 3D ofis.** Har bir xodim — o'z roli, stoli va terminali bor alohida Claude Code sessiyasi. Team-lead maqsadingizni oladi, uni vazifalarga bo'lib jamoaga beradi. Siz esa brauzerda ofis ishini kuzatasiz, ruxsat so'rovlariga javob berasiz va kerak bo'lsa aralashasiz.

[English](README.md) · [Roadmap](ROADMAP.md) · [Arxitektura](docs/architecture.md) · [Operator qo'llanmasi](docs/ops.md)

> **Holat:** erta bosqichdagi shaxsiy loyiha, open source'ga tayyorlanmoqda. Linux'da, bitta foydalanuvchi, lokal kompyuterda ishlaydi. API va o'rnatish qadamlari o'zgaradi. Litsenziya: **TBD** (hali tanlanmagan).

![Claude Office — ishlayotgan jamoa bilan 3D ofis](docs/assets/screenshot.png)

<!-- Placeholder: docs/assets/screenshot.png, demo.gif (frontend) va how-it-works.svg, session-lifecycle.svg, permission-flow.svg, architecture.svg (UI/UX) tayyorlanmoqda. Fayllar qo'shilgach havolalar o'zgarmaydi. -->

---

## Bu nima

- **Bitta xodim = bitta Claude Code sessiyasi.** Har bir rol (team-lead, system architect, project manager, business analyst, backend va frontend dasturchilar, QA, ma'lumotlar bazasi, xavfsizlik, UI/UX va h.k.) alohida tmux oynasida o'z interaktiv Claude Code sessiyasi sifatida ishlaydi. Har birining o'z rol ko'rsatmasi, modeli va asboblari bor.
- **Jamoani team-lead boshqaradi.** Siz team-lead bilan gaplashasiz. U maqsadni vazifalarga bo'ladi, hamkasblarga yuboradi, jarayonni kuzatadi va natijani tekshiradi. Xodimlar bir-biriga to'g'ridan-to'g'ri yozadi va yordamchi subagentlardan (coder, tester, reviewer, runner) foydalanadi.
- **Jamoa o'sishi mumkin.** Team-lead yangi rolni yoki band rolning ikkinchi nusxasini (masalan `backend-developer-2`) ishga oladi, keyin bo'shatadi.
- **Ofis — bu interfeys.** Brauzer ilovasi jamoani izometrik 3D xonada stollarda o'tirgan odamlar sifatida ko'rsatadi: kim ishlayapti, kim bo'sh, kim uxlayapti, kim sizni kutyapti. Odamni bossangiz, uning jonli terminali ochiladi: topshiriq yuborish, modelni almashtirish yoki ruxsat so'roviga javob berish mumkin.

![Demo](docs/assets/demo.gif)

## Qanday ishlaydi

![Qanday ishlaydi: siz → team-lead → jamoa → review/QA → natija](docs/assets/how-it-works.svg)

1. **Siz → team-lead.** Maqsadni team-lead'ga yozasiz (ofis UI'sida yoki uning terminalida).
2. **Team-lead → jamoa.** Team-lead ishni rejalaydi va vazifalarni hamkasblarga yuboradi. Har xodim o'z sessiyasida va o'z git worktree/branch'ida ishlaydi, shuning uchun parallel ishlar to'qnashmaydi.
3. **Review va QA.** Tayyor ish review'ga (architect / security / reviewer subagent) va QA'ga boradi. QA uni qabul mezonlari bo'yicha tekshiradi. Muammo bo'lsa ish muallifga qaytadi.
4. **Natija.** Team-lead hisobotlarni yig'ib, sizga qisqa xulosa beradi. Branch'larni kelishilgan mas'ul (masalan system architect) merge qiladi.

### Uxlash va uyg'onish

![Sessiya hayot sikli: ishlayapti → bo'sh → uxlayapti → xabar yoki topshiriq bilan uyg'onadi](docs/assets/session-lifecycle.svg)

Bo'sh turgan xodimlar RAM tejash uchun uxlaydi: Claude Code jarayoni yopiladi, stol va oyna esa qoladi (standart: 10 daqiqa bo'sh turgandan keyin, team-lead 30 daqiqadan keyin). Hamkasb xabar yuborsa yoki siz ofisdan topshiriq bersangiz, uxlab yotgan xodim o'zi uyg'onadi. Ofisda uxlayotgan odamning tagida holat halqasi bo'lmaydi.

### Ruxsatlar

![Ruxsat oqimi: terminaldagi dialog → ofisdagi karta → serverda qayta tekshiruv → tugma yuboriladi](docs/assets/permission-flow.svg)

Claude Code asbob ishlatishdan oldin ruxsat so'raydi. Ofis bu dialoglarni taniydi va tugmali karta qilib ko'rsatadi (**Ha / Ha, doim / Yo'q**), shuning uchun terminalni ochmasdan javob berish mumkin:

- Javob serverda tekshiriladi: dialog hali ekranda va o'zgarmagan bo'lishi kerak, aks holda u eskirgan deb rad etiladi (tugma bosilishi noto'g'ri joyga tushmaydi).
- "Ha, doim" uchun to'liq qoida ko'rsatilgan qo'shimcha tasdiq kerak.
- Papkaga ishonch dialoglari va "auto mode / accept edits" variantlari hech qachon tugma bo'lib chiqmaydi — ularga terminalda javob beriladi.
- Dialog aniq tanilmasa, tugmalar ko'rsatilmaydi (fail closed). Terminal orqali javob berish har doim mumkin.

Har bir javob urinishi audit logiga yoziladi (ekran matnisiz).

### Holat ranglari

| Odam tagidagi halqa | Ma'nosi |
|---|---|
| yashil | ishlayapti |
| amber | sizni kutyapti (ruxsat yoki savol) |
| ko'k (xira) | bo'sh: tugatdi, keyingi vazifaga tayyor |
| qizil | ofisdagi servis to'xtagan |
| yo'q | uxlayapti |

## Imkoniyatlar

- 3D izometrik ofis (three.js): animatsiyali personajlar, kamera boshqaruvi, faqat kerak bo'lganda chizish.
- Xodimlar ro'yxati e'tibor bo'yicha guruhlangan: *Sizni kutyapti → To'xtagan → Ishlayapti → Bo'sh → Servislar*.
- Xodim paneli: jonli terminal ko'zgusi (xterm.js), joriy ish, kontekst o'lchagichi, bugungi tokenlar, model almashtirish, topshiriq maydoni.
- Bildirishnomalar (ruxsat so'rovlari, tugagan ishlar) filtrlar bilan; bossangiz o'sha xodim ochiladi.
- Istalgan loyiha papkasi uchun yangi ofis ochish yoki oldingi suhbatni davom ettirish.
- Bir vaqtda bir nechta ofis (loyiha), har biri o'z tabida.
- Boshqalarga tanlangan ofislarni ko'rsatish uchun faqat ko'rish huquqli **mehmon rejimi**.
- Klaviatura: `1`–`9` xodimni ochadi, `[` ro'yxatni yig'adi, `Esc` yopadi, `Q`/`E` buradi, `+`/`−` yaqinlashtiradi, strelkalar/`WASD` suradi, `Home` kamerani boshiga qaytaradi.

## Talablar

- Linux (faqat shu platformada sinalgan), WebGL 2 qo'llaydigan brauzer.
- Node.js 22 (22 da ishlab chiqilgan va sinalgan; eski versiyalar sinalmagan), npm.
- tmux 3.x, Python 3.
- [Claude Code](https://docs.claude.com/en/docs/claude-code) CLI, akkauntga kirilgan.
- **Panel CLI** (`cpanel`, `cpanel-state`, `cpanel-office` va uxlatish/uyg'otish/ishga olish yordamchilari) hamda agentlarning rol ta'riflari.

> Panel CLI endi shu repoda: [`runner/cpanel/`](runner/cpanel). O'rnatish — `tools/install-cpanel.sh` (sukut bo'yicha dry-run: faqat `~/.local/bin` dan nimasi farqini ko'rsatadi; `--apply` fayllarni ko'chiradi va almashtirilgan har faylning sanali `.bak` nusxasini qoldiradi). Rol ko'rsatmalari **hali e'lon qilinmagan** — [ROADMAP.md](ROADMAP.md#4-open-source-release) ga qarang.

## O'rnatish va ishga tushirish

```bash
git clone https://github.com/javlonbek16/claude-office.git
cd claude-office
npm install
node server.js            # → http://127.0.0.1:7788/
```

Panel CLI o'rnatilgan bo'lsa, odatiy yo'l:

```bash
cpanel ~/path/to/project  # loyiha uchun jamoani ishga tushiradi (tmux)
cpanel-office             # kerak bo'lsa ofis serverini ko'taradi va brauzerda ochadi
cpanel-office status | restart | stop
```

Foydali sozlamalar (muhit o'zgaruvchilari; to'liq ro'yxat — [docs/ops.md](docs/ops.md#2-muhit-ozgaruvchilari)):

| O'zgaruvchi | Standart | Ma'nosi |
|---|---|---|
| `OFFICE_PORT` | `7788` | HTTP/WebSocket porti |
| `OFFICE_OWNER_TOKEN` | o'chiq | `on` — brauzer `cpanel-office` bergan bir martalik kod bilan kirishi shart |
| `OFFICE_GUEST` | — | `1` — faqat ko'rish uchun mehmon serveri (`OFFICE_PASSWORD` kerak, ≥ 10 belgi) |
| `OFFICE_CSP` | `enforce` | Content-Security-Policy: `enforce`, `report` (faqat kuzatish) yoki `off` |
| `OFFICE_LOG_LEVEL` / `OFFICE_LOG_FORMAT` | `info` / `json` | Loglar |

Tiriklikni tekshirish: `curl -s http://127.0.0.1:7788/health` → `ok` (holat manbasi javob bermay qolsa `degraded` / `fail`).

### Mustaqil nusxa yig'ish

```bash
./build.sh /tmp/claude-office-build     # npm va internet kerak emas; papka qaytadan yaratiladi
OFFICE_PORT=7801 node /tmp/claude-office-build/server.js
```

Chiqish papkasi yangi, bo'sh yoki avvalgi `build.sh` chiqishi (ichida `.co-build` belgisi bor) bo'lishi kerak. Boshqa holatda exit 2 bilan rad etiladi. `/`, `$HOME` va uning ota papkalari, repo, uning ota papkalari va ichidagi papkalar (`dist/` dan tashqari) ham rad etiladi. Belgisiz eski build rad etilsa — yangi papka bering yoki eskisini o'zingiz o'chiring.

### Testlar

```bash
npm test               # server, WebSocket protokoli, brauzer tomoni yordamchilari va chegara testi
npm run test:arch      # faqat chegara testi: require/import grafi bog'liqlik qoidalariga qarshi
npm run test:deploy    # tools/deploy.sh qum qutida (~3 daq, og'ir — bir vaqtda bitta og'ir ish)
```

`npm test` `test/setup.js` ni yuklaydi: vaqtinchalik `HOME` va `tmux`, `cpanel-*` uchun `PATH` shim'lari — soxtasi unutilgan test haqiqiy ofisga tegmaydi, "tashqi buyruq chaqirildi" bilan yiqiladi. Umumiy yordamchilar (`sleep`, `until`, `tmpDir`, `listen0`) — `test/helpers/`.

QA vositalari (soxta ofisli sandbox, WebSocket zondi, CPU va FPS o'lchovlari) `tools/qa/` da.

## Arxitektura qisqacha

![Arxitektura](docs/assets/architecture.svg)

```
Brauzer                                  Node.js server (frameworksiz)             Kompyuter
┌──────────────────────────┐   WS v2    ┌──────────────────────────────┐        ┌──────────────────────┐
│ HTML UI (ro'yxat, panel, │ ◀────────▶ │ ws.js      protokol, marshrut│        │ tmux: ofisga bitta   │
│ bildirishnoma, oynalar)  │            │ state-poller ofisga 1 poll   │ ─────▶ │ sessiya, xodimga     │
│ store → UI va 3D sahna   │   HTTP     │ pane-mirror terminal capture │        │ bitta oyna           │
│ three.js sahna (kontrakt)│ ◀────────▶ │ actions    task/model/open   │        │ Claude Code sessiya  │
│ xterm.js terminal ko'zgu │            │ permission dialogni aniqlash │        │ holat CLI (JSON)     │
└──────────────────────────┘            │ auth/owner mehmon va egasi   │        └──────────────────────┘
                                        └──────────────────────────────┘
```

- **Server** (`server/`): kichik modullar, yagona bog'liqlik — `ws`. Kuzatilayotgan har ofis uchun bitta holat poll'i (band bo'lsa 1 s, bo'sh bo'lsa 2 s, ko'rinadigan klient bo'lmasa to'xtaydi). Holat faqat o'zgarganda yuboriladi. Terminal ko'zgusi `tmux capture-pane` orqali moslashuvchan interval bilan ishlaydi. Kiritish `tmux send-keys` bilan va faqat joriy ofis pane'lariga boradi.
- **Klient** (`public/src/`): native ES modullar + importmap, bundlersiz. Bir yo'nalishli oqim: WebSocket → store → UI va sahna. 3D sahna kichik API kontrakti ortidagi "qora quti".
- **Protokol:** versiyali WebSocket protokoli (G.2 relizidan v3: shaffof `agentId`/`serviceId` va capabilities; v2 va v1 klientlar ishlayveradi). Versiya ulanishda bir marta qotadi, har xabar sxema va capabilities siyosati bilan tekshiriladi. Ma'lumotnoma: [docs/protocol-v3.md](docs/protocol-v3.md), [docs/protocol-v2.md](docs/protocol-v2.md).
- Batafsil va qarorlar: [docs/architecture.md](docs/architecture.md).

## Xavfsizlik

Ofis kompyuteringizga kirish huquqi bor AI agent ishlayotgan terminallarga yoza oladi. Unga shell kabi munosabatda bo'ling.

- **Egasi rejimi faqat lokal.** Server `127.0.0.1` da ishlaydi va proxy sarlavhalari, begona `Host` yoki begona `Origin` bilan kelgan so'rovlarni rad etadi. **Egasi serverining oldiga hech qachon proxy, tunnel yoki port forward qo'ymang.**
- **Egasi tokeni (F.1 relizidan sukut bo'yicha yoqilgan):** brauzerga `cpanel-office` bergan bir martalik kod orqali olinadigan cookie kerak — localhost'dagi boshqa sayt yoki jarayon ulana olmaydi. `OFFICE_OWNER_TOKEN=off` faqat dev/QA uchun.
- **Mehmon rejimi** — alohida, faqat ko'rish uchun server: limitli parol bilan kirish, faqat siz ulashgan ofislar, terminal, yo'llar, buyruqlar va ruxsat dialoglari yo'q; har kirish va rad etish audit qilinadi.
- **Ruxsat javoblari** biror tugma yuborilishidan oldin serverda qayta tekshiriladi; ishonch dialoglari faqat terminal orqali.
- **Loglarga** token, cookie, parol, terminal matni, topshiriq matni va ruxsat prompt'i yozilmaydi.
- CSP sarlavhalari (standart — majburiy; `OFFICE_CSP=report` — kuzatish rejimi), har WebSocket kadrining qat'iy tekshiruvi.

Xavfsizlik tahlili: [docs/security-review.md](docs/security-review.md). Zaifliklar haqida yopiq xabar bering; aloqa ko'rsatilgan `SECURITY.md` ommaviy relizdan oldin qo'shiladi.

## Roadmap

Ko'proq skill'lar, ofis rejimlari (to'liq jamoa / faqat backend / faqat frontend / faqat DevOps), marketing, kontent, SMM, sotuv va HR ishlari uchun **biznes ofis**, va open source relizi. [ROADMAP.md](ROADMAP.md) ga qarang.

## Hissa qo'shish

Loyiha hali tashqi hissalar uchun ochiq emas. Ommaviy relizgacha:

- Ish feature branch'larda olib boriladi; `main` ga system architect merge qiladi.
- Kichik qadamlar, testlar bilan; refaktorda xulq o'zgarmaydi.
- Repoda sirlar, shaxsiy yo'llar, haqiqiy sessiya yoki kompaniya nomlari bo'lmasin.
- Merge so'rashdan oldin `npm test` ni ishga tushiring.

`CONTRIBUTING.md` open source relizi bilan qo'shiladi.

## Litsenziya

**TBD** — hali tanlanmagan.

Uchinchi tomon qismlari o'z litsenziyasida qoladi: three.js (MIT), xterm.js (MIT), ws (MIT), Office Worker personajlari — Tony Flanagan (CC BY 4.0, o'zgartirilgan — `public/models/ow/LICENSE.txt`), Quaternius personaj modellari va animatsiyalari (CC0), Inter va JetBrains Mono shriftlari (SIL OFL), Lucide ikonkalari (ISC). Asset'lar yonidagi `LICENSE.txt` / `README.md` fayllariga qarang.
