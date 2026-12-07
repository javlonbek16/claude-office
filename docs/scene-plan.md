# Claude Office — 3D sahna rejasi (technical-artist, Phase 0)

> Muallif: claude-office-technical-artist · Sana: 2026-12-03 · Holat: v1 (prototip tayyor)
> Bog'liq: `design/art-direction.md` (ui-ux-designer — palitra, kayfiyat, kamera), `docs/architecture.md` §3.4 (sahna API kontrakti — system-architect bilan kelishilgan).
> Prototip: `prototype/` — `python3 -m http.server 7790` (repo ildizidan) → http://127.0.0.1:7790/prototype/index.html

## 1. Hozirgi sahna tahlili (`public/office3d.js`, three r171)

O'lchov: headless Chrome, 1600×900, WebGL draw chaqiriqlari kadr ichida sanaldi (`prototype/tools/shot.cjs`), auth-service ofisi, 10 xodim. Skrinshot: `prototype/shots/00-current-3d.png`.

| Ko'rsatkich | Hozir | Byudjet (med) |
|---|---|---|
| Draw call / kadr (soya + GTAO + asosiy pass) | **~5 200** | ≤ 300 |
| Uchburchak / kadr | **~1.39 M** | ≤ 500 k |
| Mesh soni (system-architect o'lchovi) | 1 343 mesh, 1 284 unikal geometriya, **0 instanced**, 1 045 soya tashuvchi | — |
| AO o'chirilganda | ~2 080 call | — |
| Ishga tushishda long task | humans.js `prepBody` 2.4–3.3 s | < 200 ms |
| Asset hajmi | 7.4 MB (odamlar; `anims.glb` yolg'iz 4.9 MB) | < 20 MB |

Ko'rinishdagi muammolar:
- **Xona juda katta va bo'sh**: 36×22.5 m maydonda 10 xodim. Odamlar mayda, pol bir xil rangli katta tekislik, kompozitsiyada markaz yo'q.
- **Yorug'lik tekis**: hemi + quyosh + fill, soya intensivligi past. "Light patch" yo'q, kontrast past, hamma narsa yuvilgan ko'rinadi.
- **Fon sof qora**: diorama "suzib turmaydi", plinth sezilmaydi.
- **Mebel hammasi koddagi box/cylinder**, materiallari har xil: to'yingan gilamlar (binafsha, yashil), qora monitorlar, sariq stollar. Palitra yagona emas.
- **Yorliqlar bir-birini bosadi**, holat faqat matn va yorliq rangida ko'rinadi. Sahnaning o'zida holat signali kuchsiz.
- **Unumdorlik**: hamma narsa alohida mesh — instancing yo'q, merge yo'q. Har stul, oyoq, monitor alohida draw call. GTAO ikkinchi to'liq pass qo'shadi.

## 2. Asset paketlari

| Paket | Litsenziya | Manba | Hajm (bizda) | Nimaga |
|---|---|---|---|---|
| **Kenney — Furniture Pack 1.0** (120 model, OBJ/MTL) | CC0 1.0 | opengameart.org/content/furniture-kit (Kenney rasmiy yuklagan) | arxiv 5.6 MB → 29 ta tanlangan GLB: **412 KB** xom, **~150 KB** meshopt | stol, ofis stuli, monitor, klaviatura, sichqoncha, noutbuk, o'simliklar, kitob javonlari, divan, kofe stoli, oshxona (shkaf, kofe mashinasi, muzlatgich), lampalar, axlat qutisi, qutilar, bar stul, dumaloq stol |
| **Quaternius — Universal Base Characters + Animation Library** (mavjud) | CC0 1.0 | quaternius.com | 7.4 MB → gltfpack bilan **~1.2 MB** | xodimlar (skelet, 9 animatsiya, IK) |
| Devor, pol, deraza, shisha to'siq, plinth, gilam, kanban doska, logotip, osmon | — (kod) | three.js geometriya + canvas tekstura | 0 bayt | xona qobig'i |
| Environment | three.js `RoomEnvironment` (MIT, kodda) | — | 0 bayt | PBR aks (HDRI fayl kerak emas) |

Nega shu paketlar:
- Kenney 1.0 ning hamma modeli bitta masshtab tizimida (1 birlik = 0.196 m). Desk 0.75 m, stul 1.19 m, eshik 2 m — **bitta umumiy scale** bilan metrga o'tadi.
- Tekstura yo'q, faqat nomlangan rangli materiallar (`wood`, `metal`, `carpet`, `plant` …). Sahna ularni nom bo'yicha markaziy palitraga almashtiradi (§5). Natijada art-direction'dagi "flat PBR" talabi o'z-o'zidan bajariladi, barcha paketlar bir xil rang tizimiga tushadi.
- Juda low-poly: stol 66 tri, stul ~200 tri, monitor 24 tri. Butun mebel bilan to'la xona ~10 k tri.
- Quaternius odamlari Kenney mebeli yonida yaxshi ko'rinadi (skrinshotlarga qarang): proporsiyasi real, rangi kiyim shader'i orqali boshqariladi. **Almashtirish shart emas.** Faqat bake + siqish kerak (§9).

Ko'rib chiqilgan, lekin hozircha olinmagan:
- **Kenney Furniture Kit 2.0** (GLB, colormap) kenney.nl'da. Sayt avtomatik yuklashni Cloudflare 403 bilan bloklaydi, brauzer orqali yuklash uchun ruxsat kerak. 1.0 yetarli.
- **Quaternius Ultimate Furniture**: Google Drive orqali tarqatiladi, skript bilan yuklab bo'lmaydi.
- **Poly Haven** modellari (CC0) fotoskan uslubida va og'ir, low-poly uslubga mos emas.

Litsenziya yozuvi: `prototype/models/LICENSE.txt`. Integratsiyada `public/models/LICENSE.txt` ga ko'chiriladi. Kenney Furniture Pack bandi tayyor, CC0 bo'lgani uchun atributsiya majburiy emas, lekin yozib qo'yamiz.

## 3. Yorug'lik sxemasi

Art-direction §4 ga mos. Prototipda ikkala rejim ham ishlaydi: `?tod=day|evening` yoki **T** tugmasi.

| Element | Kunduz | Kech ("blue hour") | Narx |
|---|---|---|---|
| Directional (quyosh/oy) | `#FFF1DC` 3.0, chap-orqadan (−7.5, 11, −5.5), soya 2048² (med: 1024²), PCFSoft, `shadow.intensity 0.65`, frustum faqat xona (±9 m) | `#9DB2FF` 0.35 | 1 soya pass'i. Soya tashuvchilar merge/instanced bo'lgani uchun pass'da ~40 call |
| Hemisphere | `#DDE8FF` / `#8A6E55` 0.75 | `#3A4766` / `#2A2420` 0.45 | ~0 |
| Environment | `RoomEnvironment` PMREM, `environmentIntensity 0.5` | 0.22 | bir martalik |
| Derazadan "light patch" | **haqiqiy soyadan** chiqadi: quyosh deraza teshiklari orqali polga tushadi. Decal kerak emas | — | 0 |
| Ichki chiroqlar | o'chiq | 3 ta PointLight `#FFC98A` 5.0, soyasiz + lampalar emissive | 3 ta yorug'lik — shader narxi, call qo'shmaydi |
| Tone mapping | ACES Filmic, exposure 1.0 | ACES | — |

Qarorlar:
- **Osma lampalar geometriyasi olib tashlandi.** Izometrik kadrda ular xodimlarning boshini to'sadi (skrinshot `shots/02-day.png` da ko'rinadi). Kechqurun yorug'lik "hovuzi" qoladi, manba esa kadrdan tashqarida. Ko'rinadigan chiroqlar: pol va stol lampalari.
- **Soya xaritasi faqat kerak bo'lganda yangilanadi** (integratsiyada `shadowMap.autoUpdate = false`). Statik muhit soyasi bir marta chiziladi va xodim o'tirganda/yurganda yangilanadi. Bu soya pass narxini jim holatda 0 ga tushiradi.
- Ofisda 12 ta PointLight YO'Q. Holat chiroqlari faqat emissive + bloom bilan.

## 4. Post-processing

Zanjir: `RenderPass (HalfFloat) → UnrealBloomPass → OutputPass (ACES + sRGB) → SMAAPass` (low: composer yo'q, MSAA)

| Sifat | AO | Bloom | AA | Soya | Pixel ratio |
|---|---|---|---|---|---|
| `high` | bake qilingan pol AO (GTAO faqat `?gtao` bilan) | strength 0.45 (kech 0.65), radius 0.4, **threshold 1.1 (HDR)** | SMAA | 2048² | ≤ 2 |
| `med` (standart) | bake qilingan pol AO | ha | SMAA | 1024² | ≤ 1.5 |
| `low` | bake qilingan pol AO | yo'q (composer o'chiq) | MSAA (antialias) | 1024² | 1 |

- Bloom threshold'i 1.1 (HDR, tone mapping'dan oldin). Shunda faqat emissive narsalar porlaydi: holat halqasi (rang × 1.25–1.6), waiting rombi (emissive 2.6), kechki lampalar (2.4). Oq stol usti, devor kabi yorug' yuzalar bloom'ga tushmaydi. 0.88 da stollar "yonib" ketardi — `shots/02-day.png`.
- **GTAO o'rniga bake qilingan kontakt-AO**: polga bitta canvas `aoMap` chiziladi. Unda mebel izlari (balandlikka qarab xiralik) va devor tutashgan joylar bor, layout o'zgarganda ~2 ms da qayta chiziladi. GTAO'da "arvoh" panel artefakti chiqdi (§10), narxi esa 2× call (423 vs 222) va ~35% FPS edi.
- Vignette, grain, chromatic aberration ishlatilmaydi (art-direction taqiqlari).

