// fix-type-wrist: yozishda buralish ulushi (spreadTwist share), son ustidagi kaft stol cheti tuzatishi (lapFix) va
// "iyak kaftda" pozasida bosh barmoq bo'yindan tashqarida (thumbOffNeck, VIS-08).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { spreadTwist, twistAbout } from "../../public/src/scene/characters/humans.js";
import { lapFix, thumbOffNeck } from "../../public/src/scene/characters/agents.js";

function arm(handTwist) {
  const up = new THREE.Bone(), lo = new THREE.Bone(), h = new THREE.Bone(), tip = new THREE.Bone();
  up.add(lo); lo.add(h); h.add(tip);
  lo.position.set(0.28, 0, 0); h.position.set(0.25, 0.01, 0); tip.position.set(0.09, 0, 0.01);
  const H = { bones: { lowerarm_l: lo, hand_l: h }, rest: new Map([[lo, lo.quaternion.clone()], [h, h.quaternion.clone()]]) };
  const ax = h.position.clone().normalize();
  lo.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 1.2));
  h.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(ax, handTwist));
  up.updateMatrixWorld(true);
  return { H, lo, h, tip, ax };
}

test("spreadTwist share: lowerarm jami buralishning share ulushini oladi, kaft dunyoda qimirlamaydi", () => {
  for (const [ht, share] of [[1.85, 0.6], [-1.6, 0.6], [1.2, 0.5], [0.4, 0.6]]) {
    const { H, lo, h, tip, ax } = arm(ht);
    const q0 = h.getWorldQuaternion(new THREE.Quaternion()), t0 = tip.getWorldPosition(new THREE.Vector3());
    spreadTwist(H, "l", share);
    const tl = twistAbout(lo.quaternion.clone().premultiply(H.rest.get(lo).clone().invert()), ax);
    const th = twistAbout(h.quaternion.clone().multiply(H.rest.get(h).clone().invert()), ax);
    assert.ok(Math.abs(tl - share * ht) < 0.05, `lowerarm ${tl.toFixed(2)} ≈ ${(share * ht).toFixed(2)}`);
    assert.ok(Math.abs(th - (1 - share) * ht) < 0.05, `kaft ${th.toFixed(2)} ≈ ${((1 - share) * ht).toFixed(2)}`);
    assert.ok(h.getWorldQuaternion(new THREE.Quaternion()).angleTo(q0) < 1e-4, "kaft yo'nalishi o'zgarmaydi");
    assert.ok(tip.getWorldPosition(new THREE.Vector3()).distanceTo(t0) < 1e-6, "barmoq uchi o'zgarmaydi");
  }
  // 106° (eng yomon yozish kadri) → kaftda ≤ 45°
  const { H, h, ax } = arm(106 * Math.PI / 180);
  spreadTwist(H, "l", 0.6);
  const th = twistAbout(h.quaternion.clone().multiply(H.rest.get(h).clone().invert()), ax);
  assert.ok(Math.abs(th) <= 45 * Math.PI / 180, `kaft ${(th * 180 / Math.PI).toFixed(1)}°`);
});

test("spreadTwist maxHand: katta buralishda kaftda chegaradan ko'p qolmaydi, qolgani lowerarm'ga", () => {
  const { H, lo, h, tip, ax } = arm(115 * Math.PI / 180);
  const t0 = tip.getWorldPosition(new THREE.Vector3());
  spreadTwist(H, "l", 0.6, 0.76);
  const tl = twistAbout(lo.quaternion.clone().premultiply(H.rest.get(lo).clone().invert()), ax);
  const th = twistAbout(h.quaternion.clone().multiply(H.rest.get(h).clone().invert()), ax);
  assert.ok(Math.abs(th - 0.76) < 0.02, `kaft ${th.toFixed(2)}`);
  assert.ok(Math.abs(tl + th - 115 * Math.PI / 180) < 0.03, "jami saqlanadi");
  assert.ok(tip.getWorldPosition(new THREE.Vector3()).distanceTo(t0) < 1e-6, "barmoq uchi o'zgarmaydi");
});

test("lapFix: oshmagan yoki noto'g'ri masofada o'zgarmaydi", () => {
  for (const ex of [0, -0.01, NaN, -Infinity]) assert.deepEqual(lapFix(0.45, 0.1, ex, 0.4, 0.17), { tw: 0.45, curl: 0.1 });
});

test("lapFix: avval bilak son bo'ylab tanaga (LAP_MIN gacha), keyin barmoqlar bukiladi (≤ MAX_CURL)", () => {
  // kichik oshish — faqat tw kamayadi
  let r = lapFix(0.45, 0, 0.02, 0.4, 0.17);
  assert.ok(r.tw < 0.45 && r.tw >= 0.2 && r.curl === 0, JSON.stringify(r));
  assert.ok(Math.abs((0.45 - r.tw) * 0.4 - 0.022) < 1e-9, "z bo'yicha oshish × 1.1 yopiladi");
  // katta oshish — tw LAP_MIN da to'xtaydi, qolgani bukilishga
  r = lapFix(0.3, 0, 0.08, 0.4, 0.17);
  assert.equal(r.tw, 0.2);
  assert.ok(r.curl > 0 && r.curl <= 0.5, JSON.stringify(r));
  // juda katta oshish — curl MAX_CURL bilan cheklanadi
  r = lapFix(0.3, 0.4, 1, 0.4, 0.17);
  assert.deepEqual(r, { tw: 0.2, curl: 0.5 });
  // tw allaqachon LAP_MIN da — faqat curl
  r = lapFix(0.2, 0, 0.01, 0.4, 0.17);
  assert.ok(r.tw === 0.2 && r.curl > 0, JSON.stringify(r));
});

