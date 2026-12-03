# server — muhit o'zgaruvchilari

Ishga tushirish: `node server/index.js`. Hamma sozlamalar `server/config.js` da o'qiladi.

| O'zgaruvchi | Standart | Tavsif |
|---|---|---|
| `OFFICE_PORT` | `7788` | HTTP/WS porti. |
| `OFFICE_GUEST` | — | `1` bo'lsa mehmon rejimi: parol bilan kiriladi, faqat ko'rish (terminal, topshiriq, model, ofis ochish yopiq). |
| `OFFICE_PASSWORD` | — | Mehmon paroli, kamida 10 belgi (aks holda server ishga tushmaydi). `cpanel-office guest start` o'zi yaratadi. |
| `OFFICE_HOST` | `127.0.0.1` | Faqat mehmon rejimida o'qiladi. `0.0.0.0` (LAN) faqat aniq berilganda — parol va cookie ochiq HTTP'da ketadi. Mehmon emas rejim har doim `127.0.0.1`. |
| `OFFICE_TRUSTED_PROXY` | bo'sh | Vergul bilan IP'lar. `X-Forwarded-For` faqat shu manzillardan kelgan so'rovda hisobga olinadi. Mehmon rejimi Tailscale Funnel/serve ortida bo'lsa `127.0.0.1,::1` bering. Bo'lmasa XFF e'tiborsiz qoladi va hamma mehmon bitta login limiti (rate-limit) hisobiga tushadi. |
| `OFFICE_NOTIF_FILE` | `~/.cache/cpanel/notifications.jsonl` | Bildirishnomalar tarixi (cpanel-hook yozadi). |
| `OFFICE_STATE_CMD` | `cpanel-state` | Ofis holatini beradigan buyruq. |
| `OFFICE_CLAUDE_DIR` | `~/.claude` | Claude Code ma'lumotlari (sessions/, projects/). |
| `OFFICE_MODELS_FILE` | `$XDG_CONFIG_HOME/cpanel/models.json` (`~/.config/...`) | Rol bo'yicha tanlangan modellar. |
| `OFFICE_OWNER_TOKEN_FILE` | `$XDG_CONFIG_HOME/cpanel/office-owner.token` (`~/.config/...`) | Egasi tokeni (mehmon emas rejim, faqat `OFFICE_OWNER_TOKEN=on`). Yo'q bo'lsa 0600 bilan yaratiladi; boshqa huquq yoki egasi bo'lsa server ishga tushmaydi. Batafsil: `docs/ops.md` "Egasi tokeni". |
| `OFFICE_OWNER_TOKEN` | o'chiq | Feature flag: faqat `on` egasi tokenini yoqadi; berilmasa yoki boshqa qiymat — token yo'q (avvalgidek). `on` + `OFFICE_GUEST=1` — server ishga tushmaydi. |

`cpanel-office guest` serverga standart holatda `OFFICE_HOST=127.0.0.1` va `OFFICE_TRUSTED_PROXY=127.0.0.1,::1` beradi. `0.0.0.0` ni faqat skriptga `OFFICE_GUEST_LAN=1` berilganda uzatadi. Server o'zi `OFFICE_GUEST_LAN` ni o'qimaydi, faqat `OFFICE_HOST` ni.

Dev nusxalar hech qachon 7788 va 7799 portlarida ishga tushirilmasin (7799 Tailscale Funnel orqali internetga ochiq).