## 5. Material qoidalari

1. **Palitra bitta joyda.** `C`/`STATE` obyektlari `design/tokens.css` qiymatlari bilan bir xil. Integratsiyada `getComputedStyle(--co-busy …)` dan o'qiladi.
2. **Kenney material nomi → palitra.** `wood → stol usti #D8B98F r0.55`, `metalMedium/metalDark → grafit #22262E`, `carpet → stul matosi #2E333D r0.95`, `plant → #5F8F5E`, `metal → alyuminiy #B9BEC6 m0.6`, `glass → umumiy shisha`. Har model uchun alohida override bor: tuvak clay `#C2694A`, javon yong'oq rangi `#A07E5E`, divan shalfey rangi `#56706C`, bar stul accent rangi `#F0916B` va h.k.
3. **Material soni minimal**: butun sahnada ~25 ta material. Bir xil materialdagi geometriya birlashtiriladi.
4. **Tekstura faqat kodda chiziladi**: parket (1024², ±4% taxta farqi), osmon, kanban, logotip, monitor ekranlari (256×152, 4 Hz). Tekstura fayli yo'q.
5. **Saturation**: dekor < 60%. Eng to'yingan ranglar faqat holat indikatorlarida (art-direction §2).
6. **Shisha**: `MeshStandardMaterial` opacity 0.16, roughness 0.05, envMapIntensity 2. `transmission` ishlatilmaydi — u qo'shimcha to'liq render pass talab qiladi. Ramka alyuminiydan `#3A3F48`, ingichka.
7. **Mobil/iGPU uchun**: Physical/clearcoat/sheen yo'q, faqat `MeshStandardMaterial` va `MeshBasicMaterial` (ekranlar, halqalar). Shader dasturlari soni ≈ 40.

