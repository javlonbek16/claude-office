# Ruxsat dialoglari: aniqlash naqshlari va `answer_permission`

Kim uchun: backend (stage1b), frontend-developer-2 (3-bosqich ruxsat UI), QA · Muallif: backend-developer-2 · Sana: 2026-12-03

**Xabar formati manbasi — `docs/architecture.md` §3.6.1.** Bu yerda format takrorlanmaydi. Hujjatda faqat server dialogni qanday taniydi, tugma qanday yuboriladi va qanday sinaladi.

Kod: `server/permission.js` (`parse`, `detect`, `permissionId`, `answer`), `server/security.js` (`isOfficePane`, `clientIp`). Testlar: `test/server/permission.test.js`, `test/server/security.test.js`. Namunalar: `test/fixtures/permission/`.

## 1. Namunalar qayerdan olingan

Claude Code v2.1.312, alohida tmux sessiyada (`/tmp` dagi bo'sh papka, `--setting-sources local --permission-mode default`). Ofis pane'lariga hech narsa yuborilmagan. Namunalarda maxfiy ma'lumot yo'q: faqat `/tmp` yo'llari va test buyruqlari.

| Fayl | Kutilgan natija |
|---|---|
| `bash-curl.txt`, `bash-mkdir.txt` | `tool`, 4 variant |
| `write-create.txt`, `write-create.ansi`, `edit.txt` | `tool`, 3 variant |
| `trust-folder.txt` | `trust`, raqamsiz 2 variant |
| `ask-question.txt` | `question`, 3 variant |
| `ask-multi-tab.txt` | `question` (joriy tab) |
| `ask-submit.txt` | `question` (yakuniy tasdiq) |
| `ask-multiselect.txt` | `null` |
| `plan.txt` | `plan`, 2 variant |
| `idle-3opt.txt`, `idle-after-plan.txt`, `after-answer.txt`, `after-deny.txt` | `null` |

## 2. Umumiy qoidalar

- Kirish: `tmux capture-pane -p` matni (ANSI bo'lsa tozalanadi), faqat oxirgi 40 qator.
- Dialog ekranning **eng pastida** bo'lishi shart. Variantlardan keyin faqat bo'sh qator, `────` chiziq, tashlab yuboriladigan erkin matn variantlari va ma'lum footer qatorlari kelishi mumkin (`Esc to cancel`, `Enter to confirm/select`, `… to navigate`, `Tab to amend`, `ctrl+g to edit`, `shift+tab to approve`). Boshqa matn bo'lsa — `null`. Shu sababli assistent javobida iqtibos qilingan "Do you want …?" dialog deb olinmaydi.
- Variant qatori: `❯ 1. …` yoki `  2. …`. Raqamlar 1 dan ketma-ket. Takror, tushib qolgan raqam, 0 yoki 9 dan ko'p variant — `null`.
- Tor pane'da uzun label keyingi qatorga o'tadi. `tool`/`trust`/`plan` uchun chuqurroq surilgan davom qatori label'ga qo'shiladi. `question` uchun bunday qatorlar variant tavsifi — e'tiborsiz qoldiriladi.
- Matn tozalanadi: boshqaruv belgilari olib tashlanadi, bo'shliqlar siqiladi, uzunlik §3.6.1 chegaralarigacha kesiladi ("…").
- Naqsh aniq mos kelmasa — `null` (fail closed). Foydalanuvchi baribir terminal drawer orqali javob beradi.

## 3. Turlar

### 3.1 `tool` — asbob ruxsati
- Belgi: `Do you want … ?` qatori va darhol undan keyin raqamli variantlar. Footer: `Esc to cancel · Tab to amend`.
- `detail`: dialog yuqori `────` chizig'i bilan birinchi `╌╌╌` chizig'i orasidagi sarlavha qatorlari, `Tip:` qatorlarisiz, ` · ` bilan. Sarlavha "command" so'zini o'z ichiga olsa (masalan `Bash command`), `╌╌╌` blokidagi buyruq ham qo'shiladi. Edit/Write diff'i va fayl mazmuni `detail`'ga hech qachon kirmaydi. Chegara 40 qatorga sig'masa — `""`.
- Misollar:
  - Bash: `detail` = "Bash command · Fetch HTTP headers from example.com · curl -sI https://example.com", `prompt` = "Do you want to proceed?".
  - Write: `prompt` = "Do you want to create hello.txt?", `detail` = "Create file · hello.txt".
  - Edit: `prompt` = "Do you want to make this edit to hello.txt?".

| Label (boshlanishi) | `kind` |
|---|---|
| `Yes` | `allow` |
| `Yes, and don't ask again …` (`'` yoki `’`) | `allow_always` |
| `Yes, and switch to auto mode …` | `other` |
| `Yes, and switch to accept edits … for this session` | `other` |
| `No` | `deny` |

### 3.2 `tool` — y/n
- Belgi: oxirgi bo'sh bo'lmagan qator `(y/n)`, `[y/N]`, `[Y/n]` yoki `[y/n]` bilan tugaydi.
- Variantlar: `y` (Yes, `allow`), `n` (No, `deny`). Claude Code agentlarida deyarli uchramaydi (oxirgi qator — status satri). Umumiy CLI so'rovlari uchun qoldirilgan.

### 3.3 `trust` — papkaga ishonch
- v2.1.312: "Quick safety check: Is this a project you created or one you trust? …", variantlar **raqamsiz**: `❯ No, exit` / `Yes, I trust this folder`. Footer `Enter to confirm · Esc to cancel`.
- Kalitlar pozitsiya bo'yicha `1`, `2` beriladi. `prompt` = "Is this a project you created or one you trust?", `detail` = "Accessing workspace:" dan keyingi yo'l.
- Eski raqamli variant ("Do you trust the files in this folder?" + `1. Yes, proceed` / `2. No, exit`) ham taniladi.
- `kind`: `No, exit` → `deny`, `Yes, I trust this folder` / `Yes, proceed` → `allow`.

### 3.4 `question` — AskUserQuestion
- Bitta savol: `☐ <sarlavha>` chipi, savol qatori, raqamli variantlar (har birining ostida surilgan tavsif qatori), footer `Enter to select · ↑/↓ to navigate · Esc to cancel`. `detail` = chip matni.
- Erkin matn va chat variantlari tashlanadi: `Type something.` va `────` dan keyingi `Chat about this`.
- multiSelect (`1. [ ] Cheese`) — butun dialog `null`.
- Bir nechta savol (tab qatori `←  ☐ Size  ☐ Toppings  ✔ Submit  →`): joriy tab bitta tanlovli bo'lsa ko'rsatiladi. Raqam bosilgach keyingi tab ochiladi va yangi `id` bilan yangi `permission` keladi. `detail` = `""`.
- Yakuniy ekran: "Review your answers … Ready to submit your answers?" → `Submit answers` (`allow`), `Cancel` (`deny`).
- Savol variantlarining `kind`'i — `other` (klient asl label'ni ko'rsatadi).

### 3.5 `plan` — plan tasdig'i
- Belgi: "Claude has written up a plan and is ready to execute. Would you like to proceed?", ustida "Ready to code?" va `╌╌╌` ichida plan matni.
- `prompt` = "Would you like to proceed?", `detail` = plan matnining birinchi bo'sh bo'lmagan qatori.
- Variantlar: `Yes, and use auto mode` → `other`, `Yes, manually approve edits` → `allow`, `Tell Claude what to change` — erkin matn, tashlanadi. Eski label'lar: `Yes, and auto-accept edits` → `other`, `No, keep planning` → `deny`.

## 4. `id`

`sha1(JSON.stringify([pane, type, prompt, detail, options.map(o => [o.key, o.label])]))` ning birinchi 12 belgisi. Kursor (`❯`) holati `id`'ga kirmaydi: foydalanuvchi terminalda strelkani bossa, `id` o'zgarmaydi.

## 5. `answer_permission` bajarilishi

`answer({pane, id, choice}, deps)` — `deps`: `guest`, `state` (ofisning poller `lastState`), `capture(pane)`, `sendKeys(pane, keys[], {literal})`, `kick()`. Tekshiruvlar tartibi va xato kodlari:

| # | Tekshiruv | `err` |
|---|---|---|
| 1 | Mehmon | `guest` |
| 2 | `pane` `%<raqam>` shaklida va joriy ofisning `agents[].pane` ro'yxatida | `pane` |
| 3 | Keshdagi `agents[].permission.id === id` | `stale` |
| 4 | `choice` keshdagi `options[].key` ichida | `choice` |
| 5 | Shu pane'da boshqa javob bajarilmayapti (ikki marta bosish) | `stale` |
| 6 | Pane qayta capture qilinadi (xato bo'lsa) | `tmux` |
| 7 | Yangi capture'dan dialog qayta aniqlanadi, `id` mos | `stale` |
| 8 | Tugma yuboriladi (xato bo'lsa) | `tmux` |

Yuboriladigan tugmalar (klient matni hech qachon yuborilmaydi, faqat server tasdiqlagan kalit):

| Dialog | Tugmalar |
|---|---|
| Raqamli (`tool`, `question`, `plan`, eski `trust`) | `send-keys -l <raqam>`, Enter'siz. Tekshirilgan: tool va question'da raqam darhol tanlaydi |
| Raqamsiz `trust` | Joriy `❯` dan tanlangan variantgacha `Up`/`Down` × farq. Keyin yana bitta capture: `id` o'sha va `❯` tanlangan variantda bo'lsagina `Enter`, aks holda Enter yuborilmaydi va `stale` (noto'g'ri variantda Enter — masalan "No, exit" sessiyani yopadi) |
| y/n | `send-keys -l y` (yoki `n`), keyin `Enter` |

Muvaffaqiyatdan keyin `kick()` (ofis poll'i darhol). Rad etilganda `console.warn` faqat sabab bilan, pane matni logga yozilmaydi.

## 6. Prompt yo'qolishi

Alohida xabar yo'q. Dialog yopilgach keyingi poll'da `parse` `null` qaytaradi va agent obyektidan `permission` maydoni tushadi. `state` hash'i o'zgaradi va darhol broadcast bo'ladi. Klient tugmalarni yashiradi. Agent holati `cpanel-state` bo'yicha `waiting` dan `busy`/`idle` ga o'tadi.

## 7. Xavfsizlik (`server/security.js`, architecture.md §P9)

- `isOfficePane(state, pane)` (`paneAllowed` alias): `pane` `%<raqam>` shaklida va shu ofis `lastState`'ining `agents[].pane` yoki `services[].pane` ro'yxatida. Boshqa holat — `false`. `ws.js`'dagi `authorizePane(client, pane)` shu funksiyani chaqiradi.
- `clientIp(req, {trustProxy})`: `trustProxy` — IP ro'yxati yoki vergul bilan satr (`OFFICE_TRUSTED_PROXY`). Ulanish manzili ishonchli proxy bo'lmasa `X-Forwarded-For` umuman o'qilmaydi. Ishonchli bo'lsa XFF o'ngdan chapga o'qiladi, ishonchli manzillar o'tkazib yuboriladi, birinchi ishonchsiz to'g'ri IP qaytadi. Noto'g'ri yozuv bo'lsa — ulanish manzili.

## 8. Security ko'rigi kerak (security-engineer)

- `trust` / `Yes, I trust this folder` (`allow`): papkadagi `.claude` sozlamalari va hook'larini yoqadi.
- `auto mode` / `accept edits` variantlari (`other`): keyingi ruxsatlarni so'ramasdan bajarishga o'tkazadi.

Ikkalasi UI'dan bir bosishda yuboriladi. Cheklash kerakmi (masalan faqat terminal orqali) — `docs/security-review.md` da qaror qilinadi. Hozircha kodda alohida cheklov yo'q.

## 9. Qo'lda sinash (QA)

1. Bo'sh papkada alohida sessiya: `tmux new-session -d -s permqa -c /tmp/permqa "claude --setting-sources local --permission-mode default"`. Ofis pane'lariga yubormang.
2. Agentga buyruq berib dialog chiqaring (masalan: "Run this exact bash command: mkdir -p /tmp/permqa/sub"). `node -e` bilan `detect(capture)` natijasini tekshiring.
3. Ulangandan keyin (poller + ws): UI'da tugma bosilganda dialog yopiladi, ikkinchi bosish `stale` qaytaradi, terminalda oldin javob berilgan bo'lsa `stale`.
4. Tugagach sessiyani yoping: `tmux kill-session -t permqa`.
