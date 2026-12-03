// Global klaviatura himoyasi: fokus tahrir joyida (xterm, textarea, input) bo'lsa yorliqlar (kamera, 1–9, [) ishlamaydi.
// BUG-1 (raqam terminalga oqishi) va HUD kamera tugmalari ikki marta ishlamasligi uchun.
import { test } from "node:test";
import assert from "node:assert/strict";

// Node'da DOM yo'q — isEditable uchun minimal Element
class FakeEl {
  constructor(tag, { inXterm = false, editable = false } = {}) { this.tagName = tag; this.inXterm = inXterm; this.isContentEditable = editable; }
  closest(sel) { return sel === ".xterm" && this.inXterm ? this : null; }
}
globalThis.Element = FakeEl;
const { isEditable, plainKey } = await import("../../public/src/ui3/dom.js");

const ev = (target, extra = {}) => ({ key: "w", code: "KeyW", ctrlKey: false, metaKey: false, altKey: false, repeat: false, target, ...extra });

test("xterm yordamchi textarea'si — tahrir joyi, yorliq ishlamaydi", () => {
  const t = new FakeEl("TEXTAREA", { inXterm: true });
  assert.equal(isEditable(t), true);
  assert.equal(plainKey(ev(t)), false);
});

test("composer textarea, input, select, contenteditable — yorliq ishlamaydi", () => {
  for (const t of [new FakeEl("TEXTAREA"), new FakeEl("INPUT"), new FakeEl("SELECT"), new FakeEl("DIV", { editable: true })]) {
    assert.equal(plainKey(ev(t)), false, t.tagName);
  }
});

test("sahna/canvas yoki body — yorliq ishlaydi; modifikator yoki repeat bo'lsa yo'q", () => {
  const c = new FakeEl("CANVAS");
  assert.equal(plainKey(ev(c)), true);
  assert.equal(plainKey(ev(c, { ctrlKey: true })), false);
  assert.equal(plainKey(ev(c, { repeat: true })), false);
  assert.equal(plainKey(ev(null)), true);
});
