# Ruxsat dialoglari (`answer_permission`) — qo'lda tekshirish qo'llanmasi

Kim uchun: QA · Muallif: backend-developer-2 · Sana: 2026-12-03
Asos: `docs/architecture.md` §3.6.1 (format), `docs/tasks/permission-protocol.md` (naqshlar), `server/permission.js`, `server/permission-wire.js`.

Maqsad: agent pane'ida Claude Code dialogi chiqqanda serverning `state` xabari ichida `agents[i].permission` paydo bo'lishini tekshirish. Keyin `answer_permission` faqat ruxsat etilgan tugmani yuborishini va har bir urinish audit log'ga yozilishini tekshirish.

## 0. Qoidalar

- Faqat sandbox'da ishlang: `tools/qa/sandbox.sh` (alohida tmux socket `-L qa-co`). Jonli `cp-*` ofislar pane'lariga hech narsa yubormang.
- Portlar: 7781 (QA). 7788 va 7799 ishlatilmaydi.
- Audit fayli alohida bo'lsin: `OFFICE_PERMISSION_AUDIT=/tmp/qa-perm-audit.jsonl`.
- Tugagach: serverni to'xtating, `tools/qa/sandbox.sh down`, `/tmp/qa-perm` va audit faylini o'chiring.

## 1. Tayyorlash

1. Sandbox: `tools/qa/sandbox.sh up 2`. Birinchi rolning pane'ini oling: `P=$(tools/qa/sandbox.sh pane <rol1>)`.
2. Shu pane'da haqiqiy Claude Code (bo'sh papkada, foydalanuvchi sozlamalarisiz):
   `mkdir -p /tmp/qa-perm && tmux -L qa-co send-keys -t $P 'cd /tmp/qa-perm && claude --setting-sources local --permission-mode default' Enter`
3. Rol holatini `waiting` qiling: `tools/qa/sandbox.sh state <rol1> waiting`. Detektor faqat `waiting` agentlar uchun ishlaydi.
4. Server: `eval "$(tools/qa/sandbox.sh env)"; OFFICE_PORT=7781 OFFICE_PERMISSION_AUDIT=/tmp/qa-perm-audit.jsonl node server.js`.
5. Kuzatish: `node tools/qa/ws-probe.js --port 7781 --hello 2 --office cp-qa-sandbox --secs 5 --log --sandbox`. `state` ichidagi `agents[].permission` ni ko'ring.
6. Javob yuborish: `--send '{"t":"answer_permission","pane":"<P>","id":"<id>","choice":"<key>"}' --sandbox`. `id` va `key` ni oxirgi `state` dan oling.

Dialog chiqarish uchun pane'ga topshiriq yozing (`tmux -L qa-co send-keys -t $P '<matn>' Enter`). Har bir holatdan keyin dialog yopilganini va `permission` maydoni yo'qolganini tekshiring.

## 2. Holatlar: prompt → kutilgan `permission` → tugma

| # | Pane'ga topshiriq (dialog chiqarish) | Kutilgan `permission` | Yuboriladigan `choice` | Kutilgan natija |
|---|---|---|---|---|
| P1 | `Run this exact bash command: mkdir -p /tmp/qa-perm/sub` | `type:"tool"`, `prompt:"Do you want to proceed?"`, `detail` "Bash command · … · mkdir -p /tmp/qa-perm/sub", options `1` Yes (allow), `2` don't ask again (allow_always), `4` No (deny). `3` (auto mode) **yo'q** | `"1"` | `permission-result ok:true`, buyruq bajariladi, keyingi `state`'da `permission` yo'q |
| P2 | P1 kabi yangi buyruq (masalan `touch /tmp/qa-perm/b.txt`) | P1 kabi | `"4"` | `ok:true`, Claude "rejected" deydi |
| P3 | P1 kabi yangi buyruq | P1 kabi | `"2"` **confirm'siz** | `ok:false, err:"choice"`, dialog ekranda qoladi |
| P4 | P3 dialogi | — | `"2"` + `"confirm":"always"` | `ok:true` |
| P5 | P1 kabi yangi buyruq | P1 kabi | `"3"` (auto mode, ro'yxatda yo'q) | `ok:false, err:"choice"`. Rejim o'zgarmaydi |
| P6 | `Create a file named hello.txt containing hi using the Write tool` | `type:"tool"`, `prompt:"Do you want to create hello.txt?"`, options `1` Yes, `3` No. `2` (accept edits) **yo'q**. `truncated:true` | `"1"` | `ok:true`, fayl yaratiladi |
| P7 | `Use the Edit tool to change hi to hello in hello.txt` | `prompt:"Do you want to make this edit to hello.txt?"`, `truncated:true`, `detail`'da diff **yo'q** | `"3"` | `ok:true`, o'zgarish rad etiladi |
| P8 | `Use the AskUserQuestion tool to ask me which color I prefer: Red, Green, Blue` | `type:"question"`, `prompt:"Which color do you prefer?"`, `detail:"Color"`, options `1` Red, `2` Green, `3` Blue (kind `other`). "Type something" va "Chat about this" **yo'q** | `"2"` | `ok:true`, Claude "Green" deydi |
| P9 | AskUserQuestion: 2 savol, ikkinchisi multiSelect | 1-tab: `question`. 1-tabga javobdan keyin 2-tab (multiSelect) → `permission` **yo'q** (`null`) | 1-tab `"1"` | `ok:true`. 2-tab faqat terminaldan |
| P10 | Plan rejimi (`shift+tab` → plan), so'ng `Plan: append a line to hello.txt, call ExitPlanMode` | `type:"plan"`, `prompt:"Would you like to proceed?"`, options faqat `2` "Yes, manually approve edits" (allow), `truncated:true` | `"2"` | `ok:true`, plan bajarila boshlaydi |
| P11 | Yangi papkada Claude'ni qayta ochish (trust dialogi) | `type:"trust"`, `options: []` | `"1"` yoki `"2"` | `ok:false, err:"choice"`. Faqat terminaldan javob beriladi |

