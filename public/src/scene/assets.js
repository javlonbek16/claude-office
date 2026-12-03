// GLB yuklash: GLTFLoader + MeshoptDecoder (gltfpack: EXT_meshopt_compression + KHR_mesh_quantization).
// Bitta loader, URL bo'yicha kesh (bir xil fayl ikki marta yuklanmaydi).
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

let loader = null;
const cache = new Map();

export function getLoader() {
  if (!loader) loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  return loader;
}

/** @returns {Promise<import('three/addons/loaders/GLTFLoader.js').GLTF>} */
export function loadGLB(url) {
  if (!cache.has(url)) {
    const p = getLoader().loadAsync(url);
    p.catch(() => cache.delete(url));     // xato bo'lsa keyingi urinishda qayta yuklansin
    cache.set(url, p);
  }
  return cache.get(url);
}

/** Keshdagi barcha GLB resurslarini bo'shatadi (sahna dispose qilinganda). */
export async function clearCache() {
  const all = [...cache.values()];
  cache.clear();
  for (const p of all) {
    const g = await p.catch(() => null);
    if (!g) continue;
    g.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      for (const m of ms) { for (const v of Object.values(m)) if (v && v.isTexture) v.dispose(); m.dispose(); }
    });
  }
}
