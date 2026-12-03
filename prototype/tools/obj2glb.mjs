// OBJ+MTL (Kenney Furniture Pack 1.0) -> GLB, offline, using the repo's own three.js.
// Usage: node obj2glb.mjs <srcModelsDir> <outDir> <name[:targetWidthMeters]> ...
//  - merges all parts of a model into one mesh per material (fewer draw calls)
//  - moves the pivot to bottom-center (x/z centre, y = 0) so placement is trivial
//  - optional uniform rescale so the model's X width equals targetWidthMeters
//  - material names from the MTL are kept (wood, metal, ...) — the scene remaps them to the project palette
import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import { MTLLoader } from "three/addons/loaders/MTLLoader.js";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// GLTFExporter (binary) needs FileReader, which Node does not have.
globalThis.FileReader = class {
  readAsArrayBuffer(b) { b.arrayBuffer().then((r) => { this.result = r; this.onloadend && this.onloadend(); }); }
  readAsDataURL(b) { b.arrayBuffer().then((r) => { this.result = "data:application/octet-stream;base64," + Buffer.from(r).toString("base64"); this.onloadend && this.onloadend(); }); }
};

const [src, out, ...items] = process.argv.slice(2);
const SCALE = +(process.env.SCALE || 1);   // uniform scale for every model (Kenney 1.0: 0.196 → metres)
const warn = console.warn; console.warn = (m, ...a) => { if (!/usemap|already non-indexed/.test(String(m))) warn(m, ...a); };
fs.mkdirSync(out, { recursive: true });

for (const item of items) {
  const [name, width] = item.split(":");
  const mtl = new MTLLoader().parse(fs.readFileSync(path.join(src, name + ".mtl"), "utf8"), "");
  mtl.preload();
  const obj = new OBJLoader().setMaterials(mtl).parse(fs.readFileSync(path.join(src, name + ".obj"), "utf8"));
  obj.updateMatrixWorld(true);
  // collect geometry per material name
  const byMat = new Map();
  obj.traverse((o) => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const g0 = o.geometry.clone().applyMatrix4(o.matrixWorld);
    const groups = g0.groups.length ? g0.groups : [{ start: 0, count: g0.attributes.position.count, materialIndex: 0 }];
    for (const gr of groups) {
      const m = mats[gr.materialIndex] || mats[0];
      const g = new THREE.BufferGeometry();
      for (const k of ["position", "normal"]) {
        const a = g0.attributes[k]; if (!a) continue;
        g.setAttribute(k, new THREE.BufferAttribute(a.array.slice(gr.start * 3, (gr.start + gr.count) * 3), 3));
      }
      if (!byMat.has(m.name)) byMat.set(m.name, { mat: m, geos: [] });
      byMat.get(m.name).geos.push(g);
    }
  });
  const root = new THREE.Group(); root.name = name;
  const box = new THREE.Box3();
  const merged = [];
  for (const [mname, { mat, geos }] of byMat) {
    let g = mergeGeometries(geos, false);
    g = g.toNonIndexed(); g.computeBoundingBox(); box.union(g.boundingBox);
    const m = new THREE.MeshStandardMaterial({ name: mname, color: mat.color, roughness: 0.7, metalness: 0 });
    const mesh = new THREE.Mesh(g, m); mesh.name = `${name}_${mname}`;
    merged.push(mesh);
  }
  const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const s = width ? +width / size.x : SCALE;
  for (const mesh of merged) {
    mesh.geometry.translate(-c.x, -box.min.y, -c.z).scale(s, s, s);
    root.add(mesh);
  }
  root.userData.source = "Kenney Furniture Pack 1.0 (CC0)";
  const glb = await new GLTFExporter().parseAsync(root, { binary: true });
  fs.writeFileSync(path.join(out, name + ".glb"), Buffer.from(glb));
  const fin = size.clone().multiplyScalar(s);
  console.log(`${name}: [${[...byMat.keys()].join(",")}] size ${fin.x.toFixed(2)}x${fin.y.toFixed(2)}x${fin.z.toFixed(2)} m (scale ${s.toFixed(3)}), ${(glb.byteLength / 1024).toFixed(1)} KB`);
}