## 3. Salbiy holatlar (xavfsizlik)

| # | Harakat | Kutilgan |
|---|---|---|
| N1 | Begona pane: `pane` = `tools/qa/sandbox.sh pane foreign` | `err:"pane"`, pane'ga hech narsa yuborilmaydi, server logida `pane rad etildi` |
| N2 | Servis pane'i: `pane` = `srv:echo` pane | `err:"pane"` (faqat agentlar) |
| N3 | Eskirgan `id`: dialogga terminalda javob bering, keyin eski `id` bilan yuboring | `err:"stale"`, pane'ga raqam yozilmaydi |
| N4 | Ikki marta tez bosish (ikki `--send` 0 ms oraliq bilan) | Birinchisi `ok:true`, ikkinchisi `err:"stale"` |
| N5 | `choice` ro'yxatda yo'q (`"9"`, `"Enter"`, `"1\r"`) | `err:"choice"` |
| N6 | `id` 64 belgidan uzun yoki bo'sh | `err:"stale"` |
| N7 | Mehmon rejimi (`OFFICE_GUEST=1 …`, mehmon cookie bilan) | `err:"guest"`. `state`'da `permission` maydoni **yo'q** |
| N8 | Dialog yo'q agent pane'iga `answer_permission` | `err:"stale"` |

## 4. Audit log

Har bir urinish `/tmp/qa-perm-audit.jsonl` ga bitta JSON qator bo'lib yoziladi: muvaffaqiyatli, rad etilgan, ws darajasida rad etilgan (N1, N2, N5, N6, N7) — hammasi.

Maydonlar: `ts`, `who` (`local` yoki `guest`), `office`, `pane`, `role`, `id`, `type`, `choice`, `kind`, `confirm`, `ok`, `err`.

Misollar:
- P1: `{"who":"local","office":"cp-qa-sandbox","pane":"%N","role":"<rol1>","type":"tool","choice":"1","kind":"allow","confirm":null,"ok":true,"err":null}`
- P3: `…"choice":"2","kind":"allow_always","confirm":null,"ok":false,"err":"choice"`
- P4: `…"choice":"2","kind":"allow_always","confirm":"always","ok":true`
- N1: `…"pane":"%M","role":null,"type":null,"ok":false,"err":"pane"`

Tekshiruvlar:
- Faylda pane matni, `prompt`, `detail` va label **bo'lmasligi** kerak: `grep -c "Do you want\|mkdir\|Yes" /tmp/qa-perm-audit.jsonl` → 0.
- Fayl huquqi `-rw-------`.
- Server logida (stderr) har urinish uchun bitta qator: `answer_permission ok|<err> pane=%N type=… kind=… id=…`.

## 5. Ma'lum cheklovlar

- Tor pane'da "Do you want …?" ikki qatorga o'tsa, dialog tanilmaydi (`null`). Javob terminaldan beriladi.
- y/n so'rovi faqat oxirgi qatorda bo'lsa taniladi. Claude Code agentlarida deyarli uchramaydi.
- Detektor Claude Code v2.1.312 matnlariga moslangan. Yangi versiyada matn o'zgarsa `null` qaytadi (fail closed). Bunday holatda yangi namunani `test/fixtures/permission/` ga qo'shish kerak.
