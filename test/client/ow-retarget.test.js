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

test("rol kiyim ranglari: jadvaldagi rol o'z rangini, notanish rol barqaror fallback oladi; ko'ylak jadvalda yo'q (UI rangidan)", () => {
  assert.equal(owRoleLook("team-lead").pants, OW_ROLE_LOOKS["team-lead"].pants);
  const a = owRoleLook("yangi-rol", 12345), b = owRoleLook("yangi-rol", 12345);
  assert.deepEqual(a, b);
  for (const k of ["pants", "tie", "shoes"]) assert.match(a[k], /^#[0-9A-Fa-f]{6}$/);
  for (const v of Object.values(OW_ROLE_LOOKS)) assert.equal(v.shirt, undefined);
});

test("ko'ylak tusi: UI rol rangi (chip tokeni) — teridan uzoq bo'lsa o'zgarmaydi, yaqin bo'lsa ton saqlanib suriladi", async () => {
  const { shirtTone, OW_SKINS } = await import("../../public/src/scene/characters/humans-ow.js");
  const { SKINS, FEMALE_SKINS } = await import("../../public/src/scene/characters/looks.js");
  const lab = (h) => { const c = new THREE.Color(h); const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const x = f((0.4124 * c.r + 0.3576 * c.g + 0.1805 * c.b) / 0.95047), y = f(0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b), z = f((0.0193 * c.r + 0.1192 * c.g + 0.9505 * c.b) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)]; };
  const dE = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  const hue = (l) => Math.atan2(l[2], l[1]);
  const TOKENS = ["#e5c07b", "#61afef", "#98c379", "#b48ead", "#e07b39", "#c678dd", "#56b6c2", "#e06c75", "#8899aa"];
  for (const t of TOKENS) for (const pants of ["#2B2F3A", "#6B7078", "#55585F"]) {
    const s = shirtTone(t, pants), L = lab(s);
    for (const k of [...OW_SKINS, ...SKINS, ...FEMALE_SKINS]) assert.ok(dE(L, lab(k)) >= 24.9, `${t}→${s} teri ${k}: ${dE(L, lab(k)).toFixed(1)}`);
    assert.ok(dE(L, lab(pants)) >= 20.9, `${t}→${s} shim ${pants}`);
    assert.ok(Math.abs(hue(L) - hue(lab(t))) < 0.06, `${t}→${s} ton o'zgardi`);
  }
  assert.equal(shirtTone("#61afef", "#2B2F3A"), "#61afef");   // uzoq rang — o'zi
  assert.notEqual(shirtTone("#e5c07b", "#2B2F3A"), "#e5c07b"); // sariq teriga yaqin — suriladi
});

test("colorOf: chip tokeni bo'lmasa (node) tmux rangi, noma'lum — standart; personVar bilan bir jadval", async () => {
  const { colorOf, TMUX_COLORS, DEFAULT_COLOR, PERSON_TOKEN } = await import("../../public/src/core/roles.js");
  const { personVar } = await import("../../public/src/ui3/util.js");
  assert.equal(colorOf({ color: "blue" }), TMUX_COLORS.blue);
  assert.equal(colorOf({ color: "nimadir" }), DEFAULT_COLOR);
  for (const [c, t] of Object.entries(PERSON_TOKEN)) assert.equal(personVar(c), `var(--co-person-${t})`);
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

test("retargetMocap: yuqori tana dunyo burilishi manbadagidek (tinch pozaga nisbatan), pastki qism — asos klipi 0-kadri", async () => {
  const { sampleMocap, retargetMocap } = await import("../../public/src/scene/characters/humans-ow.js");
  const A = rig([Q(0, 0, 0), Q(0, 0, 0), Q(0, 0, 0)]);
  A.traverse((o) => { if (o.isBone && o.name === "spine_01") o.name = "spine_02"; });        // UPPER: spine_02, Head
  const B = rig([Q(0.05, 0, 0), Q(0.3, 0.2, 0), Q(-0.33, 0, 0.4)]);
  B.traverse((o) => { if (o.isBone && o.name === "spine_01") o.name = "spine_02"; });
  const lean = Q(0.25, 0, 0), times = [0, 1];
  const src = { scene: A, animations: [new THREE.AnimationClip("Sitting_Typing", 1, [
    new THREE.QuaternionKeyframeTrack("spine_02.quaternion", times, [...lean.toArray(), ...Q(0.35, 0, 0).toArray()]),
  ])] };
  const pelvisPose = Q(-0.2, 0, 0);
  const base = new THREE.AnimationClip("own", 2, [
    new THREE.QuaternionKeyframeTrack("pelvis.quaternion", [0, 2], [...pelvisPose.toArray(), ...Q(0.4, 0, 0).toArray()]),
    new THREE.VectorKeyframeTrack("pelvis.position", [0], [0, 0.6, 0]),
  ]);
  const S = sampleMocap(src);
  const out = retargetMocap(S, { scene: B, clips: [base] });
  assert.ok(out.Sitting_Typing);
  const c = out.Sitting_Typing, names = c.tracks.map((t) => t.name);
  assert.ok(names.includes("spine_02.quaternion") && names.includes("Head.quaternion") && names.includes("pelvis.position"));
  const pel = c.tracks.find((t) => t.name === "pelvis.quaternion");
  assert.deepEqual([...pel.values.slice(4)], [...pel.values.slice(0, 4)], "pastki qism o'zgarmas (0-kadr)");
  // B'da klipni qo'yib, spine_02 dunyo burilishi / tinch = manbadagi (A) bilan bir xil
  const restW = (root, n) => { root.updateMatrixWorld(true); return root.getObjectByName(n).getWorldQuaternion(new THREE.Quaternion()); };
  const RA = restW(A, "spine_02"), RB = restW(B, "spine_02");
  for (const t of [0, 1]) {
    const mB = new THREE.AnimationMixer(B), aB = mB.clipAction(c).play(); aB.time = t; mB.update(0);
    const mA = new THREE.AnimationMixer(A), aA = mA.clipAction(src.animations[0]).play(); aA.time = t; mA.update(0);
    const dA = restW(A, "spine_02").multiply(RA.clone().invert()), dB = restW(B, "spine_02").multiply(RB.clone().invert());
    assert.ok(Math.abs(Math.abs(dA.dot(dB)) - 1) < 1e-4, `t=${t}: dunyo deformatsiyasi bir xil`);
    mA.stopAllAction(); mB.stopAllAction();
  }
});
