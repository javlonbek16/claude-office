// Barcha build'larda bitta monitor: Dell P2314H (dub12, CC BY 4.0, o'zgartirilgan) → public/models/devices/. build.mjs chaqiradi.
// Manba: tools/assets/src/dell-monitor/computerScreen.obj/.mtl — blender/monitor_dell.py yasaydi (asl GLB repoda emas).
// Konvertatsiya mebel bilan bir xil (furniture.mjs convert: material = palitra sloti, pivot pastki markazda, old −Z, displey
// tekisligi "screen" slotidan) — palitra furniture.json'dan; katalog formati models/furniture/catalog.json bilan bir xil.
import fs from "node:fs";
import path from "node:path";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { convert } from "./furniture.mjs";

const NAMES = ["computerScreen"];

export async function buildDevices({ root, here, out, pack, stats }) {
  const { palette } = JSON.parse(fs.readFileSync(path.join(here, "furniture.json"), "utf8"));
  const manifest = { scale: 1, palette, defaults: {}, models: {} };
  const src = path.join(here, "src/dell-monitor"), tmp = path.join(out, "devices"), dst = path.join(root, "public/models/devices");
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  fs.mkdirSync(dst, { recursive: true });
  const index = {
    _doc: "Ish joyi monitori — barcha build va paketlarda bitta (layout.js MONITOR; test tenglikni tekshiradi). tools/assets/build.mjs devices. size — [x, y, z] metr, pivot pastki markazda, old tomon −Z, slots — palitra slotlari (models/furniture/catalog.json palette), display — displey tekisligi.",
    models: {},
  };
  const files = {};
  for (const name of NAMES) {
    const r = convert(src, name, manifest);
    const glb = await new GLTFExporter().parseAsync(r.root, { binary: true });
    fs.writeFileSync(path.join(tmp, name + ".glb"), Buffer.from(glb));
    pack(path.join(tmp, name + ".glb"), path.join(dst, name + ".glb"));
    index.models[name] = { size: r.size, slots: r.slots, tris: r.tris, display: r.display };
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
Modellar: ${NAMES.join(", ")}.
`);
  return { count: NAMES.length, bytes: Object.values(files).reduce((s, f) => s + f.bytes, 0), files };
}
