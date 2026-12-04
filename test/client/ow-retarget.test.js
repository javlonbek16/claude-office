// Office Worker asoslari: boshqa asosdan olingan klip (suyak o'qlari farqli) dunyo tizimida bir xil pozani beradi;
// ayol rollari ayol asosida, kiyim ranglari rol jadvalidan.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { shareOWClips } from "../../public/src/scene/characters/humans-ow.js";
import { owRoleLook, OW_ROLE_LOOKS } from "../../public/src/scene/characters/ow-roles.js";

// pelvis → spine_01 → Head zanjiri; `axes` — har suyakning lokal o'qini burish (poza shakli o'zgarmaydi)
function rig(axes) {
  const root = new THREE.Group(), names = ["pelvis", "spine_01", "Head"];
  let parent = root, prevAxis = new THREE.Quaternion();
  for (let i = 0; i < names.length; i++) {
    const b = new THREE.Bone();
    b.name = names[i];
    b.quaternion.copy(prevAxis.clone().invert().multiply(axes[i]));        // dunyoda: suyak o'qi = axes[i]
    b.position.copy(new THREE.Vector3(0, i ? 0.3 : 1, 0).applyQuaternion(prevAxis.clone().invert()));
    parent.add(b); parent = b; prevAxis = axes[i];
  }
  return root;
}
const Q = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));

test("klipsiz asos klipni retarget qilib oladi: dunyo pozasi donor bilan bir xil", () => {
  const A = rig([Q(0, 0, 0), Q(0, 0, 0), Q(0, 0, 0)]);
  const B = rig([Q(0.05, 0, 0), Q(0.3, 0.2, 0), Q(-0.33, 0, 0.4)]);          // OW3 kabi: o'qlar farqli
  const bend = Q(0.6, 0, 0), times = [0];
  const clip = new THREE.AnimationClip("sit", 1, [
    new THREE.QuaternionKeyframeTrack("spine_01.quaternion", times, bend.toArray()),
    new THREE.QuaternionKeyframeTrack("Head.quaternion", times, Q(0, 0.4, 0).toArray()),
    new THREE.QuaternionKeyframeTrack("LeftEye.quaternion", times, [0, 0, 0, 1]),
  ]);
  const kA = { scene: A, clips: [clip] }, kB = { scene: B, clips: [] };
  shareOWClips([kA, kB]);
  assert.equal(kB.clips.length, 1);
  assert.ok(!kB.clips[0].tracks.some((t) => t.name.startsWith("LeftEye")), "asosda yo'q suyak treki tashlanadi");
  // dunyo deformatsiyasi (poza / tinch) ikkala asosda bir xil bo'lishi kerak
  const deform = (root, c) => {
    const rest = new Map(); root.updateMatrixWorld(true);
    root.traverse((o) => { if (o.isBone) rest.set(o.name, o.getWorldQuaternion(new THREE.Quaternion())); });
    const mixer = new THREE.AnimationMixer(root); mixer.clipAction(c).play(); mixer.update(0); root.updateMatrixWorld(true);
    const out = {};
    root.traverse((o) => { if (o.isBone) out[o.name] = o.getWorldQuaternion(new THREE.Quaternion()).multiply(rest.get(o.name).clone().invert()); });
    return out;
  };
  const dA = deform(A, kA.clips[0]), dB = deform(B, kB.clips[0]);
  for (const n of ["spine_01", "Head"]) assert.ok(dA[n].angleTo(dB[n]) < 1e-4, `${n}: ${dA[n].angleTo(dB[n])}`);
});

test("rol kiyim ranglari: jadvaldagi rol o'z rangini, notanish rol barqaror fallback oladi", () => {
  assert.equal(owRoleLook("team-lead").shirt, OW_ROLE_LOOKS["team-lead"].shirt);
  const a = owRoleLook("yangi-rol", 12345), b = owRoleLook("yangi-rol", 12345);
  assert.deepEqual(a, b);
  for (const k of ["shirt", "pants", "tie"]) assert.match(a[k], /^#[0-9A-Fa-f]{6}$/);
});

test("ko'rinish variatsiyasi: seed bo'yicha barqaror, teri asosdan uzoq tonga o'tmaydi", async () => {
  const { owVariation } = await import("../../public/src/scene/characters/humans-ow.js");
  const dark = { ref: { skin: new THREE.Color().setRGB(0.37, 0.09, 0.033), hair: new THREE.Color(0.017, 0.017, 0.017) } };
  const lumOf = (c) => 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
  const seen = new Set();
  for (let i = 1; i < 200; i++) {
    const seed = Math.imul(i, 2654435761) >>> 0;          // hashStr kabi butun 32-bit diapazon
    const a = owVariation(dark, seed), b = owVariation(dark, seed);
    assert.deepEqual([a.skin, a.hairName, a.glasses], [b.skin, b.hairName, b.glasses]);
    if (a.skin) { const r = lumOf(new THREE.Color(a.skin)) / lumOf(dark.ref.skin); assert.ok(r >= 0.6 && r <= 1.5, `${a.skin}: ${r}`); }
    for (const k of a.skinK.toArray()) assert.ok(k >= 0.45 && k <= 1.6);
    seen.add(`${a.skin}|${a.hairName}|${a.glasses}`);
  }
  assert.ok(seen.size >= 6, "variantlar yetarli");
  assert.deepEqual(owVariation({}, 5).skinK.toArray(), [1, 1, 1], "atlas o'qilmasa variatsiya o'chadi");
});
