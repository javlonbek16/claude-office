// credits.js (F-6): manifest normalizatsiyasi va yuklash (DOM'siz sof yordamchilar).
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizePack, loadCredits, safeUrl, safeFile, MAX_PACKS, MAX_ITEMS } from "../../public/src/ui3/credits.js";

const PACK = () => ({
  id: "quaternius-ubc", kind: "character", version: "1.0.0", name: { uz: "Quaternius personajlari", en: "Quaternius characters" },
  author: "Quaternius", source: "biz",
  license: {
    spdx: "CC0-1.0", commercial: true, file: "models/humans/LICENSE.txt", notes: "izoh",
    attribution: [{ title: "Universal Base Characters", author: "Quaternius", url: "https://quaternius.com", license: "CC0-1.0", changes: "o'zgartirilgan" }],
  },
});

// url → JSON; yo'q — 404; Error qiymati — tarmoq xatosi
function fakeFetch(files) {
  const calls = [];
  const fn = async (url) => {
    calls.push(url);
    const v = files[url];
    if (v instanceof Error) throw v;
    return { ok: v !== undefined, status: v !== undefined ? 200 : 404, json: async () => v };
  };
  fn.calls = calls;
  return fn;
}

// ---------- normalizePack ----------

test("normalizePack: to'liq manifest", () => {
  const p = normalizePack(PACK());
  assert.deepEqual(p, {
    id: "quaternius-ubc", kind: "character", name: "Quaternius personajlari", version: "1.0.0", author: "Quaternius", source: "biz",
    spdx: "CC0-1.0", commercial: true, file: "models/humans/LICENSE.txt", notes: "izoh", active: false,
    items: [{ title: "Universal Base Characters", author: "Quaternius", url: "https://quaternius.com/", license: "CC0-1.0", changes: "o'zgartirilgan" }],
  });
});

test("normalizePack: yaroqsiz id / json → null; index id ustun", () => {
  for (const id of ["Bad ID", "../x", "a/b", "", "UPPER", 5, null, "x".repeat(65)]) assert.equal(normalizePack({ ...PACK(), id }), null, String(id));
  assert.equal(normalizePack(null), null);
  assert.equal(normalizePack([]), null);
  assert.equal(normalizePack("str"), null);
  assert.equal(normalizePack({ ...PACK(), id: "boshqa" }, "ow").id, "ow");
  assert.equal(normalizePack(PACK(), "Yomon/Id"), null);
});

test("normalizePack: nom zaxirasi (uz → en → id), noma'lum kind, commercial faqat true", () => {
  assert.equal(normalizePack({ ...PACK(), name: { en: "EN" } }).name, "EN");
  assert.equal(normalizePack({ ...PACK(), name: undefined }).name, "quaternius-ubc");
  assert.equal(normalizePack({ ...PACK(), name: { uz: 5 } }).name, "quaternius-ubc");
  assert.equal(normalizePack({ ...PACK(), kind: "weapon" }).kind, "");
  assert.equal(normalizePack({ ...PACK(), source: "boshqa" }).source, "");
  assert.equal(normalizePack({ ...PACK(), license: { ...PACK().license, commercial: "true" } }).commercial, false);
  assert.equal(normalizePack({ ...PACK(), license: undefined }).commercial, false);
});

test("normalizePack: attribution massiv bo'lmasa — bo'sh; yaroqsiz yozuvlar o'tkaziladi", () => {
  const lic = (attribution) => normalizePack({ ...PACK(), license: { ...PACK().license, attribution } }).items;
  assert.deepEqual(lic({ title: "x" }), []);
  assert.deepEqual(lic("x"), []);
  assert.deepEqual(lic(undefined), []);
  const items = lic([null, 5, "s", {}, { title: 7 }, { author: "Faqat muallif" }]);
  assert.equal(items.length, 1);
  assert.equal(items[0].author, "Faqat muallif");
  assert.equal(items[0].license, "CC0-1.0", "litsenziya yo'q — paket SPDX");
});

