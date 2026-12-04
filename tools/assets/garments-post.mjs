// Blender eksportidan keyin: kiyim skeletini asl UBC skeletiga tenglaydi (TA-2).
// Blender importda suyak o'qlarini o'zgartiradi — shuning uchun suyak node TRS va inverseBindMatrices asl GLB'dan
// (nom bo'yicha) olinadi. Rest pozada ikkalasi ham identitet beradi, vertexlar o'zgarmaydi; runtime'da kiyim
// tananing suyaklariga nom bo'yicha qayta bog'langanda aynan o'sha IBM ishlatiladi.
//   node garments-post.mjs <raw.glb> <ubc body.glb> <out.glb>
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { prune, dedup, weld } from "@gltf-transform/functions";

const [rawPath, bodyPath, outPath] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const [raw, body] = await Promise.all([io.read(rawPath), io.read(bodyPath)]);

const src = body.getRoot().listSkins()[0];
const ref = new Map();
src.listJoints().forEach((j, i) => {
  ref.set(j.getName(), { t: j.getTranslation(), r: j.getRotation(), s: j.getScale(), ibm: src.getInverseBindMatrices().getElement(i, []) });
});

for (const skin of raw.getRoot().listSkins()) {
  const joints = skin.listJoints(), acc = skin.getInverseBindMatrices();
  joints.forEach((j, i) => {
    const r = ref.get(j.getName());
    if (!r) throw new Error(`asl skeletda yo'q suyak: ${j.getName()}`);
    j.setTranslation(r.t).setRotation(r.r).setScale(r.s);
    acc.setElement(i, r.ibm);
  });
}
// armature ildizi identitet bo'lishi shart
for (const n of raw.getRoot().listNodes()) {
  if (!n.getSkin() && !ref.has(n.getName()) && n.listChildren().length) {
    const t = n.getTranslation(), r = n.getRotation(), s = n.getScale();
    const id = t.every((v) => Math.abs(v) < 1e-6) && Math.abs(r[3] - 1) < 1e-6 && s.every((v) => Math.abs(v - 1) < 1e-6);
    if (!id) console.warn("ogohlantirish: identitet bo'lmagan ota node", n.getName(), t, r, s);
  }
}
await raw.transform(weld(), dedup(), prune());
await io.write(outPath, raw);
for (const m of raw.getRoot().listMeshes()) {
  const p = m.listPrimitives()[0];
  console.log(m.getName(), "tri", (p.getIndices()?.getCount() ?? p.getAttribute("POSITION").getCount()) / 3, "attrs", p.listSemantics().join(","));
}
