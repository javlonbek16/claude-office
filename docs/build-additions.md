# build.sh va server.js'ga qo'shimchalar (4-bosqich → 5-bosqichda kiritiladi)

> Muallif: claude-office-technical-artist-2 · 2026-12-03 · branch `stage4-assets`
> `build.sh` va `server.js` bu branch'da **o'zgartirilmagan**. Ro'yxat 5-bosqichda (integratsiya) kiritiladi. `server.js`'ga 1-bosqich (backend) ham tegadi, shuning uchun THREE_FILES qatorlari o'sha yerda kelishib qo'shiladi.

## 1. three.js fayllari (r171, `node_modules/three/`)

Yangi sahna (prototip, `prototype/scene.js`) va meshopt bilan siqilgan modellar uchun kerak. Bog'liqliklar three r171 manbasidagi `import`lardan olindi.

| Fayl (`node_modules/three/` ga nisbatan) | Kim ishlatadi | Bog'liqlik |
|---|---|---|
| `examples/jsm/libs/meshopt_decoder.module.js` | `GLTFLoader.setMeshoptDecoder` — `public/models/humans/*`, `public/models/furniture/*` (EXT_meshopt_compression) | yo'q (wasm ichiga joylangan, internet kerak emas; meshoptimizer, MIT) |
| `examples/jsm/postprocessing/UnrealBloomPass.js` | bloom (med/high) | Pass, CopyShader, LuminosityHighPassShader |
| `examples/jsm/shaders/LuminosityHighPassShader.js` | UnrealBloomPass | — |
| `examples/jsm/postprocessing/SMAAPass.js` | SMAA (med/high) | Pass, SMAAShader |
| `examples/jsm/shaders/SMAAShader.js` | SMAAPass | — |

Allaqachon bor, saqlanadi: EffectComposer, Pass, ShaderPass, MaskPass, RenderPass, OutputPass, CopyShader, OutputShader, GLTFLoader, SkeletonUtils, BufferGeometryUtils, RoomEnvironment, RoundedBoxGeometry, OrbitControls, CSS2DRenderer.
GTAO (`GTAOPass.js`, `GTAOShader.js`, `PoissonDenoiseShader.js`, `math/SimplexNoise.js`): scene-plan §10 tavsiyasi bo'yicha yangi sahnada ishlatilmaydi. Eski sahna olib tashlangach ro'yxatdan chiqariladi.

**build.sh** — `for f in ...` ro'yxatiga qo'shiladi:
```
examples/jsm/libs/meshopt_decoder.module.js
examples/jsm/postprocessing/UnrealBloomPass.js examples/jsm/shaders/LuminosityHighPassShader.js
examples/jsm/postprocessing/SMAAPass.js examples/jsm/shaders/SMAAShader.js
```

**server.js** — `THREE_FILES` ga (kalit → qiymat):
```
"addons/libs/meshopt_decoder.module.js":         "examples/jsm/libs/meshopt_decoder.module.js",
"addons/postprocessing/UnrealBloomPass.js":      "examples/jsm/postprocessing/UnrealBloomPass.js",
"addons/shaders/LuminosityHighPassShader.js":    "examples/jsm/shaders/LuminosityHighPassShader.js",
"addons/postprocessing/SMAAPass.js":             "examples/jsm/postprocessing/SMAAPass.js",
"addons/shaders/SMAAShader.js":                  "examples/jsm/shaders/SMAAShader.js",
```
Ixtiyoriy: `TYPES` ga `".json": "application/json"`. Mebel katalogi `public/models/furniture/catalog.json` hozir `application/octet-stream` bo'lib boradi. `fetch().json()` ishlayveradi, lekin to'g'ri MIME yaxshiroq.

## 2. Model fayllari (`public/` — build.sh `cp -r public` bilan o'zi ko'chadi)

Qo'shimcha qadam kerak emas. Hajm byudjeti (limit 20 MB):

| Papka | Fayllar | Hajm |
|---|---|---|
| `public/models/humans/` | male, female, hair, anims (LOD0) | 1 376 KB |
| | male_lod1, female_lod1, hair_lod1 | 623 KB |
| | LICENSE.txt | — |
| `public/models/furniture/` | 62 ta `*.glb` + `catalog.json` + `LICENSE.txt` | 245 KB (+ ~12 KB json) |
| **Jami yangi** | | **≈ 2.26 MB** |
| Eski (olib tashlanadi) | `public/models/{male,female,hair,anims}.glb` | 7 289 KB |

