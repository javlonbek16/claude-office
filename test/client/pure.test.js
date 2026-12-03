// format, roles, labels (sof funksiyalar), demo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fmtTok, officeName } from "../../public/src/core/format.js";
import { colorOf, DEFAULT_COLOR } from "../../public/src/core/roles.js";
import { bubbleOf, tagSmall } from "../../public/src/ui/labels.js";   // DOM'siz import bo'lishi kerak
import { demoOffice } from "../../public/src/core/demo.js";

// ---------- format ----------

test("fmtTok", () => {
  assert.equal(fmtTok(0), "0");
  assert.equal(fmtTok(undefined), "0");
  assert.equal(fmtTok(999), "999");
  assert.equal(fmtTok(1000), "1k");
  assert.equal(fmtTok(45600), "46k");
  assert.equal(fmtTok(1234567), "1.2M");
});

test("officeName", () => {
  assert.equal(officeName("cp-warehouse"), "warehouse");
  assert.equal(officeName("main"), "main");
  assert.equal(officeName(null), "");
  assert.equal(officeName("x-cp-y"), "x-cp-y");
});

// ---------- roles ----------

test("colorOf: ma'lum tmux rang → hex, noma'lum → #8899aa", () => {
  assert.equal(colorOf({ color: "yellow" }), "#e5c07b");
  assert.equal(colorOf({ color: "colour141" }), "#b48ead");
  assert.equal(colorOf({ color: "chartreuse" }), "#8899aa");
  assert.equal(colorOf({}), "#8899aa");
  assert.equal(colorOf(null), "#8899aa");
  assert.equal(DEFAULT_COLOR, "#8899aa");
});

// ---------- labels: bubbleOf / tagSmall ----------

test("bubbleOf: busy", () => {
  assert.deepEqual(bubbleOf({ state: "busy", when: "4m", what: "Agent coder" }), { text: "4m · Agent coder", cls: "l3-bubble" });
  assert.deepEqual(bubbleOf({ state: "busy" }), { text: "ishlayapti…", cls: "l3-bubble" });
});

test("bubbleOf: waiting", () => {
  assert.deepEqual(bubbleOf({ state: "waiting", what: "Bash — ruxsat?" }), { text: "⚠ Bash — ruxsat?", cls: "l3-bubble warn" });
  assert.deepEqual(bubbleOf({ state: "waiting" }), { text: "⚠ sizni kutyapti", cls: "l3-bubble warn" });
});

test("bubbleOf: off (talkTo ham e'tiborsiz)", () => {
  const off = { text: "", cls: "l3-bubble off" };   // pufakcha ko'rsatilmaydi
  assert.deepEqual(bubbleOf({ state: "off" }), off);
  assert.deepEqual(bubbleOf({ state: "off" }, { talkTo: "qa" }), off);
  assert.deepEqual(bubbleOf({ state: "off" }, { listenTo: "qa" }), off);
});

test("bubbleOf: idle va faoliyatlar", () => {
  assert.deepEqual(bubbleOf({ state: "idle", when: "5m" }), { text: "☕ tayyor · 5m", cls: "l3-bubble idle" });
  assert.deepEqual(bubbleOf({ state: "idle" }, null), { text: "☕ tayyor", cls: "l3-bubble idle" });
  assert.equal(bubbleOf({ state: "idle" }, { doing: "game", game: "shaxmat" }).text, "🎮 shaxmat");
  assert.equal(bubbleOf({ state: "idle" }, { doing: "game" }).text, "🎮 o'yin");
  assert.equal(bubbleOf({ state: "idle" }, { doing: "pong" }).text, "🏓 ping-pong");
  assert.equal(bubbleOf({ state: "idle" }, { doing: "console", game: "tetris" }).text, "🎮 tetris");
  assert.equal(bubbleOf({ state: "idle" }, { doing: "console" }).text, "🎮 ");
});

test("bubbleOf: talkTo — yurish va gaplashish", () => {
  assert.deepEqual(bubbleOf({ state: "idle" }, { talkTo: "qa", walking: true }), { text: "🚶 qa yoniga…", cls: "l3-bubble talk" });
  assert.deepEqual(bubbleOf({ state: "busy", what: "x" }, { talkTo: "qa" }), { text: "💬 qa bilan gaplashyapti", cls: "l3-bubble talk" });
});

test("bubbleOf: listenTo", () => {
  assert.deepEqual(bubbleOf({ state: "idle" }, { listenTo: "lead" }), { text: "👂 leadni tinglayapti", cls: "l3-bubble talk" });
  // talkTo ustun
  assert.equal(bubbleOf({ state: "idle" }, { talkTo: "qa", listenTo: "lead" }).text, "💬 qa bilan gaplashyapti");
});

test("tagSmall", () => {
  assert.equal(tagSmall({ model: "opus", tokens: { today: 45600 } }), "opus · 46k");
  assert.equal(tagSmall({ model: "opus", tokens: { today: 0 } }), "opus");
  assert.equal(tagSmall({ model: "sonnet" }), "sonnet");
  assert.equal(tagSmall({ tokens: { today: 1234567 } }), " · 1.2M");
  assert.equal(tagSmall({}), "");
});

// ---------- demo ----------

test("demoOffice: deterministik va kirishni o'zgartirmaydi", () => {
  const input = {
    sess: "cp-a",
    agents: Array.from({ length: 12 }, (_, i) => ({ role: `r${i}`, pane: `%${i}`, state: "idle" })),
    services: [],
  };
  const snapshot = structuredClone(input);
  const a = demoOffice(input);
  const b = demoOffice(input);
  assert.deepEqual(a, b);
  assert.deepEqual(input, snapshot);
  assert.notEqual(a, input);
  assert.equal(a.agents.length, 12);
  assert.equal(a.sess, "cp-a");
  assert.equal(a.services.length, 3);   // bo'sh bo'lsa demo servislar
  assert.equal(a.agents[5].state, "waiting");
});

test("demoOffice: mavjud servislar saqlanadi", () => {
  const services = [{ name: "api", running: true }];
  const out = demoOffice({ sess: "cp-a", agents: [], services });
  assert.deepEqual(out.services, services);
});
