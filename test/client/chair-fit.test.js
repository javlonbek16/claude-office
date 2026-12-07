// Stul o'tirgan odamga moslashadi (fix-female-chair): ayolga kichikroq stul, erkakka sukut; layout har ish joyi
// stulining placements indeksini beradi (new.js shu indeks bo'yicha masshtablaydi). three.js'siz — sof ma'lumot.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chairScaleOf, lookFor } from "../../public/src/scene/characters/looks.js";
import { computeLayout, DESK_KNEE, DEVICES, stationAnchors, laptopAnchors } from "../../public/src/scene/world/layout.js";
import { seatFit, kneeMaxX, SEAT_CLOSER, SEAT_CLOSER_MOCAP, SEAT_REF, CHAIR_FRONT, DESK_GAP, KNEE_R } from "../../public/src/scene/characters/seat-fit.js";

const female = (role) => ["long", "bun"].includes(lookFor(role).style);
const ROLES = ["team-lead", "system-architect", "backend-developer", "frontend-developer", "qa-engineer", "ui-ux-designer", "technical-artist",
  "project-manager", "business-analyst", "database-engineer", "database-architect", "security-engineer", "frontend-developer-2", "technical-artist-2"];

test("chairScaleOf: erkak — sukut stul, ayol — kichikroq (0.8…0.94), OW ayoliga UBC'dan kichikroq", () => {
  for (const r of ROLES) {
    const h = lookFor(r).height;
    if (!female(r)) { assert.equal(chairScaleOf(false, h, true), 1, r); assert.equal(chairScaleOf(false, h, false), 1, r); continue; }
    const ow = chairScaleOf(true, h, true), ubc = chairScaleOf(true, h, false);
    assert.ok(ow >= 0.8 && ow <= 0.94 && ubc >= 0.8 && ubc <= 0.94, `${r}: ${ow} ${ubc}`);
    assert.ok(ow < ubc, `${r}: OW ayoli (1.66 m) UBC ayolidan past — stuli kichikroq`);
  }
  assert.ok(ROLES.some(female), "ro'yxatda ayol xodim bor");
});

test("chairScaleOf: bo'yga monoton, chegaradan chiqmaydi", () => {
  let prev = 0;
  for (let h = 0.8; h <= 1.2; h += 0.01) { const k = chairScaleOf(true, h); assert.ok(k >= prev && k >= 0.8 && k <= 0.94); prev = k; }
});

test("layout: har ish joyida stul indeksi chairOffice placement'iga ishora qiladi (stul ish joyi orqasida)", () => {
  for (const n of [1, 2, 3, 4]) {
    const L = computeLayout(n);
    const seen = new Set();
    for (const st of L.stations) {
      const p = L.placements[st.chair];
      assert.ok(p && p[0] === "chairOffice", `pod ${n}: stul indeksi ${st.chair}`);
      assert.ok(Math.hypot(p[1] - st.x, p[2] - st.z) < 0.05, `stul ish joyida (${p[1]}, ${p[2]}) vs (${st.x}, ${st.z})`);
      assert.equal(p[5], 1, "layout'da masshtab sukut — moslash new.js'da");
      assert.ok(!seen.has(st.chair)); seen.add(st.chair);
    }
  }
});

// fix-female-seat-closer: ayol stolga yaqinroq — stul oldinga suriladi, chanoq o'rindiqda erkakdagidek chuqur, stul stolga kirmaydi
test("seatFit: erkak — o'zgarmaydi; OW ayoli — tana yaqinlashadi, stul suriladi, stol chetidan o'tmaydi", () => {
  const { front } = DESK_KNEE, seatZ = DEVICES.chairOffice.at[1];
  assert.deepEqual(seatFit(false, true, 1, 0.02, seatZ, front), { pelvisZ: 0.02, chairDz: 0 });
  for (const k of [0.8, 0.84, 0.94]) {
    const p0 = 0.12, f = seatFit(true, true, k, p0, seatZ, front);
    assert.equal(f.pelvisZ, p0 + SEAT_CLOSER.ow);
    assert.ok(f.chairDz > 0.1, `k ${k}: stul surildi ${f.chairDz}`);
    assert.ok(seatZ + f.chairDz + CHAIR_FRONT * k <= front - DESK_GAP + 1e-9, `k ${k}: stul old cheti stoldan orqada`);
    // chanoq o'rindiqda erkakdagidek joyda; stol chegarasida to'xtagan bo'lsa — biroz oldinroqda (orqaga emas)
    const rel = f.pelvisZ - (seatZ + f.chairDz), atEdge = seatZ + f.chairDz + CHAIR_FRONT * k > front - DESK_GAP - 2e-3;
    assert.ok(atEdge ? rel >= SEAT_REF.ow * k - 1e-3 : Math.abs(rel - SEAT_REF.ow * k) < 1e-3, `k ${k}: chanoq o'rindiqda ${rel}`);
  }
  // UBC: tana joyida (klip allaqachon engashgan), stul faqat orqada qolgan bo'lsa suriladi
  const u = seatFit(true, false, 0.9, 0.038, seatZ, front);
  assert.equal(u.pelvisZ, 0.038); assert.equal(u.chairDz, 0);
  // stol juda yaqin — surilish chegarada to'xtaydi, manfiy emas
  assert.equal(seatFit(true, true, 0.84, 0.5, seatZ, 0.2).chairDz, 0);
});

test("layout: ish joyi va laptop anchor'larida tizza bo'shlig'i; tizza chegarasi tortmadan ichkarida", () => {
  for (const a of [stationAnchors(), laptopAnchors()]) assert.deepEqual(a.knee, DESK_KNEE);
  const d = DEVICES.desk;
  assert.ok(Math.abs(DESK_KNEE.front - (d.at[1] - d.size[2] / 2)) < 1e-9);
  assert.ok(kneeMaxX(DESK_KNEE.drawerX) + KNEE_R < DESK_KNEE.drawerX && kneeMaxX(DESK_KNEE.drawerX) > 0.08);
  assert.equal(kneeMaxX(undefined), Infinity);
});

test("seatFit: real mocap (tana tik) bilan ayol stolga to'liq yaqinlashadi, stul baribir stoldan orqada", () => {
  const seatZ = -0.5, front = 0.0;
  for (const ow of [true, false]) {
    const rig = ow ? "ow" : "ubc", p0 = 0.1, f = seatFit(true, ow, 0.88, p0, seatZ, front, true);
    assert.equal(f.pelvisZ, p0 + SEAT_CLOSER_MOCAP[rig]);
    assert.ok(SEAT_CLOSER_MOCAP[rig] > SEAT_CLOSER[rig], `${rig}: mocap bilan yaqinroq`);
    assert.ok(seatZ + f.chairDz + CHAIR_FRONT * 0.88 <= front - DESK_GAP + 1e-9);
  }
  assert.deepEqual(seatFit(false, true, 1, 0.1, seatZ, front, true), { pelvisZ: 0.1, chairDz: 0 }, "erkak o'zgarmaydi");
});
