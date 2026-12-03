# Ofisni yopish (UI'dan) — kontrakt

- Holat: taklif, 2026-12-03 (system-architect). Reliz C. Foydalanuvchi talabi: "ofisni o'chirish/yopish UI'da imkoni yo'q".
- Egalari: cpanel tomoni — system-architect (`cpanel-office close`); server — backend-developer-2; UI spec — ui-ux-designer; UI — frontend-developer-2; QA — qa-engineer.

## 0. Ma'no

"Yopish" = ofisning tmux sessiyasi (`cp-<repo>`) va undagi barcha jarayonlar to'xtaydi: xodimlar (Claude), servislar (`srv:*`), uxlab yotgan oynalar. Repo, git, suhbat fayllari (`~/.claude/projects`), Notion va cpanel konfiguratsiyasi o'zgarmaydi. Ofisni keyin `cpanel <papka>` yoki UI'dagi "Ofis ochish" bilan qayta ochish mumkin, team-lead suhbatini davom ettiradi.

"Ro'yxatdan olib tashlash" yoki "o'chirish" (repo/konfiguratsiyani yo'q qilish) QILINMAYDI.

Hozir cpanel'da yopish buyrug'i yo'q (tekshirildi: cpanel, cpanel-lib, cpanel-offices, cpanel-nap/zzz/wake, cpanel-srv). Qo'lda `tmux kill-session -t cp-<repo>` qilinadi.

## 1. cpanel tomoni: `cpanel-office close <sess> [--force]` (system-architect)

- Nom `^cp-[A-Za-z0-9._-]+$`, sessiya mavjud bo'lishi shart. `cp-javlonbek` hech qachon yopilmaydi (shaxsiy).
- `--force` siz: ofisda `busy` yoki `waiting` holatdagi xodim bo'lsa, rad etiladi (kod 3, stdout'ga JSON `{"err":"busy","busy":[rollar]}`).
- Tartib:
  1. har `srv:*` oynasi uchun `cpanel-srv stop` (Ctrl+C, servis o'zini toza to'xtatsin);
  2. har xodim pane'iga (Claude ishlayotgan bo'lsa) `/exit` + Enter (cpanel-nap naqshi), uxlab yotganlarga hech narsa;
  3. ≤10 s kutiladi (hamma Claude chiqsa — darhol), keyin `tmux kill-session -t =<sess>` — faqat shu sessiya, `kill-server` hech qachon;
  4. ofis mehmonga ulashilgan bo'lsa, `claude-office-guest.json` dagi ro'yxatdan olib tashlanadi. Ishlab turgan mehmon serveri ofisni ro'yxatda ko'rmay qo'yadi.
- Audit: `~/.cache/cpanel/office-audit.jsonl` ga (0600) `{ts, action:"close", sess, force, by:"ui"|"cli", result}`.
- Chiqish kodlari: 0 — yopildi, 2 — topilmadi, 3 — rad etildi (busy yoki shaxsiy ofis), 1 — xato. stdout'ga bitta JSON qator chiqadi.
- `tmux`, `cpanel-state`, `cpanel-srv` PATH'dan olinadi: QA sandbox'i o'z shim'lari (o'z socket'i) bilan ishlaydi. `CPANEL_CLOSE_BY=ui` — server audit uchun beradi.
- Holat (2026-12-03): yozildi, izolyatsiyalangan socket'da sinaldi (unknown/personal/usage/busy/force, guest fayli, audit 0600; ~150 ms). Zaxira `cpanel-office.bak-close-2026-12-03`.
- Ishlatishdan oldin `.bak-<sana>` zaxira olinadi, javlonbek-team-lead'ga xabar beriladi.

## 2. Server (backend-developer)

- Klient → server: `close_office {office, confirm: "close", force?: boolean}`.
  - Faqat egasi qila oladi. Mehmon yuborsa: `close-result {ok:false, err:"guest"}`.
  - `office` serverning joriy `offices` ro'yxatida bo'lishi shart, aks holda `err:"unknown"`.
  - `confirm` aynan `"close"` bo'lmasa, kadr tashlanadi.
  - ws-validate: yangi tur uchun RULES + protocol-v2.md + test (§ "yangi tur" qoidasi).
