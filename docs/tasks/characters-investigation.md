# Personajlar: tekshiruv (Reliz D, 1-qadam — kod o'zgartirilmagan)

> **Arxiv (2026-12-06):** 2026-12-03 holati — tarixiy yozuv. Keyingi qarorlar (OW/UBC/Fab personajlari, Dell monitor, oq klaviatura, SHC stul) `docs/decisions.md` da; bu hujjat yangilanmaydi.

Egasi: technical-artist (TA-1), `scene/characters/*`. Yordamchi: technical-artist-2 (TA-2) — asset pipeline (`tools/assets/*`) va ish joyi qurilmalari (`scene/props/*`, o'zining tekshiruvi `docs/tasks/workstation-devices-investigation.md`). Art-direction: ui-ux-designer.
Topshiriq: `/tmp/co-tasks/characters-redesign.md`, qo'shimcha `/tmp/co-tasks/workstation-devices.md` (foydalanuvchi, 2026-12-03).
Asos: main `25cc9e5` (= reliz-b.2 sahna kodi). Branch rejasi: `reliz-d` dan feature branch'lar, merge — system-architect.

## 1. Personajlar qayerda quriladi

| Qatlam | Fayl | Nima qiladi |
|---|---|---|
| Xom asset | `tools/assets/src/humans/{male,female,hair,anims}.glb` | Quaternius Universal Base Characters [Standard] + Universal Animation Library [Standard], CC0 (yuklab olingan nusxa bilan). Faqat **Superhero** proporsiyasi (Regular/Teen — pullik Source'da). |
| Bake | `tools/assets/bake-humans.mjs`, `lib/human-prep.mjs` | Tana shakli (shapeBody, silliqlash), ko'ylak/shim **qobiqlari** tana primitive'iga qo'shiladi (1 material = 1 call), kiyim ulushi COLOR_0 ga (x ko'ylak, y shim, z tufli), Hair_Long uzaytiriladi, LOD1 (`-si 0.45`, kiyim ostidagi tana kesilgan, ko'z/qosh yo'q). gltfpack meshopt. |
| Runtime model | `public/src/scene/characters/humans.js` | `loadHumanKit` (7 GLB), `makeHuman` (SkeletonUtils.clone, kiyim shader'i `office-cloth-v4`: rang uniform'lari, mato shovqini, chok tasmalari, roughness 0.88), soch/soqol `bindTo` bilan klon skeletiga. IK yordamchilari: `armIK`, `orientHand`, `curlFingers`, `lookAt`, `leanForward`. |
| Ko'rinish | `public/src/scene/characters/looks.js` | `LOOK` jadvali 12 rol uchun qo'lda (soch rangi, teri, shim, style short/long/bun, acc[]); yangi rol / 2-nusxa — `hashStr(role)` bilan deterministik. |
| Holat | `public/src/scene/characters/agents.js` | `applyState`: waiting → `Sitting_Talking_Loop`, boshqasi → `Sitting_Idle_Loop` (fade 0.35 s). `step()` har kadr: busy — engashish 0.18 rad + ikki qo'l IK klaviaturaga + barmoq "yozish"; waiting — o'ng qo'l ko'tarilgan; off — stolga engashgan, qo'llar stolda, sekin tebranish (z z); idle — sekin atrofga qarash. `e.phase` = hash'dan faza (sinxron emas). |
| Legacy | `public/src/scene/legacy/*` | `?scene=legacy` — tegilmaydi. Unda `makePerson` (shar bosh + soch qalpog'i) — Quaternius yuklanmasa zaxira. |

Animatsiya kliplari (anims.glb, 8 ta): Idle_Loop, Idle_Talking_Loop, Sitting_Enter, Sitting_Exit, **Sitting_Idle_Loop**, **Sitting_Talking_Loop**, Walk_Formal_Loop, Walk_Loop. Yozish/sichqoncha/cho'zilish/uxlash klipi **yo'q** — hammasi protsedural IK.
Skelet: 65 suyak (UE-mannequin nomlari: pelvis, spine_01..03, neck_01, Head, clavicle/upperarm/lowerarm/hand, 5 barmoq × 3). **Yuz suyagi, jag', ko'z suyagi, morph target (blendshape) yo'q** — 0 ta.

Uchburchaklar (o'lchangan, GLB JSON'dan):

| | LOD0 | LOD1 |
|---|---|---|
| Tana + kiyim (male / female) | 17 382 / 18 052 | 6 032 / 6 161 |
| Ko'z + qosh (male / female) | 768 + 984 / 768 + 1 480 | — |
| Soch: SimpleParted / Buzzed / Long / Buns / Beard | 1 301 / 830 / 2 906 / 3 284 / 1 034 | 650 / 414 / 1 452 / 1 642 / 516 |
| **Jami / odam** | **~19–23 k** | **~6.5–7.6 k** |
| Draw call / odam | 4 (tana, ko'z, qosh, soch) | 2 |

→ Byudjet 3–6k/odam: **hozir LOD0 3–4 baravar oshgan**, LOD1 ham chegaradan biroz yuqori. Fayl: `public/models/humans/` 2.0 MB (LOD0 1.4 + LOD1 0.6). Teksturalar: tana uchun BaseColor/Normal/Roughness webp, ko'z Normal+Brown, soch 2 to'plam.

## 2. Sahna

- three.js **r171** (`public/vendor/three`, importmap), WebGL2, ACES tone mapping, MSAA (low 2 / med-high 4), bloom med/high.
- Yorug'lik: HemisphereLight + DirectionalLight (quyosh, PCFSoft, `autoUpdate=false`, soya faqat `needsUpdate` da), kechqurun lampalar PointLight. Odam soyasi faqat **high** (`humanShadow`); low/med — blob soya (`fx.blobs`).
- Kamera: izometrik orto, `minZoom` ~0.5 (katta xonada kamroq), `maxZoom` 4. LOD: `pxPerMeter < 1.6 × 72.6 px/m` → odamlar LOD1. Uy kadrida (zoom ~1) bosh ≈ 0.23 m ≈ **15–20 px**, ko'z ≈ 1–2 px.
- Ekrandagi odamlar: 12 (odatiy), 20 gacha (harness `?n=20`), sandbox 12.
- Render rejimlari (`new.js`): idle **0 fps**, ambient 30, interactive 60, hidden 0, reducedMotion. Busy/waiting bor bo'lsa — ambient; hamma idle/off → kadr chizilmaydi (odamlar "qotadi").
- Mavjud o'lchovlar (perf-report §4, iGPU Intel ARL, 1440×900, 12 xodim, kamera aylanadi): low 198 / med **156** / high 141 fps o'rtacha; med **89 call / 107 k tri**; yaqin kadr (LOD0) 109 call / 278 k tri. Harness 20 xodim med: 107 call / 178 k tri, CPU kadr 9.7–12.5 ms. Budjet: med ≤300 call, high ≤650, ≤500 k tri.

## 3. Topshiriqdagi "hozirgi holat" ↔ jonli reliz-b.2 (halol)

Dalil: `docs/production/screenshots/stage4-assets/cmp-baked.png` (yaqin, LOD0), `proto-baked-close.png` (zoom ~2.2), `stage4-props/after-n12.png` (uy kadri).

| Da'vo | Holat | Izoh |
|---|---|---|
| Bosh — oddiy shar + soch "blob", ko'z/burun/og'iz/quloq/qosh yo'q | **Qisman.** Modelda bor, ko'rinmaydi | Quaternius boshida burun, og'iz, quloq modellashtirilgan, ko'z (alohida mesh) va qosh bor (cmp-baked'da aniq). Lekin uy kadrida bosh 15–20 px va LOD1 ko'z/qoshni **olib tashlaydi** → yuz bo'sh "to'p"dek. Shar bosh — faqat legacy zaxira odam. Buzzed soch LOD1 da haqiqatan "blob". |
| Proporsiya toy-like: katta tana, kalta qattiq qo'l, bo'yin yo'q | **Qisman** | Bo'yin bor. Lekin Superhero: keng yelka, mushakli tors, kichik bosh (~7.5–8 bosh). Runtime `upperarm` pozitsiyasini 0.8/0.9 ga qisadi (yelka torroq) — qo'llar qisqaroq ko'rinadi. "Regular" proporsiya pullik Source'da. |
| Hamma bir xil tana, faqat ko'ylak rangi o'zgaradi | **Asosan rost** | 2 tana (erkak/ayol), bir xil shakl. Teri/soch rangi/shim farq qiladi. Ayollar terisi faqat ochiq (`FEMALE_SKINS`) — xilma-xillik kam. Ayollarga doim Hair_Long (Buns bor, ishlatilmaydi). |
| O'tirish qotgan, bukchaygan; qo'llar klaviaturada emas; son/oyoq noaniq yoki kesishadi | **Rost** | Bitta `Sitting_Idle_Loop` + engashish. IK nishoni qattiq: (±0.13, 0.80, 0.55) — klaviatura (z 0.62) old chetida ~5 sm havoda, barmoqlar tugmaga tegmaydi; sichqoncha ishlatilmaydi. Stul/stol bilan kesishish tekshiruvi yo'q (SIT_BACK/SIT_LIFT bitta konstanta). |
| Kiyim — bitta tekis rangli mesh, yoqa/yeng/shim/tufli yo'q | **Qisman** | Ko'ylak va shim — alohida qobiq (bitta draw call'ga birlashtirilgan), shim rangi alohida, tufli shader bilan bo'yalgan, chok tasmalari bor. Yoqa, kapyushon, blazer, krossovka shakli yo'q. looks.js'dagi `tie, hood, cap, headband, headphones, glasses, clipboard` yangi sahnada **chizilmaydi** (faqat beard). |
| Idle hayot yo'q: nafas, ko'z qisish, qimirlash | **Asosan rost** | Busy: barmoq yozish bor. Idle: sekin bosh burish. Off: 0.02 rad tebranish. Ko'z qisish yo'q (morph yo'q). Hamma idle bo'lsa sahna 0 fps — bu SA qoidasi bo'yicha saqlanadi. |
| (Qurilmalar) qo'llar suzib turadi yoki botadi, tirsak to'g'ri | **Rost** | Yuqoridagi IK nishoni + yelka orqada → qo'l oldinga cho'zilgan. TA-2 tekshiruvi bilan birga. |

## 4. Yondashuvlar

| | (a) Quaternius rig'ini yaxshilash | (b) Boshqa rigged to'plam | (c) To'liq protsedural |
|---|---|---|---|
| Nomzod | Mavjud UBC Standard (CC0, yuklangan nusxa) | **MPFB2 / MakeHuman** (eksport CC0; addon GPL — faqat asbob, ilovaga kirmaydi). Boshqalar: Quaternius Ultimate Modular Men/Women (CC0, multfilm uslub), Kenney Animated Characters (CC0, juda o'yinchoq), KayKit (CC0, chibi) — talabga mos emas | Kodda geometriya + skelet |
| Sifat | Yuz va anatomiya bor; stilizatsiyalangan-realistik, ofisga mos | Eng realistik, tana turlari/yosh/teri/ifoda (shape key) bor; ofis low-poly uslubidan "ajralib" qolish xavfi | Yuz va qo'llar "o'yinchoq" bo'lib qolish xavfi yuqori — aynan foydalanuvchi shikoyati |
| Ish hajmi | ~45 soat (pastda) | 60–80 soat: Blender + MPFB o'rnatish, har tana turini eksport, animatsiyani qayta moslash (game_engine rig ham UE nomlari — retarget mumkin, tekshirilmagan), kiyim/soch | 80+ soat |
| Xavf | Past: anims, IK, bake, LOD tayyor. Ko'z qisish uchun morph yo'q → shader yechim | O'rta-yuqori: Blender kerak (yuklash — tasdiq), teksturalar katta (≤20 MB chegarasi), uslub | Yuqori |
| Byudjet 3–6k, 60 fps | Qayta decimate: LOD0 ~5–6k, LOD1 ~2–2.5k — sahna tri hozirgidan **kamayadi** | Proxy topologiya bilan mumkin | Oson |
| Oflayn, ≤20 MB | Ha; +0.3–0.8 MB (soch/aksessuar) | Ha, lekin +3–8 MB | Ha |
| API/holat mantig'i | O'zgarmaydi | Skelet nomlari mos kelsa o'zgarmaydi | Yangidan |

Litsenziya izohlari:
- **Quaternius:** biz olgan nusxa CC0 (LICENSE.txt). Diqqat: quaternius.com/license.html da 2026-08-28 sanali "Quaternius Asset License v1.0" (alohida qayta tarqatishni taqiqlaydi) haqida xabar bor — o'qilmagan. CC0 ostida olingan nusxa qaytarib olinmaydi, lekin **yangi** Quaternius yuklamalari (masalan Modular Character Outfits, qo'shimcha soch) yuklashdan oldin ichidagi litsenziya fayli bilan tekshirilsin.
- **MPFB/MakeHuman:** asosiy asset'lar (base mesh, target, skin, rig, MHCLO kiyim) CC0; community paketlar CC0 yoki CC-BY — faqat CC0/CC-BY, har biri LICENSE'ga yoziladi.
- **Mixamo:** Adobe shartlari — loyihalarda bepul, lekin asset'larni "alohida" qayta tarqatish taqiqlangan; brauzer ilovasi GLB'ni ochiq yuklaydi → kulrang zona, Adobe hisobi kerak. SA qoidasi bo'yicha **ishlatilmaydi**.
- Yangi asset hozir **yuklanmagan**; yuklash foydalanuvchi tasdig'idan keyin.

## 5. Tavsiya: (a) — Quaternius asosida, offline bake + shader + protsedural animatsiya

### Texnik yechimlar
1. **Tri/LOD:** bake'da yangi LOD0 ≈ hozirgi LOD1 sifati (~5–6k tana+soch, ko'z/qosh saqlanadi), LOD1 ≈ 2–2.5k. LOD chegarasi minZoom'ga nisbiy. Draw call/odam LOD0 ≤5 (tana, ko'z, qosh, soch, aksessuar), LOD1 2.
2. **Yuz o'qilishi:** LOD1 da ko'z/qosh tana shader'ida bo'yaladi (ikki to'q nuqta + qosh chizig'i, object-space niqob) — uzoqda ham yuz "bo'sh" emas. Bosh suyagi ~1.06× (7–7.5 bosh proporsiya).
3. **Ko'z qisish / ifoda (morph yo'q):** ko'z material'iga `uLid` uniform (qovoq = teri rangi, yuqoridan pastga niqob); qosh vertex shader'ida `uBrow` siljishi. working — qosh biroz pastga, ko'z ochiq; idle — bo'sh; sleeping — `uLid=1`. Og'iz teksturada — o'zgarmaydi (xavf past, zoom'da ko'rinmaydi).
4. **Tana turlari:** bake'da 2 jins × 3 qurilish (ozg'in/o'rta/to'la) — shapeBody parametrlari; bo'y runtime ±4 % (son/boldir suyagi), o'rindiq va IK kontakt nuqtalaridan qayta hisoblanadi. Hammasi bitta skelet → anims umumiy.
5. **Teri:** 8 ton (ochiqdan to'qgacha), ayollarga ham to'liq diapazon; `uSkinRef` kalibrlash qayta o'lchanadi.
6. **Soch (≥8):** mavjud Buzzed, SimpleParted, Long, Buns (+ hozir ishlatilmaydi), Beard, kal, **qirilmagan soqol (stubble)** — teri shader'ida jag' niqobi; **ponytail, jingalak** — Long/Buns'dan bake'da hosil qilish yoki CC0 nomzoddan (Head suyagiga qattiq bog'lanadi). Rang palitrasi saqlanadi.
7. **Kiyim:** ustki tur: futbolka (qisqa yeng — ulush niqobi), yoqali ko'ylak, hoodie (kapyushon qobig'i), sviter (to'qima normal + roughness), blazer (team-lead; ochiq old + lackan qobig'i). Qobiqlar bake'da tana offset'idan generatsiya — tana bilan bitta call. Shim/tufli alohida rang + shakl (tufli taglik). **Rol rangi = ustki kiyim asosiy rangi** (o'zgarmaydi).
8. **Aksessuarlar:** ko'zoynak, quloqchin, soat — kichik umumiy geometriya, bitta umumiy material, Head/hand suyagiga bog'langan.
9. **Poza (TA-2 bilan kontakt kontrakti, §6):** son gorizontal (o'rindiq balandligidan thigh/calf IK), oyoq polda (oyoq IK), bel suyanchiqqa; qo'llar klaviatura "home row"da, tirsak ~90°, yelka bo'sh (nishon tanaga yaqinlashadi); o'ng qo'l vaqti-vaqti bilan sichqonchaga (blend). Noutbuk: bosh ~10° pastga. Kesishish tekshiruvi harness'da debug kapsulalar bilan.
10. **Animatsiya (holat bo'yicha):** busy — navbatma-navbat qo'l/barmoq, boshning mayda harakati ekran tomonga, sichqoncha; idle — nafas (spine_02/03 mayda aylanish + ko'krak), ko'z qisish 3–6 s, atrofga qarash, ba'zan suyanish/cho'zilish, krujkadan ho'plash (mug anchor bo'lsa); off — bosh bukilgan qo'llar ustida yoki suyanib bosh qiyshaygan, sekin nafas, z z saqlanadi. O'tish: har IK qatlamiga og'irlik `w` (0.4 s smoothstep) — hozir faqat klip fade bo'ladi, IK "sakraydi". Faza `hashStr(role)` dan.
11. **Ekran nuri (soxta):** `st.glow` dan kiyim/teri shader'iga yuz va qo'lga yumshoq qo'shimcha (normal · ekran yo'nalishi), real light yo'q.

### SA cheklovlariga javob
- §3.4 kontrakt o'zgarmaydi: setOffice, Agent.state busy|waiting|idle|off, color, attachLabel head/desk, projectToScreen, halqa, select/hover/view. Yangi fasad maydoni yo'q.
- Render rejimlari saqlanadi: nafas/ko'z qisish faqat sahna baribir chizilayotganda (ambient/interactive); hamma idle/off → 0 fps (alohida "tirik idle" sikli yo'q). "60 fps" = interaktiv kadr ≤16 ms, 20 xodim, 1600×900, med; CPU ≤12 %; oldin/keyin perf-report'ga.
- Seed = `hashStr(role)` (looks.js), ism/sess emas. Mavjud 12 rolning `LOOK` jadvali saqlanadi va kengaytiriladi (tana turi, soch turi, kiyim turi, aksessuar).
- Asset'lar oflayn, repo ichida, CC0/CC-BY; build hozir ~11 MB (`public/`), kutilgan o'sish +0.3–0.8 MB, ≤20 MB.
- `head` anchor yangi bosh balandligidan (Head suyagi) — avtomatik; LOD1 chegarasi minZoom'ga nisbiy; legacy'ga tegilmaydi.
- Animatsiya CPU narxi: IK hozir ham har kadr; qo'shimcha (oyoq IK, nafas, blend) ≈ +0.05 ms/odam — o'lchanadi; uzoqda (LOD1) oyoq IK va barmoqlar o'chiriladi.

### Bosqichli reja (har bosqich oxirida skrinshot `docs/production/screenshots/characters/` ga)
| # | Bosqich | Soat | Natija |
|---|---|---|---|
| 0 | "Oldin" skrinshotlar (uy kadri, zoom 2.2, yaqin portret) + perf o'lchov (harness n=12/20, med/high) | 2 | before-*.png, jadval |
| 1 | Bake: tri byudjet, LOD0/LOD1 qayta, tana turlari, bosh proporsiyasi (TA-2 pipeline bilan) | 6 | GLB'lar, tri jadvali |
| 2 | **Bitta personaj to'liq** (masalan frontend-developer): yuz (ko'z qisish, ifoda), soch, kiyim turi, aksessuar, poza + kontakt nuqtalari, 3 holat animatsiyasi | 16 | **foydalanuvchiga skrinshot** — tasdiqsiz keyingisiga o'tilmaydi |
| 3 | Hammaga: deterministik variatsiya (looks.js), 8 soch, 5 kiyim turi, teri tonlari | 8 | before/after hamma rollar |
| 4 | Animatsiya sayqali: o'tishlar, sichqoncha, krujka, uxlash variantlari, ekran nuri | 7 | GIF/skrinshot |
| 5 | Perf (oldin/keyin), QA bilan regressiya (yorliqlar, halqa, tanlash, z z), ADR, LICENSE | 6 | perf-report, ADR |
| | **Jami** | **~45** | |

## 6. Kontakt nuqtalari kontrakti (TA-2 bilan taklif; props eksport qiladi, characters o'qiydi)

`station` obyektiga ixtiyoriy `contacts` — **stansiya lokal** koordinatalari (metr; origin = `st.x/st.z`, +z stol tomonga, `st.ry` bilan aylanadi; y — poldan). Bo'lmasa characters hozirgi konstantalarga qaytadi. Fasadga (§3.4) chiqmaydi.

| Nom | Majburiy | Ma'nosi |
|---|---|---|
| `seat` | ha | o'rindiq yuzasi markazi (son tegadigan joy) |
| `seatBack` | ha | suyanchiq yuzasi, bel balandligida |
| `deskEdge` | ha | stol old cheti (z) va usti (y) |
| `kbdL`, `kbdR` | ha | chap/o'ng qo'l home-row (F/J) nuqtasi, y = tugma usti |
| `mouse`, `mouseRange` | yo'q | kaft markazi; pad to'rtburchagi `[x0,z0,x1,z1]` |
| `laptopL`, `laptopR`, `laptopPad` | noutbukda | noutbuk tugmalari va trackpad |
| `gaze`, `gaze2` | `gaze` ha | ekran markazi(lari) — bosh qaraydi |
| `mug`, `sleepRest` | yo'q | krujka dastasi; uxlaganda bilak/bosh nuqtasi |
| `device` | yo'q | `desktop`/`dual`/`laptop`/`docked` — poza tanlash |
| `glow` | yo'q | `{color, intensity}` ekran soxta nuri |

Talablar props tomoniga: klaviatura old cheti stol chetidan ≤8–10 sm (tirsak ~90°), sichqoncha klaviatura o'ng chetidan 15–20 sm, stol usti ~0.72–0.75 m. Hozir: klaviatura L(0, 0.62), sichqoncha L(0.38, 0.62), monitor L(0, 1.0), stul L(0, −0.02) (`world/layout.js`).

## 7. Ochiq savollar (foydalanuvchi / dizayner)
1. Yondashuv (a) ma'qulmi, yoki (b) MPFB bilan realistikroq (ko'proq vaqt, Blender o'rnatish kerak)?
2. Ponytail/jingalak soch uchun yangi CC0 asset yuklashga ruxsat (litsenziya fayli tekshirilgach) yoki faqat mavjud sochlardan hosil qilish?
3. Birinchi personaj qaysi rol bo'lsin (taklif: frontend-developer yoki team-lead — blazer bilan)?
4. Uy kadrida (bosh 15–20 px) yuz detallari baribir kichik — dizayner "uzoqda yuz soddalashtirilgan belgilar bilan" yechimiga roziligi.

Manbalar: [quaternius.com — Universal Base Characters](https://quaternius.com/packs/universalbasecharacters.html), [itch.io — universal base characters](https://quaternius.itch.io/universal-base-characters), [MPFB FAQ — closed source](https://static.makehumancommunity.org/mpfb/faq/use_in_closed_source.html), [MakeHuman LICENSE.md](https://github.com/makehumancommunity/makehuman/blob/master/LICENSE.md), [MPFB — Blender Extensions](https://extensions.blender.org/add-ons/mpfb/).
