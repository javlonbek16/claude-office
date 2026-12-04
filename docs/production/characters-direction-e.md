# Reliz E — personajlar: vizual yo'nalish (TA-1 + TA-2, 2026-12-04)

Muammo: Reliz D'dagi yuz, barmoq va LOD0 o'zgarishlari faqat yaqin kadrda ko'rinadi. Sukut kamerada odam ~70 px bo'ladi va hamma xodim bir xil "uzun yengli kofta + to'q shim" kiygan.
Sukut kamerada ko'rinadigan narsalar: **siluet** (soch, kiyim shakli, tana shakli) va **rang bloklari** (yeng uzunligi, kurtka va ko'ylak, shim, tufli). Yuz va barmoqlar bu masofada ko'rinmaydi.

## Darajalar

| | Nima | Sukut kamerada | Narxi | Bugun? |
|---|---|---|---|---|
| **L1 · A0** (tayyor, `reliz-e-looks`) | Hozirgi UBC asosi + shader zonalari: futbolka/ko'ylak/sviter/blazer, galstuk, yoqa, jinsi/xaki/kulrang shim, oq krossovka, tana to'laligi va bo'y, nafas, 4 soch turmagi (parted/buzz/bald + ayollarda long/bun) | Ko'rinadi, lekin o'rtacha: bilak terisi, shim/tufli rangi, soch. Yaqin kadrda kiyim "bo'yalgan"dek | 0 tri, 0 draw call | ✅ |
| **L2 · A0 + C** (tavsiya) | L1 + Blender'da UBC tanasiga moslab yasalgan haqiqiy kiyim geometriyasi: blazer (lackan, sonni yopadigan etak), xudi kapyushoni, ko'ylak yoqasi, krossovka/tufli. Qo'shimcha CC0 soch: dumcha, jingalak, bob. Hammasi bir skelet, bir uslub | Siluet o'zgaradi — farq birinchi qarashda ko'rinadi | Odamga +1–2k tri (LOD0 ~6–8k), umumiy kadrda LOD1 | 14:00 da 2 kishilik namuna |
| **L3 · B** (MakeHuman/MPFB CC0) | Realistik base mesh + CC0 kiyim/soch kutubxonasi | Eng xilma-xil | Yangi skelet: barcha animatsiya, IK va yuz retarget qilinadi. MPFB addon kerak | ❌ ko'p kunlik ish |

Rad etildi: Quaternius Fantasy outfits (ofisga mos emas: korset, charm, etik).

## Litsenziya (TA-2)
UBC va Fantasy Outfits Standard: zip ichidagi `License_Standard.txt` CC0 1.0 (bugun yuklandi, sha256 saqlandi). Quaternius QAL (2026-08-28) asset'ni "pack" sifatida qayta tarqatishni cheklaydi, lekin retroaktiv emas. Shuning uchun dalillar saqlanadi va repo'ga faqat bake qilingan, o'yin uchun optimallashtirilgan GLB qo'yiladi.

## Tri byudjeti (taklif)
Hozir LOD0 = tana ~5.2–5.4k + soch 0.4–1.6k. L2 kiyimi bilan **≤ 8k** bo'ladi (kiyim ostidagi tana olib tashlanadi, shuning uchun sof qo'shimcha ~1–1.5k).
LOD0 faqat yaqinlashtirilganda yoqiladi (kadrda 1–3 kishi). Sukut kamerada LOD1 ishlaydi (~2.3k + soch), shuning uchun 12/20 xodimli sahna tri'si Reliz D'dan oshmaydi. Idle 0 fps o'zgarmaydi: nafas va ko'z qisish faqat kadr baribir chizilganda.

## Rasmlar
- `screenshots/characters/reliz-e/a0-home-crops.png` — sukut kamera, 5 xodim, oldin | A0 (3× piksel).
- `screenshots/characters/reliz-e/before-home.png`, `a0-home.png` — to'liq kadr.
- `screenshots/characters/reliz-e/a0-close.png` — yaqin kadr: blazer + galstuk, sviter, ko'ylak, futbolka.
- L2 (C) kiyim namunasi — TA-2 renderi (~12:30).

## Eslatma
Team-lead sukut kamerada shisha xona ichida, monitor ortida o'tiradi va undan deyarli faqat sochi ko'rinadi. Namunada team-lead bilan birga ochiq zaldagi 1 ayolni ham ko'rsatamiz (masalan, qa-engineer yoki project-manager).

## Holat (12:25) — L2 namunasi, `reliz-e-looks` 06cdecc
- Kiyim geometriyasi (TA-2, Blender protsedurali, UBC skeleti, LOD1): blazer + yoqa + galstuk, xudi + kapyushon, uzun yeng, futbolka, shim + kamar, krossovka. Ostidagi tana qobig'i indeksdan olib tashlanadi.
- Soch (TA-2): quiff, jingalak, afro, bob, uzun, dumcha, tepa tugun + UBC (parted, buzz, kal).
- Aksessuar: quloqchin, kepka. Idle pozalari: son ustida / qo'llar ensada / iyak kaftda. Nafas, ko'z qisish.
- Ranglar: rol toni saqlangan, to'yinganroq (30 px'da pol/stoldan ajraladi); teriga yaqin ko'ylak chuqurroq ton oladi.
- Narx (harness, SwiftShader): 12 xodim tri 59k → 57k, draw call 90 → 130; 20 xodim tri 99k → ~100k, draw call 107 → ~175 (≤ 300). Idle 0 fps saqlangan.
- Rasmlar: `sample-home-ba.png` (sukut kamera), `sample-default-crops-ba.png` (sukut kamera piksellari), `sample-closeups-ba.png`, `sample-zoom13-ba.png` (kamera 1.3× — alohida variant, foydalanuvchi qarori).
