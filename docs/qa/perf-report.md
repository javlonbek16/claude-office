# Perf hisobot: claude-office (Reliz A)

## 1. Server (backend-developer, 2026-12-03)

### Nima o'lchandi
Node server jarayonining CPU sarfi va uning bola jarayonlari (`cpanel-state`, `tmux`, `git`) birga. Qiymat 1 yadroga nisbatan foizda berilgan. Manba — `/proc/<pid>/stat`: utime+stime va cutime+cstime, 20 s oyna.

### Metodika
- **Skriptlar:** o'sha paytdagi `tools/perf/srvcpu.js` (0/1/3/5 klient) va `srvcpu2.js` (1 klient + drawer, ya'ni `watch`) hamda qo'shimcha ssenariylar: 3 xil ofisda 5 klient, `visibility hidden` va 30 s'dagi `state` xabarlari soni. Hozir hammasi `tools/qa/srvcpu.js` parametrlarida.
- **Ulanish:** har klient — Origin'siz WS. Ulangandan keyin 2 s isinish, keyin 20 s o'lchov.
- **Server:** haqiqiy HOME, jonli tmux, 7 ta ofis. O'lchov vaqtida kuzatilgan ofis cp-claude-office edi, 12 agentdan 7–8 tasi band.
- **Port:** dev serverlar faqat 7801+ portda. 7788 — ishlab turgan nusxa, 7799 — Funnel orqali mehmon porti.
- **Shovqin:** noutbuk umumiy (16 yadro, boshqa ofislar ham ishlaydi). "Oldin" o'lchovi load ~6–7 da, "keyin" o'lchovi load ~13 da olingan. Shuning uchun "keyin" raqamlari biroz oshirilgan bo'lishi mumkin, sharoit yaxshilansa natija kamaymaydi. Har ssenariy bir marta o'lchangan, farq ±2 p.p. atrofida.
- **"Oldin":** baseline b5aa03f (eski bitta `server.js`), 7799 portda.
- **"Keyin":** `stage1-server` a6a772d bilan bir xil kod (main'ga ac6c5e9 bilan merge qilingan), 7802 portda.

### Natijalar

| Ssenariy | Oldin | Keyin | Maqsad (brief) | Holat |
|---|---|---|---|---|
| 0 klient | 0.0 % | 0.2 % | ≤ 0.5 % | ✅ |
| 1 klient | 21.0 % | 12.6 % | ≤ 20 % (SA: ~10 %) | ✅ |
| 3 klient, bitta ofis | 55.3 % | 12.4 % | klient soniga bog'liq emas (±2 p.p.) | ✅ |
| 5 klient, bitta ofis | 83.6 % | 14.5 % | ≤ 22 % | ✅ |
| 5 klient, 3 xil ofis | — | 20.4 % | ≤ 3 × (1 klient) = 37.8 % | ✅ |
| 1 klient, `visibility hidden` | — | 0.3 % | ≤ 1 % | ✅ |
| 1 klient + drawer | 33.4 % | 15.5 % (+2.9) | ≤ +4 % | ✅ |

30 s davomida yuborilgan `state` xabarlari:

| Ofis | Xabarlar | Izoh |
|---|---|---|
| cp-auth-service (hamma agent `off`) | 0 | holat o'zgarmasa xabar yo'q — mezon bajarildi |
| cp-oos-service (bir qismi band) | 3 | faqat haqiqiy o'zgarishda |
| cp-claude-office (7–8 agent band) | 30 | `cpanel-state` dagi band agentning `when` maydoni ("31s", "2m") har soniya o'zgaradi, shuning uchun har soniyada bittadan xabar ketadi |

### Nima uchun tezlashdi
- **Bitta poll:** har ofis uchun bitta poll, har klient uchun alohida emas. Tikda bitta `tmux list-sessions` va bitta `cpanel-state --all --json` chaqiriladi, ular ishlamasa eski formatga qaytiladi. Natijada klient soni CPU'ga deyarli ta'sir qilmaydi.
- **Faqat o'zgarganda:** holat faqat o'zgarganda yuboriladi. Mehmon ko'rinishi har o'zgarishda bir marta hisoblanadi.
- **Yashirin tab:** `visibility hidden` bo'lgan klient poll'ni ham, ekran ko'zgusini ham to'xtatadi.
- **Ekran ko'zgusi:** bitta `tmux display \; capture-pane` exec bilan ishlaydi. Interval moslashuvchan: kiritishdan keyin 100 ms, o'zgarib tursa 250 ms, jim bo'lsa 1 s.
- **Exec va fs:** exec parallelligi ≤ 4 (interaktiv amallar navbatsiz), sinxron fs chaqiruvlari async'ga o'tkazilgan, sessiyalar 1 s keshlanadi.
- **Bildirishnomalar:** `fs.watch` va tail ishlatiladi. v2 klientga faqat yangi yozuvlar (`notif-add`) yuboriladi, har safar 31 KB emas.
- **HTTP:** ETag/`Last-Modified` bilan qayta yuklashda 304 qaytadi.

### Qolgan narx va keyingi qadamlar
- 1 klient narxining ~85 % i bola jarayonlarga to'g'ri keladi: `cpanel-state --all --json` (~0.10 s CPU/tik), `tmux` meta va `git branch`. Keyingi tejash cpanel tomonida mumkin, masalan `git branch`ni keshlash yoki tmux control mode push (alohida qaror).
- `when` maydoni sababli band ofisda har soniyada xabar ketadi. Klient vaqtni o'zi hisoblasa (`since` timestamp), bu ham 0 ga tushadi. Bu protokol o'zgarishi — architect qarori.

### Qayta o'lchash
```bash
uptime   # 1-min load < 14
OFFICE_PORT=7802 node server.js &
node tools/qa/srvcpu.js --port 7802 --clients 0,1,3,5
node tools/qa/srvcpu.js --port 7802 --clients 5 --offices cp-a,cp-b,cp-c
node tools/qa/srvcpu.js --port 7802 --clients 1 --hidden
kill %1
```
Drawer ssenariysi (`--watch %pane`) faqat sandbox pane'i bilan o'lchanadi (`tools/qa/sandbox.sh`). Jonli ofis pane'ini bermang.

## 2. Klient (QA qo'shadi)
