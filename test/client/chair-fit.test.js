// Stul o'tirgan odamga moslashadi (fix-female-chair): ayolga kichikroq stul, erkakka sukut; layout har ish joyi
// stulining placements indeksini beradi (new.js shu indeks bo'yicha masshtablaydi). three.js'siz — sof ma'lumot.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chairScaleOf, lookFor } from "../../public/src/scene/characters/looks.js";
import { computeLayout } from "../../public/src/scene/world/layout.js";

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
