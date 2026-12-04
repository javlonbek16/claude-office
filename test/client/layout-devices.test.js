// Ish joyi qurilmalari: o'lchamlar catalog.json bilan bir xil, qurilmalar bir-biriga va stolga kirib ketmaydi,
// kontakt nuqtalari (anchors) tegishli qurilma ustida. three.js'siz — layout.js sof ma'lumot.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { computeLayout, DEVICES, DESK_H, stationAnchors } from "../../public/src/scene/world/layout.js";

const catalog = JSON.parse(readFileSync(new URL("../../public/models/furniture/catalog.json", import.meta.url), "utf8")).models;
const EPS = 1e-3;

/** Ish joyi lokal tizimidagi AABB (hamma qurilma ish joyi bilan bir xil burilgan; stul π — simmetrik bbox). */
function box(name, y0 = 0) {
  const { size: [w, h, d], at: [x, z] } = DEVICES[name];
  return { x0: x - w / 2, x1: x + w / 2, y0, y1: y0 + h, z0: z - d / 2, z1: z + d / 2 };
}
const overlap = (a, b) => a.x0 < b.x1 - EPS && b.x0 < a.x1 - EPS && a.z0 < b.z1 - EPS && b.z0 < a.z1 - EPS && a.y0 < b.y1 - EPS && b.y0 < a.y1 - EPS;
const insideXZ = (p, b) => p.x >= b.x0 - EPS && p.x <= b.x1 + EPS && p.z >= b.z0 - EPS && p.z <= b.z1 + EPS;
const near = (a, b, m) => assert.ok(Math.abs(a - b) < EPS, `${m}: ${a} ≠ ${b}`);

test("qurilmalar o'lchami catalog.json (GLB) bilan bir xil", () => {
  for (const [n, d] of Object.entries(DEVICES)) assert.deepEqual(d.size, catalog[n].size, n);
  near(DESK_H, catalog.desk.size[1], "stol balandligi");
});

test("qurilmalar real o'lchamda (monitor ~27\", klaviatura, sichqoncha)", () => {
  const [mw, mh] = DEVICES.computerScreen.size, [kw, kh, kd] = DEVICES.computerKeyboard.size, [sw, , sd] = DEVICES.computerMouse.size;
  assert.ok(mw >= 0.55 && mw <= 0.68 && mh <= 0.5, `monitor ${mw}×${mh}`);
  assert.ok(kw >= 0.38 && kw <= 0.47 && kd <= 0.16 && kh <= 0.04, `klaviatura ${kw}×${kd}×${kh}`);
  assert.ok(sw <= 0.075 && sd <= 0.13, `sichqoncha ${sw}×${sd}`);
});

test("stol ustidagi qurilmalar bir-biriga kirmaydi va stol ustida turadi", () => {
  const desk = box("desk"), on = ["computerScreen", "computerKeyboard", "computerMouse"].map((n) => [n, box(n, DESK_H)]);
  for (const [n, b] of on) {
    assert.ok(b.x0 >= desk.x0 && b.x1 <= desk.x1 && b.z0 >= desk.z0 && b.z1 <= desk.z1, `${n} stoldan chiqib turibdi`);
    near(b.y0, desk.y1, `${n} stol yuzasida emas`);
  }
  for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) assert.ok(!overlap(on[i][1], on[j][1]), `${on[i][0]} ↔ ${on[j][0]}`);
  assert.ok(box("chairDesk").z1 <= desk.z0, "stul stol ichiga kirib ketgan");
});

test("kontakt nuqtalari: qo'llar klaviaturada, sichqoncha o'ng tomonda, ko'z monitorga", () => {
  const a = stationAnchors(), kb = box("computerKeyboard", DESK_H), ms = box("computerMouse", DESK_H), sc = box("computerScreen", DESK_H);
  for (const k of ["kbL", "kbR"]) { assert.ok(insideXZ(a[k], kb), `${k} klaviatura ustida emas`); near(a[k].y, kb.y1, `${k} balandligi`); }
  assert.ok(a.kbL.x > a.kbR.x, "chap qo'l +x, o'ng qo'l −x tomonda bo'lishi kerak");
  assert.ok(insideXZ(a.mouse, ms), "mouse sichqoncha ustida emas"); near(a.mouse.y, ms.y1, "mouse balandligi");
  assert.ok(a.mouse.x < kb.x0, "sichqoncha klaviaturaning o'ng (−x) tomonida bo'lishi kerak");
  assert.ok(a.screen.y > sc.y0 && a.screen.y < sc.y1 && a.screen.z >= sc.z0 && a.screen.z < DEVICES.computerScreen.at[1], "screen displey old yuzasida emas");
  assert.ok(Math.abs(a.screen.x) <= sc.x1, "screen monitor kengligidan tashqarida");
  const dist = a.screen.z - a.seat.z;
  assert.ok(dist >= 0.6 && dist <= 1.1, `ko'z–monitor masofasi ${dist}`);
  assert.ok(sc.y1 <= 1.25, `monitor tepasi ko'zdan baland: ${sc.y1}`);   // o'tirgan odam ko'zi ~1.15–1.25 m
});

test("har ish joyi anchors oladi; st.screen dunyoda anchor bilan mos (burilgan ish joyida ham)", () => {
  for (const nPods of [1, 2, 4]) {
    const L = computeLayout(nPods);
    for (const st of L.stations) {
      assert.deepEqual(st.anchors, stationAnchors());
      const a = st.anchors.screen, lz = a.z - 0.004;
      near(st.screen.x, st.x + a.x * Math.cos(st.ry) + lz * Math.sin(st.ry), "screen.x");
      near(st.screen.z, st.z - a.x * Math.sin(st.ry) + lz * Math.cos(st.ry), "screen.z");
      near(st.screen.y, a.y, "screen.y");
      assert.ok(st.screen.w > 0.4 && st.screen.w < DEVICES.computerScreen.size[0] && st.screen.h > 0.25, "ekran tekisligi o'lchami");
    }
    // joylashtirilgan sichqoncha xodimning o'ng tomonida (lokal −x)
    const st = L.stations[0], m = L.placements.find((p) => p[0] === "computerMouse");
    const lx = (m[1] - st.x) * Math.cos(st.ry) - (m[2] - st.z) * Math.sin(st.ry);
    assert.ok(lx < 0, `sichqoncha lokal x = ${lx}`);
  }
});
