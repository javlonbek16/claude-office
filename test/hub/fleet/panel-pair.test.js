"use strict";
// Fleet panel (public/pair.js): juftlash kodini formatlash va ishora — hub alifbosi bilan mos (pairing.js).
const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { pathToFileURL } = require("url");

const load = () => import(pathToFileURL(path.join(__dirname, "../../../hub/fleet/public/pair.js")).href);

test("formatCode: katta harf, alifbodan tashqari belgilar tashlanadi, 4+4 chiziq bilan, ≤ 8 belgi", async () => {
  const { formatCode } = await load();
  assert.strictEqual(formatCode("abcd"), "ABCD");
  assert.strictEqual(formatCode("abcde"), "ABCD-E");
  assert.strictEqual(formatCode(" ab cd-ef gh "), "ABCD-EFGH");
  assert.strictEqual(formatCode("ABCD-EFGH-JK"), "ABCD-EFGH");
  assert.strictEqual(formatCode("0O1IlU"), "");            // adashtiruvchi belgilar alifboda yo'q
  assert.strictEqual(formatCode("<b>x</b>"), "BXB");
});

test("formatCode alifbosi hub'niki bilan bir xil", async (t) => {
  const { formatCode } = await load();
  let ALPHABET;
  try { ({ ALPHABET } = require("../../../hub/fleet/pairing")); } catch { return t.skip("hub/fleet/pairing.js hali yo'q (feat-fleet-pair)"); }
  const all = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  const kept = [...all].filter((c) => formatCode(c) === c).join("");
  assert.strictEqual([...kept].sort().join(""), [...ALPHABET].sort().join(""));
});

test("codeHint: faqat to'liq kodda AB**-**YZ ko'rinishi", async () => {
  const { codeHint } = await load();
  assert.strictEqual(codeHint("ABCD-EFGH"), "AB**-**GH");
  assert.strictEqual(codeHint("ABCD-EFG"), null);
});
