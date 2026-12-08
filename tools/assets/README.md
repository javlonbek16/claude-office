# tools/assets — 3D asset pipeline

Offline va internetsiz ishlaydi. Natija `public/models/` ga yoziladi. Bu papka tarqatishga (`build.sh`) **kirmaydi**.

## Ishga tushirish

```
cd tools/assets && npm ci            # bir marta: @gltf-transform, meshoptimizer, gltfpack (wasm), three@0.171 — lokal node_modules
node tools/assets/build.mjs          # hammasi (~8 s)
node tools/assets/build.mjs humans   # faqat odamlar
node tools/assets/build.mjs furniture
```

- Deterministik: bir xil manbadan har safar bayt-bayt bir xil GLB chiqadi. O'zgarishni `git diff --stat public/models` bilan ko'ring.
- Hisobot: `report.json` — har fayl hajmi, uchburchaklar, bake statistikasi.
- Og'ir ish emas (~8 s, 1 yadro), lekin noutbuk qoidasi amal qiladi: 1-min load ≥ 14 bo'lsa kuting.

## Tuzilish

| Fayl | Vazifa |
|---|---|
| `build.mjs` | Orkestrator: bake → gltfpack → `public/models/{humans,furniture}/` → `report.json` |
| `bake-humans.mjs` | Odamlar: runtime prepBody/lengthenHair'ni offline bajaradi. Tana va kiyim qobiqlarini bitta primitive'ga birlashtiradi. Kiyim ulushlari COLOR_0'ga yoziladi, tanaga `extras.body` qo'yiladi. LOD1: kiyim ostidagi ko'rinmas tana, ko'z va qosh olib tashlanadi. `trimAnims` — dam holatiga teng o'zgarmas track'lar olib tashlanadi |
| `lib/human-prep.mjs` | `public/humans.js` (af71e4d) dan **aynan** ko'chirilgan prep kodi. Qo'lda tahrirlamang |
| `furniture.mjs` + `furniture.json` | Mebel: Kenney OBJ/MTL → metr, pivot pastki markazda, old tomon −Z. Material nomi palitra slotiga aylantiriladi, slot bo'yicha birlashtiriladi, keyin gltfpack -cc. Manifestda palitra, standart slotlar va model bo'yicha almashtirishlar bor |
| `blender/garments.py` | Kiyimlar (Blender headless): tana kesimlarining qavariq qobig'idan halqalar (blazer, xudi, uzun yeng, futbolka), shim — tana qobig'i (bisect, silliqlash, offset), krossovka; yelka shrinkwrap, to'qnashuv, solidify rim, vaznlar Data Transfer, LOD1 45% |
| `blender/hair.py` | Sochlar (Blender headless): bosh sirtiga ray-cast + turmak qalinligi, uzunlarda parda, dumcha/tugun qo'shimchalari; Head suyagiga bog'langan, LOD1 45% |
| `garments-post.mjs` | Blender eksportidan keyin suyak TRS va IBM'ni asl UBC GLB'dan nom bo'yicha qo'yadi (rebind aniq tushadi) |
| `garments.mjs` | Blender → post → `src/garments/{male,female}.glb + .json` (Blender kerak, natija repoda; `build.mjs garments` Blender'siz ishlaydi) |
| `ow_lids.py` + `ow_lids_dump.cjs` | OW yuz atlasi: qovoqdagi asl makiyajni (qora liner, to'q sariq soya) teri bilan almashtiradi, kiprik chizig'i chizadi — yumuq ko'z tabiiy. Faqat `ow_col` rasmi qayta kodlanadi, GLB'da `asset.extras.owLids` belgisi (qayta ishlov yo'q, `--force`). Qovoq geometriyasi `src/ow-lids.json` (dump: harness + playwright). `python3 tools/assets/ow_lids.py public/models/ow/ow{1,2,3,6}.glb [--preview <papka>]` (numpy, opencv, Pillow) |
| `inspect.mjs` | GLB tuzilishi: node, skin, atributlar, tri. `node tools/assets/inspect.mjs <f.glb>…` |
| `src/humans/` | Quaternius xom GLB'lari (CC0) + LICENSE |
| `src/kenney-furniture/` | Kenney Furniture Pack 1.0 dan tanlangan OBJ/MTL (CC0) + asl `License.txt` |
| `preview/` | Tekshiruv sahifalari va `shot.cjs` (headless skrinshot) |

## Yangi asset qo'shish

**Faqat CC0** (yoki loyiha asset siyosati ruxsat bergan litsenziya). Har paket uchun manba, litsenziya va sha256 `public/models/<papka>/LICENSE.txt` ga yoziladi (`furniture.mjs` buni avtomatik yozadi).

1. **Kenney Furniture modeli:**
   - OBJ va MTL'ni `src/kenney-furniture/` ga ko'chiring. Asl arxiv: opengameart.org/content/furniture-kit.
   - `furniture.json` → `models` ga nomini qo'shing; kerak bo'lsa `{ "<kenneyMat>": "<slot>" }` almashtirishini yozing.
   - Sahnada ishlatilsa, `public/src/scene/props/furniture.js` → `MODELS` ga ham qo'shing.
2. **Yangi rang:**
   - `furniture.json` → `palette` ga slot qo'shing.
   - Sahnadagi `DEFAULT_PALETTE` ga ham shu slotni qo'shing (sahna `catalog.json` dagi palitrani ustun qo'yadi).
   - Saturation < 60% bo'lsin (art-direction §2).
3. **Boshqa paket (boshqa format/masshtab):**
   - `furniture.mjs` ga konvertor qo'shing.
   - 4 qoida bajarilishi shart: 1 birlik = 1 m, pivot pastki markazda, old tomon −Z, material = palitra sloti.
4. `node tools/assets/build.mjs` ni ishga tushiring.
5. `preview/furniture.html` da ko'ring: sariq tayoqcha 1 m.
6. Skrinshotni `docs/production/screenshots/` ga saqlang.

## Qoidalar va byudjet

- **Hajm:** `public/models` jami ≤ 20 MB. Hozir ≈ 2.2 MB: odamlar LOD0 1.38 MB, LOD1 0.62 MB, mebel 0.14 MB (38 model).
- **Odamlar:**
  - gltfpack `-cc -vpf -kn -km -ke`. Pozitsiya float bo'lishi shart, chunki kiyim shader'i object-space pozitsiyani ishlatadi.
  - anims uchun `-ac` majburiy: usiz o'tirish va yurish pozalari buziladi.
- **Mebel:**
  - `-cc` (kvantlash). Sahna kvantlash transformini instance matritsasiga ko'paytiradi.
  - Har yangi model turi = slot soni × 2 pass draw call. Nusxalar (instance) bepul.
- **Texture'lar:** odamlarda asl webp, bayt-bayt o'zgarmaydi. Mebelda texture yo'q.
- **Kiyimlar:** `node tools/assets/garments.mjs` (Blender 5.x, snap: ish katalogi $HOME; kiyim + soch → `src/garments`, `src/hair`), keyin `node tools/assets/build.mjs garments` → `public/models/humans/garments/` + `looks.json` (slot, cull zonalari, landmarks). Preview: `/tools/assets/preview/looks.html?set=CM|CF[&clip=Sitting_Idle_Loop][&view=close|feet]`.
- **Tekshiruv** — `python3 -m http.server 7794 --bind 127.0.0.1` (repo ildizidan; 7788 va 7799 portlari taqiqlangan), keyin:
  - `/tools/assets/preview/furniture.html` — mebel katalogi.

Batafsil: `docs/build-additions.md` (build.sh/server.js ro'yxati, bake formati), `docs/scene-plan.md` §2, §9.
