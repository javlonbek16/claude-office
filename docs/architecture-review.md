# Arxitektura va clean-code auditi, maqsadli arxitektura

Muallif: system-architect · Sana: 2026-12-03 · Baza: `main` 0822a59 (Reliz C nomzodi, Reliz D hali yo'q)
Holat: **audit tayyor; refactor rejasi va maqsadli arxitektura — taklif** (loyiha egasi tasdig'idan keyin `docs/adr.md` ga).

Avvalgi hujjatlar: `docs/architecture.md` (Phase 0 auditi va sahna/protokol kontraktlari), `server/README.md` (server modullari xaritasi), `docs/protocol-v2.md` (WS protokoli). Bu hujjat ularni takrorlamaydi, faqat hozirgi kodni baholaydi va keyingi yo'lni belgilaydi.

---

## 0. Qisqacha

1. **Asos sog'lom.** Serverda bog'liqlik sikli yo'q, sof modullar (`security`, `permission`, `state-poller`, `ws-validate`) qoidaga amal qiladi, tashqi chaqiruvlar factory orqali beriladi va testlanadi. Klientda UI three.js'ni import qilmaydi, sahna store/ws'ni bilmaydi. Server modullarining deyarli hammasida test bor.
2. **Eng katta muammo — kengaytirish va ko'chirish.** Rollar, ofis nomi qoidasi (`cp-` prefiksi), shaxsiy ofis nomi, `cpanel-*` buyruqlari, `~/.cache/cpanel` kabi yo'llar va kompaniya logotipi kodda yozilgan. Yangi rol qo'shish uchun klientda 4 ta fayl o'zgaradi. Yangi ofis turi uchun serverda 6 ta fayl o'zgaradi. Repo cpanel'siz ishlamaydi.
3. **Takroriy manbalar.** Rol qisqa nomlari jadvali 3 joyda va qiymatlari har xil. Ofis nomi regex'i 6 faylda. Fayl aylantirish (rotation) 3 xil, xavfsizlik xususiyatlari ham har xil. `ui3` `core` dagi yordamchilarni nusxalagan.
4. **Katta funksiyalar.** `ws.js createRouter` (230 qator), `state-poller.js createPoller` (431), `scene/new.js createScene` (570), `ui3/permit.js mountPermit` (415). Har yangi WS xabar turi `ws.js` ni tahrirlashni talab qiladi.
5. **Test infratuzilmasi.** `npm test` yo'q. 4 ta to'plam alohida buyruq bilan ishga tushadi. Yordamchilar ko'p nusxada, ~80 ta `sleep` asosidagi kutish bor. `ui3/*` (~3300 qator), `main.js` va sahnaning katta qismi avtomatik testsiz.
6. **Open source to'siqlari.** Kod, test, fixture va hujjatlarda shaxsiy yo'llar, ism va kompaniya nomi bor (§3.4). LICENSE va 3-tomon asset'lar ro'yxati yo'q.
7. **Maqsadli arxitektura (§7).** Bitta repo va bitta paket qoladi, mikroservis yo'q. Chegaralar katalog darajasida chiziladi: `domain` (hech narsaga bog'liq emas), `runtime` adapteri (hozir tmux+cpanel), `server` (API+WS), `web` (UI va sahna alohida), `catalog` (rol/skill/ofis shabloni ma'lumotlari). Chegaralarni bitta test qo'riqlaydi. Paketlarga bo'lish keyinroq, ikkinchi runtime yoki ikkinchi iste'molchi paydo bo'lganda.
8. **Birinchi refactor bosqichlari (§8, P1).** R0 — test buyrug'i va chegara testi. R1 — ofis nomlash qoidasi bitta modulda. R2 — runtime adapter chegarasi (cpanel/tmux bitta joyda). R3 — rol katalogi (klient). Bularning hammasida xatti-harakat o'zgarmaydi.

9. **Repo'dan tashqaridagi qismlar (§7.5).** Panel CLI (`cpanel*`), rol ta'riflari va hook'lar repo'da yo'q, toza klonda ofis ko'rinmaydi. Generic qismlar repo'ga ko'chadi (`runner/`, `catalog/`). Shaxsiy va kompaniya qoidalari tashqi overlay'da qoladi.
10. **Mahsulot modeli (§7.6).** Kelajakda yopiq control plane va mijoz noutbukidagi yupqa runner (outbound WS). R2 dagi runtime porti aynan runner ⇄ server chegarasi sifatida loyihalanadi: xabarlar serializatsiya qilinadi, transport keyin almashtiriladi.

Ustuvorlik: **P1** — kengaytirishni to'sadi yoki haqiqiy xato xavfi bor. **P2** — saqlash va o'zgartirish qiyin. Faqat open source'ga tegishli tozalash ham P2 (repo private; team-lead, 2026-12-03), lekin **yangi kod bu qoidaga darhol amal qiladi**. **P3** — kosmetika.

---

## 1. Usul va qamrov

- O'qildi: `server/*.js`, `server.js`, `build.sh`, `public/src/**`, `public/index.html`, `tools/**`, `test/**`, `package.json` va mavjud `docs/`. Qatorlar `grep -n` bilan tekshirildi. Eng muhim topilmalarni SA kodda o'zi qayta tekshirdi: S-01…S-04, S-10, C-01, C-09, C-14, T-13.
- Testlar ishga tushirilmadi (noutbuk umumiy). Funksiya uzunliklari qavslar bo'yicha taxminiy hisoblangan (±3 qator).
- `public/src/scene/legacy/*` (2865 qator) ADR-0016 bo'yicha olib tashlanadi, shuning uchun faqat qisqa baholandi.
- Reliz D (`reliz-d`: `scene/characters/*`, `scene/props/*`) hozir o'zgaryapti. Ularga tegadigan topilmalar Reliz D merge qilingandan keyin qayta tekshiriladi.

---

## 2. Hozirgi tuzilma

### 2.1 Server: bog'liqlik grafi (faqat ichki `require`)

- `index` → hamma modul. U yagona yig'ish nuqtasi (117 qator) va me'yorida.
- `ws` → config, security, log, ws-validate, guest-audit, office-close. `office-close` faqat bitta konstanta uchun olinadi.
- `auth` → config, security, log, guest-audit. `owner` → security, log. `http` → security.
- `actions`, `pane-mirror`, `office-close` → exec (+config). `permission-wire` → exec, permission, security, log.
- `notifs`, `sessions`, `state-source` → config (+log). `state-serve`, `guest-share`, `guest-audit`, `service-watch`, `config` → log.
- Barg modullar: `security`, `permission`, `state-poller`, `ws-validate`, `health`, `log`, `exec`.

Xulosa: sikl yo'q. `log` va `config` — cho'kish nuqtalari. `server/README.md` qoidalari asosan bajarilgan. Asosiy "god-module" — `ws.js`: unda marshrutlash, `close_office` oqimi, permission natijalari va notif broadcast birga turadi.

### 2.2 Klient: import grafi (katalog darajasida)

- `main.js` → core (6), net, scene/index, ui3 (13), ui (2).
- `ui3` → faqat ui3. `core` dan import yo'q: yordamchilar nusxalangan.
- `ui` → core va ui3. `ui/labels.js` `ui3/util` va `ui3/strings` ni oladi.
- `net` → core. `core` mustaqil. `scene` mustaqil: `scene/index.js` ↔ `scene/legacy/adapter.js` bundan mustasno.

Xulosa: yuqori qatlamlar toza (UI ↛ three.js, scene ↛ store/ws). Stage 3 tugallanmagan. `ui3` aslida asosiy UI, `ui/` da esa 2 ta qoldiq fayl turibdi.

### 2.3 Testlar bugun qanday ishga tushadi

`node --test test/server`, `node --test test/protocol`, `node --test test/client`, `node --test test/deploy` (~2 daqiqa, yuk < 14 ni kutadi). Har to'plamda bir xil `index.js` yuklagich bor. Runner — `node:test`. `package.json` da faqat `start` bor.

---

## 3. Topilmalar

Ustun "Kim" — bajaradigan rol. "Xavf" — topilma tuzatilmasa nima bo'ladi.

### 3.1 Server

| ID | Fayl:qator | Muammo | Taklif | Xavf | P | Kim |
|---|---|---|---|---|---|---|
| S-01 | `server/office-close.js:11`, `server/ws.js:216` | Shaxsiy ofis nomi literal sifatida yozilgan va 2 joyda tekshiriladi | `config` da himoyalangan ofislar ro'yxati (`OFFICE_PROTECTED`, standart bo'sh), tekshiruv bitta funksiyada | Boshqa foydalanuvchi himoyalanmaydi, shaxsiy nom open source'ga ketadi (`tools/deploy.sh:226` da ham — oss-readiness P3) | P1 (R1 bilan birga) | backend |
| S-02 | `config.js:27`, `guest-share.js:15`, `guest-audit.js:21`, `office-close.js:9`, `ws-validate.js:13`, `state-source.js:166` | `cp-` prefiksi va ofis nomi regex'i 6 faylda nusxalangan | Bitta barg modul `office-name.js`: `OFFICE_PREFIX`, `isOfficeName()`, `OFFICE_NAME_RE` | Yangi ofis turi yoki prefiks = 6 ta tahrir, bittasi unutiladi | P1 | backend |
| S-03 | `state-source.js:202`, `actions.js:66` | `slice(3)` 3 belgili `cp-` prefiksini nazarda tutadi | `officeRepo(name)` (`office-name.js` ichida) | Prefiks o'zgarsa sessiya kaliti jim noto'g'ri bo'ladi | P1 | backend |
| S-04 | `actions.js:94,105,129`, `pane-mirror.js:59`, `config.js:91,94` | `cpanel-wake`, `cpanel-sessions`, `cpanel`, `cpanel-view` kodda yozilgan. Faqat `STATE_CMD` va `CLOSE_CMD` sozlanadi | Runtime adapteri (§7.2): barcha tashqi buyruqlar bitta modulda, nomlari config'da | Repo cpanel'siz ishlamaydi, boshqa backend qo'yib bo'lmaydi | P1 | backend |
| S-05 | `config.js:81,87,90`, `guest-audit.js:16`, `permission-wire.js:83`, `guest-share.js:14`, `config.js:11` | Ma'lumot yo'llari (`~/.cache/cpanel`, `~/.config/cpanel`, `~/.claude`) 5 faylda, har biri `os.homedir()` ni o'zi chaqiradi. `config.js:11` global `PATH` ni o'zgartiradi | Barcha yo'llar `config` da `DATA_DIR`/`CONFIG_DIR` dan hosil qilinadi. `PATH` o'zgartirish o'rniga buyruqlarning to'liq yo'li config'da beriladi | Sandbox'dan yo'l "qochadi", yo'l mantiqi takrorlanadi | P1 | backend |
| S-06 | `state-source.js:18` | `cpanel-state` matn/JSON maydonlari shartnomasi parser ichida yashirin, versiyasiz | Shartnoma — runtime adapterining chiqish turi (`OfficeSnapshot`, §7.2), JSON sxema bilan | Yangi maydon yoki ofis turi parser va `guestView` ni sindiradi | P2 | backend |
| S-07 | `auth.js:51-76` | `guestView` allowlist'i to'g'ri, lekin `auth.js` ichida turadi. U yerda o'zbekcha matn (`"ruxsat kutyapti"`) bor. Yangi maydon allowlist'dan o'tmasa, testda xato chiqmaydi | `guest-view.js` sof modul + holat sxemasining har maydoni "mehmonga: ha/yo'q" deb belgilanganini tekshiradigan test | Sxema o'zgarganda mehmonga ma'lumot sizishi | P1 | security |
| S-08 | `state-poller.js:45`, `permission.js:385` | Standart log chiqishi — `console.warn`. U `log.js` redaksiyasini chetlab o'tadi | Standart no-op yoki parametr majburiy | `index.js` uzatishni unutsa, redaksiyasiz log chiqadi | P3 | backend |
| S-09 | `log.js:56-60`, `guest-audit.js:80-90`, `permission-wire.js:84-95` | Fayl aylantirish 3 xil yozilgan. Xavfsizlik xususiyatlari (0600, O_NOFOLLOW) faqat bittasida bor | Umumiy barg yordamchi: `jsonl-writer.js` (aylantirish + xavfsiz ochish) | Xususiyatlar ajralib ketadi | P1 | security + backend |
| S-10 | `permission-wire.js:84-95` | Permission audit fayli O_NOFOLLOW'siz yoziladi. `statSync/rename` xatosi yutiladi | S-09 dagi writer'ga o'tkazish | Katalogdagi symlink audit yozuvini boshqa faylga burishi mumkin | P1 | security |
| S-11 | `notifs.js:36-217`, `guest-share.js`, `actions.js:20`, `owner.js:107` | Fayl o'qish, JSONL tail va mtime keshi har modulda alohida yozilgan | `jsonl-tail.js`, `json-file-cache.js` | Bitta o'quvchida tuzatilgan xato boshqasida qoladi | P2 | backend |
| S-12 | `auth.js:119`, `ws.js:350` | Ikkita token-bucket inline yozilgan | `token-bucket.js` | Matematika ajralib ketadi | P2 | backend |
| S-13 | `actions.js:20` | Buzilgan `models.json` da `catch {}` jim qoladi, keyingi saqlash boshqa rollarning sozlamalarini o'chiradi | Ogohlantirish va ustidan yozishdan oldin zaxira | Rol modeli sozlamalari jim yo'qoladi | P2 | backend |
| S-14 | `notifs.js:62`, `sessions.js:26`, `state-source.js:225`, `ws.js:268` | Bo'sh `catch {}`: parse xatosi, buzilgan sessiya fayli, ofis yig'ilmay qolishi izsiz yo'qoladi (~25 ta `catch` ning qolganlari tozalash uchun, ular me'yorida) | Shu 4 joyda kamida `warn` (cheklangan chastota bilan) | Ofis UI'dan izsiz yo'qoladi | P2 | backend |
| S-15 | `actions.js:122-135` | `open` WS yo'lida sinxron fs ishlaydi. `spawn("cpanel")` da timeout yo'q, stdout/stderr cheksiz yig'iladi | Asinxron fs, kill taymeri, bufer chegarasi | Qotib qolgan jarayon va xotira sizishi | P2 | backend |
| S-16 | `ws.js:205-270`, `actions.js:123` | Xato kadrlari har xil: `err` ba'zan kod (`"guest"`, `"stale"`), ba'zan o'zbekcha matn (`"noma'lum model"`, `"papka topilmadi: <dir>"`). Foydalanuvchi yo'li qaytariladi | Faqat xato kodlari (lug'at `protocol-v2.md` §5 da), matnni UI tanlaydi | Klient matnga qarab tarmoqlanadi, i18n imkonsiz | P2 | backend + frontend |
| S-17 | `ws.js:47-335` | `createRouter` 230 qator, ~15 bog'liqlik ustidagi bitta closure. `close_office` va `answer_permission` mantiqi `ws.js` ichida | `server/handlers/<tur>.js` + nom bo'yicha registry. Router faqat validatsiya, mehmon filtri va dispatch qiladi | Har yangi xabar turi `ws.js` ni tahrirlaydi, merge to'qnashuvi | P1 | backend |
| S-18 | `state-poller.js:36-467` | Bitta 431 qatorli factory, ichida 112 qatorli `poll` | Bo'lish: klientlar reyestri / tik rejalashtirgich / dedupe + mehmon JSON | Review qiyin, har yangi funksiya xavfni oshiradi | P2 | backend |
| S-19 | `ws.js:13,16,18,279`, `pane-mirror.js:9-10`, `auth.js:11-14,187`, `permission-wire.js:84` | Sozlanadigan raqamlar (interval, limit, TTL) `config.js` dan tashqarida | Sozlanadiganlari `config` ga (env bilan), qolgani nomli konstanta | Sozlama ikki joyda | P3 | backend |
| S-20 | `index.js:36-75` | Signal/chiqish bloklari deyarli bir xil, o'chirish tartibi yashirin | Bitta `shutdown(sig)`, tartibli ro'yxat | Yangi resurs tozalanmay qoladi | P3 | backend |
| S-21 | protokol nomlari | Kadr nomlarida ikki uslub aralash: `model-result`, `close-result` (kebab) va `close_office`, `answer_permission` (snake) | `protocol-v2.md` da uslub qoidasi. Keyingi versiyada alias bilan bir xillashtirish | Klientda xato, hissa qo'shuvchiga chalkash | P3 | backend |
| S-22 | `ws-validate.js:12` | Protokol `pane` ni tmux formatida (`^%\d+$`) talab qiladi. Bu runtime tafsiloti protokolga sizib chiqqan | v3 da shaffof `agentId` (§7.3). v2 da regex runtime adapteriga ko'chadi | tmux'siz runtime protokolni buzadi | P2 | backend |
| S-23 | `permission.js` (butun modul) | Claude Code dialogini pane matnidan aniqlash — bitta runtime'ning (Claude Code TUI tmux'da) xususiyati | `runtime/tmux-cpanel/` ichiga ko'chadi. Domain'da faqat `Permission` modeli qoladi | SDK yoki remote runtime tuzilgan hodisalar beradi, matn parseri u yerda ortiqcha | P2 | backend |