- Bajarish: `execFile(config.CLOSE_CMD, ["close", office, ...(force ? ["--force"] : [])])`, timeout 20 s.
  - `CLOSE_CMD` standarti `cpanel-office`, env: `OFFICE_CLOSE_CMD`.
  - Har klient uchun bir vaqtda bitta yopish; parallel so'rovga `err:"busy-request"`.
- Javob: `close-result {ok, office, err?: "guest"|"unknown"|"busy"|"personal"|"refused"|"failed"|"timeout"|"busy-request", busy?: [rollar]}`. `personal` — shaxsiy ofis (`cp-javlonbek`: server o'zi yoki cpanel-office kod 3 `{"err":"personal"}`), `refused` — boshqa kod 3 holati (arxitektor qarori).
  - Muvaffaqiyatdan keyin poller darhol yangilanadi: ofis `offices` dan chiqadi.
  - Shu ofisda turgan klientlar mavjud qoidaga ko'ra birinchi ofisga o'tadi.
- Yopilish davomida shu ofisga `task`/`input`/`answer_permission` rad etiladi, ochiq mirror'lar (watch) to'xtatiladi.
- Server faqat `cpanel-office close` ni chaqiradi, tmux'ga o'zi tegmaydi (yopish mantig'i bitta joyda; server testlarida soxta CLOSE_CMD).
- Server audit logi (obs-logging): `close_office` urinishi va natijasi. Mehmon urinishi `guest-audit` ga ham yoziladi.
- `office-closing` broadcast — closing → closed/error, qo'shildi backend-developer-2, team-lead tasdiqlagan. Barcha egasi klientlariga: bajarish boshlanganda `{t:"office-closing", office, state:"closing"}`, tugaganda `state:"closed"` yoki `state:"error", err` (close-result kodlari, buyruq chiqishi emas). So'rovchi bundan tashqari `close-result` oladi.

## 3. UI (spec — ui-ux-designer, kod — frontend-developer-2)

- Ofis tabida "⋯" (va sichqonchaning o'ng tugmasi) → "Ofisni yopish". Mehmonda menyu yo'q.
- Ikki bosqichli tasdiq:
  - modal ochiladi: ofis nomi, ishlayotgan yoki kutayotgan xodimlar soni (state'dan), servislar soni;
  - "Yopish" tugmasi foydalanuvchi ofis nomini (`cp-` siz) yozmaguncha faol bo'lmaydi;
  - busy yoki waiting xodim bo'lsa, ogohlantirish va "Baribir yopish" chiqadi (`force:true`).
- Jarayon holati: tugma spinner bilan, 20 s timeout. Natija toast orqali ko'rsatiladi.
- Muvaffaqiyatdan keyin tab yo'qoladi, joriy ofis yopilgan bo'lsa boshqa ofis ochiladi.
- `cp-claude-office` (shu jamoa) yopilganda alohida ogohlantirish chiqadi: "bu jamoaning xodimlari ham to'xtaydi; UI serveri ishlayveradi".
- Sahna ustida backdrop-filter yo'q (DS v1.2). Modal scrim qoidasi o'zgarmaydi.

## 4. QA

- FAQAT sandbox'da (`tools/qa/sandbox.sh`, o'z socket'i). `OFFICE_CLOSE_CMD` sandbox nusxasiga yo'naltiriladi.
- ws-guard: jonli (`cp-*`, default socket) ofisga `close_office` yuborish bloklanadi. Jonli ofisda HECH QACHON sinalmaydi.
- Holatlar:
  - yopish OK;
  - busy bo'lsa rad, keyin force;
  - mehmon rad etiladi;
  - noma'lum ofis rad etiladi;
  - `cp-javlonbek` rad etiladi;
  - ikki tab bir vaqtda yopadi;
  - timeout;
  - yopilgan ofis qayta ochiladi va team-lead suhbatini davom ettiradi;
  - mehmonga ulashilgan ofis yopilsa, mehmonda yo'qoladi.

## 5. Rollout

- Reliz C bilan chiqadi. `cpanel-office close` avval chiqadi (eski server uni chaqirmaydi, zararsiz).
- Rollback: eski reliz `close_office` ni bilmaydi va kadrni jim tashlaydi. Bu zararsiz.
