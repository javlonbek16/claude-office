# Art direction — Claude Office 3D sahnasi

> Kimga: **claude-office-technical-artist**. Muallif: ui-ux-designer. Sana: 2026-12-03. Holat: v1 (Phase 0).
> UI tokenlari: `design/tokens.css` — sahnadagi barcha "signal" ranglari (holat, accent) shu fayldagi qiymatlar bilan **bir xil** bo'lishi shart.

## 1. Kayfiyat — "Golden Hour Studio"

Bitta jumla: **qorong'i studiyada turgan, iliq yoritilgan, qimmatbaho maket (diorama) ofis.**

- Ofis — qora fon ustida "suzib turgan" izometrik diorama (hozirgidek), lekin endi showcase darajasida: yumshoq soyalar, AO, iliq kunduzgi quyosh, shisha, real mebel proporsiyalari.
- Uslub — **zamonaviy low-poly**: shakllar oddiy va toza (bevel 0.02–0.04), fasetkalar ko'rinadi lekin "o'yinchoq" emas. Teksturalar deyarli yo'q — rang + roughness bilan ishlanadi (flat PBR). Detal — siluetda, mayda naqshda emas.
- Referens hissi: three.js showcase'lardagi "isometric room" ishlari, Monument Valley ranglarining yumshoqligi, Linear/Vercel saytlaridagi qorong'i premium muhit.
- Taqiqlar: neon kiberpank, to'yingan "multfilm" ranglar, sof qora soyalar, kuchli lens flare, chromatic aberration, film grain.

## 2. Palitra (sahna)

UI qorong'i grafit + iliq "clay" accent. Sahna — iliq neytral; signal ranglari faqat holatlar uchun.

| Rol | Hex | Izoh |
|---|---|---|
| Fon (xona tashqarisi) | `#0B0D12` → `#161A23` | radial gradient, markaz biroz yorug'roq; UI `--co-ink-950/850` bilan bir xil |
| Diorama asosi (plinth) | `#1C212C`, qirra `#262C39` | xona tagidagi qalin "stol" — UI panel rangi |
| Pol (eman parket) | `#C9A47E` (asos), `#B48D66` (taxta farqi ±4%) | roughness 0.65; juda yengil taxta chiziqlari |
| Devorlar | `#ECE7E0` (iliq oq) | roughness 0.9; ichki tomoni biroz to'qroq `#E2DCD3` |
| Plintus/romlar | `#2A2E36` | qora-grafit, ingichka |
| Stol usti | `#D8B98F` (och eman) | roughness 0.55 |
| Stol oyog'i, stul, monitor korpusi | `#22262E` | metalness 0.2, roughness 0.5 |
| Stul mato | `#2E333D` | roughness 0.95 |
| Shisha bo'lak | `#CFE6F5` opacity 0.14, roughness 0.05 | transmission bo'lsa — 0.9, ior 1.45 |
| O'simlik | `#5F8F5E`, to'q `#3F6B45` | tuvak `#C2694A` (clay) yoki `#ECE7E0` |
| Gilam — team-lead xonasi | `#B85F43` (clay) | brend accent bilan bog'laydi |
| Gilam — dam olish | `#4E7F78` (shalfey), `#6D5BA8` (lavanda) | to'yinganlikni hozirgidan ~25% kamaytiring |
| Accent detallar (logo, krujka, kitob) | `#F0916B` | = `--co-accent-400` |

Qoida: sahnadagi **eng to'yingan ranglar faqat holat indikatorlari** bo'lsin — shunda ko'z darhol "kim ishlayapti / kim kutyapti"ni topadi. Mebel va dekor 60% dan past saturation.

## 3. Holat ranglari (UI bilan bir xil — o'zgartirmang)

| Holat | Token | Hex | Ma'no |
|---|---|---|---|
| busy — ishlayapti | `--co-busy` | `#3FD08A` | yashil |
| waiting — sizni kutyapti (ruxsat) | `--co-waiting` | `#FFB84D` | amber, eng baland ustuvorlik |
| idle — tayyor | `--co-idle` | `#6CB6FF` | osmon ko'k, sokin |
| off — uxlayapti | `--co-off` | `#868EA1` | kulrang, so'ngan |
| error — servis to'xtagan / xato | `--co-error` | `#FF6B6B` | qizil |
| talk — gaplashyapti | `--co-talk` | `#B592FF` | binafsha |

