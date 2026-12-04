// Modal foni bosilganda yopish (onScrimClick): pointerdown'da emas, click'da yopiladi — aks holda mousedown
// opener'ga qaytgan fokusni body'ga oladi (a11y). Bosish fonda boshlanib fonda tugashi kerak.
import { test } from "node:test";
import assert from "node:assert/strict";

const { onScrimClick } = await import("../../public/src/ui3/dom.js");

function fakeRoot() {
  const ls = {};
  return {
    addEventListener(t, fn) { (ls[t] ||= []).push(fn); },
    fire(t, target) { for (const fn of ls[t] || []) fn({ type: t, target }); },
  };
}

test("fonda pointerdown — yopilmaydi; fonda click — bir marta yopiladi", () => {
  const root = fakeRoot();
  let n = 0;
  onScrimClick(root, () => n++);
  root.fire("pointerdown", root);
  assert.equal(n, 0, "pointerdown'da yopilmasligi kerak");
  root.fire("pointerup", root);
  root.fire("click", root);
  assert.equal(n, 1);
  root.fire("click", root);
  assert.equal(n, 1, "pointerdown'siz click yopmaydi");
});

test("modal ichida boshlanib fonda tugagan bosish (sudrash) — yopmaydi", () => {
  const root = fakeRoot();
  const inner = {};
  let n = 0;
  onScrimClick(root, () => n++);
  root.fire("pointerdown", inner);
  root.fire("pointerup", root);
  root.fire("click", root);
  assert.equal(n, 0);
});

test("fonda boshlanib modal ichida tugagan bosish — yopmaydi", () => {
  const root = fakeRoot();
  const inner = {};
  let n = 0;
  onScrimClick(root, () => n++);
  root.fire("pointerdown", root);
  root.fire("pointerup", inner);
  root.fire("click", inner);
  assert.equal(n, 0);
  root.fire("click", root);
  assert.equal(n, 0, "holat click'dan keyin tozalanadi");
});

test("fonda bosib oyna ichida qo'yilsa, Chrome click'ni scrim'ga yuborsa ham — yopmaydi", () => {
  // Chrome: down=scrim, up=oyna ichi → click target = umumiy ajdod = scrim.
  const root = fakeRoot();
  const inner = {};
  let n = 0;
  onScrimClick(root, () => n++);
  root.fire("pointerdown", root);
  root.fire("pointerup", inner);
  root.fire("click", root);
  assert.equal(n, 0);
  root.fire("pointerdown", root);
  root.fire("pointerup", root);
  root.fire("click", root);
  assert.equal(n, 1, "keyingi toza bosish yopadi");
});

test("pointercancel'dan keyin kelgan click — yopmaydi", () => {
  const root = fakeRoot();
  let n = 0;
  onScrimClick(root, () => n++);
  root.fire("pointerdown", root);
  root.fire("pointerup", root);
  root.fire("pointercancel", root);
  root.fire("click", root);
  assert.equal(n, 0);
});
