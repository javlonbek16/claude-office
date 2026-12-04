// Mixamo → UBC suyak nomlari (Office Worker adapteri)
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { stripMixamo, ubcName, renameMixamo, REQUIRED } from "../../public/src/scene/characters/rig-map.js";

const MIXAMO = ["Hips", "Spine", "Spine1", "Spine2", "Neck", "Head", "HeadTop_End",
  ...["Left", "Right"].flatMap((s) => [`${s}Shoulder`, `${s}Arm`, `${s}ForeArm`, `${s}Hand`, `${s}UpLeg`, `${s}Leg`, `${s}Foot`, `${s}ToeBase`, `${s}Toe_End`,
    ...["Thumb", "Index", "Middle", "Ring", "Pinky"].flatMap((f) => [1, 2, 3, 4].map((i) => `${s}Hand${f}${i}`))])];

test("prefiks variantlari olib tashlanadi", () => {
  for (const n of ["mixamorig:LeftHand", "mixamorig_LeftHand", "mixamorigLeftHand", "mixamorig1:LeftHand", "LeftHand"]) assert.equal(stripMixamo(n), "LeftHand");
});

test("asosiy suyaklar: Left → _l, barmoq 4-bo'g'in → _04_leaf", () => {
  assert.equal(ubcName("mixamorig:Hips"), "pelvis");
  assert.equal(ubcName("mixamorig:Spine2"), "spine_03");
  assert.equal(ubcName("mixamorig:Neck"), "neck_01");
  assert.equal(ubcName("mixamorig:LeftArm"), "upperarm_l");
  assert.equal(ubcName("mixamorig:RightForeArm"), "lowerarm_r");
  assert.equal(ubcName("mixamorig:LeftHandIndex1"), "index_01_l");
  assert.equal(ubcName("mixamorig:RightHandMiddle4"), "middle_04_leaf_r");
  assert.equal(ubcName("mixamorig:LeftUpLeg"), "thigh_l");
  assert.equal(ubcName("mixamorig:RightToeBase"), "ball_r");
  assert.equal(ubcName("Armature"), null);
});

test("to'liq Mixamo skeleti: barcha IK suyaklari topiladi, nomlar takrorlanmaydi", () => {
  const root = new THREE.Group();
  let parent = root;
  for (const n of MIXAMO) { const b = new THREE.Bone(); b.name = "mixamorig:" + n; parent.add(b); parent = b; }
  const r = renameMixamo(root);
  assert.equal(r.renamed, MIXAMO.length);
  assert.deepEqual(r.unknown, []);
  assert.deepEqual(r.missing, []);
  const names = []; root.traverse((o) => o.isBone && names.push(o.name));
  assert.equal(new Set(names).size, names.length);
  for (const n of REQUIRED) assert.ok(names.includes(n), n);
  root.traverse((o) => { if (o.isBone) assert.match(o.userData.mixamo, /^mixamorig:/); });
});

test("barmoqlarsiz skelet: yetishmayotgan suyaklar ro'yxatda", () => {
  const root = new THREE.Group();
  for (const n of ["Hips", "Spine", "Head"]) { const b = new THREE.Bone(); b.name = "mixamorig:" + n; root.add(b); }
  const r = renameMixamo(root);
  assert.ok(r.missing.includes("hand_l") && r.missing.includes("index_01_r"));
});

test("OW asosi seed bo'yicha barqaror va hammasi ishlatiladi", async () => {
  const { owBaseFor } = await import("../../public/src/scene/characters/humans.js");
  const { hashStr } = await import("../../public/src/scene/world/palette.js");
  const bases = ["ow1", "ow2", "ow3"];
  const roles = ["team-lead", "system-architect", "backend-developer", "frontend-developer", "qa-engineer", "ui-ux-designer", "technical-artist", "project-manager", "business-analyst", "database-engineer", "database-architect", "security-engineer"];
  const pick = roles.map((r) => owBaseFor(bases, hashStr(r)));
  assert.deepEqual(pick, roles.map((r) => owBaseFor(bases, hashStr(r))));
  assert.equal(new Set(pick).size, 3);
});
