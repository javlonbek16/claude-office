// Uxlash (off) pozasi: xodim o'z stulida tik o'tiradi (orqa to'g'ri, bosh egilmagan), harakat juda yengil va sekin
// (nafas 0.2–0.3 Hz, engashish tebranishi ≤ 0.006 rad, kadrlar orasida sakrash yo'q), reduced motion'da qotgan.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dozeMotion } from "../../public/src/scene/characters/agents.js";

test("mudrash: 0.2–0.3 Hz, tana deyarli vertikal va juda kam tebranadi, titrash yo'q", () => {
  for (const tempo of [0.8, 1, 1.2]) {
    let prev = dozeMotion(0, tempo, 1.3, 1), maxStep = 0, minLean = Infinity, maxLean = -Infinity, maxDrift = 0, crossings = 0;
    const dt = 1 / 60;
    for (let t = dt; t <= 20; t += dt) {
      const m = dozeMotion(t, tempo, 1.3, 1);
      minLean = Math.min(minLean, m.lean); maxLean = Math.max(maxLean, m.lean); maxDrift = Math.max(maxDrift, Math.abs(m.drift));
      maxStep = Math.max(maxStep, Math.abs(m.lean - prev.lean), Math.abs(m.drift - prev.drift));
      if ((m.breath - 0.5) * (prev.breath - 0.5) < 0) crossings++;
      prev = m;
    }
    const hz = crossings / 2 / 20;
    assert.ok(hz >= 0.18 && hz <= 0.32, `tempo ${tempo}: nafas ${hz.toFixed(2)} Hz`);
    assert.ok(minLean >= 0 && maxLean <= 0.05, `tik o'tiradi: engashish ${minLean.toFixed(3)}…${maxLean.toFixed(3)} rad`);
    assert.ok(maxLean - minLean <= 0.0061, `tebranish ${(maxLean - minLean).toFixed(4)} rad`);
    assert.ok(maxDrift <= 0.01, `bosh yonga ${maxDrift.toFixed(4)} rad`);
    assert.ok(maxStep < 0.0005, `kadrlar orasida ${maxStep} rad (titrash yo'q)`);
  }
  const a = dozeMotion(1, 1, 0.5, 0), b = dozeMotion(7.3, 1, 0.5, 0);
  assert.deepEqual(a, b, "reduced motion: vaqtga bog'liq emas");
  assert.equal(a.drift, 0);
});