**Olib tashlash (5-bosqich, humans.js yangi formatga o'tgach):** `public/models/{male,female,hair,anims}.glb`. `public/models/LICENSE.txt` matni `public/models/humans/LICENSE.txt` da bor. Xom manba `tools/assets/src/humans/` da saqlanadi (bir xil git blob, repo hajmi o'smaydi).

`tools/assets/` tarqatishga **kirmaydi**: build.sh uni ko'chirmaydi va shunday qolishi kerak.

## 3. Odamlar — bake formati (humans.js uchun, claude-office-technical-artist bilan kelishilgan)

- Tana (material nomida `Superhero`): shapeBody, smoothBody, kiyim ostini 2 sm ichkariga surish allaqachon qo'llangan. Ko'ylak va shim qobiqlari tana primitive'iga qo'shilgan: 1 material, 1 skin, 1 draw call. Node extras `{ body: true }` → `userData.body`.
- Kiyim ulushlari (`aCloth`: x ko'ylak, y shim, z tufli) **COLOR_0** da (VEC4 unorm8, `.xyz`). gltfpack custom `_CLOTH` atributini tashlab yuboradi. Asl COLOR_0 butunlay oq edi, bu bake'da tekshiriladi. Runtime: `color` → `aCloth`, `deleteAttribute('color')`, `material.vertexColors = false`.
- Hair_Long uzaytirilgan. hair.glb'dan Eyebrows_Regular/Female olib tashlangan (tanada bor). Hair_Buns qoldirilgan.
- Pozitsiya float (`-vpf`): kiyim shader'i object-space pozitsiyadan foydalanadi. Normal, UV, weights kvantlangan. Texture'lar asl webp, bayt-bayt bir xil.
- LOD1 (`*_lod1.glb`): bir xil skelet (joint nomlari). Kiyim ostidagi ko'rinmas tana olib tashlangan (bitta qobiq ulushi > 0.9 bo'lgan joylar; bel va etak chegarasiga tegilmaydi), ko'z va qoshlar yo'q, gltfpack `-si 0.45`. Soch `-si 0.5`.
- anims.glb: 9 klip, nomlar o'zgarmagan. Modellar dam holatiga teng o'zgarmas track'lar olib tashlangan, qolgan o'zgarmas track'lar saqlangan (`-ac`). gltfpack odatda ularni ham tashlaydi va poza buziladi: anims skeletining dam holati modellarnikidan farq qiladi.
- Loader: `new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)`.
- Namuna kod: `tools/assets/preview/humans-baked.js` (`loadHumanKit` + `useBaked`).

