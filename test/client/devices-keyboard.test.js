// Oq klaviatura (decisions.md 2026-12-05, feat-keyboard-white): Sketchfab "Keyboard" (Scarecrow_original, CC BY 4.0,
// o'zgartirilgan) → public/models/devices/keyboardWhite.glb, paket desk-devices (tijoriy). Ish joylarining yarmida
// (whiteKeyboardAt) — placements'da keyboardWhite, anchors shu klaviatura tepasida; qolganida to'plam klaviaturasi.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { computeLayout, DEVICE_SETS, KEYBOARD_WHITE, whiteKeyboardAt, withWhiteKeyboard, stationAnchors, DESK_H, DEVICES } from "../../public/src/scene/world/layout.js";

const PUB = new URL("../../public/", import.meta.url).pathname;
const readJSON = (f) => JSON.parse(fs.readFileSync(PUB + f, "utf8"));
const cat = readJSON("models/devices/catalog.json").models.keyboardWhite;
const pack = readJSON("packs/desk-devices/pack.json");
const palette = readJSON("models/furniture/catalog.json").palette;
const EPS = 1e-3;
const near = (a, b, m) => assert.ok(Math.abs(a - b) < EPS, `${m}: ${a} ≠ ${b}`);

test("keyboardWhite: katalog bilan teng, ≤ 1k tri, palitra slotlari; paketda, CC BY 4.0 atributsiyasi", () => {
  assert.deepEqual(KEYBOARD_WHITE.size, cat.size);
  assert.ok(cat.tris <= 1000, `${cat.tris} tri`);
  for (const s of cat.slots) assert.ok(palette[s], `palitrada yo'q: ${s}`);
  assert.ok(pack.files.includes("models/devices/keyboardWhite.glb") && pack.license.commercial === true);
  const a = pack.license.attribution.find((x) => x.title === "Keyboard");
  assert.ok(a && a.author === "Scarecrow_original" && a.license === "CC-BY-4.0" && /o'zgartirilgan/.test(a.changes));
  assert.match(a.url, /^https:\/\/sketchfab\.com\/3d-models\/keyboard-a36310c1988c4b7abaa63443fcf73b81$/);
  assert.ok(fs.readFileSync(PUB + "models/devices/LICENSE.txt", "utf8").includes("Scarecrow_original"));
});

test("aralash: juft ish joyida oq klaviatura, toqda to'plamniki; anchors klaviatura tepasida; stol ustida", () => {
  for (const set of Object.values(DEVICE_SETS)) for (const nPods of [1, 2]) {
    const L = computeLayout(nPods, set);
    const kbs = L.placements.filter((p) => p[0] === "keyboardWhite" || p[0] === "computerKeyboard");
    let white = 0;
    L.stations.forEach((st, i) => {
      if (st.lead) return;
      const S = whiteKeyboardAt(i) ? withWhiteKeyboard(set) : set, kb = S.computerKeyboard;
      white += whiteKeyboardAt(i);
      assert.deepEqual(st.anchors, stationAnchors(S));
      near(st.anchors.kbL.y, DESK_H + kb.size[1], "klaviatura tepasi");
      // shu ish joyidagi klaviatura modeli
      const mine = kbs.find((p) => Math.hypot(p[1] - (st.x + kb.at[1] * Math.sin(st.ry)), p[2] - (st.z + kb.at[1] * Math.cos(st.ry))) < 0.01);
      assert.equal(mine && mine[0], whiteKeyboardAt(i) ? "keyboardWhite" : "computerKeyboard", `ish joyi ${i}`);
    });
    const n = L.stations.filter((s) => !s.lead).length;
    assert.ok(white >= Math.floor(n / 2) && white <= Math.ceil(n / 2), `oq ${white}/${n}`);
  }
  // oq klaviatura stol ichida, monitor taglagi bilan kesishmaydi
  const desk = DEVICES.desk, [w, , d] = KEYBOARD_WHITE.size, [x, z] = KEYBOARD_WHITE.at, sc = DEVICE_SETS.kenney.computerScreen;
  assert.ok(Math.abs(x) + w / 2 <= desk.size[0] / 2 && z - d / 2 >= desk.at[1] - desk.size[2] / 2, "stoldan chiqib turibdi");
  assert.ok(z + d / 2 < sc.at[1] - sc.size[2] / 2, "monitor bilan kesishadi");
});
