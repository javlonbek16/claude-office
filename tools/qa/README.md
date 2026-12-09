# QA asboblari (claude-office refactor)

Test-plan: `docs/qa/test-plan.md`. Bu papka faqat test kodi, ilova kodiga ta'sir qilmaydi.
Taqiqlangan portlarga (7788 ishlab turgan nusxa; 7799 va Funnel'dagi boshqa portlar — architecture §6.1) skriptlar ulanmaydi va ularni rad etadi.

| Fayl | Nima uchun | Test-plan |
|---|---|---|
| `sandbox.sh` | Soxta ofis `cp-qa-sandbox` (1–12 rol, `srv:echo`, `srv:dead`), begona pane `qa-foreign` — **alohida tmux socket'da (`-L qa-co`)**. Izolyatsiyalangan HOME va shim'lar: `tmux` (→ `-L qa-co`, server jonli ofislarni ko'rmaydi), `cpanel-state` (holat override'i, qator va `--all --json`), `cpanel-wake`/`cpanel` faqat log | §0.3, F, SEC, G |
| `scene-accept.sh` | Vizual reliz qabuli bitta buyruqda (test-plan §10b VIS-01…06): `tools/qa/scene-accept.sh <oldin-ref> <keyin-ref> [papka]` — archive, test/client, sandbox 12 rol + 2 server (7781 keyin, 7784 oldin) + 2 harness (7782/7783), oldin\|keyin kompozitlar, tri/idle, IK probe, page-smoke. ~15 daq | VIS |
| `vis-compare.js` | Sukut kamera kadri oldin\|keyin yonma-yon PNG + yordamchi piksel farqi (≤ 3 % → ogohlantirish). Ilova (`/?debug`) yoki harness yo'li bilan | VIS-01..03 |
| `cam-shots.js` | Erkin kamera oldin\|keyin: haqiqiy sichqoncha hodisalari (o'ng sudrash, g'ildirak) bilan default / close (max zoom) / face (past burchak) / low (10°) / home / top (85°) kadrlari va kamera holati. Statik harness: `--base http://127.0.0.1:<port> --before /before --after /after` (`--only keyin`) | VIS, kamera |
| `face-shots.js` | Yuz yaqin kadrlari (har xodim boshiga alohida perspektiv kamera, haqiqiy sahna/yorug'lik, LOD0 majburan): portret varag'i. `node tools/qa/face-shots.js <port> <out.png> "n=12&states=off&hud=0&labels=0&chars=ow" [--lid 0] [--roles a,b] [--size 400] [--fov 30] [--side 1]` — uxlash ko'zi, blink, yuz ifodasi oldin\|keyin (statik harness, ikki port) | VIS, yuz |
| `hand-shots.js` | Kaft/son yaqin kadrlari (har xodimga perspektiv kamera, old-yuqori/chap/o'ng, stol usti va to'suvchilar yashiriladi) + bilak buralishi (hand'ning bind pozadan twist burchagi). `node tools/qa/hand-shots.js <port> <out.png> "n=12&states=off&hud=0&labels=0&ow=0" [--view 0,1,2] [--roles a,b] [--size 340] [--fov 40] [--lod 0\|1]` — uxlash/idle qo'li oldin\|keyin | VIS, qo'l |
| `wrist-probe.js` | Bilak buralishi (kaft↔lowerarm va lowerarm, median/max, drift N kadrda) va off/idle'da kaft/barmoq cho'qqilari ↔ stol old cheti (H.deskFront), chap↔o'ng barmoq masofasi; faqat raqamlar, exit 1 = FLAG. `node tools/qa/wrist-probe.js <port> "n=20&states=busy&hud=0&labels=0"` | fix-type-wrist, VIS-05/08 yonida |
| `scene-tris.js` | Harness'da draw call / tri (30 kadr medianasi), rejim, fps; idle tekshiruvi | VIS-04, PF-C |
| `scene-probe.js` | Personaj IK (barmoq uchi↔klaviatura/sichqoncha, tirsak, stol ichiga kirish) va yuz ifodasi (setFace) regressi; exit 1 = FLAG | VIS-05 |
| `scene-contact.js` | Kontakt/kesishish: laptop (qopqoq, sirt, fx ekran), team-lead barmog'i ↔ laptop/klaviatura (kiyim × jins × tana), idle pozalarda qo'l ↔ bosh/bo'yin (LOD0 mesh CPU skinning); kontakt varag'i PNG; exit 1 = FLAG | VIS-08 |
| `page-smoke.js` | Haqiqiy server faqat-ko'rish smoke: CSP, /health.json, GLB 404, konsol, CSP buzilishi, close UI, hidden → fps 0. Jonli 7788 faqat `--allow-live` bilan | VIS-06, deploy smoke |
| `ws-probe.js` | WS zondi: xabar yuborish, turlar bo'yicha sanash, vaqt chizig'i, `--quiet-after`. hello/visibility/office/watch/convos'dan boshqa xabarlar faqat `--sandbox` bilan va server sandbox ekani tasdiqlansa yuboriladi (aks holda exit 3) | P, SEC, G, PF-S8 |
| `tls-proxy.cjs` | Funnel'siz Funnel sharoiti: `https://localhost:7843` → `http://127.0.0.1:<port>` (wss ham), o'z-o'zidan imzolangan sertifikat (`/tmp/co-tls-proxy/`), Funnel kabi `X-Forwarded-For`/`-Proto` qo'shadi. Mehmon serverini `OFFICE_TRUSTED_PROXY=127.0.0.1,::1` bilan ishga tushiring. Mehmon sahifasining CSP (wss), Secure cookie va XFF tekshiruvi uchun. Faqat 127.0.0.1 (kodda tekshiriladi), §6.1 portlari (7788, 7799, 3200, 3410, 3500, 3600, 7890, 8443, 10000) rad | CSP enforce, G |
| `srvcpu.js` | Server CPU (node + bola jarayonlar), `--offices`, `--hidden`, `--watch`, `--count-exec`; 1 vs N klient farqini chiqaradi | PF-S1…S7 |
| `ws-guard.js` | Brauzer testlari uchun WS himoyasi (allowlist): hello/visibility/office/watch/convos o'tadi; qolganlari faqat `sandbox: true` + server `state`'ida faqat cp-qa-* ofislar + pane qa-co socket'ida bo'lsa. Jonli ofis ko'rinsa — `live` rejim, hammasi bloklanadi. `measure.js` uni avtomatik ishlatadi | barcha brauzer testlari |
| `owner.js` | Egasi tokeni (Reliz B): tokenni fayldan o'qish (`--sandbox` → sandbox HOME), WS/HTTP uchun `X-Office-Token`, brauzer uchun `/owner/code` → `/#c=<kod>` (`ownerGoto`). Token logga yozilmaydi; eski serverda tokensiz ishlaydi | ws-probe, srvcpu, measure |
| `measure.js` | Brauzer o'lchovi: fps, draw call va uchburchak WebGL'dan sanaladi (eski va yangi klientda bir xil), main thread, jarayon CPU, long task, tashqi so'rov/404/konsol xatolari. Chrome yoki Firefox | PF-C, PF-L, BR, D-03/04 |
| `chaos.cjs` | Chaos/soak (faqat sandbox): serverni o'zi ishga tushiradi (port 7784, audit va guest-share fayllari natija papkasida) yoki `--attach <port>`; `--minutes N` (standart 10) davomida navbat bilan: cpanel-state shim nosozligi (`$QA_SANDBOX_ROOT/fault`: fail, slow:<ms>, empty, garbage, die), sandbox tmux serverini o'chirib `up`, 20 tagacha WS klient to'lqinlari (v1/v2, hidden, watch, buzuq/chuqur/katta kadrlar, begona Origin), sandbox notifications.jsonl (axlat, ulkan qator, truncate, qayta yozish, rotate). Har 5 s RSS va /health; natija `/tmp/qa-chaos-<ts>/` (CSV, sparkline, summary.json). Exit 1: server o'ldi, /health >3 marta ketma-ket yoki RSS > 2 MB/min (1 daqiqa warm-up'dan keyin). Sandbox'ni boshqa jarayon ishlatsa rad etadi — o'z ROOT/socket'ingiz bilan: `QA_SANDBOX_ROOT=/tmp/qachaos-sb QA_TMUX_SOCK=qachaos node tools/qa/chaos.cjs --minutes 1 --up 4` (`--up` — o'zi up/down qiladi). Fault hook'lar shim'ga `up` paytida yoziladi: eski sandbox'da 1-faza o'tkazib yuboriladi | F-04, P-11, P-18, PF-S (soak) |

## Tez boshlash

```bash
uptime                                     # 1 daqiqalik load ≤ 18
tools/qa/sandbox.sh up 12                  # 12 rolli soxta ofis
( cd ../claude-office-stage1 && eval "$(../claude-office/tools/qa/sandbox.sh env)" && OFFICE_PORT=7781 node server.js ) &
tools/qa/sandbox.sh state frontend-developer waiting "Bash npm install"
node tools/qa/ws-probe.js --port 7781 --hello 2 --office cp-qa-sandbox --secs 30 --quiet-after 1500   # P-03
node tools/qa/ws-probe.js --port 7781 --sandbox --office cp-qa-sandbox --send '{"t":"input","pane":"'"$(tools/qa/sandbox.sh pane foreign)"'","data":"echo QA\r"}' --log   # SEC-01
tmux -L qa-co capture-pane -p -t "$(tools/qa/sandbox.sh pane foreign)" | grep -c QA   # 0 bo'lishi kerak
node tools/qa/measure.js --port 7781 --sandbox --path '/?debug' --office cp-qa-sandbox
# tugagach:
kill %1; tools/qa/sandbox.sh down
```

## Ruxsat paneli (Reliz B) sandbox'da

Sandbox'da haqiqiy Claude yo'q, shuning uchun dialogni fixture bilan chiqaramiz:

```bash
tools/qa/sandbox.sh permission team-lead bash-mkdir     # rol waiting, pane'da dialog matni (test/fixtures/permission/*)
# ... brauzerda ruxsat paneli / ws-probe --sandbox bilan answer_permission ...
tools/qa/sandbox.sh keys team-lead                      # pane'ga kelgan tugmalar (hex): "31" = 1, "0a" = Enter, "1b 5b 42" = ↓
tools/qa/sandbox.sh permission team-lead off            # dialogni olib tashlash, rol off
```
Audit log: `$QA_SANDBOX_ROOT/home/.cache/cpanel/permission-audit.jsonl`.

## tools/deploy.sh testlari

`node --test test/deploy` — alohida suite (`test/server` ga kirmaydi), ~2 daqiqa, load < 14 bo'lishini o'zi kutadi; boshqa og'ir ish bilan parallel ishga tushirmang. Har test /tmp da o'z sandbox'ini quradi (soxta HOME, soxta jonli papka, soxta `cpanel-office` stub, 7811–7830 portlar, o'z QA sandbox'i) — jonli nusxa, 7788/7799, haqiqiy `cpanel-office` va Funnel'ga tegilmaydi. Batafsil: `docs/ops.md` §7.

## Eslatmalar
- **Perf (PF-S) haqiqiy HOME bilan** o'lchanadi: shim (python) har `cpanel-state` chaqiruviga narx qo'shadi. Sandbox HOME — funksional va xavfsizlik testlari uchun.
- Sandbox alohida tmux serverida: socket `TMUX_TMPDIR=/tmp/qa-co/tmux`, label `qa-co`. 7788 dagi ishlab turgan ofisda ko'rinmaydi, QA serveri esa jonli ofislarni ko'rmaydi — shim'lar yo'qolsa ham (TMUX_TMPDIR sandbox ichida). Sandbox pane'lari bilan qo'lda ishlash: `TMUX= TMUX_TMPDIR=/tmp/qa-co/tmux tmux -L qa-co …`.
- `sandbox.sh env` sandbox ishlamayotganda PATH'ni ataylab buzadi: server jim holda haqiqiy muhitda ishga tushmaydi (`node: command not found`). Avval `up`.
- Bir nechta jamoa bir vaqtda ishlasa — har biri o'z sandbox'ini olsin: `QA_SANDBOX_ROOT=/tmp/<nom> QA_TMUX_SOCK=<nom> tools/qa/sandbox.sh up N` (env, state, down va boshqa barcha buyruqlarda xuddi shu ikki o'zgaruvchi). Standart sandbox — /tmp/qa-co (QA'niki).
- Sandbox (bitta ROOT) umumiy. `down` sandbox HOME bilan ishlayotgan jarayon bo'lsa rad etadi (`who` — ro'yxat, `down --force` — majburan, faqat egasi bilan kelishib). Test tugashi bilan `down` (qa-co tmux serverini o'chiradi). Eski default-socket sessiyalari: `down --legacy` (faqat aniq nom bilan; boshqa birovniki bo'lishi mumkin — oldin so'rang).
- Jonli ofis ko'rinadigan serverda (haqiqiy HOME, masalan perf) skrinshot olinmaydi: `measure.js --shot` faqat `--sandbox` bilan.
- `measure.js` `hidden` senariysi emulyatsiya: Playwright sahifani doim "visible" qilib turadi. Haqiqiy tab almashtirish BR testida qo'lda tekshiriladi.
- Baseline (`af71e4d`) worktree: `../claude-office-qa-base` (node_modules — main'ga symlink), port 7784.
- Og'ir ishlar tekshiruvi: `pgrep -fa` naqshi Claude sessiyalarining buyruq satriga ham mos keladi (system prompt ichida). To'g'ri tekshiruv: `pgrep -a java | grep -E 'surefire|GradleDaemon'; pgrep -a -f '/Unity/Hub/Editor/' | grep -v claude`.