Emissive ishlatilganda: material `color` = shu hex, `emissive` = shu hex, `emissiveIntensity` 1.2–2.0 (bloom faqat shularga tushsin).

## 4. Yorug'lik

Ikki rejim + avtomatik o'tish (mahalliy vaqt bo'yicha, 30 daqiqalik silliq o'tish; UI'da "Avto / Kunduz / Kech" tanlovi bo'ladi — `setTimeOfDay('auto'|'day'|'evening')` API kerak).

### Kunduz (07:00–17:30) — asosiy rejim
- **Quyosh (directional):** `#FFF1DC`, intensivlik ~2.6–3.0, derazalar tomondan (chap-yuqori), balandlik ~50°. Soyalar: PCFSoft yoki VSM, 2048 map, `shadow.radius` yumshoq, `shadow.intensity` 0.65 — soya hech qachon sof qora emas.
- **Osmon/hemisfera:** sky `#DDE8FF`, ground `#8A6E55`, 0.8–0.9.
- **Environment:** RoomEnvironment (PMREM) intensivlik 0.4–0.6 — shisha va monitorlarda yumshoq aks.
- **Derazadan tushgan nur:** polda yengil iliq "light patch" (decal yoki spot, intensivlik past) — showcase hissi uchun eng arzon usul.
- Exposure 1.0–1.05, ACES Filmic (yoki AgX, agar three r160+ va ranglar to'g'ri chiqsa).

