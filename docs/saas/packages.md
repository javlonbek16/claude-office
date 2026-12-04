# Kengaytirish paketlari — mahsulot talablari (ADR-0029)

> Muallif: business-analyst · 2026-12-05 · holat: qoralama, SA domain modeli uchun. Bog'liq: ADR-0024 (katalog), ADR-0029 (paketlar), ROADMAP §2 (ofis rejimlari), §3 (biznes ofis), docs/saas/product.md §10 (V1–V9).
> Bugun katalog fayli yo'q — rollar kodda va `~/.claude/agents/*.md` da (kodda tekshirilmagan, SA aniqlaydi).

## 1. Paket turlari

Umumiy manifest maydonlari (har uch turda): id (masalan `ishonch.dev-team`), nomi va tavsifi (i18n kalitlari), versiya (semver), muallif, manba (biz / hamjamiyat / mijoz), litsenziya (SPDX), mos platforma versiyasi (min), bog'liqliklar (paket id + versiya oralig'i), imzo/xesh (biz va hamjamiyat paketlari uchun).

| Paket | Tarkibi (maydonlar) | Kim yaratadi | Eslatma |
|---|---|---|---|
| **Rol** | id, yorliq, kategoriya (dev / biznes / ko'rik / rahbar), rang, belgi, tizim prompti (agent ta'rifi), skill'lar ro'yxati, sukut model va effort (model qoidasi: haiku/sonnet'dan past emas), ruxsat profili (qaysi asbob/tashqi harakat tasdiq talab qiladi), natija turlari (kod / hujjat / jadval / havola / rasm), stol jihozi (3D prop id) | Biz (bazaviy), hamjamiyat, mijoz (o'z workspace'i uchun, xususiy) | Prompt — mijozdan yashirilishi mumkin (tijoriy paket); ochiq-yopiqligi — litsenziya qarori |
| **Ofis turi** | id, rollar ro'yxati (rol paketiga havola + soni), rahbar roli (majburiymi), sukut modellar, uyqu vaqtlari, vazifa shabloni (bosqichlar, masalan brief → reja → qoralama → ko'rik → yakuniy), ish papkasi turi (git repo / hujjat papkasi), talab qilinadigan integratsiyalar (MCP nomlari, ixtiyoriy/majburiy), terminal kerakmi (ha / yo'q / ixtiyoriy), 3D xona sxemasi (stollar soni, jihozlar to'plami) | Biz (Full, Backend, Frontend, DevOps, Biznes), keyin hamjamiyat/mijoz | ROADMAP §2 rejimlari = ofis turi paketlari; rahbar keyin qo'shimcha rol yollashi mumkin (tur faqat boshlang'ich jamoa) |
| **Personaj** | id, modellar (GLB) va animatsiyalar, rol → ko'rinish moslash qoidasi (yoki tasodifiy), masshtab/poza meta, litsenziya va credits (THIRD_PARTY_NOTICES uchun), tijoriy build'ga ruxsat (ha/yo'q) | Biz (UBC — sukut, CC0), mijoz (shaxsiy, masalan OW) | Tijoriy ruxsati "yo'q" paket hosted deploy'ga kirmaydi (ADR-0029) |

Qoidalar: paket o'rnatish = ma'lumot qo'shish, kod o'zgarmaydi (ADR-0024). Noma'lum rol/jihoz/personaj uchun xavfsiz sukut ko'rinish. Mijoz paketi faqat o'z workspace'ida ko'rinadi. Versiya yangilanganda ishlayotgan ofis eski versiyada qoladi, yangisi qayta ochishda olinadi.

## 2. Dasturchi bo'lmagan ish oqimlari

| Oqim | Task (foydalanuvchi beradi) | Natija (artefakt) | Terminal | UI'da ko'rinadi |
|---|---|---|---|---|
| **Marketing / SMM** | "Dekabr uchun Instagram kontent rejasi, 12 post" | Hujjat (reja, .md/.docx), jadval (kalendar, .csv), rasm brifi; e'lon — tashqi harakat | Yo'q | Bosqich (reja/qoralama/ko'rik), artefaktlar ro'yxati (nom, tur, holat), "e'lon qilishga tasdiq" tugmasi |
| **Savdo** | "Toshkentdagi 50 ta restoran uchun lid ro'yxati va xat ketma-ketligi" | Jadval (lidlar), hujjat (xat shablonlari); yuborish — tashqi harakat (email/CRM) | Yo'q | Artefakt + "yuborishga tasdiq" (har biri yoki to'plam), xarajat pulda |
| **HR** | "Backend vakansiyasi matni va 30 ta CV'ni saralash" | Hujjat (vakansiya), jadval (CV bali + sabab); shaxsiy ma'lumot — bulutga chiqmaydi | Yo'q | Artefaktlar, ko'rik roli izohi, "shaxsiy ma'lumot" belgisi |

Umumiy xulosa (domain uchun): Task = maqsad matni (bulutda saqlanmaydi) + tur + bosqich + bajaruvchi rol + natijalar ro'yxati. Artefakt = fayl yo'li (connector'da), tur, holat (qoralama / ko'rikda / yakuniy / tasdiqlangan), hajm; bulutga faqat metadata. Tashqi harakat = tasdiq turi (product.md §10 V5) — agent o'zi yubormaydi. Terminal — faqat dasturchi ofis turlarida.

## 3. Ochiq savollar

1. Rol prompti mijozga ochiqmi (open-core) yoki yopiqmi — litsenziya qarori (product.md §9 Q1).
2. Hamjamiyat paketlari: ko'rik/imzo jarayoni va marketpleys (1.0 dan keyin).
3. Artefakt ko'rinishi (preview) faqat E2E bilan — beta (product.md §10.4).
