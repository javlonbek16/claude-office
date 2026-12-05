# Claude Office — Reliz G.2: protokol v3 va xavfsizlik tuzatishlari

> 2026-12-05 · Teg: `reliz-g.2` · Asos: main `09c8045` · Oldingi: `reliz-g.1`

## Deploy

- `build.env` G.1 da yaratilgan (`~/.config/claude-office/build.env`: OW personajlari, "ISHONCH IT" brendi). Deploy buyrug'iga prefiks kerak emas.
- SaaS hujjatlari (operator, db-schema) va M-1b (hub DB) bu relizga kirmaydi: hub jonliga chiqmaydi.

## Nima o'zgardi

- **Protokol v3 (F-5a/b/c):** server ichki modeli shaffof `agentId`/`serviceId` bilan ishlaydi, v2 va v1 chekkada tarjima qilinadi (orqaga mos). Server ulanganda `hello {v: 3, caps}` yuboradi, klient `min(o'z max, server v)` bilan javob beradi va capabilities (`caps`) ga qarab tugmalarni ko'rsatadi; server hello'si ~2 s ichida kelmasa klient v2 da qoladi. Har kadr v3 validatori va `policy.js` caps siyosatidan o'tadi. Protokol versiyasi ulanishda bir marta qotadi, takror hello jim tashlanadi: ulanish o'rtasida versiyani pasaytirib bo'lmaydi (security ko'rigi o'tgan). Ma'lumotnoma: `docs/protocol-v3.md`.
- **Brend nomi:** chegara 32 kod nuqtasi, `deploy.sh` va `brand.js` bir xil hisoblaydi; yaroqsiz UTF-8 rad etiladi.
- **Build himoyasi (T-11):** `build.sh` xavfli chiqish papkasini rad etadi (repo ichi `dist/` dan tashqari, `$HOME` va uning ota papkalari, bo'sh `HOME`); faqat yo'q, bo'sh yoki `.co-build` belgili papka ustidan yozadi.
- **models.json (S-13):** fayl buzilgan bo'lsa ogohlantiradi va `.bak` zaxira qoldiradi.
- **Symlink orqali yozish (S-10):** audit va `models.json.bak` yozuvlari `O_NOFOLLOW`, fayl `0600`, papka `0700`.
- **UI:** modal (credits va boshqalar) fon bosilganda faqat bosish ham, qo'yib yuborish ham fonda bo'lsa yopiladi: fondan oynaga sudrash endi yopmaydi.

## Qaytarish

- `tools/deploy.sh --rollback` yoki `tools/deploy.sh --ref reliz-g.1 --apply` (v2 klient bilan mos, `build.env` o'sha holicha ishlaydi).

## QA

- (regress natijasi teg qo'yilishidan oldin qo'shiladi)