## 6. Kamera va kompozitsiya

- Ortografik izometrik kamera: elevation 35.26°, azimuth 45°. Faqat gorizontal aylanadi (OrbitControls polar burchagi qulflangan), zoom 0.6–4. Debug/skrinshot uchun `?zoom=&tx=&tz=` parametrlari bor.
- `near/far = 35/95` — tor oraliq, depth aniqligi uchun (GTAO). Kamera masofasi 60.
- **Diorama**: xona 11.5 × 8.1 m (xodim soniga qarab o'sadi), qalin plinth `#1C212C` va qirra `#262C39`. Fon — radial gradient `#161A23 → #0B0D12`. Faqat ikki orqa devor ko'rinadi (deraza bilan), oldingi devorlar kesilgan.
- Devor tepasida to'q kesim chizig'i bor, pastida plintus — "maket" hissi beradi.
- Zonalar (o'qish tartibida): chap-orqa — dam olish (divan, gilam, pol lampasi); markaz — 4 kishilik pod; o'ng-orqa — team-lead shisha xonasi (clay gilam, javon, stol lampasi); chap-old — oshxona; o'ng-old — uchrashuv stoli; orqa devorda kanban, chap devorda "ISHONCH IT" logotipi.
- Integratsiyada: `setViewportInsets` / UI panellarini hisobga olib kadrni siljitish (art-direction §6). Kamera 90° burilganda old devorlar avtomatik yashirinadi.

## 7. Holat indikatorlari (sahnada)

| Holat | Poldagi halqa (1.5 m plane, 1 call) | Monitor | Poza | Qo'shimcha |
|---|---|---|---|---|
| busy `#3FD08A` | opacity 0.75, nafas 2.4 s | kod qatorlari (xodim rangi + sintaksis ranglari), 4 Hz | yozadi (IK qo'llar klaviaturada, barmoqlar) | — |
| waiting `#FFB84D` | opacity 1, puls 1 s, ±6% kattalashadi | amber dialog "?" | qo'l ko'taradi | boshdan +0.85 m yuqorida suzuvchi emissive romb (r 0.22, to'q kontur — inverted hull, 0.8 s tebranish) |
| idle `#6CB6FF` | opacity 0.4, statik | sekin gradient screensaver (1 Hz) | o'tiradi, atrofga qaraydi | — |
| off `#868EA1` | yo'q | o'chiq (qora) | o'z stulida tik o'tirib uxlaydi (orqa to'g'ri, bosh egilmagan, ko'z yumuq, ~0.25 Hz nafas) | "z z" sprite'lar (40% opacity) |
| error `#FF6B6B` | puls (rack uchun) | qizil tint | — | rack LED |

Yorliq anchor'i (`attachLabel` / `projectToScreen`): boshdan +0.45 m, **waiting holatida +1.3 m** — yorliq rombdan yuqorida turishi uchun (art-direction §11).

Halqa: qalin chiziq + ostida qorong'i halo (texture rgb 0, rang tinti ta'sir qilmaydi), kunduzda opacity +0.2 (designer §11). Kunduzgi exposure 0.92 + pol tinti → pol ~#DEC09A (maqsad #D6BC98).

Skrinshotlar: `prototype/shots/04-day.png` (kunduz), `05-evening.png` (kech), `06-closeup.png` (yaqin, zoom 2.2), `07-day-hud.png` (HUD bilan). Hozirgi sahna: `00-current-3d.png`.

## 8. Performance byudjeti

Maqsad: integratsiyalashgan GPU (Intel Arrow Lake iGPU — shu laptop), 1440×900, **med** sifatda 60 fps. Kontrakt (architecture §3.4): med ≤ 300 call, ≤ 500 k tri, jim holatda 0 fps; high ≤ 650 call.

Prototip o'lchovi (5 xodim, 1440×900):

| | Hozirgi sahna (10 xodim) | Prototip high | Prototip med | Prototip low | Prototip high + GTAO |
|---|---|---|---|---|---|
| Draw call / kadr (barcha pass'lar) | ~5 200 | **222** | 222 | 205 | 423 |
| Uchburchak / kadr | ~1.39 M | **237 k** | 237 k | 237 k | 474 k |
| FPS, haqiqiy iGPU (Intel ARL, Mesa), vsync o'chiq, pr 1 | **≤ 59** | **~320** (min 284) | ~300 | ~355 | ~200 |
| CPU vaqti / kadr | — | ~2 ms | ~1.9 ms | ~0.7 ms | ~3.4 ms |
| Shader dasturlari | — | 36 | 36 | 24 | 41 |

Izohlar: med va high hozircha bir xil — GTAO standartdan olingani uchun. Farqi pixel ratio (1.5 / 2) va soya o'lchamida (1024 / 2048), 1× ekranda bu farq ko'rinmaydi. FPS `prototype/tools/fps.cjs` bilan o'lchangan: haqiqiy GPU, Chrome `--disable-gpu-vsync --disable-frame-rate-limit`. Draw call va uchburchak `stats()` (renderer.info) bilan olingan.

**12 xodimga ekstrapolyatsiya**: +7 odam × (~6 sub-mesh × 2 pass) + ekran/halqa ≈ +100 call → **~320 call, ~480 k tri**. Bu med chegarasida. Shuning uchun quyidagi 1-qadam (odam LOD) va 3-qadam (soya `autoUpdate=false`) majburiy: ular bilan ~200 call va ~250 k tri chiqadi.

Qaerga ketadi (high, kunduz):
- **Mebel** ~45 call: 26 model × 1–4 material = InstancedMesh. Stol, stul, monitor nechta bo'lishidan qat'i nazar 1 call. 12 xodim, 30 xodim ham deyarli bir xil.
- **Statik qobiq** ~10 call: devor, pol, plinth, ramka, shisha, gilam, osmon — material bo'yicha merge.
- **Odamlar** — asosiy narx: har biri ~18 k tri (tana 14–15 k + soch), 3–4 sub-mesh, 3 pass'da (asosiy + soya + AO normal) chiziladi. 12 xodim high'da ≈ 650 k tri.
- **Holat elementlari**: xodim boshiga halqa 1 + ekran 1 + (romb / z sprite).

Rejalar:
1. **Odam LOD**: gltfpack `-si 0.4` bilan ~7 k tri variant. Umumiy ko'rinishda (zoom < 1.6) shu ishlatiladi. Soya pass'ida ham shu.
2. **Render-on-demand** (kontraktda): idle — 0 fps, ambient — 30 fps, kamera harakatida — 60 fps, `document.hidden` bo'lsa — 0. Prototipda: `invalid` bayrog'i va o'zgarish bo'lsagina kadr.
3. **Soya xaritasi** `autoUpdate=false`: statik muhit soyasi faqat xodim harakatlanganda yangilanadi.
4. **AO**: bake qilingan pol aoMap (prototipda tayyor). Keyingi qadam — odamlar ostiga blob kontakt-soya.
5. **Pixel ratio**: med'da ≤ 1.5. Drawer ochiq bo'lsa sahna kichik — o'z-o'zidan arzonlashadi.
6. **Eco rejim**: 3 s davomida FPS < 30 bo'lsa → `low` (art-direction §5).

## 9. Asset pipeline

```
Kenney OBJ/MTL ──obj2glb.mjs──▶ models/src/*.glb ──gltfpack -cc -kn -km──▶ models/*.glb (meshopt)
                 (repo'ning three.js'i,       (metr, pivot pastda,          (EXT_meshopt_compression +
                  internetsiz)                 material nomlari saqlangan)   KHR_mesh_quantization)
Quaternius GLB ──bake-humans.mjs (TODO)──▶ aCloth + silliqlash + shell'lar oldindan ──gltfpack -c -noq──▶ public/models/
```

- **Konvertor**: `prototype/tools/obj2glb.mjs`. Har modelni material bo'yicha bitta mesh'ga birlashtiradi (draw call kamayadi), pivot'ni pastki markazga ko'chiradi (x/z markaz, y=0), `SCALE=0.196` bilan metrga o'tkazadi, material nomlarini saqlaydi. Ishlatish: `SCALE=0.196 node prototype/tools/obj2glb.mjs <Models dir> <out dir> desk chairDesk …`
- **Orientatsiya qoidasi**: Kenney modellarining "old" tomoni −Z (monitor ekrani, stol tortmasi, noutbuk ekrani −Z ga qaraydi). Sahnada ish joyi lokal tizimda quriladi: xodim (0,0) da +Z ga qaraydi, stol +0.83 da, stul π ga burilgan.
- **Siqish**: `gltfpack` 1.3.0 (MIT, npm `gltfpack`, wasm — native binary kerak emas). O'lchovlar:

| Fayl | Xom | `-cc` (meshopt + quantization) | `-c -noq` (faqat meshopt) |
|---|---|---|---|
| anims.glb (9 clip) | 4 916 KB | 136 KB | 167 KB |
| male.glb | 831 KB | 375 KB | 513 KB |
| female.glb | 889 KB | 411 KB | 556 KB |
| hair.glb | 828 KB | 306 KB | 464 KB |
| Kenney mebel (29 ta) | 412 KB | ~150 KB | — |

- **Muhim**: odamlar uchun quantization (`-cc`) **hozircha mumkin emas**. Sababi: `humans.js` runtime'da `position`/`skinWeight` atributlarini o'qib-yozadi (`shapeBody`, `smoothBody`, `prepBody`). Quantized int16 atributlarda `getComponent` xom butun son qaytaradi, pozitsiya dekvantlash esa node matritsasida bo'ladi. Yo'l: avval **bake** (shu hisob-kitoblar offline, natija GLB'ga yoziladi), keyin `-cc`. Bake'gacha `-c -noq` xavfsiz (7.4 MB → 1.7 MB).
- **Loader**: `GLTFLoader().setMeshoptDecoder(MeshoptDecoder)`. Dekoder `three/examples/jsm/libs/meshopt_decoder.module.js` — wasm ichiga joylangan, internetsiz ishlaydi. `build.sh` ga qo'shiladi:
  `examples/jsm/libs/meshopt_decoder.module.js` (+ yangi post: `examples/jsm/postprocessing/UnrealBloomPass.js`, `SMAAPass.js`, `examples/jsm/shaders/LuminosityHighPassShader.js`, `examples/jsm/shaders/SMAAShader.js`). Quantized modellarni instancing qilishda dekvantlash matritsasini (`mesh.matrixWorld`) instance matritsasiga ko'paytirish shart. Prototipda shunday qilingan.
- **Scale/pivot konsistensiyasi**: 1 birlik = 1 m. Pivot — pastki markaz. Old tomon −Z. Material nomlari palitra kalitlari bilan mos. Har yangi paket shu 4 qoidaga keltirilib keyin qo'shiladi (konvertor yoki gltf-transform skripti bilan).
- **Hajm byudjeti**: odamlar ~1.2–1.7 MB + mebel ~0.2 MB + kod teksturalari 0 = **< 2 MB** (limit 20 MB).

## 10. Ochiq savollar / keyingi qadamlar

- GTAO artefakti (§4) — GTAOPass (r171) prototipda stol yonida "arvoh" panel chiqardi. Radius, kamera near/far va qatlamni sinab ko'rdim, sahnadagi har bir obyektni alohida yashirib ham tekshirdim — bitta obyektga bog'liq emas. Shu sabab GTAO standartdan olib tashlandi, o'rniga canvas'da bake qilingan pol aoMap ishlatildi (`bakeFloorAO`, 0 runtime narx). GTAO `?gtao` bilan tajriba sifatida qoldi. **Tavsiya: yangi sahnada GTAO'ni butunlay olib tashlash.**
- Odam bake skripti (`tools/bake-humans.mjs`) — prepBody long task'ni yo'qotadi va `-cc` siqishga yo'l ochadi.
- Kamera 90° burilganda old devorlarni yashirish, 12+ xodim uchun pod generatori, team-lead stoli joyi.
- Real GPU FPS: o'lchandi (§8): iGPU'da high ~320 fps, eski sahna ≤ 59 fps.

---

## 11. Phase 1 — yangi sahna moduli (`public/src/scene/`, 4-bosqich)

> Holat: 2026-12-03, WIP. Dev harness: `prototype/scene-dev.html` (`python3 -m http.server 7790 --bind 127.0.0.1` repo ildizidan → `/prototype/scene-dev.html?n=12`). Parametrlar `prototype/scene-dev.js` boshida.

### 11.1 Fayllar va egalari

| Fayl | Vazifa | Egasi |
|---|---|---|
| `scene/new.js` | `createScene(container, opts)` — §3.4 kontrakti: setOffice (diff, barqaror o'rinlar), focus/setHighlight/setViewportInsets/resize/setQuality/invalidate/setTimeOfDay/cameraCommand, attachLabel/detachLabel/projectToScreen, hodisalar (select, hover, view, ready, error, activity, stats), render-on-demand sikli, dispose | technical-artist |
| `scene/assets.js` | GLTFLoader + MeshoptDecoder, URL kesh | technical-artist |
| `scene/render/pipeline.js` | renderer, sifat darajalari, composer (MSAA RT + bloom + OutputPass), yorug'lik, kun/kech | technical-artist |
| `scene/render/camera.js` | izometrik ortografik kamera, insets (`setViewOffset`), focus/home/90° burish/zoom tween'lari, chegarada ushlash | technical-artist |
| `scene/characters/humans.js` | bake qilingan odamlar runtime'i (LOD0/LOD1, kiyim shader'i, IK) | technical-artist |
| `scene/characters/agents.js`, `looks.js` | xodim → o'rin, poza, indikatorlar, SendMessage konverti, activity | technical-artist |
| `scene/fx/indicators.js` | halqa, waiting rombi, "z z", blob, tanlash halqasi, monitor ekranlari (atlas + UV-scroll), rack LED, dronlar, konvertlar — hammasi instanced | technical-artist |
| `scene/world/palette.js` | palitra, holat ranglari (`--co-*` tokenlardan o'qiladi) | technical-artist |
| `scene/world/{layout,room,textures}.js`, `scene/props/*` | joylashuv (pod generatori), xona qobig'i, mebel, dekor, pol AO bake | technical-artist-2 |

### 11.2 Kontrakt bo'yicha aniqliklar (UI uchun)

- **Yorliqlar:** sahna `el.style.transform = translate3d(x, y, 0)` va `--depth` (0 — yaqin, 1 — uzoq) yozadi; `left/top = 0`, `position: absolute` qo'yiladi. (x, y) — anchor nuqtasi labelLayer koordinatalarida. Chip'ni anchor ustiga ko'tarish (`translate(-50%, -100%)`) UI CSS'ida. Anchor: bosh +0.45 m, waiting'da +1.3 m (silliq o'tadi). `anchor: 'desk'` — stol ustidan. Kalit `'rack'` — server rack tepasi.
- **`view.zoom`** — ekrandagi masshtab: px/m ÷ 72.6 (1 = prototipning umumiy kadri 900 px balandlikda). LOD chegaralari (0.9 / 1.6) shu birlikda. `azimuth` — radian.
- **Odam LOD:** `view.zoom` < 1.6 da odamlar LOD1 (≈6 k tri, 2 call), yaqinda LOD0.
- **`activity`:** `{role, doing: 'typing'|'waiting'|'sleeping'|'idle', talkTo, listenTo, game: null, walking: false}` — faqat o'zgarganda. talkTo/listenTo SendMessage konverti uchgan ~3 s davomida.
- **`cameraCommand`:** `rotate-left|rotate-right` (90°, 0.5 s), `zoom-in|zoom-out` (×1.35), `home`.
- **O'rinlar:** team-lead (`team-lead`, `team-lead-N` emas) — shisha xonada; qolganlar 6 kishilik pod'larda, birinchi bo'sh o'ringa. Xodim o'z o'rnida qoladi; xona faqat sig'im oshganda kattalashadi (bo'sh stollar mebel bilan turadi).
- **Rejimlar:** `stats().mode` — `idle` (0 kadr), `ambient` (30 fps: busy/waiting animatsiyasi, konvert, o'tishlar), `interactive` (60 fps: kamera). `document.hidden` → 0.
  Idle poza almashinuvi (K1, agents.js `idleDue`): idle xodimlar pozasi 40–90 s da almashadi, faqat umumiy 30 s slotdagi ~0.9 s o'tishda kadr chiziladi (hamma idle — o'rtacha ≤ 1 fps); qolgan vaqt 0 kadr, `agents.nextWake()` bo'yicha bitta kadr uyg'otiladi.
- **Sifat:** low (PR 1, MSAA×2, bloom yo'q) · med (PR ≤ 1.5, MSAA×4, bloom) · high (PR ≤ 2, soya 2048², odamlar soya tashlaydi). `opts.autoQuality` (standart yoqiq): interaktiv rejimda 3 s < 30 fps → `low`.
- **Yorliq to'qnashuvi:** sahna har chizilgan kadrda yorliq qutilarini (`[data-collide]` / `.l3-tag` / `.co-label__chip`) solishtiradi va ustuvorligi pastiga `data-collapsed` qo'yadi (UI CSS nuqtaga qisqartiradi, hover'da ochadi). Ustuvorlik: hover > waiting (hech qachon siqilmaydi) > tanlangan > busy > idle > off.
- **Fokus:** `focus(agent)` bo'sh maydonda ~4 m balandlik ko'rinadigan masshtabga yaqinlashadi (canvas drawer bilan kichraysa ham), `focus(null)` oldingi kadrga qaytaradi. "Uy" kadri xona proyeksiyasining markaziga tekislanadi va bo'sh maydonning ~95% ini egallaydi.
- **Signal ranglari va ACES:** waiting rombi va fon ranglari ACES teskarisi bilan hisoblanadi (`render/pipeline.js acesInv`), shuning uchun tone mapping'dan keyin ekranda aynan token hex'i chiqadi. Error (o'lik servis) halqasi statik — uzoq holat jim rejimni buzmaydi.
- **Monitor nuri:** stol ustida holat rangidagi yumshoq additive dog' (1 call), kechqurun kuchayadi.
- **Zaxira:** `scene-default-legacy` branch — standart legacy, `?scene=new` opt-in (Reliz A uchun ehtiyot). `scene/index.js` yangi sahnani dinamik yuklaydi va xato bo'lsa avtomatik legacy'ga o'tadi.
- **Build:** SMAA ishlatilmaydi (MSAA render target). Kerakli qo'shimcha three fayllari: `libs/meshopt_decoder.module.js`, `postprocessing/UnrealBloomPass.js`, `shaders/LuminosityHighPassShader.js`.

### 11.3 Boshqaruv xaritasi (reliz-b.1 — eski ofis bilan aynan bir xil)

Manba: `scene/legacy/office3d.js` (OrbitControls sozlamalari, `panPixels`, `onWheel`, pointerup). Yangi sahnada: `scene/render/controls-map.js`, test: `test/client/scene-controls.test.js`.

| Harakat | Natija |
|---|---|
| Chap tugma bosish (siljish ≤ 6 px) | xodim/rack tanlanadi (`select`); bo'sh joy — tanlov bekor (`select null`) |
| Chap tugma sudrash | surish, pol tekisligida (`screenSpacePanning = false`); vertikal tezlik balandlikka moslanadi (`panUpScale`, izometrikda eskicha) |
| Shift/Ctrl/⌘ + chap sudrash | aylantirish: 360° gorizontal + balandlik 10°…85° (feat-free-camera) |
| O'rta tugma sudrash | surish |
| O'ng tugma sudrash | aylantirish: 360° gorizontal + balandlik 10°…85°, pol ostiga tushmaydi (kontekst menyusi chiqmaydi) |
| Sichqoncha g'ildiragi | kursor nuqtasiga silliq zoom: pog'ona ×1.18 (Linux 53 px ham to'liq pog'ona), ~0.15 s yumshoq yetib boradi (`rig.zoomAt`, `wheelZoomFactor`, `easeZoom`) |
| Touchpad: chimdish (Ctrl + g'ildirak; Safari — gesture*) | kursorga silliq zoom, barmoqlar bilan 1:1 (masshtab e^(−deltaY/100)); kanvas va yorliqlar ustida sahifa zoom'i bloklanadi, panellar ustida — yo'q |
| Touchpad: 2 barmoq | surish (kichik qadamlar oqimi, 150 ms oyna) |
| Sensor: 1 barmoq / 2 barmoq | surish / zoom + aylantirish |
| O'ng tugma yoki o'rta bosish | tanlamaydi |
| Ikki marta bosish | maxsus amal yo'q |
| Kursor | `grab`; xodim yoki rack ustida `pointer` |
| Inersiya | `dampingFactor 0.08` |
| Klaviatura (UI, `ui3/hud.js`) | strelkalar/WASD — surish 60 px darhol, Q/E — 90° burish 0.6 s, +/− — zoom ×1.35 0.3 s, Home — boshlang'ich kadr |
| Chegara | kamera nishoni xona maydoni ichida; zoom 0.5 (yoki butun xona) … 32 (`MAX_ZOOM`, yuz/klaviatura ekranni to'ldiradi); near/far xona o'lchamidan (`cameraDepth`) |
| Uy (Home) | har doim sukut kadr: az 45°, balandlik 35.26°, uy zoom'i; inersiya qoldig'i o'chiriladi |
