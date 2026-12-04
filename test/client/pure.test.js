// format, roles, labels (sof funksiyalar), demo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fmtTok, officeName } from "../../public/src/core/format.js";
import { colorOf, DEFAULT_COLOR } from "../../public/src/core/roles.js";
import { bubbleOf, labelState, lodOf, toolOf, toolName, shortRole, shortRoleParts } from "../../public/src/ui/labels.js";   // DOM'siz import bo'lishi kerak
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


// ---------- labels: shortRole / toolOf / bubbleOf ----------

test("shortRole: lug'at, -N saqlanadi, noma'lum rol", () => {
  assert.equal(shortRole("backend-developer-2"), "backend-2");
  assert.equal(shortRole("frontend-developer"), "frontend");
  assert.equal(shortRole("qa-engineer"), "QA");
  assert.equal(shortRole("project-manager"), "PM");
  assert.equal(shortRole("technical-artist-2"), "artist-2");
  assert.equal(shortRole("team-lead"), "team-lead");
  assert.equal(shortRole("data-scientist-engineer-3"), "data-scientist-3");      // lug'atda yo'q → suffiks olinadi
  assert.equal(shortRole("developer"), "developer");                            // bo'sh qolmaydi
  assert.equal(shortRole("42"), "42");
  assert.deepEqual(shortRoleParts("very-long-unknown-role-name-engineer-12"), ["very-long-unknown-role-name", "-12"]);   // -N alohida span
});

test("toolOf: faqat vosita nomi — yo'l/argument hech qachon", () => {
  assert.equal(toolOf("Bash cd /home/everlast/Desktop/claude-office && ls"), "Bash");
  assert.equal(toolOf("Bash cd /home/x"), "Bash");
  assert.equal(toolOf("Edit src/stock/sync.ts"), "Edit");
  assert.equal(toolOf("Agent coder implement x"), "Agent · coder");
  assert.equal(toolOf("Task /etc/passwd"), "Task");                               // subagent turi emas → faqat vosita
  assert.equal(toolOf("mcp__gitlab__get_branch main"), "MCP");
  assert.equal(toolOf("SendMessage claude-office-qa"), "SendMessage");
  assert.equal(toolOf("/home/everlast/x"), "ishlayapti");
  assert.equal(toolOf("~/x"), "ishlayapti");
  assert.equal(toolOf("hamkasbdan xabar"), "ishlayapti");
  assert.equal(toolOf(undefined), "ishlayapti");
  assert.equal(toolName("~/x"), "");
  for (const w of ["Bash cd /home/x", "Read ~/.ssh/id", "Agent ../x y", "Grep -r foo ."]) assert.ok(!/[/~]|\.|\s-/.test(toolOf(w)), w);
});

test("bubbleOf: busy — vaqt va vosita, yordamchilar soni", () => {
  assert.deepEqual(bubbleOf({ state: "busy", when: "4m", what: "Agent coder" }), { kind: "busy", time: "4m", text: "Agent · coder" });
  assert.deepEqual(bubbleOf({ state: "busy", when: "2m", what: "Bash cd /home/everlast/Desktop/claude-office" }), { kind: "busy", time: "2m", text: "Bash" });
  assert.equal(bubbleOf({ state: "busy", what: "Agent coder", helpers: [{}, {}] }).text, "Agent · coder +2");
  assert.deepEqual(bubbleOf({ state: "busy" }), { kind: "busy", time: "", text: "ishlayapti" });
});

test("bubbleOf: waiting — qisqa pufak, faoliyatdan ustun", () => {
  assert.deepEqual(bubbleOf({ state: "waiting", what: "Bash npm i" }), { kind: "waiting", time: "", text: "⚠ Bash" });
  assert.deepEqual(bubbleOf({ state: "waiting", what: "/etc/x" }), { kind: "waiting", time: "", text: "ruxsat kutyapti" });
  assert.equal(bubbleOf({ state: "waiting" }, { talkTo: "qa" }).kind, "waiting");
});

test("bubbleOf: off va idle — pufak yo'q", () => {
  assert.equal(bubbleOf({ state: "off" }).kind, null);
  assert.equal(bubbleOf({ state: "off" }, { talkTo: "qa" }).kind, null);
  assert.equal(bubbleOf({ state: "idle", when: "5m" }).kind, null);
  assert.equal(bubbleOf({ state: "idle" }, { doing: "pong" }).kind, null);
});

test("bubbleOf: talk — yurish, gaplashish, tinglash", () => {
  assert.deepEqual(bubbleOf({ state: "busy" }, { talkTo: "qa", walking: true }), { kind: "talk", time: "", text: "qa yoniga…" });
  assert.equal(bubbleOf({ state: "idle" }, { talkTo: "qa" }).text, "qa bilan gaplashyapti");
  assert.equal(bubbleOf({ state: "idle" }, { listenTo: "pm" }).text, "pmni tinglayapti");
});

test("labelState, lodOf", () => {
  assert.equal(labelState({ state: "busy" }, { talkTo: "qa" }), "talk");
  assert.equal(labelState({ state: "waiting" }, { talkTo: "qa" }), "waiting");
  assert.equal(labelState({ state: "off" }, { listenTo: "qa" }), "off");
  assert.equal(labelState({ state: "idle" }), "idle");
  // eski sahna (homeZoom yo'q) — absolyut chegaralar
  assert.equal(lodOf(0.5), 1);
  assert.equal(lodOf(1), 2);
  assert.equal(lodOf(1.6), 2);
  assert.equal(lodOf(2), 3);
  // yangi sahna: nisbiy r = zoom / homeZoom; Home = LOD-2 (DS §7.5)
  assert.equal(lodOf(0.84, 0.84), 2);
  assert.equal(lodOf(0.6, 0.84), 1);     // r ≈ 0.71
  assert.equal(lodOf(0.63, 0.84), 2);    // r = 0.75
  assert.equal(lodOf(1.26, 0.84), 2);    // r = 1.5
  assert.equal(lodOf(1.3, 0.84), 3);
});

// ---------- demo ----------

test("demoOffice: deterministik va kirishni o'zgartirmaydi", () => {
  const input = {
    sess: "cp-a",
    agents: Array.from({ length: 12 }, (_, i) => ({ role: `r${i}`, agentId: `id${i}`, state: "idle" })),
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