test("lapFix: son vertikal (dz ≈ 0) bo'lsa faqat bukilish o'zgaradi", () => {
  const r = lapFix(0.45, 0, 0.01, 0, 0.17);
  assert.equal(r.tw, 0.45);
  assert.ok(r.curl > 0 && r.curl <= 0.5);
});

// Soxta odam: bo'yin (neck_01 → Head, tik), o'ng bosh barmoq zanjiri bo'yinga qarab (old tomondan ichkariga) cho'zilgan
function thumbRig(tipZ) {
  const root = new THREE.Object3D(), neck = new THREE.Bone(), head = new THREE.Bone(), hand = new THREE.Bone();
  root.add(neck); neck.add(head); neck.position.set(0, 1.4, 0); head.position.set(0, 0.1, 0);
  root.add(hand); hand.position.set(0, 1.38, 0.16);
  const b = ["thumb_01_r", "thumb_02_r", "thumb_03_r", "thumb_04_leaf_r"].map((n) => Object.assign(new THREE.Bone(), { name: n }));
  hand.add(b[0]); b[0].add(b[1]); b[1].add(b[2]); b[2].add(b[3]);
  b[0].position.set(0.02, 0, 0);
  const step = (tipZ - 0.16) / 3;   // bosh barmoq orqaga (−z, bo'yinga) qarab
  for (let i = 1; i < 4; i++) b[i].position.set(0, 0.01, step);
  root.updateMatrixWorld(true);
  const H = { bones: { neck_01: neck, Head: head, hand_r: hand } };
  for (const x of b) H.bones[x.name] = x;
  return { H, b, neck, head };
}
const capsuleDist = (p, neck, head) => new THREE.Line3(neck.getWorldPosition(new THREE.Vector3()), head.getWorldPosition(new THREE.Vector3()))
  .closestPointToPoint(p, true, new THREE.Vector3()).distanceTo(p);

test("thumbOffNeck: bo'yinga kirgan bosh barmoq tashqariga buriladi, kaft (thumb_01 nuqtasi) joyida", () => {
  const { H, b, neck, head } = thumbRig(0.065);
  const p1 = b[0].getWorldPosition(new THREE.Vector3());
  const before = Math.min(...b.slice(1).map((x) => capsuleDist(x.getWorldPosition(new THREE.Vector3()), neck, head)));
  const R = 0.058 + 0.018 + 0.012 + 0.016;   // NECK_R + NECK_PAD + yoqa (shirt) + THUMB_R
  assert.ok(before < R - 0.005, `boshida ichkarida: ${before.toFixed(3)}`);
  thumbOffNeck(H, "r", 0.012);
  H.bones.hand_r.updateMatrixWorld(true);
  const after = Math.min(...b.slice(1).map((x) => capsuleDist(x.getWorldPosition(new THREE.Vector3()), neck, head)));
  assert.ok(after > R - 0.004, `keyin ${after.toFixed(3)} ≥ ${(R - 0.004).toFixed(3)}`);
  assert.ok(b[0].getWorldPosition(new THREE.Vector3()).distanceTo(p1) < 1e-9, "thumb_01 nuqtasi qimirlamaydi");
});

test("thumbOffNeck: bo'yindan uzoq bosh barmoqqa tegmaydi; suyak yo'q bo'lsa 0", () => {
  const { H, b } = thumbRig(0.2);
  const q = b[0].quaternion.clone();
  assert.equal(thumbOffNeck(H, "r", 0), 0);
  assert.ok(b[0].quaternion.angleTo(q) < 1e-9);
  assert.equal(thumbOffNeck({ bones: {} }, "r"), 0);
});

import { inflateHair, HAIR_INFLATE } from "../../public/src/scene/characters/humans.js";
test("inflateHair: UBC soch qobig'i skinning'dan keyin normal bo'ylab (dunyo metrida) suriladi", () => {
  const m = inflateHair(new THREE.MeshStandardMaterial());
  const sh = { uniforms: {}, vertexShader: "#include <common>\n#include <skinning_vertex>\n", fragmentShader: "" };
  m.onBeforeCompile(sh);
  assert.equal(sh.uniforms.uInflate.value, HAIR_INFLATE);
  assert.ok(HAIR_INFLATE >= 0.002 && HAIR_INFLATE <= 0.005, "2 mm da dog'lar yo'qoladi, 5 mm dan ortig'i soch chizig'ini qalinlashtiradi");
  assert.match(sh.vertexShader, /#include <skinning_vertex>\ntransformed \+= normalize\(objectNormal\) \* \(uInflate \/ length\(modelMatrix\[0\]\.xyz\)\)/);
  assert.equal(m.userData.inflate, sh.uniforms.uInflate);
  assert.notEqual(m.customProgramCacheKey(), new THREE.MeshStandardMaterial().customProgramCacheKey());
});
