"use strict";
// Ofis nomlash qoidasi (R1, server/office-name.js): prefiks, nom chegaralari, repo nomi, himoyalangan ofislar.
// Env bilan o'zgartirish — alohida node jarayonida (modul env'ni yuklanishda bir marta o'qiydi)
const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { execFileSync } = require("child_process");
const on = require("../../server/office-name");

const MOD = path.join(__dirname, "../../server/office-name.js");
// Toza env (OFFICE_PREFIX/OFFICE_PROTECTED faqat berilganlari) bilan modulni yuklab, expr natijasini JSON qilib qaytaradi
function inChild(env, expr) {
  const base = { ...process.env };
  delete base.OFFICE_PREFIX;
  delete base.OFFICE_PROTECTED;
  const out = execFileSync(process.execPath, ["-e", `const on = require(${JSON.stringify(MOD)}); console.log(JSON.stringify(${expr}))`], {
    env: { ...base, ...env }, encoding: "utf8",
  });
  return JSON.parse(out);
}

test("standart: prefiks cp-, himoyalangan ro'yxat bo'sh", () => {
  assert.deepStrictEqual(inChild({}, "[on.OFFICE_PREFIX, on.PROTECTED, on.isProtected('cp-a')]"), ["cp-", [], false]);
  assert.deepStrictEqual(inChild({ OFFICE_PREFIX: "" }, "on.OFFICE_PREFIX"), "cp-");
});

test("isOfficeName: prefiks, belgilar, uzunlik 1–64", () => {
  for (const s of ["cp-a", "cp-A.b_c-9", "cp-" + "x".repeat(64), "cp-..", "cp--"]) assert.ok(on.isOfficeName(s), s);
  for (const s of ["cp-", "cp-" + "x".repeat(65), "cpa", "xcp-a", "CP-a", "cp-a b", "cp-a/b", "cp-a\n", "cp-ö", " cp-a", "", null, 1, ["cp-a"]]) {
    assert.ok(!on.isOfficeName(s), JSON.stringify(s));
  }
  assert.strictEqual(on.OFFICE_NAME_RE.test("cp-" + "x".repeat(64)), true);
  assert.strictEqual(on.OFFICE_NAME_RE.test("cp-" + "x".repeat(65)), false);
});

test("OFFICE_NAME_ANY_RE: belgilar bir xil, uzunlik chegarasi yo'q (mehmon ro'yxatlari)", () => {
  assert.ok(on.OFFICE_NAME_ANY_RE.test("cp-" + "x".repeat(65)));
  assert.ok(on.OFFICE_NAME_ANY_RE.test("cp-a.b_c-d"));
  for (const s of ["cp-", "cp-a b", "cp-a/b", "x-a", "cp-a\n"]) assert.ok(!on.OFFICE_NAME_ANY_RE.test(s), JSON.stringify(s));
});

test("officeRepo: prefiks olib tashlanadi", () => {
  assert.strictEqual(on.officeRepo("cp-claude-office"), "claude-office");
  assert.strictEqual(on.officeRepo("cp-a.b"), "a.b");
  assert.strictEqual(on.officeRepo("cp-"), "");
});

test("OFFICE_PREFIX o'zgartirilsa: regex (maxsus belgilar escape), officeRepo va eski prefiks rad etiladi", () => {
  const r = inChild({ OFFICE_PREFIX: "of.+" }, `[on.OFFICE_PREFIX, on.isOfficeName("of.+repo"), on.isOfficeName("ofX+repo"),
    on.isOfficeName("off+repo"), on.isOfficeName("cp-repo"), on.officeRepo("of.+repo"), on.isOfficeName("of.+" + "x".repeat(64)),
    on.isOfficeName("of.+" + "x".repeat(65)), on.OFFICE_NAME_ANY_RE.test("of.+" + "x".repeat(65))]`);
  assert.deepStrictEqual(r, ["of.+", true, false, false, false, "repo", true, false, true]);
});

test("parseProtected / isProtected: vergul, bo'sh joylar, bo'sh elementlar, takrorlar", () => {
  assert.deepStrictEqual(on.parseProtected(""), []);
  assert.deepStrictEqual(on.parseProtected(undefined), []);
  assert.deepStrictEqual(on.parseProtected(" , ,"), []);
  assert.deepStrictEqual(on.parseProtected(" cp-a , ,cp-b,cp-a,"), ["cp-a", "cp-b"]);
  assert.ok(Object.isFrozen(on.parseProtected("cp-a")));
  const list = on.parseProtected("cp-a, cp-b");
  assert.ok(on.isProtected("cp-a", list));
  assert.ok(on.isProtected("cp-b", list));
  assert.ok(!on.isProtected("cp-c", list));
  assert.ok(!on.isProtected(" cp-a", list));
  assert.ok(!on.isProtected("", list));
  assert.ok(!on.isProtected(null, list));
  assert.ok(!on.isProtected(["cp-a"], list));
});

test("OFFICE_PROTECTED env: modul ro'yxati va office-close standart himoyasi (buyruq chaqirilmaydi)", () => {
  assert.deepStrictEqual(inChild({ OFFICE_PROTECTED: " cp-shaxsiy, ,cp-boshqa" }, "[on.PROTECTED, on.isProtected('cp-shaxsiy'), on.isProtected('cp-a')]"),
    [["cp-shaxsiy", "cp-boshqa"], true, false]);
  const closer = path.join(__dirname, "../../server/office-close.js");
  const helpers = path.join(__dirname, "../helpers");
  const expr = `(async () => { const calls = []; const { createOfficeCloser } = require(${JSON.stringify(closer)});
    const { tmuxRuntime } = require(${JSON.stringify(helpers)});
    const close = createOfficeCloser({ runtime: tmuxRuntime({ runFull: async (c, a) => { calls.push(a[1]); return { ok: true }; } }) });
    console.log(JSON.stringify([await close("cp-shaxsiy", true), await close("cp-a"), calls])); })()`;
  const run = (env) => {
    const base = { ...process.env };
    delete base.OFFICE_PROTECTED;
    return JSON.parse(execFileSync(process.execPath, ["-e", expr], { env: { ...base, ...env }, encoding: "utf8" }));
  };
  assert.deepStrictEqual(run({ OFFICE_PROTECTED: "cp-shaxsiy" }), [{ ok: false, err: "personal" }, { ok: true }, ["cp-a"]]);
  // berilmasa — server tomonida himoya yo'q (ikkinchi qatlam: tashqi close buyrug'i o'zi rad etadi)
  assert.deepStrictEqual(run({}), [{ ok: true }, { ok: true }, ["cp-shaxsiy", "cp-a"]]);
});
