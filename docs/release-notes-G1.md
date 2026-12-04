# Claude Office — Reliz G.1: Faza 0 poydevori (runtime porti, workspaces, build profili, white-label)

> 2026-12-05 · Teg: `reliz-g.1` (QA regressidan keyin) · Asos: main `b63cd52` · Oldingi: `reliz-f.1`

## Muhim: deploy'dan oldin `build.env`

- Personaj paketi va devordagi brend nomi endi kodda emas, build profilida. `build.env` bo'lmasa jonli ofis **sukut ko'rinishiga o'tadi**: Quaternius personajlari, devorda brend belgisi yo'q.
- Hozirgi ko'rinishni saqlash uchun bir marta (foydalanuvchi "ha"si bilan) — `docs/ops.md` "Jonli build profili":
  `umask 077; mkdir -p ~/.config/claude-office; printf 'CO_CHARACTER_PACK=ow\nCO_BRAND_NAME="ISHONCH IT"\n' > ~/.config/claude-office/build.env`
- Fayl yaratilgach, deploy buyrug'iga prefiks kerak emas: `tools/deploy.sh` profilni har deploy'da o'zi o'qiydi, preflight'da ko'rsatadi.

## Nima o'zgardi

- Runtime: server tashqi buyruqlarni faqat `AgentRuntime` porti orqali chaqiradi (`server/runtime/tmux-cpanel/`). Ruxsat dialogini aniqlash va javob berish ham shu portda, egalik tekshiruvi adapterda ham bor (F-2: R2a–R2c).
- Repo: npm workspaces (`server`, `public`, `runner`, `domain`). Panel CLI repoga ko'chdi (`runner/cpanel/`, `tools/install-cpanel.sh`, sukut dry-run) (F-3, F-4).
- Ofis nomi qoidasi bitta modulda, `OFFICE_PROTECTED`, test yordamchilari va chegara testi (F-1).
- Tijoriy asset'lar: paket manifestlari (litsenziya majburiy), Kenney CC0, credits oynasi, `build.sh --commercial` OW'siz (F-6).
- Devordagi brend belgisi `config/brand.json` dan (white-label), sukut bo'sh (TA-1).
- Deploy: `build.env` profili (source qilinmaydi, oq ro'yxat, fail-closed), `--ref` yo'lida runtime bog'liqliklar semantik tekshiruvi (`lockcheck`) (F-3b).
- Tuzatishlar: UI kontekst limiti (opus/fable 1M, sonnet/haiku 200k); modal foni bosilganda fokus ochgan tugmaga qaytadi.
- WS protokoli o'zgarmadi (v2). Protokol v3 (F-5) keyingi relizda.

## Qaytarish

- `tools/deploy.sh --rollback` yoki `tools/deploy.sh --ref reliz-f.1 --apply` (eski build.sh profil kalitlarini ishlatmaydi: personaj va brend o'sha relizda kodda).

## QA

- Merge'dan keyin `npm test` 595/595. Regress natijasi teg qo'yilgach shu yerga yoziladi.
- Beqaror test: `test/deploy` ikki sessiyada bir vaqtda yurganda 7811 portida to'qnashadi (apply.test alohida 5/5). Suite'ni bir vaqtda faqat bitta sessiya yurgizadi.
