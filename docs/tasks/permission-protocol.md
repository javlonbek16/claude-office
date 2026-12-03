# Ruxsat dialoglari: aniqlash naqshlari va `answer_permission`

Kim uchun: backend (stage1b), frontend-developer-2 (3-bosqich ruxsat UI), QA · Muallif: backend-developer-2 · Sana: 2026-12-03

**Xabar formati manbasi — `docs/architecture.md` §3.6.1.** Bu yerda format takrorlanmaydi. Hujjatda faqat server dialogni qanday taniydi, tugma qanday yuboriladi va qanday sinaladi.

**§3.6.1 ga taklif (system-architect tasdig'i kutilmoqda):** security-review M6/M7 bo'yicha formatga uchta qo'shimcha kiritildi — (1) `options[]` da faqat UI'dan javob berish mumkin bo'lgan variantlar (§8), (2) ixtiyoriy `truncated: true` maydoni (§4.1), (3) `answer_permission` da ixtiyoriy `confirm: "always"` maydoni (§5). Ayniqsa `confirm:"always"` §3.6.1 da hali tasdiqlanmagan. Tasdiqlangach §3.6.1 ga ko'chiriladi.

Kod: `server/permission.js` (`parse`, `detect`, `permissionId`, `answer`), `server/permission-wire.js` (poller va ws ulanishi), `server/security.js` (`isOfficePane`, `clientIp`). Testlar: `test/server/permission.test.js`, `test/server/permission-wire.test.js`, `test/server/security.test.js`, ishga tushirish: `node --test test/server`. Namunalar: `test/fixtures/permission/`.

## 1. Namunalar qayerdan olingan

Claude Code v2.1.312, alohida tmux sessiyada (`/tmp` dagi bo'sh papka, `--setting-sources local --permission-mode default`). Ofis pane'lariga hech narsa yuborilmagan. Namunalarda maxfiy ma'lumot yo'q: faqat `/tmp` yo'llari va test buyruqlari.

| Fayl | Kutilgan natija |
|---|---|
| `bash-curl.txt`, `bash-mkdir.txt` | `tool`, ekranda 4 variant, ochiq `options` — `1`, `2`, `4` (3 — auto mode, faqat terminal) |
| `write-create.txt`, `write-create.ansi`, `edit.txt` | `tool`, ekranda 3 variant, ochiq — `1`, `3` (2 — accept edits), `truncated: true` |
| `trust-folder.txt` | `trust`, raqamsiz 2 variant, ochiq `options: []` |
| `ask-question.txt` | `question`, 3 variant |
| `ask-multi-tab.txt` | `question` (joriy tab) |
| `ask-submit.txt` | `question` (yakuniy tasdiq) |
| `ask-multiselect.txt` | `null` |
| `plan.txt` | `plan`, ochiq — faqat `2` (`1` — auto mode) |
| `idle-3opt.txt`, `idle-after-plan.txt`, `after-answer.txt`, `after-deny.txt` | `null` |

## 2. Umumiy qoidalar

- Kirish: `tmux capture-pane -p -e -S -80` matni (ANSI bo'lsa tozalanadi). Oxiridagi bo'sh qatorlar tashlanadi, keyin faqat oxirgi 80 qator ko'riladi. Oyna 40 dan 80 ga oshirildi: odatiy Edit diff'i va uzun Bash buyrug'i dialog chegarasi bilan birga sig'adi.
- Dialog ekranning **eng pastida** bo'lishi shart. Variantlardan keyin faqat bo'sh qator, `────` chiziq, tashlab yuboriladigan erkin matn variantlari va ma'lum footer qatorlari kelishi mumkin (`Esc to cancel`, `Enter to confirm/select`, `… to navigate`, `Tab to amend`, `ctrl+g to edit`, `shift+tab to approve`). Boshqa matn bo'lsa — `null`. Shu sababli assistent javobida iqtibos qilingan "Do you want …?" dialog deb olinmaydi.
- Variant qatori: `❯ 1. …` yoki `  2. …`. Raqamlar 1 dan ketma-ket. Takror, tushib qolgan raqam, 0 yoki 9 dan ko'p variant — `null`.
- Tor pane'da uzun label keyingi qatorga o'tadi. `tool`/`trust`/`plan` uchun chuqurroq surilgan davom qatori label'ga qo'shiladi. `question` uchun bunday qatorlar variant tavsifi — e'tiborsiz qoldiriladi.
- Matn tozalanadi: boshqaruv belgilari olib tashlanadi, bo'shliqlar siqiladi, uzunlik §3.6.1 chegaralarigacha kesiladi ("…").
- Naqsh aniq mos kelmasa — `null` (fail closed). Foydalanuvchi baribir terminal drawer orqali javob beradi.

## 3. Turlar

### 3.1 `tool` — asbob ruxsati
- Belgi: `Do you want … ?` qatori va darhol undan keyin raqamli variantlar. Footer: `Esc to cancel · Tab to amend`.
- `detail`: dialog yuqori `────` chizig'i bilan birinchi `╌╌╌` chizig'i orasidagi sarlavha qatorlari, `Tip:` qatorlarisiz, ` · ` bilan. Sarlavha "command" so'zini o'z ichiga olsa (masalan `Bash command`), `╌╌╌` blokidagi buyruq ham qo'shiladi. Edit/Write diff'i va fayl mazmuni `detail`'ga hech qachon kirmaydi, shu sababli Edit/Write dialogida doim `truncated: true` (§4.1). Chegara 80 qatorga sig'masa — `detail` `""` va `truncated: true`.
- Misollar:
  - Bash: `detail` = "Bash command · Fetch HTTP headers from example.com · curl -sI https://example.com", `prompt` = "Do you want to proceed?".
  - Write: `prompt` = "Do you want to create hello.txt?", `detail` = "Create file · hello.txt".
  - Edit: `prompt` = "Do you want to make this edit to hello.txt?".

| Label (boshlanishi) | `kind` | UI'dan |
|---|---|---|
| `Yes` | `allow` | ha |
| `Yes, and don't ask again …` (`'` yoki `’`) | `allow_always` | faqat `confirm:"always"` bilan |
| `Yes, and switch to auto mode …` | `other` | yo'q, `options` da yo'q |
| `Yes, and switch to accept edits … for this session` | `other` | yo'q, `options` da yo'q |
| `No` | `deny` | ha |

### 3.2 `tool` — y/n
- Belgi: oxirgi bo'sh bo'lmagan qator `(y/n)`, `[y/N]`, `[Y/n]` yoki `[y/n]` bilan tugaydi.
- Variantlar: `y` (Yes, `allow`), `n` (No, `deny`). Claude Code agentlarida deyarli uchramaydi (oxirgi qator — status satri). Umumiy CLI so'rovlari uchun qoldirilgan.

### 3.3 `trust` — papkaga ishonch
- v2.1.312: "Quick safety check: Is this a project you created or one you trust? …", variantlar **raqamsiz**: `❯ No, exit` / `Yes, I trust this folder`. Footer `Enter to confirm · Esc to cancel`.
- Kalitlar pozitsiya bo'yicha `1`, `2` beriladi. `prompt` = "Is this a project you created or one you trust?", `detail` = "Accessing workspace:" dan keyingi yo'l.
- Eski raqamli variant ("Do you trust the files in this folder?" + `1. Yes, proceed` / `2. No, exit`) ham taniladi.
- `kind`: `No, exit` → `deny`, `Yes, I trust this folder` / `Yes, proceed` → `allow`.
- **Butun dialog faqat terminal orqali (§8).** Server `trust` obyektini `options: []` bilan yuboradi (`type`, `prompt`, `detail`, `id` bor), UI "terminalda javob bering" ko'rsatadi. `answer_permission` har qanday `choice` uchun `err: "choice"`.

### 3.4 `question` — AskUserQuestion
- Bitta savol: `☐ <sarlavha>` chipi, savol qatori, raqamli variantlar (har birining ostida surilgan tavsif qatori), footer `Enter to select · ↑/↓ to navigate · Esc to cancel`. `detail` = chip matni.
- Erkin matn va chat variantlari tashlanadi: `Type something.` va `────` dan keyingi `Chat about this`.
- multiSelect (`1. [ ] Cheese`) — butun dialog `null`.
- Bir nechta savol (tab qatori `←  ☐ Size  ☐ Toppings  ✔ Submit  →`): joriy tab bitta tanlovli bo'lsa ko'rsatiladi. Raqam bosilgach keyingi tab ochiladi va yangi `id` bilan yangi `permission` keladi. `detail` = `""`.
- Yakuniy ekran: "Review your answers … Ready to submit your answers?" → `Submit answers` (`allow`), `Cancel` (`deny`).
- Savol variantlarining `kind`'i — `other` (klient asl label'ni ko'rsatadi).

### 3.5 `plan` — plan tasdig'i
- Belgi: "Claude has written up a plan and is ready to execute. Would you like to proceed?", ustida "Ready to code?" va `╌╌╌` ichida plan matni.
- `prompt` = "Would you like to proceed?", `detail` = plan matnining birinchi bo'sh bo'lmagan qatori. Plan to'liq ko'rinmagani uchun `truncated: true` doim qo'yiladi.
- Variantlar: `Yes, and use auto mode` → `other` (faqat terminal, `options` da yo'q), `Yes, manually approve edits` → `allow`, `Tell Claude what to change` — erkin matn, tashlanadi. Eski label'lar: `Yes, and auto-accept edits` → `other` (faqat terminal), `No, keep planning` → `deny`.
- Natija: `plan.txt` uchun ochiq `options` = `[{key:"2", label:"Yes, manually approve edits", kind:"allow"}]`.

## 4. `id` (security-review M6)

`sha1(JSON.stringify([pane, type, raw]))` ning birinchi 12 belgisi. `raw` — dialog qatorlari ekrandagidek (ANSI tozalangan, `trimEnd`), **kesilmagan**: dialogning yuqori `────` chegarasidan (chegara oynada bo'lmasa — oyna boshidan) oxirgi variant/footer qatorigacha. Qator boshidagi kursor `❯` bo'shliqqa almashtiriladi, shuning uchun foydalanuvchi terminalda strelkani bossa `id` o'zgarmaydi.

- `raw` ga Bash buyrug'i to'liq, Edit/Write diff'i va fayl mazmuni ham kiradi. Bir faylga ikki xil o'zgartirish yoki birinchi 200 belgisi bir xil ikki buyruq har xil `id` oladi. UI'da bir xil ko'rinsa ham, stale-guard almashtirishni sezadi.
- `plan` uchun blok "Ready to code?" chegarasidan boshlanadi: plan matnining hammasi `id`'ga kiradi.
- y/n so'rovida chegara yo'q: blok — butun oyna.
- `raw` faqat ichki `parse()` natijasida bor, klientga yuborilmaydi. `permissionId(pane, perm)` ichki natijani talab qiladi (ochiq obyektda `raw` yo'q — `TypeError`).

### 4.1 `truncated`

Ochiq obyektda `truncated: true` quyidagi holatlardan birida qo'yiladi, aks holda maydon umuman yo'q:
- `prompt`, `detail` yoki ochiq variant label'i §3.6.1 chegarasigacha kesilgan (masalan 200 belgidan uzun Bash buyrug'i);
- dialogning yuqori chegarasi 80 qatorlik oynaga sig'magan (`tool` `detail` `""`, `plan` matni boshi ko'rinmaydi);
- `tool` Edit/Write dialogi (sarlavha `Edit file` / `Create file` …, yoki prompt "make this edit to" / "create" / "overwrite"): diff `detail`'ga kirmaydi.

UI bunday holda tasdiq tugmasi o'rniga "terminalda ko'rish" ni ko'rsatadi yoki to'liq matnni ochib beradi (M6 tavsiyasi).

## 5. `answer_permission` bajarilishi

`answer({pane, id, choice, confirm}, deps)` — `deps`: `guest`, `state` (faqat `poller.stateOf(client.office)`, xabardagi qiymat emas), `isOfficePane` (**majburiy**, `permission-wire` `security.isOfficePane` ni beradi), `capture(pane)`, `sendKeys(pane, keys[], {literal})`, `kick()`, `log`. `confirm` ws'dan faqat aniq `"always"` bo'lsa uzatiladi. Tekshiruvlar tartibi va xato kodlari:

| # | Tekshiruv | `err` |
|---|---|---|
| 1 | Mehmon | `guest` |
| 2 | `pane` `%<raqam>` shaklida, joriy ofisning `agents[].pane` ro'yxatida va `deps.isOfficePane` funksiya bo'lib `true` qaytaradi (funksiya berilmasa — rad, fail closed) | `pane` |
| 3 | Keshdagi `agents[].permission.id === id` | `stale` |
| 4 | `choice` keshdagi `options[].key` ichida | `choice` |
| 5 | Variant terminal-only emas (`trust` yoki auto mode / accept edits — §8). `kind: "allow_always"` bo'lsa `confirm === "always"` | `choice` |
| 6 | Shu pane'da boshqa javob bajarilmayapti (ikki marta bosish) | `stale` |
| 7 | Pane qayta capture qilinadi (xato bo'lsa) | `tmux` |
| 8 | Yangi capture'dan dialog qayta aniqlanadi, `id` mos | `stale` |
| 9 | 5-tekshiruv ekrandagi to'liq ro'yxat bo'yicha qayta (kesh soxta yoki eskirgan bo'lsa ham) | `choice` |
| 10 | Tugma yuboriladi (xato bo'lsa) | `tmux` |

Yuboriladigan tugmalar (klient matni hech qachon yuborilmaydi, faqat server tasdiqlagan kalit):

| Dialog | Tugmalar |
|---|---|
| Raqamli (`tool`, `question`, `plan`) | `send-keys -l <raqam>`, Enter'siz. Tekshirilgan: tool va question'da raqam darhol tanlaydi |
| Raqamsiz (`arrows`) | Joriy `❯` dan tanlangan variantgacha `Up`/`Down` × farq. Keyin yana bitta capture: `id` o'sha va `❯` tanlangan variantda bo'lsagina `Enter`, aks holda Enter yuborilmaydi va `stale`. Hozir faqat `trust` shu rejimda, u esa butunlay terminal-only — yo'l kodda qoldirilgan, lekin ishlatilmaydi |
| y/n | `send-keys -l y` (yoki `n`), keyin `Enter` |

Muvaffaqiyatdan keyin `kick()` (ofis poll'i darhol).

Log: har urinish (muvaffaqiyat ham) `deps.log` ga bitta qator — `answer_permission ok|<err> pane=%N type=<type|-> kind=<kind|-> id=<id|->`. Pane matni, `prompt`, `detail` va label hech qachon yozilmaydi; `pane`/`id` shakli noto'g'ri bo'lsa `-`. `answer` gacha yetmagan rad etishlarni (mehmon, begona pane, `id`/`choice` shakli) `ws.js` xuddi shu formatda (`type=- kind=-`) yozadi.

## 6. Prompt yo'qolishi

Alohida xabar yo'q. Dialog yopilgach keyingi poll'da `parse` `null` qaytaradi va agent obyektidan `permission` maydoni tushadi. `state` hash'i o'zgaradi va darhol broadcast bo'ladi. Klient tugmalarni yashiradi. Agent holati `cpanel-state` bo'yicha `waiting` dan `busy`/`idle` ga o'tadi.

## 7. Xavfsizlik (`server/security.js`, architecture.md §P9)

- `isOfficePane(state, pane)` (`paneAllowed` alias): `pane` `%<raqam>` shaklida va shu ofis `lastState`'ining `agents[].pane` yoki `services[].pane` ro'yxatida. Boshqa holat — `false`. `ws.js`'dagi `authorizePane(client, pane)` shu funksiyani chaqiradi.
- `clientIp(req, {trustProxy})`: `trustProxy` — IP ro'yxati yoki vergul bilan satr (`OFFICE_TRUSTED_PROXY`). Ulanish manzili ishonchli proxy bo'lmasa `X-Forwarded-For` umuman o'qilmaydi. Ishonchli bo'lsa XFF o'ngdan chapga o'qiladi, ishonchli manzillar o'tkazib yuboriladi, birinchi ishonchsiz to'g'ri IP qaytadi. Noto'g'ri yozuv bo'lsa — ulanish manzili.

## 8. Faqat terminal orqali javob beriladigan variantlar (security-review M7 — qaror)

Rejimni yoki ishonchni o'zgartiradigan variantlar UI'dan hech qachon javob berilmaydi:
- `trust` dialogi butunlay: `Yes, I trust this folder` / `Yes, proceed` papkadagi `.claude` sozlamalari, hook'lar va MCP'larni yoqadi. Ochiq obyekt `options: []` bilan yuboriladi.
- Label'i `/auto mode|auto-accept|accept edits/i` ga mos har qanday variant (har qanday turda): tool'dagi `Yes, and switch to auto mode …`, `Yes, and switch to accept edits …`, plan'dagi `Yes, and use auto mode`, `Yes, and auto-accept edits`. Ular sessiyaning keyingi ruxsatlarini o'chiradi.

Qoidalar:
- Bunday variantlar ochiq `options[]` dan olib tashlanadi. Qolgan variantlarning `key`'i o'zgarmaydi — bu dialogdagi haqiqiy raqam (masalan tool: `1`, `2`, `4`). Ichki `parse()` natijasi to'liq ro'yxatni saqlaydi (kursor va `id` uchun).
- `trust` dan boshqa turda filtrdan keyin birorta variant qolmasa — butun dialog `null`.
- Klient baribir yuborsa, `answer` `err: "choice"` qaytaradi va tugma yuborilmaydi (fail closed, keshda ham, qayta capture'da ham tekshiriladi).
- `allow_always` doimiy qoida yozadi, shuning uchun ikkinchi tasdiq kerak: klient `confirm: "always"` ni faqat to'liq label ko'rsatilgan modaldan keyin yuboradi, usiz `err: "choice"`.

## 9. Qo'lda sinash (QA)

1. Bo'sh papkada alohida sessiya: `tmux new-session -d -s permqa -c /tmp/permqa "claude --setting-sources local --permission-mode default"`. Ofis pane'lariga yubormang.
2. Agentga buyruq berib dialog chiqaring (masalan: "Run this exact bash command: mkdir -p /tmp/permqa/sub"). `node -e` bilan `detect(capture)` natijasini tekshiring.
3. Ulangandan keyin (poller + ws): UI'da tugma bosilganda dialog yopiladi, ikkinchi bosish `stale` qaytaradi, terminalda oldin javob berilgan bo'lsa `stale`.
4. SEC-14: `trust` dialogi va auto mode / accept edits varianti uchun `answer_permission` → `err: "choice"`, terminalda dialog o'zgarmaydi. `allow_always` variantini `confirm` siz yuboring → `err: "choice"`, `confirm: "always"` bilan → `ok`.
5. Tugagach sessiyani yoping: `tmux kill-session -t permqa`.

Avtomatik testlar: `node --test test/server` (tmux va ofislarga tegmaydi).

## Audit log

Har bir `answer_permission` urinishi (muvaffaqiyatli va rad etilgan) JSONL qatori sifatida yoziladi: `~/.cache/cpanel/permission-audit.jsonl` (`OFFICE_PERMISSION_AUDIT` bilan o'zgartiriladi, fayl `0600`, 1 MB dan oshsa `.1` ga aylantiriladi).
Maydonlar: `ts`, `who` (mehmon javob bera olmaydi, shuning uchun hozir doim `local`), `office`, `pane`, `role`, `id`, `type`, `choice`, `kind`, `confirm`, `ok`, `err`. Pane matni, `prompt`, `detail` va label yozilmaydi.
