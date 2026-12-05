// Mixamo skeleti (ixtiyoriy ow paketi va boshqa Mixamo rig'li personajlar) → bizning UBC suyak nomlari.
// IK/poza kodi (humans.js, agents.js) dunyo koordinatalarida ishlaydi va suyak o'qlariga bog'liq emas — faqat nomlarga.
// Shuning uchun yuklashda suyaklar qayta nomlanadi; animatsiya kliplari esa alohida retarget qilinadi (rest pozalar farqli).
// Mixamo "Left" = personajning chap tomoni = UBC "_l".

const SIDE = { Left: "l", Right: "r" };
const FINGERS = { Thumb: "thumb", Index: "index", Middle: "middle", Ring: "ring", Pinky: "pinky" };
const CORE = {
  Hips: "pelvis", Spine: "spine_01", Spine1: "spine_02", Spine2: "spine_03", Neck: "neck_01", Head: "Head",
  HeadTop_End: "head_leaf",
};
const LIMB = {
  Shoulder: "clavicle", Arm: "upperarm", ForeArm: "lowerarm", Hand: "hand",
  UpLeg: "thigh", Leg: "calf", Foot: "foot", ToeBase: "ball", Toe_End: "ball_leaf",
};

/** "mixamorig:LeftHand" / "mixamorig_LeftHand" / "mixamorigLeftHand" / "LeftHand" → "LeftHand" */
export function stripMixamo(name) {
  return String(name).replace(/^mixamorig\d*[:_]?/, "");
}

/** Mixamo suyak nomi → UBC nomi; tanilmasa null. */
export function ubcName(name) {
  const n = stripMixamo(name);
  if (CORE[n]) return CORE[n];
  const m = /^(Left|Right)(.+)$/.exec(n);
  if (!m) return null;
  const sd = SIDE[m[1]], rest = m[2];
  if (LIMB[rest]) return `${LIMB[rest]}_${sd}`;
  const f = /^Hand(Thumb|Index|Middle|Ring|Pinky)([1-4])$/.exec(rest);
  if (f) return f[2] === "4" ? `${FINGERS[f[1]]}_04_leaf_${sd}` : `${FINGERS[f[1]]}_0${f[2]}_${sd}`;
  return null;
}

/**
 * Obyekt ichidagi Mixamo suyaklarini UBC nomlariga o'tkazadi (joyida). Asl nom bone.userData.mixamo'da qoladi.
 * @returns {{renamed: number, unknown: string[], missing: string[]}} missing — IK uchun majburiy, lekin topilmagan suyaklar
 */
export function renameMixamo(root) {
  const unknown = [], have = new Set();
  let renamed = 0;
  root.traverse((o) => {
    if (!o.isBone) return;
    const u = ubcName(o.name);
    if (!u) { if (/mixamorig/.test(o.name)) unknown.push(o.name); have.add(o.name); return; }
    o.userData.mixamo = o.name;
    o.name = u;
    have.add(u);
    renamed++;
  });
  return { renamed, unknown, missing: REQUIRED.filter((n) => !have.has(n)) };
}

// IK, idle pozalari va ifoda ishlatadigan suyaklar (humans.js / agents.js)
export const REQUIRED = [
  "pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "Head",
  ...["l", "r"].flatMap((s) => [
    `clavicle_${s}`, `upperarm_${s}`, `lowerarm_${s}`, `hand_${s}`, `thigh_${s}`, `calf_${s}`, `foot_${s}`,
    ...["index", "middle", "ring", "pinky"].flatMap((f) => [`${f}_01_${s}`, `${f}_02_${s}`, `${f}_03_${s}`]),
    `thumb_01_${s}`, `thumb_02_${s}`, `thumb_03_${s}`,
  ]),
];
