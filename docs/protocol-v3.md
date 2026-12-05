# WS protokoli v3 — v2 ga nisbatan farqlar (qoralama, F-5)

Holat: **tasdiqlangan** (system-architect, 2026-12-05). Mualliflar: frontend-developer (klient), backend-developer (server). Kod — F-2 merge'dan keyin.
Kim uchun: frontend, backend, QA. Roadmap: F-5 (`docs/saas/roadmap.md`), qaror manbai: ADR-0006, `docs/saas/architecture.md` (G3).

Bu hujjat faqat **farqlarni** yozadi. Qolgan hamma narsa (kadr hajmi, tekshiruv, poll tezligi, xato kodlari) `docs/protocol-v2.md` dagi kabi.
v3 v2 bilan **parallel** ishlaydi: lokal UI v2 da qolishi mumkin, hub faqat v3 da gaplashadi. Klient ikkalasini ham qo'llaydi.

## 1. Versiyani kelishish

- Server ulanganda birinchi bo'lib `hello {v: <server max>, guest, caps, catalogVersion}` yuboradi.
- Klient `hello {v: min(klient max, server v)}` bilan javob beradi. Server shu ulanish oxirigacha o'sha versiyada gaplashadi.
- Eski server `hello {v: 2}` yuborsa (unda `caps` yo'q), klient v2 da qoladi (§5).
- Klient javob bermasa — v2 qoidasi: v1 hisoblanadi.
- `catalogVersion` — server to'ldiradi (§6).

## 2. `agentId`

- Shaffof va barqaror satr. Server uni `(office, role)` dan yasaydi, hub esa `(device, office, role)` dan.
- Xodim qayta ishga tushsa yoki pane o'zgarsa ham `agentId` o'zgarmaydi.
- Klient uni **parse qilmaydi**: faqat kalit sifatida saqlaydi, solishtiradi va qaytarib yuboradi.
- v3 kadrlarida `pane` **umuman yo'q**. Pane lokal tafsilot, brauzerga ham, bulutga ham chiqmaydi (security T3).
- Shakli §6.1 da: base64url alifbosi, ≤ 22 belgi. Klient uni 1–64 belgili satr deb hisoblaydi (kelajakdagi shakl o'zgarishiga chidamli).

## 3. Kadr o'zgarishlari

Klient → server. `pane` o'rniga:
- `task`, `model`, `answer_permission` — `agentId`;
- `watch`, `fit`, `scroll`, `input` — `agentId` yoki `serviceId`, aynan bittasi (§6, §7-1). `watch` da ikkalasi bo'sh — drawer yopildi.

Qolgan maydonlar v2 dagi kabi.

Server → klient:

| Kadr / obyekt | v2 | v3 |
|---|---|---|
| `hello` | `{guest, v: 2}` | `{guest, v: 3, caps, catalogVersion}` |
| `state.office.agents[]` | `pane` | `agentId`, `pane` yo'q |
| `state.office.services[]` | `pane` | `serviceId`, `pane` yo'q |
| `screen` | `pane` | `agentId` yoki `serviceId` |
| `permission-result` | `pane` | `agentId` |
| Notif (`notifs`, `notif-add`) | `pane` | `agentId` yoki `serviceId`; `key` o'zgarmaydi |

Server tekshiruvi v2 dagi `authorizePane` o'rniga id → shu ofisdagi agent yoki servis bo'yicha bo'ladi. Qoidalar o'sha: begona id bo'lsa — javob yo'q. Faqat `answer_permission` ga `err: "agent"` qaytadi (v2 da `"pane"`, §7-3).

## 4. Capabilities (`caps`)

- `caps` = runtime imkoniyatlari ∩ AccessPolicy ruxsati. Terminal ixtiyoriy (V6), shuning uchun `watch`/`input` bo'lmasligi mumkin.
- Mehmonga faqat `["view"]` beriladi.
- Klient faqat `can(x)` ni tekshiradi. Server baribir har xabarni o'zi qayta tekshiradi: `caps` — UI uchun ishora, himoya emas.

| cap | Ruxsat beradigan klient xabarlari | `can()` false bo'lsa UI'da yashiriladi |
|---|---|---|
| `view` | `hello`, `visibility`, `office` | — (har doim bor) |
| `watch` | `watch`, `fit`, `scroll` | terminal ko'zgusi (drawer terminali) |
| `input` | `input` | terminalga yozish |
| `task` | `task` | topshiriq maydoni (composer) |
| `model` | `model` | model tanlagich |
| `permit` | `answer_permission` | ruxsat paneli tugmalari |
| `open` | `open` | "Ofis ochish" tugmasi va modal |
| `close` | `close_office` | ofisni yopish menyusi |
| `convos` | `convos` | suhbatlar ro'yxati (ofis ochish modalida) |

## 5. Klient adapteri (`public/src/net/protocol.js`)

- Versiya faqat ikki joyda tekshiriladi:
  - `normalize(frame)` — kelgan kadrni ichki shaklga keltiradi. v2 kadrida agent uchun `agentId := pane`, servis uchun `serviceId := pane`; `err: "pane"` → `"agent"`. v3 kadri o'zgarishsiz o'tadi.
  - `wire(msg)` — yuboriladigan xabarni tayyorlaydi: v3 da `{agentId}` yoki `{serviceId}`, v2 da `{pane: <shu id>}`.
- `normalize` kelishilgan versiyaga emas, kadr shakliga qaraydi (`pane` bor/yo'q, `agentId`/`serviceId` bor/yo'q; prefiks emas). Sabab: server `hello {v: 3}` bilan klient javobi orasida yuborgan `notifs`/`state` hali v2 shaklida keladi (§6.4).
- Klient `hello` ni ulanganda emas, server `hello` sidan keyin yuboradi, `office`/`watch` ni qayta yuborish shundan keyin. Server `hello` si ~2 s ichida kelmasa, klient v2 deb hisoblaydi: `hello {v: 2}`, keyin `office`/`watch` v2 shaklida.
- Klient ichida (store, UI, sahna) kalit faqat `agentId`/`serviceId`. `pane` faqat adapter ichida qoladi. Klient `a_`/`s_` prefiksiga tayanmaydi.
- `store.caps`:
  - v3 da — `hello.caps` dan olinadi. `err: "cap"` kelsa, klient toast ko'rsatadi va `caps` ni yangilashni kutadi;
  - v2 da — `guest ? ["view"] : barcha cap'lar`.
- Hozirgi `.guest` tekshiruvlari (17 fayl) `can(x)` ga o'tadi. `guest` faqat matn va ko'rinish uchun qoladi (masalan mehmon kartasi).
- Eski sahna (`scene/legacy/office3d.js`) F-5 da o'chirilmaydi: u ham adapter orqali `agentId` oladi. Uni o'chirish alohida ish (ADR-0016, `docs/tasks/legacy-removal.md`).

## 6. Server tomoni

R2 dan keyin yoziladi: ws.js faqat `AgentRuntime` porti bilan gaplashadi, `pane` faqat `server/runtime/tmux-cpanel/` ichida qoladi.

### 6.1 `agentId`

- Barqaror manba — `(office, role)`. `role` = tmux oyna nomi = `@role`, ofis ichida yagona (ikkinchi nusxa `-2` oladi, `liveSessions` kaliti ham `<repo>-<role>`). `pane` (`%12`) tmux yoki xodim qayta ishga tushsa o'zgaradi — kalit bo'la olmaydi.
- Shakli: `a_` + `sha256(office + "\0" + role)` ning birinchi 16 hex belgisi (jami 18). Sabab: `cp-<64>` + rol 64 dan oshadi; xesh uzunligi qat'iy, klient parse qila olmaydi. Id sir emas: himoya egalik tekshiruviga tayanadi, taxmin qilib bo'lmasligiga emas.
- SA sharti: id shaffof — ichida pane, yo'l yoki qurilma ma'lumoti yo'q; base64url alifbosi (`[A-Za-z0-9_-]`), ≤ 22 belgi, `ID_RE` ga mos. `a_` + 16 hex shu shartga to'g'ri keladi. Hub'da manba `(tenant, device, office, role)`. `agentId` auth emas, egalik baribir serverda tekshiriladi.
- Servis: `s_` + `sha256(office + "\0srv:" + name)` 16 hex (§7, 1-savol).
- Simdagi qoida: `^[A-Za-z0-9_-]{1,64}$`. Hub o'z shaklini (`device, office, role`) shu chegara ichida tanlaydi.
- Teskari jadval runtime'da: `tmux-cpanel` har `snapshot()` da `Map<id, {office, kind, pane}>` ni qayta quradi. Port `resolve(id)` → `{office, kind: agent|service}` beradi, pane'ni bermaydi; noma'lum id → `{office: null, kind: null}` (transport uchun doim obyekt), ws.js `resolve()` uni `null` ga keltiradi — `if (r)` tekshiruvi faqat ws.js qatlamida (F-5a). `detectPermission` → `{office, agentIds}`. Audit va log'larda pane o'rniga `agentId`. `capture`/`sendInput`/`scroll`/`fit`/`sendTask`/`setModel`/`answerPermission` id oladi, pane'ni o'zi topadi. ws.js va poller pane'ni ko'rmaydi.
- Egalik adapterda ham (security, R2c nit 2, 2026-12-05): id oladigan har op (`capture`/`sendInput`/`scroll`/`fit`/`sendTask`/`setModel`/`wake`/`answerPermission`) adapter ichida `resolve(id).office` ni chaqiruvchining ofisi bilan va `isOfficePane` bilan tekshiradi; server `authorizeAgent` ham qoladi (ikki qatlam). Runner transporti (§7.6) shunga tayanadi — F-5 qabul mezoni.
- Kolliziya (64 bit, amalda yo'q): runtime snapshot qurishda tekshiradi, ikkinchisini tashlaydi, `warn`.
- Noma'lum yoki eskirgan id: `authorizeAgent(client, id, {agentsOnly})` (`authorizePane` o'rniga). `resolve()` null, boshqa ofis yoki ofis yopilmoqda → v2 qoidasi: javobsiz + `warn` (id qisqartirilgan), `answer_permission` → `err: "agent"`. `agentsOnly` = `kind === "agent"`. `watch` dagi qayta ulanish qoidasi (`!client.chosen`, id boshqa ofisda → o'sha ofisga o'tish) `resolve().office` bilan qoladi.
- Xodim qayta ishga tushsa id o'zgarmaydi: ko'zgu id'ni saqlaydi, pane'ni har capture'da runtime'dan oladi, drawer uzilmaydi. Yangi snapshot'gacha (≤ 2 s) `screen` kelmasligi mumkin.
- `permission.since` kaliti `${pane}:${id}` → `${agentId}:${id}`.

### 6.2 `catalogVersion`

- `GET /catalog.json` baytlarining (repo standarti + foydalanuvchi qoplamasi, birlashtirilgan) `sha256` idan birinchi 12 hex. Javobning `ETag` i ham shu; klient `/catalog.json?v=<catalogVersion>` ni uzoq keshlaydi.
- O'zgaradi: server ishga tushganda (deploy) va qoplama fayli o'zgarganda (mtime+size, `guest-share` kabi). Faqat `hello` da ketadi: sessiya ichidagi o'zgarishni klient qayta ulanishda biladi. Alohida kadr kerak bo'lsa — keyin, qo'shimcha sifatida.
- R3 (katalog) gacha `catalogVersion: ""` — klient ichki jadvallarini ishlatadi (SA tasdiqladi).

### 6.3 `ws-validate.js` v3 RULES

- `validateClientFrame(raw, v)`: `v === 3` bo'lsa `RULES_V3`, aks holda hozirgi RULES. Tartib, chuqurlik, kalitlar soni, sabab logi o'zgarmaydi.
- Yangi: `LIMITS.agentId: 64`, `ID_RE = /^[A-Za-z0-9_-]{1,64}$/`; `id = isStr(64, 1) && ID_RE`.
- `watch`: `{agentId: null|""|id, serviceId: null|""|id}`. `fit`: `{agentId, serviceId, cols, rows}`. `scroll`: `{agentId, serviceId, up, n, x, y}`. `input`: `{agentId, serviceId, data}`.
- `task`, `model`: `pane` → `agentId`, qolgani o'sha. `answer_permission`: `{agentId, id, choice, confirm}`, tartib `agentId → id → choice`; buzilgan `agentId` → `err: "agent"` (`PERM_FIELD_ERR`).
- `hello`, `visibility`, `office`, `convos`, `open`, `close_office` — o'zgarishsiz.
- v3 kadrida `pane` → `unknown_field:pane`, v2 kadrida `agentId` → `unknown_field:agentId`. Aralash kadr yo'q.
- `agentId` xor `serviceId` va id egaligi — ws.js da (validator faqat tur va uzunlik).
- Klient `hello.v`: `Number(v) >= 3` → 3, `>= 2` → 2, aks holda 1. hello `await` siz qayta ishlanadi — keyingi kadr yangi RULES bilan tekshiriladi.

### 6.4 v2 va v3 klientlar bitta serverda

- Server `hello` hammaga bir xil: `{guest, v: 3, caps, catalogVersion}` (v2 klient ortiqcha maydonni e'tiborsiz qoldiradi). Klient obyektida `v: 1|2|3`; klient hello'sigacha v2 shakli (hozirgi standart). hello v3 kelsa `poller.refresh(client)` — `state` va `notifs {initial: true}` darhol v3 shaklida qayta ketadi. Klient hello yubormasa `v: 1` (shakli v2 bilan bir xil).
- Ichki model bitta: runtime snapshot'ida agent/servis `agentId`/`serviceId` bilan, pane'siz. Serializer faqat chekkada (`server/protocol/v2.js`, `v3.js`). v2 uchun `pane := runtime.localRef(id)`, kiruvchi v2 `pane` → `runtime.idOfPane(office, pane)`, keyin umumiy handler. Bu ikki metod AgentRuntime port kontraktiga **kirmaydi**: ular alohida `legacyPaneMap` interfeysida, faqat in-process tmux runtime'da bo'ladi va v2 bilan birga o'chadi. Remote runtime va hub uni hech qachon implement qilmaydi (SA).
- Broadcast: har variant ko'pi bilan bir marta. `state-poller` keshidagi `e.msg[kind]`: `full|guest` → `full2|full3|guest2|guest3`. `broadcastNotifs` dagi `full`/`add` — versiya bo'yicha. `screen` va `permission-result` klientga xos: klient yuborgan id qaytadi (`echo`), jadval kerak emas.
- Notif: hook yozuvidagi `pane` v3 da `agentId` (`sess`+`role`) yoki `serviceId` (`sess`+`service`) bo'ladi, `key` o'zgarmaydi. Ofis holati poller keshida bo'lmasa v3 notif id'siz ketadi (pane chiqmaydi).
- Mehmon — alohida jarayon (`OFFICE_GUEST=1`), xuddi shu serializer `guestView` dan keyin. v3 mehmon `agentId` oladi (ofis va rol unga baribir ko'rinadi), `pane: ""` maydoni yo'qoladi (SA tasdiqladi, §6.1 shaffoflik sharti bilan).
- v2 standart bo'lib qoladi. Deprecation (v2 serializer, `localRef`, `idOfPane` ni o'chirish) — alohida ADR. Hub faqat v3.

### 6.5 `caps`

- `caps = CAPS.filter((c) => runtimeHas(c) && policy.can(principal, c, office))`. Runtime xaritasi: `mirror` → `watch`, `input` → `input`, `permissions` → `permit`; `task`, `model`, `open`, `close`, `convos` tmux-cpanel'da doim bor (port `capabilities` iga qo'shiladi). `view` — doim.
- `policy`: egasi — hammasi, mehmon — `["view"]`. Hozirgi `GUEST_OK` shu qoidaning xususiy holiga aylanadi.
- Server `hello` yasalganda hisoblanadi, `client.caps` da saqlanadi (principal ulanish davomida o'zgarmaydi). Ofisga qarab farq kerak bo'lsa (ofis turlari) — keyin `state.office.caps` qo'shimcha maydon (SA tasdiqladi: hozir ulanish bo'yicha).
- Validatordan keyin `CAP_OF[t]` (§4 jadvali) `client.caps` da bo'lmasa xabar bajarilmaydi (§7, 2-savol). Tekshiruv v2 klientlarga ham ishlaydi: caps hisoblanadi, faqat yuborilmaydi; `err: "cap"` v2 sxemasida ham bor (`protocol-v2.md`).

## 7. Ochiq savollar

1. Servislar: `services[]` ham `agentId` oladimi? Yoki alohida `serviceId`, va `watch`/`fit`/`scroll`/`input` ikkalasidan aynan bittasini qabul qiladimi? Klient uchun ikkalasi ham bir xil oson.
   - **Qaror (SA tasdiqladi):** alohida `serviceId`; `watch`/`fit`/`scroll`/`input` aynan bittasini oladi (ikkalasi yoki hech biri — jim tashlanadi; `watch` da ikkalasi bo'sh — drawer yopildi). Sabab: servis agent emas (task/model/permission yo'q, `agentsOnly` tur tekshiruviga aylanadi), kalit manbai ham boshqa (`srv:<name>` oyna).
2. `cap` yo'q xabar uchun javob: v2 dagi kabi jim tashlanadimi, yoki `permission-result`/`close-result` ga yangi `err: "cap"` qaytadimi?
   - **Qaror (SA tasdiqladi):** `permission-result`/`close-result` → `err: "cap"`; mehmonga avvalgidek `err: "guest"` (audit `close_denied` o'zgarmaydi). Qolganlari jim tashlanadi, `debug` log. Sabab: v2 da ham mehmonga faqat shu ikkisiga javob ketadi, qolganlari jim; boshqa tugmalarni UI `can()` bilan yashiradi.
3. v3 da `err: "pane"` nomi qoladimi yoki `"agent"` bo'ladimi?
   - **Qaror (SA tasdiqladi):** v3 da `"agent"`, v2 da `"pane"` qoladi, adapter `normalize` da `pane` → `agent`. Sabab: v3 da pane tushunchasi yo'q, kod nomi maydon nomiga mos bo'lsin.

## 8. Testlar

- `test/protocol`: v3 sxemalari va v2|v3 jadval testi (bitta server, ikki klient). Har bir kadrda `pane` yo'qligi tekshiriladi. Server `hello` hammaga `v: 3` — sxema shunga yangilanadi.
- Majburiy test (SA): eski klient `hello {v: 2}` bilan javob beradi va butun ulanish davomida v2 shaklini oladi (`pane` bor, `agentId` yo'q).
- `test/client`: `normalize`/`wire` unit testi (v2 ↔ v3) va `can()` (mehmon, v2 dagi fallback).
- ADR-0006 qoidasi: yangi maydon qo'shilsa, RULES, shu hujjat va `test/protocol` bitta commit'da yangilanadi.
