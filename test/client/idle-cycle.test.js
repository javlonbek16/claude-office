// Idle poza almashinuvi (K1): poza 40–90 s turadi (cho'zilish qisqa), keyingi poza har doim boshqa, "iyak kaftda" faqat
// ruxsat bo'lsa; almashishlar umumiy slotlarga tekislangan — 12 ta idle xodimda kadr chiziladigan vaqt ≤ 5 %, o'rtacha ≤ 1 fps.
import { test } from "node:test";
import assert from "node:assert/strict";
import { IDLE, IDLE_BLEND, IDLE_SLOT, IDLE_STAGGER, idleDue, nextIdlePose } from "../../public/src/scene/characters/agents.js";
import { hashStr } from "../../public/src/scene/world/palette.js";

const ROLES = ["team-lead", "system-architect", "project-manager", "business-analyst", "backend-developer", "frontend-developer",
  "qa-engineer", "database-engineer", "database-architect", "security-engineer", "ui-ux-designer", "technical-artist"];
const SEEDS = ROLES.map(hashStr);

test("turish vaqti: oddiy poza 40–90 s, cho'zilish 6–40 s; almashish slot chegarasida", () => {
  for (const seed of SEEDS) for (let n = 0; n < 40; n++) for (const now of [0, 7.3, 29.9, 1234.5]) {
    const pose = n % 5, d = idleDue(now, seed, n, pose) - now;
    if (pose === IDLE.STRETCH) assert.ok(d >= 6 && d <= 40 + IDLE_STAGGER, `cho'zilish ${d.toFixed(1)} s`);
    else assert.ok(d >= 40 && d <= 90 + IDLE_STAGGER, `poza ${pose}: ${d.toFixed(1)} s`);
    const off = (now + d) % IDLE_SLOT;
    assert.ok(off <= IDLE_STAGGER + 1e-9, "slot chegarasi + siljish");
  }
  assert.equal(idleDue(5, SEEDS[0], 3, IDLE.LAP), idleDue(5, SEEDS[0], 3, IDLE.LAP), "deterministik");
});

test("keyingi poza: har doim boshqa, hammasi uchraydi, cho'zilish kam, iyak faqat ruxsat bilan", () => {
  for (const chin of [false, true]) {
    const count = {};
    let total = 0;
    for (const seed of SEEDS) {
      let cur = IDLE.LAP;
      for (let n = 0; n < 200; n++) {
        const p = nextIdlePose(seed, n, cur, chin);
        assert.notEqual(p, cur, "o'sha poza qaytmaydi");
        if (!chin) assert.notEqual(p, IDLE.CHIN, "UBC: iyak kaftda yo'q");
        count[p] = (count[p] || 0) + 1; total++; cur = p;
      }
    }
    for (const p of [IDLE.LAP, IDLE.NAPE, IDLE.READ, IDLE.STRETCH, ...(chin ? [IDLE.CHIN] : [])]) assert.ok(count[p] > 0, `poza ${p} uchramadi`);
    const st = count[IDLE.STRETCH] / total;
    assert.ok(st > 0.08 && st < 0.25, `cho'zilish ulushi ${st.toFixed(2)}`);
  }
});

test("12 ta idle xodim: kadr oynalari vaqtning ≤ 5 % i, o'rtacha ≤ 1 fps (30 fps ambient)", () => {
  const H = 3600, wins = [];
  for (const seed of SEEDS) {
    let now = 0, n = 0, pose = IDLE.LAP;
    for (;;) {
      const due = idleDue(now, seed, n, pose);
      if (due > H) break;
      wins.push([due, due + IDLE_BLEND]);
      pose = nextIdlePose(seed, n, pose, true); n++; now = due;
    }
  }
  wins.sort((a, b) => a[0] - b[0]);
  let busy = 0, end = -1;
  for (const [a, b] of wins) { if (a > end) { busy += b - a; end = b; } else if (b > end) { busy += b - end; end = b; } }
  const share = busy / H, fps = (busy * 30) / H;
  assert.ok(wins.length > 12 * 30, `almashishlar soni ${wins.length} (har xodim ~ 40–90 s)`);
  assert.ok(share <= 0.05, `kadr chiziladigan vaqt ${(share * 100).toFixed(1)} %`);
  assert.ok(fps <= 1, `o'rtacha ${fps.toFixed(2)} fps`);
});
