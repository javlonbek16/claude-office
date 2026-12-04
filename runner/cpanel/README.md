# runner/cpanel — panel CLI

`~/.local/bin/cpanel*` skriptlarining bayt-ma-bayt nusxasi (2026-12-05). Bu yerda tahrir qilinmaydi — tozalash keyingi bosqichda (E2).
Skriptlar `cpanel-lib` ni `dirname $(readlink -f $0)` orqali topadi, shuning uchun nusxa ham, symlink ham ishlaydi.

## Skriptlar

| Skript | Vazifasi | Tashqi bog'liqliklar |
|---|---|---|
| `cpanel` | Ofisni ochadi: `cp-<repo>` tmux sessiyasi, har xodim oynasi, Claude buyrug'i, F1/Ctrl+b m menyu | bash, tmux, claude, python3, tput, `claude-faoliyat` |
| `cpanel-lib` | Umumiy funksiyalar (source qilinadi, bajarilmaydi — 644): jamoa ro'yxati, model qoidasi, xodim prompti, rol→MCP | tmux, claude, python3, `~/.claude.json` |
| `cpanel-state` | Xodimlar holati va token sarfi: `<sessiya>` ("\|" qatorlar) yoki `--all --json [--serve]` | python3, tmux, `~/.claude/sessions`, `~/.claude/projects` |
| `cpanel-team` | Ofisdagi jamoa: SendMessage nomi, model, holat, bugungi ish, kontekst | bash, tmux, awk, cpanel-state |
| `cpanel-wake` | Uxlab yotgan xodimni uyg'otadi (`<nom>` yoki `--pane`, `--wait N`) | bash, tmux, python3 |
| `cpanel-zzz` | Uxlayotgan xodim oynasi: Enter yoki wake'da Claude'ni qayta ochadi | bash, tmux, claude |
| `cpanel-nap` | Bo'sh xodimlarni uxlatadi; `--install/--uninstall` — systemd user timer | bash, tmux, python3, systemd --user |
| `cpanel-hire` | Xodim yollash (`--list`, `--template`, ikkinchi nusxa, nafaqadan qaytarish) | bash, tmux, claude, python3, /proc/meminfo |
| `cpanel-fire` | Xodimni bo'shatish / shu loyihada nafaqaga chiqarish | bash, tmux, cpanel-state |
| `cpanel-hook` | Claude Code hook'i: @busy_since/@what/@done_at, bildirishnomalar, SendMessage'da wake | python3, tmux, notify-send/osascript (ixtiyoriy) |
| `cpanel-office` | Claude Office serveri (status/start/stop/restart), mehmon ofisi, egasi tokeni, ofisni yopish | bash, curl, node, setsid, ss, tailscale, openssl, python3, xdg-open |
| `cpanel-offices` | Barcha ochiq ofislar xulosasi (`--brief`) | bash, tmux, cpanel-team, cpanel-state |
| `cpanel-sessions` | Papkadagi oxirgi Claude suhbatlari (ofis ochishda tanlash uchun) | python3, `~/.claude/projects`, `~/.claude/agents` |
| `cpanel-view` | Ko'rinish: har xodim alohida oynada ↔ hammasi bitta oynada | bash, tmux |
| `cpanel-srv` | Servislar `srv:<nom>` oynalarida: start/stop/restart/logs/list | bash, tmux |
| `cpanel-menu` | tmux popup menyusi (xodimlar, servislar, tezkor amallar), `--help` | bash, tmux, git, cpanel-state |
| `cpanel-style` | tmux oynasi ko'rinishi (ramka, ranglar) | bash, tmux |
| `cpanel-kind` | Loyiha turi: kompaniya / shaxsiy (ko'rsatish yoki yozish) | bash, tmux |
| `cpanel-compact` | Bo'sh xodimlarga xavfsiz `/compact` (`--all`, `--min-pct`, `--dry-run`) | bash, tmux, python3, cpanel-state |

## Kompaniya/shaxsiy joylar (E2 da tozalanadi, hozir tegilmaydi)

- `cpanel-lib:41,72,74,75` — "Javlonbek" nomi bilan qoidalar (model qoidasi, DB taqiqi, noutbuk resurslari "16 cores, 30 GB RAM", Unity/Gradle pgrep).
- `cpanel-lib:68-70`, `cpanel:69,77`, `cpanel-kind:2` — "ISHONCH IT", kompaniya Jira/KPI, "KM ishlari", Notion, PM Jira ro'yxati.
- `cpanel-lib:73` — `~/.config/cpanel/db-freeze` (shaxsiy vaqtinchalik DB taqiqi; `$HOME/.config` qattiq yozilgan, XDG emas).
- `cpanel-lib:76` — CLAUDE.md'dagi Jira muddat tekshiruvi.
- `cpanel-lib:86-91` — aniq MCP nomlari: gitlab, atlassian, telegram-mcp, playwright, context7, notion; `javlonbek-lead` roli.
- `cpanel-hire:24,47,49,66`, `cpanel:4` — subagent nomlari jira, gitlab-mr, tg-browser; Jira/Telegram qoidasi.
- `cpanel:32` — `~/Desktop/ishonchsale/x` misoli.
- `cpanel-office:22,95,101,191` — `cp-javlonbek` (shaxsiy ofis) qattiq yozilgan. E2: 101 va 191-qatorlardagi literal `$protected` (OFFICE_PROTECTED) ro'yxati bilan almashtirilsin (security nit), 22-qatordagi sukut qiymati generic qilinsin.
- `cpanel-office:10-11,52-54,138` — Tailscale Funnel (`*.ts.net/office`).
- `cpanel-office:19`, `cpanel-nap:12` — `~/.local/share/claude-office`, `~/.local/bin` yo'llari.
- `cpanel:149` — `claude-faoliyat` (repo'da yo'q tashqi skript).
- `/home/everlast` qattiq yozilmagan (hamma joyda `$HOME`/`~`).

## O'rnatish

```
tools/install-cpanel.sh            # dry-run: repo nusxasi va ~/.local/bin solishtiriladi ("farq yo'q" — bir xil)
tools/install-cpanel.sh --apply    # faqat system-architect, foydalanuvchining "ha"si bilan (.bak-<sana> zaxira)
```

`CPANEL_BIN_DIR` — boshqa maqsad papka (testlar shu bilan sandboxda ishlaydi).

## Testlar

```
node --test test/runner                          # sintaksis, o'rnatuvchi, soxta muhitda smoke, sirlar, cpanel-state fixture
CPANEL_COMPARE_LIVE=1 node --test test/runner    # + ~/.local/bin bilan solishtirish (faqat o'qiydi)
```
