# QA asboblari (claude-office refactor)

Test-plan: `docs/qa/test-plan.md`. Bu papka faqat test kodi, ilova kodiga ta'sir qilmaydi.
Ishlab turgan nusxaga (7788) hech bir skript ulanmaydi (`srvcpu.js`/`measure.js` 7788 ni rad etadi).

| Fayl | Nima uchun | Test-plan |
|---|---|---|
| `sandbox.sh` | Soxta ofis `cp-qa-sandbox` (1–12 rol, `srv:echo`, `srv:dead`), begona pane `qa-foreign`, izolyatsiyalangan HOME va shim'lar (`cpanel-state` holat override'i — qator va `--all --json` rejimlari; `cpanel-wake`/`cpanel` faqat log) | §0.3, F, SEC, G |
| `ws-probe.js` | WS zondi: xabar yuborish, turlar bo'yicha sanash, vaqt chizig'i, `--quiet-after` | P, SEC, G, PF-S8 |
| `srvcpu.js` | Server CPU (node + bola jarayonlar), `--offices`, `--hidden`, `--watch`, `--count-exec`; 1 vs N klient farqini chiqaradi | PF-S1…S7 |
| `measure.js` | Brauzer o'lchovi: fps, draw call va uchburchak WebGL'dan sanaladi (eski va yangi klientda bir xil), main thread, jarayon CPU, long task, tashqi so'rov/404/konsol xatolari. Chrome yoki Firefox | PF-C, PF-L, BR, D-03/04 |

## Tez boshlash

```bash
uptime                                     # 1 daqiqalik load ≤ 16
tools/qa/sandbox.sh up 12                  # 12 rolli soxta ofis
( cd ../claude-office-stage1 && eval "$(../claude-office/tools/qa/sandbox.sh env)" && OFFICE_PORT=7781 node server.js ) &
tools/qa/sandbox.sh state frontend-developer waiting "Bash npm install"
node tools/qa/ws-probe.js --port 7781 --hello 2 --office cp-qa-sandbox --secs 30 --quiet-after 1500   # P-03
node tools/qa/ws-probe.js --port 7781 --office cp-qa-sandbox --send '{"t":"input","pane":"'"$(tools/qa/sandbox.sh pane foreign)"'","data":"echo QA\r"}' --log   # SEC-01
tmux capture-pane -p -t "$(tools/qa/sandbox.sh pane foreign)" | grep -c QA   # 0 bo'lishi kerak
node tools/qa/measure.js --port 7781 --path '/?debug' --office cp-qa-sandbox
# tugagach:
kill %1; tools/qa/sandbox.sh down
```

## Eslatmalar
- **Perf (PF-S) haqiqiy HOME bilan** o'lchanadi: shim (python) har `cpanel-state` chaqiruviga narx qo'shadi. Sandbox HOME — funksional va xavfsizlik testlari uchun.
- Sandbox `cp-` prefiksli, shuning uchun 7788 dagi ofis tablarida ham ko'rinadi. Test tugashi bilan `down`.
- `measure.js` `hidden` senariysi emulyatsiya: Playwright sahifani doim "visible" qilib turadi. Haqiqiy tab almashtirish BR testida qo'lda tekshiriladi.
- Baseline (`af71e4d`) worktree: `../claude-office-qa-base` (node_modules — main'ga symlink), port 7784.
- Og'ir ishlar tekshiruvi: `pgrep -fa` naqshi Claude sessiyalarining buyruq satriga ham mos keladi (system prompt ichida). To'g'ri tekshiruv: `pgrep -a java | grep -E 'surefire|GradleDaemon'; pgrep -a -f '/Unity/Hub/Editor/' | grep -v claude`.
