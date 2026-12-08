// Uxlash ko'zi (fix-sleep-eyes): OW — eyeBlink to'liq yumilmaydigan asosda kuchaytirgich (blinkGain); UBC — qosh mesh'idagi
// kipriklar ajratiladi (lashAttr), yumuq qovoq rangi yuz terisi tonida (lidColor).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { blinkGain } from "../../public/src/scene/characters/humans-ow.js";
import { lashAttr, lidColor } from "../../public/src/scene/characters/humans.js";

// bosh: [x, y, z] cho'qqilar va eyeBlinkLeft siljishlari (faqat y)
function head(verts) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(verts.flatMap((v) => v.p), 3));
  const m = new THREE.Float32BufferAttribute(verts.flatMap((v) => [0, v.dy, 0]), 3);
  m.name = "eyeBlinkLeft";
  g.morphAttributes.position = [m];
  const scene = new THREE.Group();
  scene.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial()));
  return scene;
}
const UP = { p: [0, 100, 0], dy: -80 };          // yuqori qovoq chekkasi
const BALL = { p: [0, 50, 0], dy: 0 };           // ko'z olmasi — qimirlamaydi, hisobga kirmaydi
const FAR = { p: [0, 0, -500], dy: 0 };          // bosh balandligi uchun (tol), uzoqda

test("blinkGain: qovoqlar 1 gacha uchrashsa — 1 (kuchaytirilmaydi)", () => {
  const g = blinkGain(head([UP, BALL, FAR, { p: [0, 20, 0], dy: 10 }]));   // 100 − 80t = 20 + 10t → t ≈ 0.89
  assert.equal(g, 1);
});

test("blinkGain: 1 da tirqish qolsa — uchrashadigan t × 1.04, chegarasi 1.35", () => {
  // tirqishli: yuqori 100 − 70t, pastki 0 + 10t → t = 1.25
  const g = blinkGain(head([{ p: [0, 100, 0], dy: -70 }, BALL, FAR, { p: [0, 0, 0], dy: 10 }]));
  assert.ok(Math.abs(g - 1.25 * 1.04) < 1e-6, String(g));
  const big = blinkGain(head([{ p: [0, 100, 0], dy: -20 }, BALL, FAR, { p: [0, 0, 0], dy: 5 }]));
  assert.equal(big, 1.35);
});

test("blinkGain: morph yoki pastki qovoq yo'q — 1", () => {
  const scene = new THREE.Group();
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
  assert.equal(blinkGain(scene), 1);
  assert.equal(blinkGain(head([UP, BALL, FAR])), 1);
});

test("lashAttr: ko'z balandligidagi bo'lak — kiprik (1), yuqoridagi — qosh (0)", () => {
  const tri = (y) => [[0, y, 0], [0.01, y, 0], [0, y + 0.004, 0]];
  const pts = [...tri(1.698), ...tri(1.712)];
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pts.flat(), 3));
  g.setIndex([0, 1, 2, 3, 4, 5]);
  const a = lashAttr(g, 1.6986, 0.015);
  assert.deepEqual([...a.array], [1, 1, 1, 0, 0, 0]);
  assert.equal(lashAttr(g, 0, 1), a, "ikkinchi chaqiruv — o'sha atribut (kit geometriyasi umumiy)");
});

test("lidColor: qovoq yuz terisi tonida — erkakda to'qroq va qizg'ishroq, ayolda teri rangiga yaqin", () => {
  const skin = new THREE.Color("#c48b5c"), m = lidColor("#c48b5c", false), f = lidColor("#c48b5c", true);
  assert.ok(m.r < skin.r && m.g < skin.g && m.b < skin.b);
  assert.ok(m.r / m.b > skin.r / skin.b, "erkak yuz teksturasi qizg'ish — qovoq ham");
  assert.ok(Math.abs(f.r / skin.r - 1) < 0.2, "ayol: teri rangiga yaqin");
});
