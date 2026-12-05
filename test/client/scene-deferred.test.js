// scene/index.js: sahna modullari dinamik yuklanadi (decisions.md 2026-12-05, tijoriy build'da legacy yo'q).
// Haqiqiy index.js vaqtinchalik papkaga ko'chiriladi, new.js va legacy/adapter.js — stub (yoki umuman yo'q).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const SRC = fs.readFileSync(new URL("../../public/src/scene/index.js", import.meta.url), "utf8");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "co-scene-deferred-"));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const stubScene = (tag) => `export function ${tag === "new" ? "createScene" : "createLegacyScene"}() {
  const ls = {}; const calls = [];
  return { tag: "${tag}", calls, on(n, cb) { (ls[n] ||= []).push(cb); return () => {}; },
    setOffice(v) { calls.push(["setOffice", v]); }, focus() {}, setHighlight() {}, setViewportInsets() {}, setQuality() {},
    setTimeOfDay() {}, resize() {}, invalidate() {}, attachLabel() {}, detachLabel() {}, projectToScreen() { return null; },
    stats() { return { fps: 60 }; }, dispose() {}, get debug() { return { tag: "${tag}" }; } };
}\n`;
let n = 0;
function fixture({ newOk, legacy }) {
  const d = path.join(tmp, String(n++));
  fs.mkdirSync(d);
  fs.writeFileSync(path.join(d, "index.js"), SRC);
  fs.writeFileSync(path.join(d, "new.js"), newOk ? stubScene("new") : "throw new Error('yangi sahna yiqildi');\n");
  if (legacy) { fs.mkdirSync(path.join(d, "legacy")); fs.writeFileSync(path.join(d, "legacy/adapter.js"), stubScene("legacy")); }
  return import(pathToFileURL(path.join(d, "index.js")).href);
}
async function run(opts, search = "") {
  globalThis.location = { search };
  const { createScene } = await fixture(opts);
  const errors = [];
  const scene = createScene({}, {});
  scene.on("error", (e) => errors.push(e));
  scene.setOffice({ sess: "s" });                       // yuklanguncha yoziladi, keyin qayta o'ynaladi
  const origWarn = console.warn; console.warn = () => {};
  try { for (let i = 0; i < 20 && !scene.debug && !errors.length; i++) await new Promise((r) => setTimeout(r, 5)); }
  finally { console.warn = origWarn; }
  return { scene, errors };
}

test("standart: yangi sahna; legacy papkasi bo'lmasa ham ishlaydi (tijoriy build)", async () => {
  const { scene, errors } = await run({ newOk: true, legacy: false });
  assert.equal(scene.debug.tag, "new");
  assert.deepEqual(errors, []);
});

test("yangi sahna yiqilsa — eski sahnaga fallback (shaxsiy build)", async () => {
  const { scene, errors } = await run({ newOk: false, legacy: true });
  assert.equal(scene.debug.tag, "legacy");
  assert.deepEqual(errors, []);
});

test("yangi sahna yiqilsa va legacy yo'q (tijoriy) — error {stage:'init'} (xato ekrani), crash yo'q", async () => {
  const { scene, errors } = await run({ newOk: false, legacy: false });
  assert.equal(scene.debug, null);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].stage, "init");
  assert.equal(scene.stats().fps, 0);
});

test("?scene=legacy — eski sahna dinamik yuklanadi; tijoriy build'da — error {stage:'init'}", async () => {
  const a = await run({ newOk: true, legacy: true }, "?scene=legacy");
  assert.equal(a.scene.debug.tag, "legacy");
  const b = await run({ newOk: true, legacy: false }, "?scene=legacy");
  assert.equal(b.scene.debug, null);
  assert.equal(b.errors[0].stage, "init");
});
