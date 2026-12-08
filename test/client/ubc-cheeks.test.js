// UBC yonoq "ko'z yoshi" izi: pastki qovoq chetidagi yuqoriga qaragan normallar yonoq uchburchaklari normaliga almashadi.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { fixLowerRimNormals } from "../../public/src/scene/characters/humans.js";

// ko'z: markaz y=1, r=0.1, |x| markaz 0.3. Rim cho'qqisi (0.3, 0.95, 0.1) normali yuqoriga; pastida yonoq uchburchagi (old tomon)
function geo(rimN) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([0.3, 0.95, 0.1, 0.25, 0.8, 0.1, 0.35, 0.8, 0.1, 0.3, 0.5, 0.1], 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute([...rimN, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  g.setIndex([0, 1, 2, 1, 3, 2]);
  return g;
}
const EYE = new THREE.Vector3(1, 0.1, 0.3);

test("pastki qovoq chetidagi yuqoriga qaragan normal yonoq yuzasi normaliga almashadi", () => {
  const g = geo([0, 0.8, 0.6]);
  assert.equal(fixLowerRimNormals(g, EYE), 1);
  const n = new THREE.Vector3().fromBufferAttribute(g.attributes.normal, 0);
  assert.ok(Math.abs(n.z) > 0.99 && Math.abs(n.y) < 0.05, n.toArray().join(","));
  assert.deepEqual([...g.attributes.normal.array].slice(3), [0, 0, 1, 0, 0, 1, 0, 0, 1], "boshqa cho'qqilar o'zgarmaydi");
  assert.equal(fixLowerRimNormals(g, EYE), 1, "ikkinchi chaqiruv qayta ishlamaydi (kit geometriyasi umumiy)");
});

test("normali oddiy (yuqoriga og'magan) yoki zonadan tashqaridagi cho'qqiga tegilmaydi", () => {
  const g = geo([0, -0.2, 0.98]);
  assert.equal(fixLowerRimNormals(g, EYE), 0);
  const far = geo([0, 0.8, 0.6]);
  assert.equal(fixLowerRimNormals(far, new THREE.Vector3(2, 0.1, 0.3)), 0);
});
