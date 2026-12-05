// Mikro-harakatlar (K2): idle'da stulda siljish / yelka rostlash K1 slot to'riga tekislangan (kadr oynasi uzaymaydi,
// o'rtacha ≤ 1 fps), busy'da vaqti-vaqti bilan klaviaturaga qarash. Jadval seed bo'yicha deterministik.
import { test } from "node:test";
import assert from "node:assert/strict";
import { IDLE, IDLE_BLEND, IDLE_SLOT, IDLE_STAGGER, MICRO, MICRO_DUR, idleDue, nextIdlePose, microDue, microKind, microShift, shrugCurve, glanceWeight } from "../../public/src/scene/characters/agents.js";
import { hashStr } from "../../public/src/scene/world/palette.js";

const ROLES = ["team-lead", "system-architect", "project-manager", "business-analyst", "backend-developer", "frontend-developer",
  "qa-engineer", "database-engineer", "database-architect", "security-engineer", "ui-ux-designer", "technical-artist"];
const SEEDS = ROLES.map(hashStr);

test("mikro vaqti: keyingi slot chegarasi, poza almashinuvi bilan bir xil siljish", () => {
  assert.ok(MICRO_DUR <= IDLE_BLEND, "mikro oynasi poza blend'idan uzun emas");
  for (const seed of SEEDS) for (const now of [0, 0.1, 7.3, 29.99, 30.5, 1234.5]) {
    const d = microDue(now, seed);
    assert.ok(d > now && d <= now + IDLE_SLOT + 1e-9, `${now} → ${d}`);
    // poza almashinuvi qaysi slotga tushsa, o'sha to'rda (bir xil seed siljishi)
    const pose = idleDue(now, seed, 0, IDLE.LAP);
    assert.ok(Math.abs(((pose - d) / IDLE_SLOT) - Math.round((pose - d) / IDLE_SLOT)) < 1e-9, "bir to'rda");
    assert.ok(((d % IDLE_SLOT) + IDLE_SLOT) % IDLE_SLOT <= IDLE_STAGGER + 1e-9);
  }
  assert.equal(microDue(42, SEEDS[1]), microDue(42, SEEDS[1]), "deterministik");
});

test("mikro turi: ~30 % siljish, ~30 % yelka, qolgani hech narsa; siljish chegarada; yelka egri chizig'i", () => {
  const c = { [MICRO.NONE]: 0, [MICRO.SHIFT]: 0, [MICRO.SHRUG]: 0 };
  let n = 0;
  for (const seed of SEEDS) for (let slot = 0; slot < 400; slot++) {
    c[microKind(seed, slot)]++; n++;
    const s = microShift(seed, slot);
    assert.ok(Math.abs(s.yaw) <= 0.07 + 1e-9 && Math.abs(s.roll) <= 0.045 + 1e-9, "siljish ozgina");
  }
  for (const k of [MICRO.SHIFT, MICRO.SHRUG]) assert.ok(c[k] / n > 0.22 && c[k] / n < 0.38, `tur ${k}: ${(c[k] / n).toFixed(2)}`);
  assert.equal(shrugCurve(0), 0); assert.ok(shrugCurve(1) < 1e-9); assert.ok(Math.abs(shrugCurve(0.5) - 1) < 1e-9);
  assert.ok(shrugCurve(-1) === 0 && shrugCurve(2) < 1e-9, "chegaradan tashqarida 0");
});

test("busy: klaviaturaga qarash 0..1, vaqtning ~5–16 % i, har xodimda boshqa paytda", () => {
  const firsts = new Set();
  for (const seed of SEEDS) {
    let on = 0, first = -1;
    const N = 6000;
    for (let i = 0; i < N; i++) {
      const t = i * 0.05, w = glanceWeight(t, seed);
      assert.ok(w >= 0 && w <= 1);
      if (w > 0.5) { on++; if (first < 0) first = Math.round(t); }
    }
    const share = on / N;
    assert.ok(share > 0.05 && share < 0.16, `ulush ${share.toFixed(3)}`);
    firsts.add(first);
  }
  assert.ok(firsts.size >= 6, "hammasi bir vaqtda pastga qaramaydi");
});

// Bir soatlik jadval: poza almashinuvlari + mikro-harakatlar → kadr chiziladigan oynalar birlashmasi
function windows(seeds, H = 3600) {
  const wins = [];
  for (const seed of seeds) {
    let now = 0, n = 0, pose = IDLE.LAP;
    const poseAt = new Set();
    for (;;) {
      const due = idleDue(now, seed, n, pose);
      if (due > H) break;
      wins.push([due, due + IDLE_BLEND]); poseAt.add(Math.round(due * 1000));
      pose = nextIdlePose(seed, n, pose, true); n++; now = due;
    }
    for (let m = microDue(0, seed); m < H; m = microDue(m, seed)) {
      const slot = Math.round((m - (m % IDLE_SLOT)) / IDLE_SLOT);
      if (poseAt.has(Math.round(m * 1000)) || microKind(seed, slot) === MICRO.NONE) continue;
      wins.push([m, m + MICRO_DUR]);
    }
  }
  wins.sort((a, b) => a[0] - b[0]);
  let busy = 0, end = -1;
  for (const [a, b] of wins) { if (a > end) { busy += b - a; end = b; } else if (b > end) { busy += b - end; end = b; } }
  return { busy, count: wins.length, H };
}

test("idle kadr budjeti: 1, 3 va 12 xodimda mikro bilan ham ≤ 5 % vaqt, o'rtacha ≤ 1 fps (30 fps ambient)", () => {
  for (const k of [1, 3, 12]) {
    const { busy, count, H } = windows(SEEDS.slice(0, k));
    const share = busy / H, fps = (busy * 30) / H;
    assert.ok(count > k * 40, `${k} xodim: oynalar ${count}`);
    assert.ok(share <= 0.05, `${k} xodim: ${(share * 100).toFixed(1)} %`);
    assert.ok(fps <= 1, `${k} xodim: ${fps.toFixed(2)} fps`);
  }
});
