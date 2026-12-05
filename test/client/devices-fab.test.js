// Ish joyi qurilmalari personaj paketiga bog'liq (decisions.md 2026-12-05, fix-fab-devices-back): OW paketi (pack.json "devices")
// Fab klaviatura/sichqonchasini beradi — layout.js DEVICE_SETS.fab o'lchamlari shu GLB katalogi bilan teng, monitor — barcha
// to'plamlarda bitta (MONITOR, models/devices/), qurilmalar stol ustida, kod ekrani displeydan ≤ 2 mm / ≤ 1° (VIS-08).
// Sukut (kenney) — layout-devices.test.js, monitor — devices-monitor.test.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { computeLayout, DEVICE_SETS, DEVICE_MODELS, PACK_DEVICE_MODELS, MONITOR, DEVICES, DESK_H, stationAnchors, whiteKeyboardAt, withWhiteKeyboard } from "../../public/src/scene/world/layout.js";

const PUB = new URL("../../public/", import.meta.url).pathname;
const readJSON = (f) => JSON.parse(fs.readFileSync(PUB + f, "utf8"));
const ow = readJSON("packs/ow/pack.json");
const fab = readJSON(`${ow.devices}catalog.json`);
const kenney = readJSON("models/furniture/catalog.json").models;
const monitor = readJSON("models/devices/catalog.json").models.computerScreen;
const EPS = 1e-3;
const near = (a, b, m) => assert.ok(Math.abs(a - b) < EPS, `${m}: ${a} ≠ ${b}`);

test("OW paketi qurilmalari: manifestda devices, fayllar paketda va mavjud, to'plam fab", () => {
  assert.equal(ow.devices, "models/ow/devices/");
  assert.equal(ow.license.commercial, false, "Fab qurilmalari faqat notijoriy paketda");
  assert.equal(fab.set, "fab");
  for (const f of ["catalog.json", ...PACK_DEVICE_MODELS.map((n) => `${n}.glb`)]) {
    assert.ok(ow.files.includes(ow.devices + f), `pack.json files: ${f}`);
    assert.ok(fs.statSync(PUB + ow.devices + f).size > 0, `yo'q: ${f}`);
  }
  assert.ok(!ow.files.includes(`${ow.devices}computerScreen.glb`) && !fab.models.computerScreen, "OW'da alohida monitor yo'q (MONITOR)");
  // kenney-furniture (tijoriy) paketida Fab qurilmalari yo'q
  assert.ok(!readJSON("packs/kenney-furniture/pack.json").files.some((f) => f.includes("/ow/")));
});

test("DEVICE_SETS klaviatura/sichqoncha o'z katalogi bilan teng (fab — OW, kenney — mebel), monitor hammasida MONITOR", () => {
  for (const [set, cat] of [[DEVICE_SETS.fab, fab.models], [DEVICE_SETS.kenney, kenney]]) {
    for (const n of PACK_DEVICE_MODELS) assert.deepEqual(set[n].size, cat[n].size, n);
    assert.equal(set.computerScreen, MONITOR.computerScreen);
    assert.equal(set.panel, MONITOR.panel);
  }
  for (const n of DEVICE_MODELS) assert.equal(DEVICES[n], DEVICE_SETS.kenney[n], "DEVICES — sukut to'plam");
});

test("fab qurilmalari stol ustida, bir-biriga kirmaydi; anchors klaviatura/sichqoncha tepasida", () => {
  const S = DEVICE_SETS.fab, desk = DEVICES.desk;
  const box = (n) => { const { size: [w, , d], at: [x, z] } = S[n]; return { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 }; };
  const dk = { x0: desk.at[0] - desk.size[0] / 2, x1: desk.at[0] + desk.size[0] / 2, z0: desk.at[1] - desk.size[2] / 2, z1: desk.at[1] + desk.size[2] / 2 };
  const bs = DEVICE_MODELS.map((n) => [n, box(n)]);
  for (const [n, b] of bs) assert.ok(b.x0 >= dk.x0 && b.x1 <= dk.x1 && b.z0 >= dk.z0 && b.z1 <= dk.z1, `${n} stoldan chiqib turibdi`);
  for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
    const [a, b] = [bs[i][1], bs[j][1]];
    assert.ok(!(a.x0 < b.x1 - EPS && b.x0 < a.x1 - EPS && a.z0 < b.z1 - EPS && b.z0 < a.z1 - EPS), `${bs[i][0]} ↔ ${bs[j][0]}`);
  }
  const a = stationAnchors(S);
  near(a.kbL.y, DESK_H + S.computerKeyboard.size[1], "klaviatura tepasi");
  near(a.mouse.y, DESK_H + S.computerMouse.size[1], "sichqoncha tepasi");
  near(a.mouse.x, S.computerMouse.at[0], "sichqoncha x");
});

test("computeLayout(fab): monitor joylashuvi va kod ekrani displeydan ≤ 2 mm, burchak ≤ 1° (VIS-08)", () => {
  const S = DEVICE_SETS.fab, a = stationAnchors(S), d = monitor.display, deg = 180 / Math.PI;
  for (const nPods of [1, 2, 4]) {
    const L = computeLayout(nPods, S);
    L.stations.forEach((st, i) => {
      if (st.lead) return;
      assert.deepEqual(st.anchors, whiteKeyboardAt(i) ? stationAnchors(withWhiteKeyboard(S)) : a);
      const dx = st.screen.x - st.x, dz = st.screen.z - st.z, lx = dx * Math.cos(st.ry) - dz * Math.sin(st.ry), lz = dx * Math.sin(st.ry) + dz * Math.cos(st.ry);
      const v = [lx - a.screen.x, st.screen.y - a.screen.y, lz - a.screen.z], dist = v[0] * a.screenN.x + v[1] * a.screenN.y + v[2] * a.screenN.z;
      assert.ok(dist >= 0 && dist <= 0.002, `kod ekrani displeydan ${(dist * 1000).toFixed(1)} mm`);
      assert.ok(Math.abs(-st.screen.rx - d.tilt) * deg <= 1, "kod ekrani burchagi");
      assert.ok(st.screen.w <= d.w && st.screen.h <= d.h, "kod ekrani displeydan katta");
    });
    // sichqoncha joyi fab to'plamidan (−0.29), kenney'dan emas
    const st = L.stations.find((s) => !s.lead), m = L.placements.find((p) => p[0] === "computerMouse");
    const lx = (m[1] - st.x) * Math.cos(st.ry) - (m[2] - st.z) * Math.sin(st.ry);
    near(lx, S.computerMouse.at[0], "sichqoncha lokal x");
  }
  // sukut chaqiruv o'zgarmagan
  assert.deepEqual(computeLayout(1).stations[1].anchors, stationAnchors());   // [1] — to'plam klaviaturasi (whiteKeyboardAt(1) = false)
});