### 3.2 Klient

| ID | Fayl:qator | Muammo | Taklif | Xavf | P | Kim |
|---|---|---|---|---|---|---|
| C-01 | `core/roles.js:19-23`, `ui3/util.js:20-24`, `ui3/strings.js:18-34` | Rol → qisqa nom jadvali 3 joyda va qiymatlari farq qiladi (`sys-arch` / `architect`, `tech-art` / `artist`). Izohda "bir xil" deb yozilgan | Bitta rol katalogi (§7.2 `catalog/roles`): `id`, `short`, `tag`, `initials`, `color`, `look`, `lead`. Ikki xil qisqa nom ikki alohida maydon bo'ladi | Ajralish allaqachon bor. Yangi rol = 4+ fayl | P1 | frontend |
| C-02 | `ui3/util.js:5-16`, `core/format.js:2-12` | `fmtTok`, `officeName` nusxalangan | `ui3` `core/format.js` dan oladi, nusxalar o'chiriladi | Formatlash ajraladi | P2 | frontend |
| C-03 | `core/format.js:19-24`, `ui3/dom.js:9` | Ikki DOM quruvchi (`el` va `h`) | `h` qoladi, `ui/*` unga o'tadi | Ikki uslub | P3 | frontend |
| C-04 | `ui/labels.js:11-12,26`, `ui3/permit.js:60` | `ui/` `ui3/` dan import qiladi. `TOOLS` to'plami 2 joyda | Stage 3 ni tugatish: bitta `ui/`, bitta `TOOLS` | Qatlamlar chalkash, to'plamlar ajraladi | P2 | frontend |
| C-05 | `ui3/dev/{store,bus,ws,actions}.js`, `ui3/dev/fixtures.js` | `public/` ichida `core` ning soxta nusxalari (~320 qator) | Harness haqiqiy `core/*` ni soxta WebSocket bilan ishlatadi. `dev/` `public/` dan chiqadi | Soxta API haqiqiysidan uzoqlashadi | P2 | frontend + QA |
| C-06 | `scene/new.js:355` | Sahna UI klass nomlarini so'raydi (`.l3-tag`, `.co-label__chip`). Bu §3.4 kontraktidan tashqarida | Hujjatlashgan atribut (`data-collide`) yoki `opts.labelCollideSelector` | CSS klassi o'zgarsa to'qnashuv jim buziladi | P2 | technical-artist |
| C-07 | `scene/index.js:14`, `scene/new.js:84-85`, `ui3/loading.js:75-76` | `opts.roles` va `progress` hodisasi §3.4 kontraktida yo'q | Kontraktga qo'shiladi. `opts.roles` → `opts.catalog` (C-01) | Kontrakt va kod mos emas | P3 | technical-artist + SA |
| C-08 | `scene/characters/looks.js:4-17` | `LOOK` 12 ta rol nomini kodda biladi | Ko'rinish katalogdan, noma'lum rol uchun hash fallback (bor: `looks.js:31-45`). **Reliz D merge qilingandan keyin** | Yangi rolga o'z ko'rinishi kodsiz berilmaydi | P1 | technical-artist |
| C-09 | `scene/characters/looks.js:50`, `scene/characters/agents.js:103` | Rahbar = `"team-lead"` kodda yozilgan | Katalogda `lead: true` | Boshqa ofis turida boshqa rol rahbar bo'la olmaydi | P2 | technical-artist |
| C-10 | `core/roles.js:4-8` | `TMUX_COLORS` — tmux rang nomlari jadvali. Noma'lum rang kulrang bo'ladi | Rang katalogda hex bo'ladi. Server runtime adapteri orqali hex beradi | Runtime tafsiloti UI'da | P2 | frontend |
| C-11 | `core/roles.js:11-14,28` | `HELPER_COLORS` muayyan subagent nomlariga bog'langan. `MODEL_LIST` kodda yozilgan | Katalog: `helpers`, `models` | Boshqa foydalanuvchining subagent/modellari boshqacha | P1 | frontend |
| C-12 | `core/format.js:11`, `ui3/util.js:16` | `officeName()` `cp-` ni kesadi | Server `hello` da ofis prefiksini (yoki tayyor `title`) beradi | Prefikssiz ofislar to'liq nom bilan ko'rinadi | P1 | frontend |
| C-13 | `scene/world/textures.js:112` | Devordagi logotip matni — kompaniya nomi, kodda | `opts.brand` (katalog/config), standart — mahsulot nomi | Open source'da kompaniya brendi, har skrinshot/GIF'da ko'rinadi (legacy `office3d.js:725` da ham; oss-readiness P1) | P2 | technical-artist |
| C-14 | `core/actions.js:27,47,54,154`, `main.js:64,119`, `ui/terminal.js:44,50`, `ui3/permit.js:17` | O'zbekcha UI matnlari `strings.js` dan tashqarida. `permit.js` da o'zining `STR` lug'ati bor | Bitta `strings` moduli: til bo'yicha obyekt + `t(key)` | i18n qayta yozishsiz bo'lmaydi | P1 | frontend + ui-ux |
| C-15 | `core/format.js:16`, `ui3/util.js:13` | Lokal: sanalar `uz-UZ`, sonlar `ru-RU` | Lokal config'dan yoki `navigator.language` | Aralash formatlar | P3 | frontend |
| C-16 | `ui3/hints.js:9`, `ui3/modal-open.js:9,17,25`, `core/prefs.js:8` | `localStorage` kalitlari tarqoq, `modal-open` `prefs` ni chetlab o'tadi | Hammasi `core/prefs.js` orqali | Ikki saqlash yo'li | P2 | frontend |
| C-17 | `net/ws.js:60-83,122,135` | `apply()` kadr shakliga ishonadi (`try` yo'q). `onerror` va parse xatolari yutiladi | `protocol.js` da hello/state/notif-add uchun shakl tekshiruvi, debug flag bilan log | Buzuq kadr `dispatch` ni yiqitadi | P2 | frontend |
| C-18 | `main.js:96-117` | Store → sahna snapshot mantiqi va hotkey'lar kompozitsiya faylida turadi, testsiz | `core/scene-bridge.js` (unit test) va `ui3/keys.js` | `main.js` testsiz o'sadi | P2 | frontend |
| C-19 | `ui3/attention.js:123`, `hints.js:229`, `hud.js:154`, `rackmenu.js:110`, `notify.js:185`, `roster.js:313`, `guestcard.js:95`, `topbar.js` | ~20 ta `document.addEventListener` capture fazada, Esc ustuvorligi qo'lda boshqariladi | Markaziy `keys.js`: ustuvorlik steki | Overlay'lar orasida Esc tartibi xatolari | P2 | frontend + ui-ux |
| C-20 | `ui/labels.js:26`, `ui3/permit.js:60` | Vosita nomlari (`Bash`, `Edit`…) va `mcp__` prefiksi Claude Code'ga xos | Runtime/katalog ro'yxati | Boshqa agent CLI'lari bilan ishlamaydi | P3 | frontend |
| C-21 | `core/actions.js:27` | Maslahat matni muayyan rol nomini (`runner`) nazarda tutadi | `strings` ga, umumiy matn | Boshqa ofis turida noto'g'ri maslahat | P3 | frontend |
| C-22 | `ui3/permit.js:117` (415), `ui3/roster.js:11` (327), `ui3/sheet.js:16` (320), `ui3/hints.js:31` (253), `ui3/topbar.js:8` (240), `ui3/modal-open.js:30` (238) | `mount` funksiyalarida holat, DOM va hodisalar bitta closure'da | Sof holat/hisob qismi alohida (unit test) + ko'rinish | Test yozib bo'lmaydi | P2 | frontend |
| C-23 | `scene/new.js:44-613` | `createScene` 570 qator: loop, yorliq to'qnashuvi (~350-440), picking, sifat | `scene/labels.js`, `scene/picking.js`, `scene/loop.js`, kontrakt o'zgarmaydi | O'zgartirish eng xavfli fayl | P2 | technical-artist |
| C-24 | `scene/index.js:2-3,55,79-83`, `scene/legacy/*` | Legacy sahna va adapter — 2865 qator. U `LOOK`, `hashStr`, rol jadvallarini ham takrorlaydi | ADR-0016 shartlari bajarilgach `docs/tasks/legacy-removal.md` | O'lik kod, takroriy jadvallar | P2 | frontend / TA |

### 3.3 Tools va testlar

| ID | Fayl:qator | Muammo | Taklif | Xavf | P | Kim |
|---|---|---|---|---|---|---|
| T-01 | `package.json:6-8` | `test`, `lint`, `engines` yo'q | `test` (server+protocol+client), `test:deploy`, `engines.node >=22` | Yangi odam testni topa olmaydi, CI qo'yib bo'lmaydi | P1 | QA / devops |
| T-02 | `test/*/index.js` | 4 ta bir xil yuklagich | `node --test "test/{server,protocol,client}/**/*.test.js"` (Node 22 glob) yoki bitta skript | Kichik | P2 | QA |
| T-03 | `test/server/poller.test.js` (40 `sleep`), `guest-offices.test.js` (20) va boshqalar | Vaqtga bog'liq kutishlar | `mock.timers` yoki umumiy `until()` | Yuk ostida beqaror, sekin | P2 | QA |
| T-04 | `test/deploy/harness.js:15-16,48` | Belgilangan portlar 7811-7830: avval tekshiriladi, keyin tinglanadi (poyga) | Port 0 bilan bog'lab, portni qaytarib o'qish | Parallel ishda beqaror | P2 | QA |
| T-05 | `test/deploy/harness.js:109,279`, `test/server/owner.test.js:138`, `guest-audit.test.js:414` | `/tmp/...` qattiq yozilgan | `os.tmpdir()` | macOS/Windows, umumiy /tmp | P3 | QA |
| T-06 | test yordamchilari (§3.5) | `sleep`, `until`, temp katalog, soxta exec/close/ws-klient ko'p nusxada | `test/helpers/` | Har to'plamda boshqacha timeout | P2 | QA |
| T-07 | `tools/deploy.sh:33-35,50` | Jonli katalog, portlar, `cpanel-office` standart qiymat sifatida qattiq yozilgan (`DEPLOY_*` override bor) | Bitta `deploy.env` namunasi, standartlar hujjatda | Boshqa mashinada ishlamaydi | P2 | devops |
| T-08 | `tools/deploy.sh:3-27` | Fayl boshida 25 qatorli tergov yozuvi bor, unda shaxsiy yo'llar ham uchraydi | `docs/ops.md` ga, sarlavhada faqat qisqa usage | Open source to'sig'i | P2 | devops |
| T-09 | `tools/deploy.sh:403` (~65), `:565` (~82) | `stage_smoke`, `deploy` uzun | Qadamlarga bo'lish (build, test, swap, restart, verify) | O'zgartirish xavfli | P2 | devops |
| T-10 | `tools/qa/sandbox.sh:43,59-172` | 12 rol bash massivida. `mk_home` ~113 qator, ichida python shim bor | Rollar katalogdan. Shim'lar `tools/qa/shims/` ga | Yangi rol = skript tahriri | P1 | QA |
| T-11 | `build.sh:4-7` | `set -eu` (pipefail yo'q), tekshirilmagan `$1` bilan `rm -rf "$out"` | `set -euo pipefail`, bo'sh, `/`, `$HOME` va manba katalogni rad etish | Xato argument ma'lumotni o'chiradi | P1 (fix) | devops |
| T-12 | `build.sh:21`, `tools/deploy.sh:433` | `THREE_FILES` ni `node -e` bilan o'qish 2 joyda takrorlangan (manba bitta — to'g'ri) | `tools/three-files.cjs` | Kichik | P3 | devops |
| T-13 | `tools/assets/src/*`, ildiz | 3-tomon asset'lari (Kenney CC0, three.js, xterm, shriftlar OFL) uchun NOTICE yo'q. LICENSE yo'q | `THIRD_PARTY.md` + LICENSE (tanlov — loyiha egasida; oss-readiness L1: to'siq yo'q) | Open source huquqiy to'siq | P2 | security |
| T-14 | `test/fixtures/permission/*.txt`, `public/src/ui3/dev/*fixtures.js`, `ui3/dev/harness.js:74` | Fixture'larda haqiqiy shaxsiy yo'llar va repo nomlari bor | Neytral demo nomlar va `/home/user/project`; ichki repo nomlari va task-trekker kalitlari ham (oss-readiness P1/P4) | Open source to'sig'i | P2 | QA + frontend |
| T-16 | `tools/deploy.sh:417` | `eval "$envline"` — sandbox chiqishi eval qilinadi (oss-readiness S4) | `KEY=VALUE` qatorlarini tekshirib `export` | Ochiq kodda xavfli naqsh | P2 | devops |
| T-17 | `package.json`, build manbasi | `fix-ws-dos` dan keyin lock'da ws 8.23.1, lekin asosiy checkout'ning `node_modules` ida 8.22.2 qolgan. `build.sh` ws'ni `node_modules` dan nusxalaydi | buildcheck/deploy preflight: build'dagi paket versiyalari lock bilan bir xil bo'lmasa exit 1 | Xavfsizlik fix'i jonli nusxaga tushmay qoladi | P1 (fix) | backend |
| T-15 | `.gitignore` | `.playwright-mcp/` bor. `docs/production/screenshots` va `design/mockup` dagi rasmlarda shaxsiy ma'lumot bo'lishi mumkin (tekshirilmagan) | security auditida rasmlarni ko'rib chiqish | Open source to'sig'i | P2 | security |

### 3.4 Open source to'siqlari (grep, 2026-12-03)

Qidiruv: shaxsiy ism, foydalanuvchi nomi va kompaniya nomi (katta-kichik harfsiz). `node_modules`, `vendor`, `models` hisobga olinmadi. Ro'yxat qator-baqator tekshirilmagan, shuning uchun noto'g'ri mosliklar bo'lishi mumkin. To'liq audit — security-engineer (`docs/oss-readiness.md`).

- **Kod:** `server/office-close.js`, `server/ws.js` (S-01), `server/auth.js`, `server/permission.js`, `server/guest-share.js`, `server/security.js` (bu ikkisida so'z tasodifan mos kelgan, haqiqiy to'siq emas), `public/src/scene/world/textures.js` (C-13), `scene/legacy/office3d.js`, `ui3/permit.js`, `ui3/dev/*` (T-14), `tools/deploy.sh` (T-08), `tools/qa/measure.js`.
- **Testlar:** `test/server/close-office.test.js` (6), `security.test.js` (4), `http.test.js` (3), `test/client/pure.test.js` (3), `guest-limits.test.js`, `test/protocol/schemas.test.js`, `test/deploy/*`.
- **Hujjatlar va dizayn:** `docs/security-review.md`, `docs/architecture.md`, `docs/tasks/*`, `docs/qa/*`, `docs/release-notes-*`, `docs/protocol-v2.md`, `docs/ops.md`, `server/README.md`, `design/*` (10 ta fayl).
- **To'liq ro'yxat:** `docs/oss-readiness.md` (security-engineer, 2026-12-03): secret topilmadi; kompaniya izlari (logotip, ichki repo/ofis nomlari, task-trekker kaliti), 44 skrinshot, uy katalogi yo'llari (13 fayl) va hostname, commit metadata. Ustuvorlik — P2 (repo private).
- **Git tarixi:** commit xabarlari va eski fayl versiyalari ham ochiladi. Repo ochilishidan oldin tarixni tozalash yoki yangi tarix bilan boshlash — loyiha egasi qarori (§9).
- **Til:** kod izohlari, log, test nomlari va hujjatlar o'zbekcha. Til siyosati §9 da.

### 3.5 Takroriy kod (umumiy ro'yxat)

| Nima | Qayerda | Bitta joy |
|---|---|---|
| Rol qisqa nomlari | `core/roles.js`, `ui3/util.js`, `ui3/strings.js` (+ legacy) | `catalog/roles` |
| Rol ko'rinishi, rahbar | `scene/characters/looks.js`, `agents.js` (+ legacy) | `catalog/roles` |
| Ofis nomi qoidasi | serverda 6 fayl, klientda 2 fayl | `domain/office-name` |
| Fayl aylantirish / JSONL yozish | `log.js`, `guest-audit.js`, `permission-wire.js` | `server/lib/jsonl-writer.js` |
| JSON/JSONL o'qish va kesh | `notifs.js`, `guest-share.js`, `actions.js`, `owner.js` | `server/lib/` |
| Token-bucket | `auth.js`, `ws.js` | `server/lib/token-bucket.js` |
| `fmtTok`, `officeName` | `core/format.js`, `ui3/util.js` | `core/format.js` |
| Vosita nomlari `TOOLS` | `ui/labels.js`, `ui3/permit.js` | katalog / bitta modul |
| Test: `sleep`, `until`, temp katalog, soxta exec/spawn/close, WS klient, `fakeLogin`, `listen(0)` | `test/server/*`, `test/protocol/harness.js`, `test/deploy/harness.js` | `test/helpers/` |

---

## 4. Katta fayl va funksiyalar

Server: `createPoller` 431 (`state-poller.js:36`), `createStateServe` 279 (`state-serve.js:25`), `createRouter` 230 (`ws.js:47`, ichida `handle` 89), `createNotifs` 182, `createMirror` 139, `createActions` 134, `createOwner` 132, `createAuth` 122, `createGuestAudit` 120, `poll` 112 (`state-poller.js:153`), `attachWs` 103 (`ws.js:286`).

Factory closure'larning uzunligi qisman tuzilmaga bog'liq. Haqiqiy xavf `poll`, `handle`, `attachWs` da.

Klient: `createScene` 570 (`scene/new.js:44`), `mountPermit` 415, `roster.mount` 327, `sheet.mount` 320, `hints.mount` 253, `topbar.mount` 240, `modal-open.mount` 238, `createAgents` 224 (`scene/characters/agents.js:24`), `notify.mount` 210. `public/styles/components.css` — 916 qatorli bitta fayl.

Tools: `tools/deploy.sh` 670 qator (`stage_smoke` ~65, `deploy` ~82), `tools/qa/chaos.cjs` 755, `tools/qa/sandbox.sh` (`mk_home` ~113).

Qoida (CLAUDE.md): yangi funksiya ≤ 60 qator. Mavjudlari faqat refactor bosqichida bo'linadi, shu funksiyaga tegadigan ish paytida emas.

---

## 5. Test qamrovi

- **Server:** hamma modulda kamida bitta test bor. Istisnolar: `sessions.js` (1 s kesh, buzilgan JSON, subagent topish — testsiz), `index.js` (yig'ish; `process-handlers.test.js` uni to'g'ridan `require` qiladimi, tekshirilmagan). Tasdiqlanmagan tarmoqlar: `actions open` (spawn, yo'llar), model almashtirish timeout'i, `OFFICE_PERMISSION_AUDIT` aylantirish.
- **Protokol:** `test/protocol` sxemalari haqiqiy modullar bilan solishtiriladi. Bu yaxshi.
- **Klient:** test bor: `core/*` (store, actions, bus, prefs, roles, format, demo), `net/ws.js`, `ui/labels.js` sof qismi, `scene/render/{camera,controls-map,label-prio}.js`, `scene/fx/scale.js`. Testsiz: `main.js`, butun `ui3/*` (~3300 qator; faqat qo'lda ishlatiladigan `ui3/dev` harness bor), `ui/terminal.js`, `scene/new.js`, `scene/index.js` (fallback ham), `scene/characters/*` (`looks.js` sof funksiya bo'lsa ham), `scene/world/*`, `scene/props/*`.
- **Deploy:** `test/deploy` sandbox'da (`--print-config` bilan tekshiriladi). Bu yaxshi.
- **Global qo'riqchi yo'q.** Unit test soxtasi unutilsa, test haqiqiy tmux yoki `cpanel-state` ni chaqira oladi. Taklif: umumiy test setup'i `PATH` ni bo'sh shim katalogiga qaratadi va `OFFICE_*` ni tekshiradi (R0).

---

## 6. Kengaytirish nuqtalari (bugun → kerak)

| Qo'shiladigan narsa | Bugun nima o'zgaradi | Kerakli chegara |
|---|---|---|
| Yangi rol (rang, ko'rinish, yorliq) | Klient: `core/roles.js`, `ui3/util.js`, `ui3/strings.js`, `scene/characters/looks.js`. `tools/qa/sandbox.sh`. Tashqi: cpanel (`@role`, `@color`). Noma'lum rol baribir ishlaydi (kulrang, hash ko'rinish) | `catalog/roles.json` — klient va sahna faqat shundan oladi |
| Yangi skill yoki subagent ko'rsatkichi | `core/roles.js HELPER_COLORS`, `scene/fx/indicators.js` (glif), `ui/labels.js`/`ui3/permit.js` (vosita nomlari). Serverda skill bilimi yo'q — bu yaxshi | `catalog/helpers.json`, `catalog/tools.json` |
| Yangi ofis turi (faqat backend / frontend / devops) | Serverda 6 fayl (prefiks), shaxsiy ofis literal, buyruqlar. Klient: `officeName`. Sahnada ofis turi tushunchasi yo'q (layout umumiy: 4 kishilik pod + rahbar) | `catalog/office-types/<id>.json`: rollar tarkibi, layout, yoqilgan funksiyalar |
| Biznes ofis (kod bo'lmagan ishlar) | UI'da dasturchiga xos tushunchalar qattiq: git branch, servislar raki, terminal, vosita nomlari, token. Rol ko'rinishi va jihozlar dasturchiga mo'ljallangan | Ofis turidagi `features` (`terminal`, `services`, `branch`, `permissions`) + katalog bo'yicha jihozlar |
| Yangi WS amali | `ws.js` router tahriri + `ws-validate` + doc + test | `server/handlers/` registry (S-17) + ADR-0006 qoidasi |

---

## 7. Maqsadli arxitektura

Talab (loyiha egasi, 2026-12-03): kod faqat shu mashinada ishlash uchun yozilmaydi, loyiha keyinroq kengroq qismlarga bo'linadi. Maqsad — chegaralar hozirdan to'g'ri bo'lishi va bo'lish keyinroq arzon bo'lishi. Hozir kerak bo'lmagan mikroservislar qilinmaydi.

### 7.1 Lokal mashinaga bog'liq joylar va abstraksiya

| Bog'liqlik | Hozir qayerda | Abstraksiya (port / config) |
|---|---|---|
| Agent sessiyalari = tmux pane'lar | `exec.js`, `pane-mirror.js`, `state-source.js`, `permission*.js`, `actions.js`; protokolda `pane: %N` | **`AgentRuntime` porti** (§7.2). Hozirgi implementatsiya `runtime/tmux-cpanel`. Protokolda shaffof `agentId` (v3) |
| cpanel skriptlari (`cpanel-state`, `-wake`, `-sessions`, `-view`, `cpanel`, `cpanel-office`) | `actions.js`, `pane-mirror.js`, `config.js`, `office-close.js`, `tools/deploy.sh` | Faqat `runtime/tmux-cpanel` ichida. Buyruq nomlari va yo'llari runtime config'ida |
| Holat formati (`cpanel-state` JSON/matn) | `state-source.js`, `auth.js guestView` | Domain turi `OfficeSnapshot` (versiyali JSON sxema). Adapter tarjima qiladi |
| Claude Code TUI matnini parse qilish (permission dialogi) | `permission.js` | Runtime ichida. Domain'da `PermissionRequest {id, type, prompt, options[]}` |
| Uy katalogidagi yo'llar (`~/.claude`, `~/.cache/cpanel`, `~/.config/cpanel`), `PATH` o'zgartirish | `config.js`, `guest-audit.js`, `permission-wire.js`, `guest-share.js`, `sessions.js` | `config`: `DATA_DIR`, `CONFIG_DIR`, `runtime.*`. Modul o'zi `homedir()` chaqirmaydi |
| Ofis nomi `cp-*`, shaxsiy ofis | server 6 fayl, klient 2 fayl | `domain/office-name` + config (`prefix`, `protected[]`) |
| Bitta foydalanuvchi: egasi = localhost + token, mehmon = alohida jarayon | `security.js`, `owner.js`, `auth.js`, `ws.js` | **`AccessPolicy` porti**: `who(req)` → `{principal, role: owner|guest}`, `can(principal, action, office)`. Hozirgi implementatsiya o'zgarmaydi (lokal + token + mehmon paroli) |
| Holat xotirada, bitta jarayon | `state-poller.js`, `notifs.js` | Hozircha yetarli. Hosted variantda `EventSource` porti (§7.3); hozir o'zgarmaydi |
| Linux'ga xos joylar: `fs.watch`, `/tmp`, bash skriptlar, Tailscale Funnel | `notifs.js`, test/tools, `tools/deploy.sh`, ops hujjatlari | Kodda: `os.tmpdir()`, `fs.watch` + poll fallback (bor). Ops: Funnel faqat hujjatda, kodda yo'q. Deploy skripti — "lokal o'rnatish" usullaridan biri, ilova kodi emas |
| Brend, rol, model va subagent ro'yxatlari | klient (C-01, C-11, C-13) | `catalog/*` + config |

### 7.2 Qismlar, chegaralar va bog'liqlik yo'nalishi

**Bo'lish usulini tanlash:**

| Variant | Plyus | Minus |
|---|---|---|
| **A. Bitta repo, bitta paket, katalog chegaralari + chegara testi** | Build, deploy va oflayn o'rnatish o'zgarmaydi. Bugun boshlasa bo'ladi. Keyin paketga ajratish = katalogni ko'chirish | Chegarani faqat test qo'riqlaydi |
| B. npm workspaces monorepo hozirdan (`packages/*`) | Chegaralar paket darajasida qat'iy | `build.sh`, `deploy.sh`, importmap, oflayn o'rnatish qayta yoziladi. Hozir ikkinchi iste'molchi yo'q |
| C. Alohida repolar / servislar | Mustaqil reliz | Ortiqcha murakkablik, protokol va versiyalar sinxronizatsiyasi, kichik jamoa uchun og'ir |

**Taklif — A.** B ga o'tish shartlari: ikkinchi runtime (masalan remote/cloud), alohida CLI paketi yoki hosted server paydo bo'lishi. O'shanda kataloglar `packages/` ga ko'chiriladi, kod o'zgarmaydi.

**Qismlar (maqsadli kataloglar):**

```
domain/        sof model va qoidalar: Office, Agent, Role, Task, PermissionRequest, OfficeSnapshot,
               office-name qoidalari, holat mashinasi (busy|waiting|idle|off). I/O yo'q, bog'liqlik yo'q.
               ESM; server uni require(esm) bilan oladi (Node 22.12+).
catalog/       faqat ma'lumot (JSON + JSON Schema): roles, helpers, tools, models, office-types, brand.
               Domain sxemasi bilan tekshiriladi. Foydalanuvchi o'z katalogi bilan ustidan yozadi (config).
runtime/       AgentRuntime porti implementatsiyalari. Hozir: runtime/tmux-cpanel/ (exec, tmux, cpanel-*,
               Claude Code TUI parseri). Keyin: remote, sdk. Faqat domain'ga bog'liq.
server/        HTTP + WS: protokol (versiyali), handlers/ registry, AccessPolicy, poller, notifs, audit.
               domain + runtime portiga bog'liq, muayyan runtime'ga emas (index.js tanlaydi).
web/           (hozir public/src) core (store, bus, net) → ui; scene — alohida modul, faqat §3.4 kontrakti.
               domain'ga (sof qoidalar) va catalog'ga bog'liq, server kodiga emas — faqat protokolga.
cli/           (kelajak) ofis ochish/yopish, deploy; server API yoki runtime orqali.
```

**Bog'liqlik qoidalari** (chegara testi tekshiradi):
- `domain` hech narsani import qilmaydi (Node built-in ham yo'q).
- `catalog` — faqat ma'lumot.
- `runtime/*` → `domain`. `server` → `domain` + runtime **porti**. Muayyan adapterni faqat `server/index.js` tanlaydi.
- `web/core` → `domain`, `catalog` (yuklangan ma'lumot sifatida). `web/ui` → `web/core`. `web/scene` → faqat kontrakt turlari va three.js. `web/ui` ↛ `web/scene` ichki modullari.
- Server ↔ web — faqat protokol (`docs/protocol-v2.md`, keyin v3).

**Asosiy kontraktlar:**

1. `AgentRuntime` (server ichidagi port). Hozirgi `actions`, `pane-mirror`, `state-source`, `office-close`, `permission-wire` chaqiruvlari shu metodlarga tushadi:
   - `listOffices()`, `snapshot(offices)` → `OfficeSnapshot[]`
   - `capture(agentId, opts)`, `sendInput(agentId, data)`, `scroll`, `fit`
   - `wake(agentId)`, `sendTask(agentId, text)`, `setModel(agentId, model)`
   - `openOffice(dir, opts)`, `closeOffice(office, {force})`, `listConversations(dir)`
   - `detectPermission(agentId)`, `answerPermission(agentId, id, choice)`
   - `capabilities` → `{mirror, input, permissions, services, branch}`. UI qaysi panelni ko'rsatishni shundan biladi.
2. `AccessPolicy`: `who(req)`, `can(principal, action, office)`. Hozir: owner/guest. Keyin: foydalanuvchilar va jamoalar.
3. Protokol: `hello {v, capabilities, catalogVersion, officePrefix?}`. Yangi maydonlar faqat ixtiyoriy (ADR-0006). Buzadigan o'zgarish = v3 + server ikkala versiyani bir muddat qo'llab-quvvatlaydi.
4. Katalog: `GET /catalog.json` (server yig'ib beradi: repo standarti + foydalanuvchi qoplamasi). Klient bootstrap'da oladi, sahnaga `opts.catalog`.

### 7.3 Kengayish ssenariylari

| Ssenariy | Bugun nima to'sadi | Nima o'zgarishi kerak |
|---|---|---|
| **Ofis rejimlari** (to'liq / faqat backend / faqat frontend / faqat devops) | Rollar tarkibi cpanel'da va kodda. Ofis turi tushunchasi yo'q. Layout bitta | `catalog/office-types/*.json` (rollar, layout varianti, `features`). Ofisni ochish tanlangan shablonni runtime'ga beradi. Ofis turi `OfficeSnapshot.type` da keladi. Sahna layout'ni turdan oladi. Kod o'zgarmaydi |
| **Biznes ofis** (marketolog, SMM, savdo, HR; kod bo'lmagan ishlar) | UI dasturchiga xos: terminal, git branch, servislar raki, vosita nomlari (`Bash/Edit`), token. Ko'rinish va jihozlar dasturchiga mo'ljallangan. O'zbekcha matnlar kod ichida | `features` bo'yicha panellarni yoqish/o'chirish (capabilities + office-type). Rol katalogida biznes rollar (rang, ko'rinish, jihoz: monitor o'rniga planshet/telefon — Reliz D anchor'lari orqali). i18n (C-14). Vazifa/natija modeli (`Task`, artefakt havolasi) domain'da — terminalga bog'lanmasdan |
| **Ko'p foydalanuvchi / hosted** | Xavfsizlik modeli "faqat localhost + bitta egasi". Runtime shu mashinadagi tmux. Holat bitta jarayon xotirasida. Fayl yo'llari uy katalogida | `AccessPolicy` ning yangi implementatsiyasi (login, jamoa, ofis egaligi). Remote `AgentRuntime` (agent boshqa mashinada yoki konteynerda; server bilan protokol orqali). `agentId` shaffof (v3). Holat va notif uchun `EventSource` porti (hozir xotira, keyin navbat). Bu bosqich alohida loyiha qarori va security-engineer ko'rigi bilan |
| **Plaginlar** | Kengaytirish faqat kodni tahrirlash orqali | 1-qadam: ma'lumot plaginlari (katalog qoplamasi: rollar, skill'lar, ofis turlari, brend). 2-qadam: kod plaginlari faqat aniq nuqtalarda — server `handlers/` registry, runtime adapterlari, sahna props registry. Plagin API'si alohida ADR bilan. Hozir kod plagini yuklagichi qilinmaydi |

### 7.4 Migratsiya yo'li (strangler)

Ishlab turgan tizim har bosqichda ishlaydi. Har bosqich alohida branch, testlar bilan, xatti-harakat o'zgarmaydi (ADR-0025).

1. **Chegara qo'riqchisi** (R0): `test/arch/boundaries.test.js` — `require`/`import` grafidan qoidalarni tekshiradi (§7.2). Boshida hozirgi holat "ruxsat etilgan istisnolar" ro'yxatiga kiritiladi. Ro'yxat faqat qisqarishi mumkin.
2. **Domain urug'i** (R1): ofis nomi qoidalari `domain/office-name` ga, server va klient ikkalasi undan oladi.
3. **Runtime porti** (R2): `server/runtime/tmux-cpanel/` — mavjud kod **ko'chiriladi**, qayta yozilmaydi. Server modullari exec/tmux o'rniga portni chaqiradi. Kontrakt testi soxta runtime bilan.
4. **Katalog** (R3, R5): rollar → klient. Keyin helpers, models, brand. Keyin office-types.
5. **Handlers registry** (R4): `ws.js` dan handler'lar chiqariladi.
6. **Tashqi qismlarni repo'ga olish** (E1–E3, §7.5): cpanel skriptlari `runner/` ga, generic rollar `catalog/` ga, overlay mexanizmi.
7. **Runner jarayoni** (§7.6): runtime porti alohida jarayonga chiqariladi. Avval lokal (unix socket / localhost WS), keyin outbound WS orqali control plane'ga.
8. **Protokol v3** (keyinroq, alohida ADR): `agentId`, `capabilities`. v2 bilan parallel.
9. **Paketlarga ajratish** (B varianti) — faqat §7.2 shartlari bajarilganda.

### 7.5 Repo'dan tashqaridagi qismlar: panel CLI, rol ta'riflari, hook'lar

Bugun claude-office repo'sida faqat UI va server bor. Quyidagilar repo'dan tashqarida yashaydi, shuning uchun toza klonda ofis ko'rinmaydi:

| Qism | Hozir | Ichida nima bor |
|---|---|---|
| Panel CLI | `~/.local/bin/cpanel*` (bash + Python): `cpanel`, `cpanel-state`, `cpanel-office`, `cpanel-nap/zzz/wake`, `cpanel-hire/fire`, `cpanel-srv`, `cpanel-sessions`, `cpanel-view`, `cpanel-lib`, hook skripti | Ofisni tmux'da ochish/yopish, holat, uxlash/uyg'onish, ishga olish, servislar, bildirishnomalar |
| Rol ta'riflari | `~/.claude/agents/*.md` | Rol prompt'lari. Ularda kompaniyaga xos qoidalar ham bor (task-trekker, kod hosting, ichki tizimlar) |
| Hook'lar va sozlamalar | `~/.claude/settings.json`, `~/.claude/hooks/*` | Bildirishnoma, xavfsizlik qo'riqchilari |
| Ma'lumot | `~/.cache/cpanel/*.jsonl`, `~/.config/cpanel/*` | Bildirishnomalar, audit, modellar, egasi tokeni |

**Nima repo'ga ko'chadi (generic):**
- `runner/` — panel CLI funksiyasi. Bu §7.2 dagi `runtime/tmux-cpanel` ning amaldagi tomoni: ofis hayot sikli, holat, uxlash/uyg'onish, ishga olish, servislar, hook skripti. Unda kompaniya yoki shaxsiy nom bo'lmaydi.
- `catalog/roles/<id>.md` + `catalog/roles.json` — generic rol prompt'lari va metadata (rang, ko'rinish, `lead`, standart model, ruxsat etilgan vositalar). Kompaniya vositalari (task-trekker, chat, kod hosting) ixtiyoriy integratsiya skill'lari sifatida turadi, standart holatda o'chiq.
- `catalog/skills/`, `catalog/office-types/` — skill'lar va ofis shablonlari (§7.3).
- `catalog/hooks/` — hook shablonlari. O'rnatish ularni foydalanuvchi roziligi bilan ulaydi.

**Nima tashqarida qoladi (overlay):**
- Overlay katalogi — `$CLAUDE_OFFICE_HOME` (standart `~/.config/claude-office/`). Unda: `config.json` (portlar, himoyalangan ofislar, brend, buyruq yo'llari), `roles/<id>.md` (rolni kengaytirish yoki almashtirish), `catalog/` (qo'shimcha rollar, skill'lar, ofis turlari).
- Birlashtirish qoidasi: `id` bir xil bo'lsa, overlay ustun. Rol fayli boshida `extends: <id>` bo'lsa, generic prompt'ga overlay bo'limlari qo'shiladi, shunda generic qism ham yangilanib boradi. Natijani bitta generator yig'adi (`~/.claude/agents/*.md` ga, kelib chiqish belgisi bilan). Bu fayllar qo'lda tahrirlanmaydi.
- Kompaniya qoidalari (task-trekker, KPI, ichki tizimlar) faqat kompaniyaning o'z overlay repo'sida turadi. Shaxsiy sozlamalar — foydalanuvchining overlay'ida.

**O'rnatish oqimi (maqsad):**
1. `git clone` + `npm ci` (keyinroq paket menejeri orqali).
2. `claude-office init`: `tmux`, `claude` va Node versiyasini tekshiradi, config katalogini yaratadi. Hook'larni ulash va `~/.claude/agents` ga generatsiya qilish uchun aniq rozilik so'raydi. Mavjud fayllardan zaxira oladi.
3. `claude-office open <papka> [--mode backend]` — ofisni ochadi. Server ishlamayotgan bo'lsa, uni ishga tushiradi va brauzerni ochadi.
4. `claude-office doctor` — holatni va generic bilan overlay orasidagi farqlarni ko'rsatadi.

**Migratsiya (mavjud tizim ishlashda davom etadi):**
- **E1.** cpanel skriptlari repo'ga, `runner/bin/` ga o'zgarishsiz ko'chiriladi. Ularga sandbox testlari yoziladi (`tools/qa/sandbox.sh` shim'lari asosida). Shaxsiy nomlar config'ga chiqariladi. Keyin `~/.local/bin` dagi nusxalar repo'dagi fayllarga symlink bo'ladi — faqat loyiha egasi tasdig'i bilan va zaxira olingandan keyin. Egasi — SA (cpanel skriptlari egasi), sinov — QA.
- **E2.** Rol ta'riflari ikkiga bo'linadi: generic qism `catalog/roles/` ga, kompaniya va shaxsiy qism overlay'ga. Kontentni business-analyst va team-lead tayyorlaydi. security-engineer kompaniya nomlari generic qismga o'tmaganini tekshiradi.
- **E3.** Generator va `init`/`doctor`. Qabul sharti: generatsiya natijasi bugungi `~/.claude/agents` fayllari bilan baytma-bayt bir xil.
- **E4** (keyinroq). Python va bash qismlari bosqichma-bosqich Node'ga o'tkaziladi. CLI interfeysi va chiqish formatlari o'zgarmaydi, testlarda eski skriptlar natijasi namuna (oracle) sifatida ishlatiladi.
- Bu reja doirasida `~/.claude` va `~/.local/bin` dagi fayllar o'zgartirilmaydi. Har bir o'zgarish alohida tasdiq bilan qilinadi.

Bitta repo yoki ikkita? Taklif — **bitta repo** (`runner/`, `server/`, `web/`, `catalog/`, `domain/`). Sabab: protokol va katalog sxemasi bitta commit'da birga o'zgaradi, ikki repo bo'lsa versiyalarni sinxronlash kerak bo'ladi. Control plane (§7.6) alohida yopiq repo bo'lsa ham, `domain`, protokol va katalog sxemasini shu repo'dan versiyali paket sifatida oladi.

### 7.6 Mahsulot modeli: control plane + runner (loyiha egasining yo'nalishi, 2026-12-03)

**Model:**
- **Bizning server (control plane, yopiq kod):** admin panel (litsenziyalar, mijozlar), tariflar, hosted 3D ofis UI, rol/skill/ofis shablonlari katalogi, vazifa orkestratsiyasi.
- **Mijoz noutbuki:** rasmiy Claude Code va bizning yupqa **runner**imiz. Claude Code'ni mijoz o'zi o'rnatadi va o'z akkaunti bilan kiradi; biz kalit yoki obuna saqlamaymiz. Runner — hozirgi cpanel va `server/` ning lokal qismi. U serverga o'zi ulanadi (outbound WS) va litsenziya tokenisiz ishlamaydi. Mijozga to'liq kod o'rnatilmaydi.

**Hozirgi serverni ikkiga ajratish:**

| Runner'da qoladi (lokal, mashinaga yaqin) | Control plane'ga ketadi (hub) |
|---|---|
| holat manbai (`state-source`, `state-serve`); ofis hayot sikli (`actions`, `office-close`); ekranni capture qilish va kiritish (`pane-mirror`); permission'ni aniqlash va **javobdan oldin qayta tekshirish** (`permission`, `permission-wire`); bildirishnoma manbai (`notifs` fayl o'quvchisi); lokal audit; pane egaligini tekshirish (ikkinchi himoya qatlami) | brauzer WS (protokol v2/v3); autentifikatsiya va `AccessPolicy` (egasi, jamoa, mehmon); fan-out va dedupe (`state-poller` ning obunachi qismi); `guestView`; katalog; orkestratsiya; litsenziya; markaziy audit |

**Runner ⇄ server chegarasi va protokoli.** Bu R2 dagi `AgentRuntime` porti, faqat transporti tarmoq bo'ladi. Shuning uchun port hozirdanoq **xabar shaklida** loyihalanadi:
- Har chaqiruv serializatsiya qilinadigan buyruq: `{id, op, args}` → `{id, ok, result | err}`. Faqat JSON, callback yo'q.
- Hodisalar alohida oqimda keladi: `snapshot`/`delta` (OfficeSnapshot), `screen`, `permission`, `notif`.
- Buyruq nomlari va maydonlari hozirgi v2 klient xabarlaridan olinadi: `watch`, `fit`, `scroll`, `input`, `task`, `model`, `open`, `convos`, `answer_permission`, `close_office`. Ular xuddi shu `ws-validate` qoidalari bilan tekshiriladi, ya'ni protokol qaytadan o'ylab topilmaydi.
- Runner `hello {runnerId, version, capabilities, os}` bilan ulanadi. Autentifikatsiya — qurilma tokeni (litsenziyaga bog'langan, bekor qilinadi). Versiya `hello` da kelishiladi, v2 dagi kabi.
- Bosqichlar: hozir port in-process (oddiy funksiya chaqiruvi). Keyin xuddi shu xabarlar lokal transport orqali yuradi: runner alohida jarayon bo'ladi, bugungi lokal mahsulot ham shunday ishlaydi. Oxirida ular outbound WS orqali control plane'ga boradi. Har bosqichda bir xil kontrakt testi ishlaydi.

**Runner xavfsizligi** (dizayn talablari; security-engineer ko'rigi majburiy):
- Faqat outbound ulanish. Noutbukda tinglaydigan port yo'q.
- Buyruqlar ro'yxati qat'iy, ixtiyoriy exec yo'q.
- `open`/`convos` faqat foydalanuvchi tanlagan ildiz papkalarda ishlaydi.
- Pane egaligi va permission stale-guard runner'da qayta tekshiriladi: server buzilgan taqdirda ham boshqa pane'ga yozilmaydi.
- Lokal audit log, imzolangan yangilanishlar, bekor qilinadigan qurilma tokeni.
- Terminal ekranlari noutbukdan tashqariga chiqadi, bu maxfiylik masalasi. Ekran faqat kuzatilayotganda yuboriladi. Shifrlash va saqlamaslik siyosati alohida qaror bilan belgilanadi.

**Open source bilan munosabat** (variantlar, qaror — loyiha egasida):

| Variant | Plyus | Minus |
|---|---|---|
| A. Hammasi yopiq (runner ham) | Kod himoyalangan | Runner baribir mijozda: na kodni, na prompt'larni to'liq yashirib bo'ladi. Mijozning ishonchi past (noutbukda yopiq agent terminalga yozadi) |
| B. **Open core:** runner va lokal bir foydalanuvchili versiya (bugungi mahsulot) ochiq; control plane, admin, hosted UI, premium katalog va orkestratsiya yopiq | Runner xavfsizligini mijoz o'zi tekshira oladi. Hamjamiyat rol va skill qo'shadi. ADR-0021 ga mos | Lokal versiya pullik versiya bilan raqobatlashadi. Ochiq va yopiq qism chegarasini ushlab turish kerak |
| C. Hammasi ochiq + pullik hosted xizmat | Hamjamiyat uchun eng oddiy model | Qiymat faqat xizmatda, nusxalash oson |

Arxitektura uchala variantni ham ko'taradi, chunki chegaralar bir xil: `domain`, protokol va katalog sxemasi umumiy, runner va hub alohida. Tanlov faqat qaysi katalog qaysi repo'da va qaysi litsenziya bilan turishini belgilaydi.

**Arxitekturaga ta'sir qiladigan ochiq savollar** (biznes va huquqiy javob — loyiha egasida):
- Anthropic shartlari: obunani 3-tomon mahsuloti orqali ishlatish mumkinmi? Zaxira sifatida API key rejimi bo'lishi mumkin (u holda kalit mijozda qoladi, serverga bormaydi).
- Obuna limitlari va tariflar. Runner ularni qanday kuzatadi (bugungi token hisobi `cpanel-state` dan keladi)?
- Windows/Mac runner'da tmux yo'q. Variantlar: tmux (Linux/mac); PTY (`node-pty`/ConPTY); Claude Code'ning headless/SDK rejimi (tuzilgan hodisalar beradi va TUI parse qilish kerak bo'lmaydi, lekin interaktiv terminal tajribasi o'zgaradi). Runtime porti uchalasini ham ko'taradi.
- Rol prompt'lari noutbukka boradi va ularni to'liq yashirib bo'lmaydi. Mahsulot qiymati — orkestratsiya va doim yangilanib turadigan katalog.
- Litsenziya oflayn tekshirilsa, internet uzilganda runner qancha vaqt ishlaydi?
- Ko'p ijarachili hub: ijarachilarni ajratish, runner ulanishlarini gorizontal masshtablash (sticky). Bu faqat hosted bosqichda kerak, hozir emas.

---

## 8. Refactor rejasi

Har bosqich uchun umumiy shartlar: alohida branch va worktree; avval o'zgaradigan joyni qamraydigan test yoziladi yoki borligi ko'rsatiladi; keyin refactor; barcha to'plamlar (`npm test`) o'zgarishsiz o'tadi. Protokol, UI ko'rinishi va jonli xatti-harakat o'zgarmaydi. SA review qiladi va merge qiladi. Rollback — merge commit'ni `git revert` qilish.

Reliz C va D bilan to'qnashuv: R1, R2 va R4 serverda, R3 klientning `core`/`ui3` qismida ishlaydi. `scene/characters/*` va `scene/props/*` ga Reliz D merge qilinmaguncha tegilmaydi (C-08, C-09, C-13 kutadi).

### R0 — Test buyrug'i, umumiy yordamchilar, chegara testi (P1) · QA (+ backend)
- `package.json`: `test` (server+protocol+client), `test:deploy`, `test:arch`, `engines.node >=22.12`.
- `test/helpers/`: `sleep`, `until`, `tmpDir` (avtomatik tozalash), `listen0`. Faqat yangi testlar va R1–R4 tegadigan testlar ularga o'tadi. Ommaviy ko'chirish yo'q.
- Global qo'riqchi: test setup'i `PATH` boshiga "tashqi buyruq chaqirildi" deb yiqiladigan shim'larni qo'yadi (`tmux`, `cpanel-*`). Soxta unutilsa test yiqiladi, haqiqiy ofisga tegmaydi.
- `test/arch/boundaries.test.js`: server `require` grafi va klient import grafi, §7.2 qoidalari, istisnolar ro'yxati bilan.
- Qabul: `npm test` hammasini ishga tushiradi va yashil. Shim'lar bilan barcha mavjud testlar o'tadi (o'tmaganlari soxtasi unutilgan joylar, alohida tuzatiladi). Chegara testi hozirgi kodda istisnolar bilan yashil.

### R1 — Ofis nomlash qoidasi bitta joyda (P1: S-01, S-02, S-03, C-12 serverga oid qismi) · backend
- Yangi barg modul `server/office-name.js` (keyinroq `domain/` ga): `OFFICE_PREFIX` (config, standart `cp-`), `OFFICE_NAME_RE`, `isOfficeName()`, `officeRepo()`, `isProtected()` (`OFFICE_PROTECTED`, vergul bilan ajratilgan ro'yxat).
- 6 ta regex va 2 ta `slice(3)` shu modulga almashtiriladi. Shaxsiy ofis literali koddan va testlardan olib tashlanadi.
- Xatti-harakat saqlanishi: jonli muhitda `OFFICE_PROTECTED` shaxsiy ofis nomi bilan beriladi (deploy chek-listi va jonli ishga tushirish env'i, repo'dan tashqarida). Ikkinchi himoya qatlami ham bor: tashqi `close` buyrug'i shaxsiy ofisni o'zi rad etadi (`personal`).
- Testlar: `office-name.test.js` (prefiks, chegaralar, uzunlik 64, himoyalangan ro'yxat). Mavjud `close-office`, `guest-share`, `guest-audit`, `ws-validate`, `state-source`, `actions` testlari o'zgarishsiz o'tadi. Faqat literal nom neytral nomga almashadi.
- Qabul: serverda `"cp-` literali faqat `office-name.js` da qoladi (grep). `npm test` yashil. Sandbox smoke'da ofis ro'yxati, yopish va mehmon filtri avvalgidek ishlaydi.

### R2 — Runtime adapter chegarasi (P1: S-04, S-05; S-06/S-23 uchun zamin) · backend (+ security ko'rigi)
- Port **xabar shaklida** (§7.6): `call(op, args)` → `Promise<result>` faqat JSON argument va natijalar bilan, hodisalar `on(event)` oqimida. Keyinchalik shu port runner ⇄ server chegarasi bo'ladi, transport almashadi, kontrakt qolaveradi.
- `server/runtime/tmux-cpanel/index.js`: `createTmuxCpanelRuntime(config)` §7.2 dagi metodlar bilan. Mavjud `exec.js`, `pane-mirror` ops, `state-source`, `actions` ichidagi `cpanel-*`/tmux chaqiruvlari shu yerga **ko'chiriladi**. Mantiq o'zgarmaydi.
- `config`: `runtime.commands` (`OFFICE_CMD_STATE`, `_WAKE`, `_SESSIONS`, `_VIEW`, `_OPEN`, `_CLOSE`; standartlar hozirgi nomlar), `DATA_DIR`/`CONFIG_DIR`. Barcha yo'llar shulardan hosil qilinadi. Modullarda `os.homedir()` qolmaydi.
- `index.js` runtime'ni yaratadi va modullarga beradi. Modullar adapterni `require` qilmaydi.
- Testlar: `runtime-contract.test.js` — soxta runtime va haqiqiy adapter (soxta exec bilan) bir xil kontrakt testidan o'tadi. Mavjud server testlari o'zgarishsiz.
- Qabul: `server/` da `cpanel` va `tmux` so'zlari faqat `runtime/tmux-cpanel/` va `config.js` da (grep). Chegara testida `server/* ↛ runtime/tmux-cpanel` (index.js'dan tashqari). `test/deploy` va sandbox smoke yashil. Bo'lishi mumkin bo'lsa, ikki bosqichga ajratiladi: R2a yo'llar/config, R2b buyruqlar.

### R3 — Rol katalogi (P1: C-01, C-11; C-08/C-09/C-13 keyin) · frontend (+ ui-ux matnlar)
- `catalog/roles.json`: `id`, `short` (hozirgi `core/roles.js SHORT`), `tag` (hozirgi `SHORT_ROLE`), `initials`, `color` (ixtiyoriy). `catalog/helpers.json` (`HELPER_COLORS`), `catalog/models.json` (`MODEL_LIST`). Ikki xil qisqa nom saqlanadi — ko'rinish o'zgarmaydi.
- Server `GET /catalog.json` ni statik beradi (CSP va mehmon `PREAUTH` ro'yxati tekshiriladi). Klient bootstrap'da yuklaydi. `core/roles.js` katalogdan to'ldiriladi, API'si (`colorOf`, `shortOf` …) o'zgarmaydi.
- `ui3/util.js SHORT`, `ui3/strings.js SHORT_ROLE` o'chiriladi va `core/roles.js` ga yo'naltiriladi.
- Testlar: `test/client/catalog.test.js` — katalogdan olingan qiymatlar eski jadvallar bilan aynan bir xil (snapshot). Noma'lum rol fallback'i ishlaydi.
- Qabul: rol nomlari klientda faqat `catalog/` da va `scene/characters/looks.js` da (Reliz D dan keyin u ham katalogga o'tadi). Vizual regress: yorliqlar, roster, kanban skrinshotlari oldin/keyin bir xil.

### R4 va keyingilar (P2) — mustaqil, istalgan tartibda

| # | Ish | Topilmalar | Kim |
|---|---|---|---|
| R4 | WS handler registry: `server/handlers/{pane,actions,permission,close}.js`, router faqat validatsiya + mehmon filtri + dispatch | S-17, S-16 (xato kodlari keyinroq, protokol qarori bilan) | backend |
| R5 | Katalog: `looks`, `lead`, `brand` → sahna `opts.catalog` (Reliz D merge'dan keyin) | C-08, C-09, C-13, C-07 | technical-artist |
| R6 | Server `lib/`: `jsonl-writer` (aylantirish + O_NOFOLLOW + 0600), `token-bucket`, `json-file-cache` | S-09, S-10 (security fix — alohida commit), S-11, S-12 | backend + security |
| R7 | i18n: bitta `strings` + `t()`, matnlar koddan chiqariladi | C-14, C-15, C-21 | frontend + ui-ux |
| R8 | `ui3` → `ui` birlashtirish, `core` yordamchilaridan foydalanish, `TOOLS` bitta | C-02, C-03, C-04, C-16 | frontend |
| R9 | `state-poller` bo'linishi, `index.js shutdown` | S-18, S-20 | backend |
| R10 | `scene/new.js` bo'linishi (kontrakt o'zgarmaydi), C-06 atributi | C-23, C-06 | technical-artist |
| R11 | `ui3` mount'larining sof qismini ajratish va unit testlar; `scene-bridge`, `keys.js` | C-18, C-19, C-22 | frontend + QA |
| R12 | Test gigiyenasi: `mock.timers`/`until`, port 0, `os.tmpdir()` | T-03, T-04, T-05, T-06 | QA |
| R13 | Legacy sahnani olib tashlash (ADR-0016 shartlari bilan) | C-24 | frontend / TA |
| R14 | Deploy/sandbox tozalash: `deploy.sh` sarlavhasi va qadamlari, `sandbox.sh` rollari katalogdan | T-07, T-08, T-09, T-10 | devops / QA |

**Refactor bo'lmagan, alohida fix'lar** (kichik xatti-harakat o'zgarishi, darhol qilsa bo'ladi): T-11 `build.sh` argument himoyasi; S-10 permission audit O_NOFOLLOW; S-13 `models.json` zaxirasi; S-15 `open` timeout va bufer chegarasi.

**Open source tozalash** (security-engineer auditi bo'yicha, refactor bilan parallel): T-08, T-13, T-14, T-15, §3.4 hujjatlari. Kod qismi R1 (S-01) va R5 (C-13) ichida.

---

## 9. Ochiq savollar (loyiha egasi / team-lead)

1. **Brend.** Open source standarti — mahsulot nomi ("Claude Office"). Jonli nusxada hozirgi devor logotipi saqlansinmi (lokal katalog qoplamasi orqali), yoki u ham olib tashlansinmi? (R5)
2. **Til siyosati.** Kod identifikatorlari inglizcha. Izohlar, log matnlari, test nomlari va `docs/` uchun: inglizchaga o'tkazilsinmi (open source uchun), yoki o'zbekcha qolib, faqat README va CONTRIBUTING inglizcha bo'lsinmi? Taklif: yangi kod izohlari va log — inglizcha; mavjudlari R-bosqichlarida tegilganda; `docs/` — o'zbekcha qoladi, ochishdan oldin kerakli qismi tarjima qilinadi.
3. **Git tarixi.** Ochishdan oldin tarixni tozalash (filter-repo) yoki yangi toza tarix (bitta boshlang'ich commit) bilan ochish?
4. **Litsenziya.** MIT / Apache-2.0 / boshqa? (T-13)
5. **cpanel va rol ta'riflari** (§7.5). Taklif: bitta repo, `runner/` + `catalog/` + tashqi overlay. E1 (skriptlarni repo'ga olish, `~/.local/bin` → symlink) qachon boshlanadi?
6. **Katalog manbasi.** Rollar katalogi claude-office repo'sida bo'ladimi (cpanel uni o'qiydi), yoki cpanel manba bo'lib, claude-office runtime orqali oladimi? Taklif: katalog sxemasi claude-office'da, ma'lumot standarti ham shu yerda; cpanel o'z rollarini runtime orqali beradi, server ularni birlashtiradi.
7. **Protokol v3 vaqti** (`agentId`, `capabilities`). Hosted yoki ikkinchi runtime aniq bo'lgandagina, yoki R2 dan keyin darhol?
8. **`engines.node >= 22.12`** (`require(esm)` uchun) qabul qilinadimi? Jonli mashinada 22.23 bor.
9. **Mahsulot modeli** (§7.6): open core (B), hammasi yopiq (A) yoki hammasi ochiq + hosted (C)? Anthropic shartlari va API key rejimi bo'yicha javob kerak. Bu ADR-0021 (open source) va ADR-0027 ni yakunlaydi.
10. **Runner OS'lari:** birinchi navbatda faqat Linux/mac (tmux), yoki Windows ham (PTY/SDK runtime)?
