// Xodim "fe'li" (personaOf): seed=role'dan barqaror, chegaralar ichida, rollar orasida farq bor
import { test } from "node:test";
import assert from "node:assert/strict";
import { personaOf, lookFor } from "../../public/src/scene/characters/looks.js";
import { hashStr } from "../../public/src/scene/world/palette.js";

const ROLES = ["team-lead", "system-architect", "backend-developer", "frontend-developer", "qa-engineer", "ui-ux-designer", "technical-artist",
  "project-manager", "business-analyst", "database-engineer", "database-architect", "security-engineer", "frontend-developer-2", "backend-developer-2",
  "technical-artist-2", "devops-engineer", "mobile-developer", "game-designer", "qa-engineer-2", "system-architect-2"];

test("personaOf: bir xil rol — bir xil natija (barqaror)", () => {
  for (const r of ROLES) assert.deepEqual(personaOf(hashStr(r)), personaOf(hashStr(r)));
});

test("personaOf: qiymatlar chegarada (yuz/IK buzilmasin)", () => {
  for (let s = 0; s < 5000; s++) {
    const p = personaOf((s * 2654435761) >>> 0);
    assert.ok(p.lid >= -0.0421 && p.lid <= 0.0981, `lid ${p.lid}`);
    assert.ok(Math.abs(p.brow) <= 0.0006 + 1e-9, `brow ${p.brow}`);
    assert.ok(p.tempo >= 0.8 && p.tempo <= 1.2 + 1e-9, `tempo ${p.tempo}`);
    assert.ok(Math.abs(p.lean) <= 0.04 + 1e-9, `lean ${p.lean}`);
    assert.ok(p.mouse >= 0.24 && p.mouse <= 0.4 + 1e-9, `mouse ${p.mouse}`);
    assert.ok(Math.abs(p.gaze) <= 0.06 + 1e-9, `gaze ${p.gaze}`);
  }
});

test("personaOf: 20 xodimda variatsiya bor (hammasi bir xil emas)", () => {
  const ps = ROLES.map((r) => personaOf(hashStr(r)));
  for (const k of ["lid", "brow", "tempo", "lean", "mouse", "gaze"]) assert.ok(new Set(ps.map((p) => p[k])).size >= 3, k);
});

test("20 xodimli ofisda ayol ham, erkak ham bor", () => {
  const female = ROLES.filter((r) => ["long", "bun"].includes(lookFor(r).style)).length;
  assert.ok(female >= 3 && female <= ROLES.length - 3, `ayol ${female}/${ROLES.length}`);
});
