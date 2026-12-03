// core/prefs.js: localStorage kalitlari va standartlar (soxta storage bilan).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createPrefs, PREF_KEYS } from "../../public/src/core/prefs.js";

function fakeStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

test("kalit nomlari o'zgarmagan", () => {
  assert.equal(PREF_KEYS.history, "claude-office-task-history");
  assert.equal(PREF_KEYS.read, "claude-office-notif-read");
  assert.equal(PREF_KEYS.quality, "claude-office-quality");
  assert.equal(PREF_KEYS.ao, "claude-office-ao");
  assert.equal(PREF_KEYS.view, "claude-office-view");
});

test("saqlash aynan shu kalitlarga yoziladi", () => {
  const st = fakeStorage();
  const p = createPrefs(st);
  p.saveTaskHistory(["a"]);
  p.saveReadIds(new Set(["n1"]));
  assert.equal(st.m.get("claude-office-task-history"), '["a"]');
  assert.equal(st.m.get("claude-office-notif-read"), '["n1"]');
});

test("quality: standart 'med'", () => {
  assert.equal(createPrefs(fakeStorage()).quality(), "med");
});

test("quality: saqlangan to'g'ri qiymat olinadi, noto'g'risi → 'med'", () => {
  for (const q of ["low", "med", "high"]) {
    assert.equal(createPrefs(fakeStorage({ "claude-office-quality": q })).quality(), q);
  }
  assert.equal(createPrefs(fakeStorage({ "claude-office-quality": "ultra" })).quality(), "med");
});

test("quality: eski claude-office-ao = '0' → 'med'", () => {
  assert.equal(createPrefs(fakeStorage({ "claude-office-ao": "0" })).quality(), "med");
});

test("saveQuality: faqat ruxsat etilgan qiymatlar yoziladi", () => {
  const st = fakeStorage();
  const p = createPrefs(st);
  p.saveQuality("bogus");
  assert.equal(st.m.has("claude-office-quality"), false);
  p.saveQuality("high");
  assert.equal(p.quality(), "high");
});

test("create: eski claude-office-view kaliti o'chiriladi", () => {
  const st = fakeStorage({ "claude-office-view": "3d", other: "x" });
  createPrefs(st);
  assert.equal(st.m.has("claude-office-view"), false);
  assert.equal(st.m.get("other"), "x");
});

test("readIds: Set round-trip, oxirgi 500 tasi qoladi", () => {
  const st = fakeStorage();
  const p = createPrefs(st);
  assert.deepEqual(p.readIds(), new Set());
  p.saveReadIds(new Set(["a", "b"]));
  assert.deepEqual(p.readIds(), new Set(["a", "b"]));

  const many = new Set(Array.from({ length: 600 }, (_, i) => `n${i}`));
  p.saveReadIds(many);
  const back = p.readIds();
  assert.equal(back.size, 500);
  assert.ok(back.has("n599"));
  assert.ok(back.has("n100"));
  assert.ok(!back.has("n99"));
});

test("taskHistory: oxirgi 100 tasi qoladi", () => {
  const p = createPrefs(fakeStorage());
  assert.deepEqual(p.taskHistory(), []);
  p.saveTaskHistory(Array.from({ length: 150 }, (_, i) => `t${i}`));
  const h = p.taskHistory();
  assert.equal(h.length, 100);
  assert.equal(h[0], "t50");
  assert.equal(h[99], "t149");
});

test("buzilgan JSON → standart qiymatlar", () => {
  const p = createPrefs(fakeStorage({
    "claude-office-task-history": "{oops",
    "claude-office-notif-read": "not json",
    "claude-office-ui": "[[[",
  }));
  assert.deepEqual(p.taskHistory(), []);
  assert.deepEqual(p.readIds(), new Set());
  assert.deepEqual(p.ui(), { sheetSnap: 64, railCollapsed: false, timeOfDay: "auto" });
});

test("noto'g'ri tur (massiv emas) → standart", () => {
  const p = createPrefs(fakeStorage({
    "claude-office-task-history": '{"a":1}',
    "claude-office-notif-read": '"str"',
  }));
  assert.deepEqual(p.taskHistory(), []);
  assert.deepEqual(p.readIds(), new Set());
});

test("storage xato tashlasa ham yiqilmaydi", () => {
  const boom = { getItem() { throw new Error("x"); }, setItem() { throw new Error("x"); }, removeItem() { throw new Error("x"); } };
  const p = createPrefs(boom);
  assert.equal(p.quality(), "med");
  assert.deepEqual(p.taskHistory(), []);
  p.saveTaskHistory(["a"]);   // xato yutiladi
});

test("lastOffice: saqlanadi va o'qiladi, bo'sh/uzun qiymat null", () => {
  const m = new Map(); const st = { getItem: (k) => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
  const p = createPrefs(st);
  assert.equal(p.lastOffice(), null);
  p.saveLastOffice("cp-b");
  assert.equal(createPrefs(st).lastOffice(), "cp-b");
  m.set("claude-office-last-office", "x".repeat(201));
  assert.equal(p.lastOffice(), null);
});