Uchburchaklar (bitta odam = tana + qosh + ko'z + soch [+ soqol]):

| | LOD0 | LOD1 |
|---|---|---|
| Tana + kiyim (male / female) | 17 382 / 18 052 | 6 032 / 6 161 |
| Ko'z + qosh (male / female) | 1 752 / 2 248 | — |
| Soch: SimpleParted / Buzzed / Long / Buns / Beard | 1 301 / 830 / 2 906 / 3 284 / 1 034 | 650 / 414 / 1 452 / 1 642 / 516 |
| Draw call / odam | 4 (tana, ko'z, qosh, soch) | 2 (tana, soch) |

Legacy'da draw call/odam 6 edi (tana + 2 shell + ko'z + qosh + soch).

## 4. Mebel — katalog formati

- `public/models/furniture/<name>.glb`. 1 birlik = 1 m, pivot pastki markazda, old tomon −Z.
- **Material nomi = palitra sloti**: `deskTop, walnut, graphite, white, sofa, accent, plant, pot, glass, lamp, …`. Prototipdagi Kenney nomlari (wood, metal…) va model bo'yicha override'lar endi pipeline'da hal qilinadi. Sahnada `kmat(model, name)` o'rniga oddiy `PALETTE[name]` yetadi. Rang va roughness GLB'ning o'zida ham bor.
- `catalog.json`: har model uchun `size` [x,y,z] m, `slots`, `tris`, hamda umumiy `palette` (furniture.json'dan).
- 29 ta prototip modeli + 33 ta qo'shimcha (o'sha CC0 paketdan: deskCorner, table, tableCross, chair, chairCushion, chairRounded, loungeSofaLong/Corner/Ottoman, loungeChairRelax, benchCushion, pillow, pillowLong, bookcaseClosed/ClosedDoors/OpenLow, cardboardBoxOpen, kitchenBarEnd, kitchenCabinetUpper/Drawer, kitchenSink, kitchenMicrowave, kitchenFridgeSmall, stoolBarSquare, lampSquareFloor/Table, speakerSmall, radio, televisionModern, cabinetTelevision, coatRack, tableCoffeeGlass, sideTable).
- Kanban, logotip, gilam, devor, pol: kodda (canvas tekstura), asset fayli yo'q (scene-plan §5).

## 5. Pipeline'ni ishga tushirish

```
cd tools/assets && npm ci          # bir marta: @gltf-transform, meshoptimizer, gltfpack (wasm), three@0.171 — lokal node_modules
node tools/assets/build.mjs        # hammasi (~8 s); yoki: build.mjs humans | build.mjs furniture
```
- Deterministik: qayta ishga tushirilsa sha256 bir xil chiqadi.
- Hisobot: `tools/assets/report.json` (hajm va tri).
- Tekshiruv sahifalari: worktree ildizidan `python3 -m http.server 7794 --bind 127.0.0.1`, keyin:
  - `/tools/assets/preview/compare.html?mode=legacy|baked|lod1` — piksel taqqoslash;
  - `/tools/assets/preview/proto.html?q=med[&lod=1]` — prototip bake qilingan odamlar bilan;
  - `/tools/assets/preview/furniture.html` — mebel katalogi.
- Skrinshotlar: `docs/production/screenshots/stage4-assets/`.

## 6. YAKUNIY ro'yxat (5-bosqich, yangi sahna `public/src/scene/` ga o'tilgach) — 2026-12-03 holati

Manba: `public/src/scene/**` dagi haqiqiy `import`lar (stage4-scene b9a6784 + stage4-props). three r171.

**build.sh `for f in ...` — to'liq ro'yxat (eskisini almashtiradi):**
```
build/three.module.js build/three.core.js
examples/jsm/controls/OrbitControls.js
examples/jsm/environments/RoomEnvironment.js
examples/jsm/geometries/RoundedBoxGeometry.js
examples/jsm/libs/meshopt_decoder.module.js
examples/jsm/loaders/GLTFLoader.js
examples/jsm/utils/SkeletonUtils.js examples/jsm/utils/BufferGeometryUtils.js
examples/jsm/postprocessing/EffectComposer.js examples/jsm/postprocessing/Pass.js examples/jsm/postprocessing/ShaderPass.js
examples/jsm/postprocessing/MaskPass.js examples/jsm/postprocessing/RenderPass.js examples/jsm/postprocessing/OutputPass.js
examples/jsm/postprocessing/UnrealBloomPass.js
examples/jsm/shaders/CopyShader.js examples/jsm/shaders/OutputShader.js examples/jsm/shaders/LuminosityHighPassShader.js
```
- **Shartli:** `examples/jsm/postprocessing/SMAAPass.js`, `examples/jsm/shaders/SMAAShader.js`. Yangi sahna hozir SMAA'ni import qilmaydi. TA-1 qo'shsa, ro'yxatga kiritiladi.
- **Chiqariladi** (faqat eski `office3d.js` ishlatardi): `GTAOPass.js`, `GTAOShader.js`, `PoissonDenoiseShader.js`, `math/SimplexNoise.js`, `renderers/CSS2DRenderer.js`. Eski sahna fasadda (`?scene=legacy`) qolsa, ular ham qoladi — stage2 qaroriga bog'liq.
- `server.js` `THREE_FILES`: xuddi shu ro'yxat (kalit `addons/...` → qiymat `examples/jsm/...`).

**O'chiriladigan fayllar** (`humans.js` → `scene/characters/humans.js` ga o'tgach va eski sahna olib tashlangach):
| Fayl | Sabab |
|---|---|
| `public/models/male.glb`, `female.glb`, `hair.glb`, `anims.glb` (7.3 MB) | `public/models/humans/` bilan almashtirildi; xom manba `tools/assets/src/humans/` da |
| `public/models/LICENSE.txt` | matni `public/models/humans/LICENSE.txt` da |
| `public/humans.js`, `public/office3d.js` | yangi sahna `public/src/scene/` (stage2 `scene/legacy/` ga ko'chirgan bo'lsa — legacy fasad olib tashlanganda) |
| `prototype/` (butun papka) | ixtiyoriy: dev harness `prototype/scene-dev.*` yangi sahna uchun ham ishlatiladi; tarqatishga kirmaydi, build.sh uni ko'chirmaydi |

Tarqatish hajmi: `public/models` 9.6 MB → ≈ 2.3 MB.