test("normalizePack: xavfli url va license.file", () => {
  const item = (url) => normalizePack({ ...PACK(), license: { ...PACK().license, attribution: [{ title: "t", url }] } }).items[0].url;
  for (const u of ["javascript:alert(1)", "data:text/html,x", "//evil.com", "/models/x", "ftp://x", "  ", 42]) assert.equal(item(u), null, String(u));
  assert.equal(item("http://example.com/a"), "http://example.com/a");
  const file = (f) => normalizePack({ ...PACK(), license: { ...PACK().license, file: f } }).file;
  for (const f of ["../../etc/passwd", "models/../x", "/etc/passwd", "javascript:x", "https://x/y", "a\\b", "", 3]) assert.equal(file(f), null, String(f));
  assert.equal(file("models/ow/LICENSE.txt"), "models/ow/LICENSE.txt");
  assert.equal(safeUrl("HTTPS://Quaternius.com"), "https://quaternius.com/");
  assert.equal(safeFile("a/b.txt"), "a/b.txt");
});

test("normalizePack: cheklovlar — atributsiya 32 ta, matnlar qisqartiriladi", () => {
  const many = Array.from({ length: 50 }, (_, i) => ({ title: `t${i}` }));
  const p = normalizePack({ ...PACK(), license: { ...PACK().license, attribution: many, notes: "n".repeat(900) }, author: "a".repeat(400) });
  assert.equal(p.items.length, MAX_ITEMS);
  assert.equal(p.notes.length, 500);
  assert.equal(p.author.length, 200);
});

// ---------- loadCredits ----------

test("loadCredits: 404 / yaroqsiz paket o'tkaziladi, faol personaj belgilanadi, tartib index bo'yicha", async () => {
  const f = fakeFetch({
    "packs/index.json": { default: "quaternius-ubc", active: "ow", packs: ["quaternius-ubc", "ow", "missing", "Bad ID", "kenney-furniture", "broken", "ow"] },
    "packs/quaternius-ubc/pack.json": PACK(),
    "packs/ow/pack.json": { ...PACK(), id: "ow", license: { spdx: "CC-BY-4.0", commercial: false } },
    "packs/kenney-furniture/pack.json": { ...PACK(), id: "kenney-furniture", kind: "props" },
    "packs/broken/pack.json": "matn",
  });
  const { packs } = await loadCredits(f);
  assert.deepEqual(packs.map((p) => p.id), ["quaternius-ubc", "ow", "kenney-furniture"]);
  assert.deepEqual(packs.map((p) => p.active), [false, true, false]);
  assert.ok(!f.calls.some((u) => u.includes("Bad ID")), "yaroqsiz id so'ralmaydi");
  assert.equal(f.calls.filter((u) => u === "packs/ow/pack.json").length, 1, "takror id bir marta");
});

test("loadCredits: active yo'q — default; faqat character paket faol", async () => {
  const f = fakeFetch({
    "packs/index.json": { default: "kenney-furniture", packs: ["kenney-furniture"] },
    "packs/kenney-furniture/pack.json": { ...PACK(), id: "kenney-furniture", kind: "props" },
  });
  const { packs } = await loadCredits(f);
  assert.equal(packs[0].active, false);
});

test("loadCredits: index xatosi → reject", async () => {
  await assert.rejects(loadCredits(fakeFetch({})));
  await assert.rejects(loadCredits(fakeFetch({ "packs/index.json": new Error("tarmoq") })));
  await assert.rejects(loadCredits(fakeFetch({ "packs/index.json": { packs: "x" } })));
  await assert.rejects(loadCredits(fakeFetch({ "packs/index.json": null })));
  await assert.rejects(loadCredits(undefined));
});

test("loadCredits: tarmoq xatosi paketda — o'tkaziladi; 32 paket chegarasi", async () => {
  const ids = Array.from({ length: 40 }, (_, i) => `p${i}`);
  const files = { "packs/index.json": { packs: ids } };
  for (const id of ids) files[`packs/${id}/pack.json`] = { ...PACK(), id };
  files["packs/p1/pack.json"] = new Error("uzildi");
  const f = fakeFetch(files);
  const { packs } = await loadCredits(f);
  assert.equal(f.calls.length, 1 + MAX_PACKS);
  assert.equal(packs.length, MAX_PACKS - 1);
  assert.ok(!packs.some((p) => p.id === "p1"));
});

test("loadCredits: bo'sh index → bo'sh ro'yxat", async () => {
  assert.deepEqual(await loadCredits(fakeFetch({ "packs/index.json": { packs: [] } })), { packs: [] });
});
