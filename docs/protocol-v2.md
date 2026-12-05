# WS protokoli v2 — yagona jadval

Kim uchun: frontend va QA. Server tomoni shu jadvalga mos bo'lishi shart.

Bajariladigan versiyasi: `test/protocol/schemas.cjs`. U har xabar uchun sxema va kichik validatordan iborat. Tekshirish: `timeout 60 node --test test/protocol` (~1 s). Bu testlar haqiqiy server modullarini soxta tmux bilan ishga tushiradi. Server yuborgan har xabar sxemaga mos kelishi va turi ma'lum bo'lishi shart. Jadval va sxema bir-biriga zid bo'lsa, sxema to'g'ri hisoblanadi. Ikkalasini bitta commit'da yangilang: test har bir `t` shu hujjatda borligini ham tekshiradi.

Qo'shimcha manbalar: klient tiplari — `public/src/net/protocol.js`, ruxsat dialoglarining naqshlari — `docs/tasks/permission-protocol.md`, qarorlar — `docs/architecture.md` §3.6.

## 1. Umumiy qoidalar

- Kadr — JSON matn, har birida `t` maydoni bor. Bitta kadr ≤ 64 KiB (`ws.js MAX_PAYLOAD`). Kattaroq kadr kelsa, ulanish `1009` bilan yopiladi, boshqa klientlarga ta'sir qilmaydi.
- JSON bo'lmagan, obyekt bo'lmagan, `t` noma'lum yoki maydonlari tekshiruvdan o'tmagan kadr jim tashlanadi, ulanish ochiq qoladi (quyidagi "Kiruvchi kadr tekshiruvi").
- Versiya: ulanganda server birinchi bo'lib doim `hello {guest, v: 2}` yuboradi. Klient `hello {v: 2}` (yoki undan katta) yubormasa, v1 hisoblanadi. v1 va v2 farqi faqat bildirishnomalarda (§3).
- Klient xabaridagi `dir` serverda yo'lga aylantiriladi: `~/x`, mutlaq yo'l yoki uy papkasiga nisbatan yo'l.
- Pane tekshiruvi (`authorizePane`): pane joriy ofisning `agents[].pane` yoki `services[].pane` ro'yxatida bo'lishi kerak. **agentsOnly** — faqat `agents[].pane`. Rad etilsa javob yuborilmaydi, faqat server logiga yoziladi. Istisno — `answer_permission`: unga `err: "pane"` qaytadi.
- Holat yangilanish tezligi (adaptiv poll): kuzatilayotgan ofisda `busy`/`waiting` agent bo'lsa yoki klient amalidan keyin 5 s davomida `state` ~1 s da (`OFFICE_POLL_BUSY_MS`), hamma bo'sh bo'lsa ~2 s da (`OFFICE_POLL_IDLE_MS`) keladi. `task`, `model`, `open` va `answer_permission` dan keyin darhol poll bo'ladi, `input` dan keyin esa sekundiga ko'pi bilan bir marta. Shu tezlik `guestShare` va "servis to'xtadi" hodisasiga ham tegishli. Holat manbai (`cpanel-state --serve` yoki bir martalik chaqiruv) protokolga ta'sir qilmaydi.
- Mehmon (`OFFICE_GUEST=1`) faqat `hello`, `visibility` va `office` xabarlarini yubora oladi (`ws.js GUEST_OK`). `answer_permission` ga `permission-result {err: "guest"}`, `close_office` ga `close-result {err: "guest"}` qaytadi (urinish `guest-audit` ga `close_denied` bo'lib yoziladi), qolgan xabarlar jim tashlanadi.

### Kiruvchi kadr tekshiruvi

`server/ws-validate.js`, `router.handle` boshida, har kadr uchun (egasi va mehmon). Tartib:

1. Hajm — `MAX_PAYLOAD` (yuqorida, `1009`).
2. `JSON.parse`, natija oddiy obyekt (massiv, `null`, son, satr emas).
3. Tuzilma: ichma-ichlik ≤ 4 daraja (yuqori obyekt — 1), barcha darajalardagi kalit va massiv elementlari jami ≤ 64. Rekursiyasiz tekshiriladi, qiymatlarga undan keyin tegiladi.
4. `t` — satr va §2 jadvalidagi 13 turdan biri.
5. Maydonlar: faqat shu turning maydonlari, har biri ixtiyoriy, lekin bor bo'lsa turi va uzunligi quyidagicha. Boshqa maydon (`__proto__`, `constructor` ham) — rad.

**Qoida:** protokolga yangi klient xabar turi yoki maydon qo'shilsa, bitta commit'da uchalasi yangilanadi: `server/ws-validate.js` (RULES), shu jadval va `test/protocol` (sxema + test). Aks holda server yangi kadrni jim tashlaydi.

| Maydon | Qabul qilinadi |
|---|---|
| `pane` | satr ≤ 16, `^%\d+$`; `watch` da `null` va `""` ham |
| `hello.v` | son yoki satr ≤ 16 |
| `visibility.hidden`, `scroll.up` | boolean |
| `office.sess` | satr ≤ 128 yoki `null` |
| `fit.cols`, `fit.rows`, `scroll.n/x/y` | son yoki `null` (oraliq — §2, server jim e'tiborsiz qoldiradi) |
| `input.data`, `task.text`, `convos.dir`, `open.dir` | satr (uzunligi faqat kadr chegarasi bilan) |
| `model.model` | satr ≤ 32 (noma'lum model — §2 dagi `model-result` xatosi) |
| `open.resume` | satr ≤ 64 yoki `null` (UUID tekshiruvi — §2) |
| `answer_permission` | `id`: 1–64, `choice`: 1–8 belgili satr, `confirm`: faqat `"always"` |
| `close_office` | `office`: `^cp-[A-Za-z0-9._-]{1,64}$`, `confirm`: faqat `"close"`, `force`: boolean. `office` yoki `confirm` umuman bo'lmasa ham kadr tashlanadi (`ws.js`) |

Rad etilgan kadr: javob yo'q, ulanish ochiq, yopish kodlari o'zgarmaydi. Server logiga faqat sabab yoziladi (`json`, `not_object`, `too_deep`, `too_many_keys`, `bad_t`, `unknown_t`, `bad_field:<nom>`, `unknown_field:<nom>`), qiymat hech qachon. Klient boshiga 10 s da ko'pi bilan bitta log, har sabab bir marta. Istisno — `answer_permission` (tuzilmasi to'g'ri, faqat maydoni buzilgan): javob kutiladi, shuning uchun `permission-result` qaytadi — pane noto'g'ri yoki begona bo'lsa `pane`, `id` — `stale`, `choice`, `confirm` yoki noma'lum maydon — `choice`, mehmonga doim `guest`.

Tekshiruv faqat tur va uzunlikni ko'radi. Pane egaligi (`authorizePane`), `fit` oralig'i, model ro'yxati va `resume` UUID'si avvalgidek §2 bo'yicha tekshiriladi.

## 2. Klient → server

| `t` | Maydonlar (tur, chegara) | Mehmon | Pane tekshiruvi | Javob | Chegaradan tashqari qiymat |
|---|---|---|---|---|---|
| `hello` | `v`: son | ha | — | yo'q; `v >= 2` bo'lsa klient v2 | `"2"` kabi satr ham o'qiladi; son bo'lmasa — v1 |
| `visibility` | `hidden`: boolean | ha | — | `hidden:true` — ko'zgu to'xtaydi, poller klientni hisobga olmaydi; `false` — oxirgi `state` darhol | boolean bo'lmasa — kadr tashlanadi |
| `office` | `sess`: `cp-*` satr \| `null` | ha | — | `state` | noma'lum yoki mehmonga ulashilmagan ofis — birinchi ruxsat etilgan ofis |
| `watch` | `pane`: satr \| `null` \| `""` (drawer yopildi) | yo'q | bor (bo'sh pane tekshirilmaydi) | `screen` | begona pane — javobsiz. Ofis hali tanlanmagan va pane boshqa ofisda bo'lsa, klient o'sha ofisga o'tadi (qayta ulanish) |
| `fit` | `pane`, `cols`: 40–400, `rows`: 10–200 (butun) | yo'q | bor; faqat kuzatilayotgan pane | `screen` | o'lcham butun son emas, oraliqdan tashqarida yoki pane kuzatilmayotgan bo'lsa — e'tiborsiz |
| `scroll` | `pane`, `up`: boolean, `n?`, `x?`, `y?`: son ≥ 1 | yo'q | bor; faqat kuzatilayotgan pane | `screen` (`back` > 0 — tarix, `cursor: 0`) | `n` ≤ 10 hodisa (sichqoncha) yoki `back` ≤ tmux `history_size` |
| `input` | `pane`, `data`: satr | yo'q | bor | `screen` (tezlashgan capture) | `data` satr bo'lmasa — e'tiborsiz; uzunligi faqat kadr chegarasi bilan cheklangan |
| `task` | `pane`, `text`: bo'sh bo'lmagan satr | yo'q | agentsOnly | `toast` (uyg'otish yoki xato) | bo'sh `text` — e'tiborsiz |
| `model` | `pane`, `model`: `opus` \| `sonnet` \| `haiku` \| `fable` | yo'q | agentsOnly | `model-result` | noma'lum model — `model-result {ok:false, err:"noma'lum model"}` |
| `convos` | `dir`: satr | yo'q | — | `convos` | `dir` bo'lmasa yoki bo'sh bo'lsa `.` ishlatiladi; satr bo'lmasa so'rov e'tiborsiz |
| `open` | `dir`: satr, `resume?`: suhbat UUID'si \| `null` | yo'q | — | `opened`, keyin shu ofisga obuna va `state` | `resume` UUID bo'lmasa — `opened {ok:false}`; papka topilmasa — `opened {ok:false}` |
| `answer_permission` | `pane`, `id`: 1–64 belgi, `choice`: 1–8 belgi (`options[].key`), `confirm?`: `"always"` | yo'q → `err:"guest"` | agentsOnly | `permission-result` | `id` noto'g'ri bo'lsa `stale`, `choice` noto'g'ri bo'lsa `choice`; `confirm` faqat aynan `"always"`, boshqa qiymat — `choice` |
| `close_office` | `office`: `cp-*` (≤ 64 belgi), `confirm`: `"close"`, `force?`: boolean | yo'q → `err:"guest"` | — | hammaga `office-closing` (closing, keyin closed/error), so'rovchiga `close-result` | `confirm` aynan `"close"` bo'lmasa — kadr tashlanadi. Ofis joriy `offices` da bo'lmasa — `unknown`, `cp-javlonbek` — `personal` (buyruq chaqirilmaydi). Klient boshiga va ofis boshiga bir vaqtda bitta yopish, ikkinchisi — `busy-request`. Server faqat `cpanel-office close <ofis> [--force]` ni chaqiradi (`OFFICE_CLOSE_CMD`, 20 s). Yopilish davomida shu ofis pane'lariga `watch`/`fit`/`scroll`/`input`/`task`/`model` jim rad etiladi, `answer_permission` — `err:"pane"`, ochiq ko'zgular (`screen`) to'xtaydi. Muvaffaqiyatdan keyin darhol poll — ofis `offices` dan chiqadi (`docs/tasks/close-office.md` §2) |

## 3. Server → klient

| `t` | Maydonlar | Qachon | Mehmon | v1 / v2 |
|---|---|---|---|---|
| `hello` | `guest`: boolean, `v`: `3`, `caps`: string[], `catalogVersion`: `""` (F-5, `docs/protocol-v3.md` §6.4 — hammaga bir xil; v2 klient `v`/`caps` ni e'tiborsiz qoldiradi) | ulanganda, doim birinchi | ha (`guest:true`, `caps:["view"]`) | bir xil |
| `state` | `offices`: `cp-*` satrlar; `office`: Office \| `null`; `guestShare`: GuestShare \| `null` (§4, faqat egasiga) | obuna bo'lganda, ofis almashganda, tab ko'ringanda, holat yoki ro'yxat o'zgarganda (o'zgarmasa yuborilmaydi) | ha: `office` — guestView (§4), `offices` — faqat `OFFICE_GUEST_OFFICES`, `guestShare` maydoni yo'q | bir xil |
| `notifs` | `items`: Notif[] (≤ 200), `initial?`: `true` | ulanganda (`initial:true`); v1 ga har yangi yozuvda; hammaga fayl almashganda (rotate) | yo'q | ikkalasi |
| `notif-add` | `items`: Notif[] (≥ 1, faqat yangilari) | yangi yozuv paydo bo'lganda | yo'q | faqat v2 |
| `screen` | `pane`, `screen`: satr (ANSI), `cols`, `rows`, `cx`, `cy`: butun son, `cursor`: `0`\|`1`, `dead`: `0`\|`1`, `back`: butun ≥ 0 | kuzatilayotgan pane ekrani o'zgarganda (100/250/1000 ms) | yo'q | bir xil |
| `model-result` | `ok`, `role`: satr; `ok:true` — `model`; `ok:false` — `err`: matn | `model` javobi | yo'q | bir xil |
| `permission-result` | `ok`, `pane`, `id`, `choice`: klient yuborgan qiymat (≤ 64 belgili satr bo'lmasa `null`); `ok:false` — `err` (§5) | `answer_permission` javobi | faqat `err:"guest"` | bir xil |
| `convos` | `dir`: satr, `list`: `[{id, when, title}]` (satrlar) | `convos` javobi | yo'q | bir xil |
| `opened` | `ok`: boolean, `err`: satr (tekshiruv xatosi yoki `cpanel` stderr'i; `ok:true` da odatda `""`) | `open` javobi: tekshiruv xatosi yoki `cpanel` tugaganda | yo'q | bir xil |
| `toast` | `text`: satr | `task`: uyg'otish boshlandi yoki yuborishda xato | yo'q | bir xil |
| `close-result` | `ok`, `office`: so'ralgan ofis; `ok:false` — `err` (§5); `busy?`: rollar (satr 1–64, ≤ 32) — faqat `err:"busy"` da | `close_office` javobi, faqat so'rovchiga. Buyruq stdout/stderr'i hech qachon uzatilmaydi | faqat `err:"guest"` (o'zi yuborgan `office` bilan) | bir xil |
| `office-closing` | `office`, `state`: `closing` \| `closed` \| `error`; `state:"error"` — `err` (`unknown`, `busy`, `personal`, `refused`, `failed`, `timeout`) | barcha egasi klientlariga: `cpanel-office close` boshlanganda `closing`, tugaganda `closed` yoki `error` (so'rovchi bundan tashqari `close-result` oladi) | yo'q | bir xil (v1 klient noma'lum `t` ni e'tiborsiz qoldiradi) |

Boshqa turlar yuborilmaydi.

## 4. Obyektlar

- **Office**: `{sess, repo, dir, branch, agents: Agent[] (≥ 1), services: Service[]}`. Bo'sh holat (`agents` bo'sh) yuborilmaydi — oxirgi holat qoladi.
- **Agent**: `{role, pane, state: busy|waiting|idle|off, when, what, model?, color?, tokens: {today, total, ctx, helpers, parts: son[]}, helpers: [{type, desc}] (≤ 4), permission?}`. `model` va `color` tmux meta'si topilmasa yo'q bo'ladi. `state` qiymatini server tekshirmaydi, u `cpanel-state` dan keladi.
- **Service**: `{name, pane, running: boolean, code: satr}` — faqat `srv:*` oynalar.
- **Permission** (`agents[i].permission`): faqat `waiting` agentda va dialog aniq tanilganda bo'ladi, aks holda maydonning o'zi yo'q.
  - `{id: 12 ta hex, type: tool|trust|question|plan, prompt: 1–200, detail: 0–200, options: [{key, label: 1–120, kind}] (≤ 9), truncated?: true, since?}`.
  - `since` — shu `pane`+`id` dialogi birinchi aniqlangan vaqt, epoch **ms** (butun son). Tiklar orasida o'zgarmaydi. Yangi `id` yoki yopilib qayta ochilgan dialog yangi `since` oladi. Sxemada ixtiyoriy, hozirgi server uni doim qo'yadi.
  - Uzunliklar belgi (code point) bilan o'lchanadi. Kesilgan matn `…` bilan tugaydi va `truncated: true` qo'yiladi.
  - `key` — `1`–`9`, `y` yoki `n`, takrorlanmaydi. Dialogdagi asl raqam saqlanadi, shuning uchun bo'shliq bo'lishi mumkin (1, 2, 4).
  - `kind`: `allow` \| `allow_always` \| `deny` \| `other`.
  - `trust` dialogida `options` doim `[]`: javob faqat terminaldan beriladi. Boshqa turlarda kamida 1 ta variant bo'ladi.
  - `prompt`, `detail` va `label` — ishonchsiz matn. Ularni faqat `textContent` bilan chizing.
- **Notif** (`notifs`/`notif-add` yozuvi). Mehmonga yuborilmaydi. v1 klientlar ham xuddi shu yozuvlarni oladi.
  - Hook maydonlari o'zgarmaydi: `id`, `ts` (**soniya**, kasr), `sess`, `pane`, `role`, `msg`, `warn`. Server ularni tekshirmaydi, boshqa maydonlar ham o'tadi.
  - Server qo'shadi:
    - `office` — `sess` bo'lsa, shunga teng.
    - `kind`: `permission` \| `done` \| `error`. Yozuvda shulardan biri bo'lsa saqlanadi, aks holda `warn === true` → `permission`, qolgani → `done`.
    - `key` = `` `${office}:${role || service}:${kind}` `` — klient bir xodim yoki servis hodisalarini shu bo'yicha birlashtiradi.
  - **Servis to'xtadi** (faqat egasi serveri): ofis holatida `services[].running` `true` → `false` o'tganda server o'zi yozuv yaratadi:
    - Shakli: `{id, ts, sess, office, role: "", service, kind: "error", msg: "<nom> to'xtadi", warn: false, key}`.
    - Faqat o'tishda yaratiladi. Birinchi ko'rishdayoq to'xtagan, to'xtab turgan yoki yo'qolgan servis hodisa emas.
    - Faylga yozilmaydi. `notifs` ro'yxatiga qo'shiladi (200 chegarasi bilan, rotate'dan keyin ham qoladi) va oddiy yozuvdek ketadi: v2 ga `notif-add`, v1 ga to'liq `notifs`.
    - Cheklov: kuzatuvchi faqat poller fetch qiladigan ofislarni, ya'ni ko'rinadigan obunachisi bor ofislarni ko'radi. Hech kim ochmagan ofisda servis to'xtasa, bildirishnoma bo'lmaydi.
- **guestView** (mehmon `state.office`):
  - `dir: ""`, `pane: ""` (agent va servisda), `helpers[].desc: ""`.
  - `branch: ""`. Faqat `OFFICE_GUEST_SHOW_BRANCH=1` bo'lsa branch nomi ko'rinadi.
  - `what` qisqartiriladi: birinchi so'z; `waiting` bo'lsa "ruxsat kutyapti".
  - `tokens` ixtiyoriy. `permission` va allowlist'da (`auth.js`) yo'q boshqa maydonlar umuman bo'lmaydi.
  - Mehmonga yuborilgan hech bir kadrda ulashilmagan ofis nomi, pane id yoki papka yo'li bo'lmaydi. Istisno: `permission-result` mehmonning o'zi yuborgan `pane` ni, `close-result` — o'zi yuborgan `office` ni qaytaradi.
- **guestShare** (`state.guestShare`): `{enabled: boolean, offices: cp-* satrlar (≤ 64), showBranch: boolean} | null` — `docs/architecture.md` §3.6.2, `server/guest-share.js`.
  - Faqat egasi klientiga ketadi, unga har `state` da bo'ladi. Mehmon `state` ida bu maydon umuman yo'q.
  - Manba — `cpanel-office guest start/stop` yozadigan fayl (`OFFICE_GUEST_SHARE_FILE`, standart `~/.cache/claude-office-guest.json`). Fayl yo'q yoki buzilgan bo'lsa `null`. Fayldagi boshqa maydonlar (`port`, `since`) uzatilmaydi.
  - Fayl o'zgarsa, keyingi poll'da egasi klientlariga yangi `state` ketadi.

## 5. Xato kodlari

`permission-result.err`:

| `err` | Ma'nosi | UI |
|---|---|---|
| `guest` | mehmon javob bera olmaydi | tugmalar mehmonda umuman ko'rsatilmaydi |
| `pane` | pane joriy ofis agentlari orasida yo'q (servis pane'i ham) | holatni yangilash |
| `stale` | `id` eskirgan yoki noto'g'ri, dialog ekranda yo'q, javob allaqachon ketmoqda | "Dialog yopilgan" |
| `choice` | `choice` variantlarda yo'q, faqat terminaldan beriladigan variant (trust, auto mode / accept edits) yoki `allow_always` uchun `confirm:"always"` yo'q | — |
| `tmux` | tmux xatosi yoki server ichki xatosi | qayta urinish yoki terminal |
| `cap` | ulanish `caps`'ida `permit` yo'q (runtime ruxsat dialoglarini bermaydi; `docs/protocol-v3.md` §6.5) | tugmalar ko'rsatilmaydi |

`close-result.err` (`office-closing.err` — shulardan `unknown`, `busy`, `personal`, `refused`, `failed`, `timeout`):

| `err` | Ma'nosi |
|---|---|
| `guest` | mehmon ofisni yopa olmaydi |
| `unknown` | ofis serverning `offices` ro'yxatida yo'q yoki `cpanel-office` topmadi (kod 2) — allaqachon yopilgan |
| `busy` | `force` siz, ofisda `busy`/`waiting` xodim bor (kod 3); `busy` — rollar |
| `personal` | shaxsiy ofis (`cp-javlonbek`): server buyruqni chaqirmaydi; `cpanel-office` kod 3 `{"err":"personal"}` bo'lsa ham |
| `refused` | boshqa rad (kod 3, masalan buzilgan JSON) |
| `failed` | `cpanel-office` xatosi (kod 1), topilmadi yoki boshqa chiqish kodi |
| `timeout` | 20 s ichida tugamadi |
| `busy-request` | shu klient boshqa yopishni kutyapti yoki shu ofis boshqa klient tomonidan yopilmoqda |
| `cap` | ulanish `caps`'ida `close` yo'q (egasi; mehmonga baribir `guest`; `docs/protocol-v3.md` §6.5) |

UI matnlari: `ui3/strings.js` → `S.closeOffice` (DS `design/close-office.md` §8). Bu yerda takrorlanmaydi.

`model-result.err`, `opened.err`, `toast.text` — foydalanuvchiga ko'rsatiladigan o'zbekcha matn, kod emas.

Ulanish:

| Kod | Qayerda | Sabab |
|---|---|---|
| HTTP `401` (upgrade) | mehmon | mehmon kirmagan (`co_guest` yo'q yoki eskirgan) |
| HTTP `403` (upgrade) | ikkalasi | egasi: so'rov lokal emas (proxy sarlavhasi, begona Host), begona Origin yoki egasi tokeni yo'q; mehmon: Origin sahifa host'idan emas yoki umuman yo'q |
| HTTP `429` (upgrade) | mehmon | bitta IP'dan ulanishlar soni `OFFICE_GUEST_MAX_PER_IP` (3) ga yetgan |
| HTTP `503` (upgrade) | mehmon | jami mehmonlar 20 tadan (`MAX_GUESTS`) oshgan |
| WS `1009` | ikkalasi | kadr 64 KiB dan katta |
| WS `1008` | mehmon | xabar tezligi: 10/s, zaxira 20; 10 s ichida 200 tadan ortiq xabar tashlansa ulanish yopiladi |

Brauzer upgrade rad kodini ko'rmaydi, unga `1006` keladi. Klient ketma-ket 2 ta muvaffaqiyatsiz ulanishdan keyin `GET /auth/status` → `{mode, ok}` so'raydi.

## 6. Ma'lum farqlar

Tuzatilganlar:

- `fit`: `cols`/`rows` butun son va 40–400 × 10–200 bo'lmasa e'tiborsiz (fix-ws-input).
- `convos`: satr bo'lmagan `dir` — so'rov e'tiborsiz; `dir` berilmasa `.`; javobdagi `dir` har doim satr (fix-ws-input).
- `state.guestShare` endi yuboriladi (`server/guest-share.js`, faqat egasiga).
- Notif yozuvlarida `office`/`kind`/`key`, "servis to'xtadi" hodisasi va `permission.since` qo'shildi (feat-notifs-kind).
- Noma'lum model endi javobsiz qolmaydi: `model-result {ok:false, err:"noma'lum model"}` qaytadi.
- `trust`: `docs/architecture.md` §3.6.1 (M7) endi kod bilan bir xil — `options: []`, javob faqat terminaldan.
- Ofisni yopish (feat-close-office): `close_office`, `close-result`, `office-closing` qo'shildi.
- Kiruvchi kadr tekshiruvi (§1, feat-ws-validate): noto'g'ri turdagi maydonli kadrlar endi tashlanadi. Masalan, `office.sess` son yoki obyekt bo'lsa standart ofisga o'tilmaydi, `visibility.hidden` satr bo'lsa truthy deb o'qilmaydi. `answer_permission` da `confirm` `"always"` bo'lmasa javob `err: "choice"`. Haqiqiy klientlar (ui3, core, eski `office.js`) bunday kadr yubormaydi.