### Kech (18:00–07:00) — "blue hour"
- Quyosh → oy: `#9DB2FF`, intensivlik 0.35, soyalar uzunroq va yumshoqroq.
- Hemisfera 0.45, sky `#3A4766`, ground `#2A2420`.
- **Ichki chiroqlar:** osma lampalar `#FFC98A` (2700K), har stol qatori ustida yorug'lik "hovuzlari"; team-lead xonasida stol lampasi.
- Monitorlar emissive kuchayadi (ekran yorug'ligi yuzlarga tushadi — ixtiyoriy kichik point light, faqat busy xodimda).
- Derazalar tashqarisi — to'q ko'k osmon gradienti + bir nechta shahar chiroqlari.
- Bloom kechqurun biroz kuchliroq (strength 0.5 → 0.7).

## 5. Post-processing byudjeti

| Effekt | Sozlama | Izoh |
|---|---|---|
| AO | polga bake qilingan kontakt-AO (v2 qarori, §11); GTAO ixtiyoriy | mebel ostida va burchaklarda "kontakt" soya — eng muhim showcase effekti |
| Bloom (UnrealBloom/Selective) | threshold 0.85–0.9, strength 0.45, radius 0.4 | faqat emissive'lar (holat halqalari, LED, ekranlar) |
| Tone mapping + OutputPass | ACES, sRGB | |
| SMAA/FXAA | yoqilgan | CSS2D matnga ta'sir qilmaydi |
| Vignette | 0.15 juda yengil | ixtiyoriy |

Unumdorlik maqsadi: 1440×900 da integrated GPU'da ≥ 50 fps; drawer ochiq paytda sahna hajmi kichrayadi — 60 fps. `prefers-reduced-motion` yoki past FPS (<30 fps 3 soniya) bo'lsa: AO va bloom avtomatik o'chadi (`setQuality('low')`; qiymatlar `low`|`med`|`high`). Pixel ratio max 2.

## 6. Kamera

- **Orthographic izometrik**, elevation 35.26°, azimuth 45° (boshlang'ich), 90° qadamli aylantirish (Q/E, tugmalar) — hozirgidek saqlansin.
- Zoom diapazoni 0.6–4. Boshlang'ich kadr: butun diorama ekranning **markaziy 70%** ida, atrofida nafas olish joyi; chapda xodimlar paneli (280px) va tepada topbar (76px) borligini hisobga oling → kadr markazi ekran markazidan **+140px o'ngga, +24px pastga** siljigan bo'lsin (`setViewportInsets({top:76,left:304,right:16,bottom:16})` kabi API).
- **Xodim tanlanganda:** 600 ms `easeOutCubic` bilan xodimga yaqinlashish (zoom ~2.2), xodim pastki sheet ochiq bo'lganda **ko'rinib turgan qismning markazida** turishi kerak (sheet balandligi `bottomInset` sifatida beriladi). Sheet yopilganda oldingi ko'rinishga qaytish (hozirgi `savedView` mantiqi).
- Hover: kamera qimirlamaydi; faqat xodim halqasi va yorlig'i ajraladi.
- Kamera sahna devorlari ichida "clamp" qilinsin (hozirgidek).

## 7. Xodimlar va holat indikatorlari sahnada

Asosiy tamoyil: **holatni 3 qavatda ko'rsatamiz** — (1) poldagi halqa (uzoqdan ko'rinadi), (2) monitor ekrani va poza (o'rtacha zoom), (3) HTML yorliq (matn). Rang hech qachon yagona belgi emas — poza/ikonka ham farq qiladi (rang ko'rlik uchun).

| Holat | Poldagi halqa (stul atrofida, r≈1.2) | Monitor | Poza/animatsiya | Qo'shimcha |
|---|---|---|---|---|
| **busy** | `--co-busy` yashil, opacity 0.55, sekin "nafas" 2.4 s | kod qatorlari oqadi, xodim rangi bilan bo'yalgan | yozyapti (Typing), yengil oldinga engashgan | yordamchilar (robotlar) stol yonida |
| **waiting** | `--co-waiting` amber, opacity 0.9, puls 1.0 s + kengayuvchi to'lqin | amber dialog oynasi ("?") | qo'l ko'targan / orqaga o'girilib qaragan | boshi ustida **suzuvchi "!" romb** (amber, emissive, 0.8 s tebranish) — eng ko'zga tashlanadigan element |
| **idle** | `--co-idle` ko'k, opacity 0.25, harakatsiz | screensaver (sekin gradient) | o'tiradi, krujkadan ichadi; vaqti-vaqti bilan o'yinxonaga boradi (hozirgi mantiq) | o'yinxonada bo'lsa halqa stulda qoladi (xira) |
| **off (uxlayapti)** | halqa yo'q | o'chiq (qora, yengil aks) | boshi stol ustidagi qo'llarida, sekin nafas | kichik "z z" zarrachalar (oq, 40% opacity); stol lampasi o'chiq |
| **error** (servis/rack) | `--co-error` qizil, puls 1.6 s | qizil tint | — | rack LED'lari qizil miltillaydi |
| **talk** | `--co-talk` binafsha, faqat ikki xodim orasida ingichka yoy (ixtiyoriy) | — | Idle_Talking | — |

- **Tanlangan xodim:** halqa o'rniga `--co-accent-400` (`#F0916B`) ikki qavatli halqa + yengil yuqoriga nur, 200 ms fade. Boshqa xodimlar o'zgarmaydi (xiralashtirmang — kontekst kerak).
- **Hover:** halqa opacity +0.25, xodim siluetida 1px iliq rim-light (ixtiyoriy, fresnel).
- Xodimning shaxsiy rangi (tmux `@color`) — kiyim aksent detali (futbolka yoki naushnik) va monitor kod rangida qoladi; holat ranglari bilan aralashtirilmaydi.
- Animatsiyalar `prefers-reduced-motion` da: puls → statik, "!" tebranmaydi, zarrachalar yo'q.

## 8. HTML overlay'lar sahnaga qanday "yopishadi"

Yorliqlar UI qatlamida (HTML, `--co-z-labels`): UI yorliq DOM'ini yaratadi va matnini boshqaradi, sahna `scene.attachLabel(key, el)` orqali faqat pozitsiyani qo'yadi; labelLayer konteynerini UI beradi (system-architect, `docs/architecture.md` §3.5). Dizayn: `design/design-system.md` → "Scene label", mockup: `design/mockup/office.html`.

- **Anchor nuqtasi:** xodim boshi ustidan +0.45 m (waiting holatida +1.3 m — romb ustida; holat o'zgarganda anchor silliq ko'chadi, scene-plan.md §7) (o'tirganda va turganda alohida offset; yurganda silliq kuzatadi). Tanlanganda label o'zgarmaydi.
- **Name chip:** `[● holat nuqtasi] [rol] [model]` — qorong'i shisha pill, 24px balandlik. Chip ostida 6px ingichka "oyoqcha" (tick) anchor nuqtaga tushadi — shunda chip qaysi xodimniki ekani aniq.
- **Activity bubble:** chip ustida, faqat busy / waiting / talk da. Waiting — amber to'ldirilgan, har doim ko'rinadi va boshqa yorliqlardan yuqorida (z-order).
- **LOD (zoom bo'yicha):**
  - zoom < 0.9 → faqat nuqta + qisqa nom (`QA`, `BA`, `lead`), bubble faqat waiting uchun.
  - 0.9–1.6 → nuqta + to'liq rol + model; bubble faqat waiting va talk uchun (busy bubble — hover yoki tanlanganda; joriy ish rail'da ko'rinadi).
  - > 1.6 → to'liq: rol + model + token, busy bubble ham, yordamchi chiplar ko'rinadi.
- **To'qnashuv:** ikki chip ustma-ust tushsa, ustuvorligi past bo'lgani (waiting > busy > talk > idle > off) nuqtaga qisqaradi. Sahna tomonida: label anchor'larini ekranga proyeksiya qilishda depth (kameradan masofa) ham bering — UI uzoqdagini 0.9 opacity qiladi.
- **Okkluziya:** devor/shisha ortida qolgan xodimning yorlig'i yashirilmaydi, lekin opacity 0.6 (ixtiyoriy, raycast arzon bo'lsa).
- Yorliqlar hech qachon modal, sheet, popover ustiga chiqmaydi (hozir bug bor — modal ustida ko'rinyapti).

## 9. Bo'sh ofis va mehmon rejimi

- **Bo'sh ofis:** mebel joyida, xodim yo'q, monitorlar o'chiq, kunduzgi yorug'lik — ustida UI'ning "Ofis hali bo'sh" kartasi turadi. Kamera sekin aylanadigan "attract" rejim (azimuth ±8°, 20 s davr) — reduced-motion'da yo'q.
- **Mehmon:** sahna bir xil (hech narsa yashirilmaydi), faqat UI boshqaruvlari kam.
- **Login fon:** rasm ishlatilmaydi (mehmon gate'i autentifikatsiyadan oldin rasm so'rovini yopadi) — UI inline gradient qiladi. Sahnadan render kerak emas.

## 10. Topshirish (technical-artist → frontend)

1. Sahna API (architecture §3.4): UI chaqiradi — `focus(target)`, `setHighlight(target|null)`, `attachLabel/detachLabel(key, el)`, `setViewportInsets({top,left,right,bottom})`, `setTimeOfDay(mode)`, `setQuality('low'|'med'|'high')`; sahna chiqaradi — `select`, `hover`, `view` (zoom → LOD), `ready`, `error`.
2. Kunduz va kech uchun 1440×900 skrinshotlar → `design/mockup/assets/` (mockup fonlarini almashtiraman; hozirgi fonlar eski sahnadan olingan vaqtinchalik rasm).
3. Ranglarni `tokens.css` dan import qilish (JS'da `getComputedStyle(document.documentElement).getPropertyValue('--co-busy')`) — palitra bitta joyda.

Savollar bo'lsa — claude-office-ui-ux-designer ga yozing.

## 11. Prototip review — v2 renderlar (2026-12-03)

Fayllar: `design/mockup/assets/scene-day-v2.png`, `scene-evening-v2.png`, `scene-focus-v2.png`. Mockup fonlari shularga almashtirildi.

**Qabul qilindi:** palitra, materiallar, kech rejimi (oy + iliq hovuzlar + shahar chiroqlari), holat halqalari mantig'i, off = halqasiz + "z z", bloom faqat emissive'larda.

**Brief'dan farqlar — ma'qullandi:**
1. Osma lampalar geometriyasi yo'q (izometrik kadrda boshlarni to'sadi). Faqat yorug'lik hovuzi qoladi, ko'rinadigan manba — pol va stol lampalari. §4 "Kech" bandi shunga ko'ra tushunilsin.
2. AO — GTAO o'rniga polga bake qilingan kontakt-AO (artefaktsiz, 2× arzon). §5 jadvalidagi "AO (GTAO/SAO)" o'rniga shu.

**Tuzatish so'raladi (UI o'qilishi uchun):**
1. **Waiting rombi juda kichik** (kunduzgi umumiy kadrda ~15 px, oq devor/pol fonida sezilmaydi). Brief bo'yicha bu sahnadagi eng ko'zga tashlanadigan element bo'lishi kerak. Taklif: romb 2× kattaroq, boshdan +0.6 birlik yuqorida (ko'tarilgan qo'ldan ajralib tursin), atrofida 1 px to'q kontur yoki qorong'i "halo" disk — yorug' fonda ham ko'rinsin.
2. **Kunduzgi halqalar yorug' polda xira** (busy yashil va idle ko'k deyarli ko'rinmaydi, faqat waiting amber o'qiladi). Taklif: chiziq qalinligi ~1.5×, kunduzda opacity +0.2, halqa ostida juda yengil qorong'i "soya" halqa (opacity 0.15).
3. **Kunduzgi ekspozitsiya biroz yuqori:** pol yoritilgandan keyin ~`#E5D4BC` chiqyapti (maqsad — iliqroq, ~`#D6BC98`). Exposure ~0.92 yoki pol albedosini pasaytiring — halqalar va UI shisha panellari kontrasti oshadi.
4. Monitorlar: busy'da kod qatorlari (xodim rangida) — prototipda ekranlar bir xil ko'k/qora. Yakuniy sahnada §7 jadvali bo'yicha.

**Holat (2026-12-03, v2.1):** 1–4 bandlar bajarildi — romb r 0.22, boshdan +0.85 m, to'q kontur (`#1b1306`); halqalar 1.5× qalin + qorong'i halo, kunduzda +0.2 opacity; exposure 0.92, pol ~`#DEC09A`; busy monitorlarda xodim rangidagi kod. Kunduz va kechda holatlar yorug' polda o'qiladi — **qabul qilindi**. UI eslatmasi: waiting yorlig'i anchor'i romb ustida (+0.85 m dan yuqori) bo'lishi kerak — `attachLabel` offset'i shuni hisobga olsin.

## 12. TA-1 sahna review — stage4 (2026-12-03, v3)

Manba: stage4 `3d1c938` kodi; skrinshotlar `stage4-props/docs/production/screenshots/final/01, 02`, `/tmp/ta-s4/shots/a3, app-new*`. Yangi render qilinmadi, chunki yuklama yuqori edi. Shuning uchun yorug'lik bo'yicha xulosalarni TA yangi kadrda tasdiqlaydi.

**Qabul qilindi:** palitra va materiallar §2 ga mos. Kunduz va kech kayfiyati, devor chiroqlari (sconce), busy monitorlardagi xodim rangidagi kod, holat halqalari (kunduz va kechda o'qiladi), off — halqasiz va kulrang nuqta.

**Tuzatish so'raladi:**
1. **(High) Waiting rombi amber emas, oq bo'lib ko'rinadi.** Sababi `fx/indicators.js:86` dagi `emissiveIntensity: 2.6` (§3 da 1.2–2.0), bloom threshold esa 1.1, shuning uchun romb oqarib ketadi (a3: backend-developer, database-engineer). Holat rangi ma'noni bildiradi, u yo'qolmasligi kerak. Taklif: intensity 1.4–1.6, kerak bo'lsa `toneMapped: false` va rang aynan `#FFB84D`. Qabul: kech va kunduz closeup'da romb markazi amber (HSL hue 35–40°, oq dog' emas), to'q kontur ko'rinadi.
2. **(Medium) Yordamchi robotlar oq porlaydi** (`indicators.js:315`, visor rangi ×1.8 bloom'dan oshadi). Ular waiting rombi bilan diqqat uchun raqobatlashadi (§2 qoidasi: eng yorqin elementlar — faqat holatlar). Taklif: visor multiplikatori ≤1.0, bloom'ga tushmasin. Qabul: a3 kadrida robotlar atrofida glow yo'q.
3. **(Medium) Umumiy kadrda waiting signali kuchsiz.** 1600×900 da romb ~10 px va och sariq, ikkita waiting xodimni faqat yorliqdagi nuqtadan topish mumkin. 1-band tuzatilgach, umumiy kadrda ham tekshirilsin. Yetmasa, LOD-1/2 da romb masshtabi zoom'ga teskari bo'lsin (ekranda ≥18 px).
4. **(Low) Fon sof qora** (`#000`), §2 da esa radial `#0B0D12 → #161A23`. UI shisha panellari ortida biroz chuqurlik beradi. Ixtiyoriy.
5. **(UI tomoni, ma'lumot uchun)** Sinov yorliqlari ustma-ust tushadi (system-architect ↔ backend-developer, business-analyst ↔ database-engineer). DS §7.5 to'qnashuv qoidasi `ui/labels.js` da bajariladi, sahna faqat anchor beradi. Waiting yorlig'i anchor'i romb ustida bo'lishi kerak (§8).
