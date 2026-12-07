// Barcha build'larda umumiy ish joyi qurilmalari → public/models/devices/. build.mjs chaqiradi.
//   computerScreen — Dell P2314H (dub12, CC BY 4.0, o'zgartirilgan): src/dell-monitor, blender/monitor_dell.py yasaydi;
//   keyboardWhite — oq klaviatura (Scarecrow_original, CC BY 4.0, o'zgartirilgan): src/keyboard-white, blender/keyboard_white.py;
//   laptop — team-lead noutbuki va yig'ilish stoli bezagi, MacBook Pro 16" (jackbaeten, CC BY 4.0, o'zgartirilgan, logotipsiz):
//   src/macbook, blender/laptop_macbook.py.
// Asl GLB'lar repoda emas.
// Konvertatsiya mebel bilan bir xil (furniture.mjs convert: material = palitra sloti, pivot pastki markazda, old −Z, displey
// tekisligi "screen" slotidan) — palitra furniture.json'dan; katalog formati models/furniture/catalog.json bilan bir xil.
import fs from "node:fs";
import path from "node:path";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { convert } from "./furniture.mjs";

const SOURCES = { computerScreen: "src/dell-monitor", keyboardWhite: "src/keyboard-white", laptop: "src/macbook" };
const NAMES = Object.keys(SOURCES);

export async function buildDevices({ root, here, out, pack, stats }) {
  const { palette } = JSON.parse(fs.readFileSync(path.join(here, "furniture.json"), "utf8"));
  const manifest = { scale: 1, palette, defaults: {}, models: {} };
  const tmp = path.join(out, "devices"), dst = path.join(root, "public/models/devices");
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  fs.mkdirSync(dst, { recursive: true });
  const index = {
    _doc: "Ish joyi umumiy qurilmalari — barcha build va paketlarda (layout.js MONITOR, KEYBOARD_WHITE, LEAD_LAPTOP; test tenglikni tekshiradi). tools/assets/build.mjs devices. size — [x, y, z] metr, pivot pastki markazda, old tomon −Z, slots — palitra slotlari (models/furniture/catalog.json palette), display — displey tekisligi.",
    models: {},
  };
  const files = {};
  for (const name of NAMES) {
    const r = convert(path.join(here, SOURCES[name]), name, manifest);
    const glb = await new GLTFExporter().parseAsync(r.root, { binary: true });
    fs.writeFileSync(path.join(tmp, name + ".glb"), Buffer.from(glb));
    pack(path.join(tmp, name + ".glb"), path.join(dst, name + ".glb"));
    index.models[name] = { size: r.size, slots: r.slots, tris: r.tris, ...(r.display ? { display: r.display } : {}) };
    files[name + ".glb"] = await stats(path.join(dst, name + ".glb"));
  }
  fs.writeFileSync(path.join(dst, "catalog.json"), JSON.stringify(index, null, 1) + "\n");
  fs.writeFileSync(path.join(dst, "LICENSE.txt"), `Monitor: "Dell P2314H 23\\" LED Monitor" — muallif dub (dub12), Sketchfab:
https://sketchfab.com/3d-models/dell-p2314h-23-led-monitor-bb9d6552c2604ef19fa3d879ca6642e7
Litsenziya: Creative Commons Attribution 4.0 International (CC BY 4.0) — https://creativecommons.org/licenses/by/4.0/
Bu O'ZGARTIRILGAN versiya (tools/assets/blender/monitor_dell.py, tools/assets/devices.mjs): teksturalar va "DELL"
logotiplari, stikerlar, kabel, tugmalar, portlar, oyoqchalar olib tashlangan; materiallar palitra slotlariga almashtirilgan;
geometriya soddalashtirilgan (≤ 1.5k uchburchak); displey 5° orqaga qiyalangan; metrga keltirilgan; gltfpack -cc (meshopt).
"Dell" — Dell Inc. savdo belgisi; bu model Dell bilan bog'liq emas va undan homiylik yoki ma'qullash anglatmaydi.
Fayl: computerScreen.glb.

Oq klaviatura: "Keyboard" — muallif Scarecrow_original (https://sketchfab.com/Scarecrow_original), Sketchfab:
https://sketchfab.com/3d-models/keyboard-a36310c1988c4b7abaa63443fcf73b81
Litsenziya: Creative Commons Attribution 4.0 International (CC BY 4.0) — https://creativecommons.org/licenses/by/4.0/
Bu O'ZGARTIRILGAN versiya (tools/assets/blender/keyboard_white.py, tools/assets/devices.mjs): teksturalar (tugma yozuvlari)
va orqa ulagich olib tashlangan; har bir tugma kesik piramidaga, korpus qavariq qobiqqa soddalashtirilgan (≤ 1k uchburchak);
materiallar palitra slotlariga almashtirilgan; eni 0.40 m ga keltirilgan; gltfpack -cc (meshopt).
Fayl: keyboardWhite.glb.

Noutbuk: "macbook pro M3 16 inch 2024" — muallif jackbaeten (https://sketchfab.com/jackbaeten), Sketchfab:
https://sketchfab.com/3d-models/macbook-pro-m3-16-inch-2024-8e34fc2b303144f78490007d91ff57c4
Litsenziya: Creative Commons Attribution 4.0 International (CC BY 4.0) — https://creativecommons.org/licenses/by/4.0/
Bu O'ZGARTIRILGAN versiya (tools/assets/blender/laptop_macbook.py, tools/assets/devices.mjs): teksturalar (tugma yozuvlari,
ekran fon rasmi, "MacBook Pro" yozuvi) va qopqoqdagi Apple logotipi olib tashlangan; kamera, portlar, vintlar, oyoqchalar
o'chirilgan; korpus, qopqoq va sharnir asl o'lchamlarida soddalashtirilgan plitalar sifatida qayta qurilgan, tugmalar asl
joylashuvida tekis to'rtburchaklarga aylantirilgan (≤ 1.5k uchburchak); materiallar palitra slotlariga almashtirilgan;
metrga keltirilgan; gltfpack -cc (meshopt).
"Apple", "MacBook" — Apple Inc. savdo belgilari; bu model Apple bilan bog'liq emas va undan homiylik yoki ma'qullash anglatmaydi.
Fayl: laptop.glb.
`);
  return { count: NAMES.length, bytes: Object.values(files).reduce((s, f) => s + f.bytes, 0), files };
}
