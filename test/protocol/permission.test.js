"use strict";
// agents[i].permission: haqiqiy fixture'lar va chegaraviy sintetik ekranlar permission.detectWithId orqali — natija null
// yoki PermissionCore ga mos (prompt ≤ 200, detail ≤ 200, label ≤ 120, options ≤ 9, key 1-9|y|n); simda + since (enricher)
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { detectWithId, createPermissionOps } = require("../../server/runtime/tmux-cpanel/permission");
const { createPermissionEnricher } = require("../../server/permission-wire");
const { createV2 } = require("../../server/protocol/v2");
const { validate, PermissionCore, Agent } = require("./schemas.cjs");
const { fx } = require("./harness");

const FX = path.join(__dirname, "..", "fixtures", "permission");
const conformsOrNull = (p, label) => {
  if (p !== null) assert.deepStrictEqual(validate(PermissionCore, p), [], `${label}: ${JSON.stringify(p).slice(0, 300)}`);
};

test("barcha fixture'lar: detectWithId natijasi null yoki sxemaga mos; kutilgan turlar", () => {
  const types = {};
  for (const f of fs.readdirSync(FX).sort()) {
    const p = detectWithId("%7", fs.readFileSync(path.join(FX, f), "utf8"));
    conformsOrNull(p, f);
    types[f] = p && p.type;
  }
  assert.strictEqual(types["bash-curl.txt"], "tool");
  assert.strictEqual(types["edit.txt"], "tool");
  assert.strictEqual(types["plan.txt"], "plan");
  assert.strictEqual(types["ask-question.txt"], "question");
  assert.strictEqual(types["trust-folder.txt"], "trust");
  assert.strictEqual(types["idle-3opt.txt"], null);
  assert.strictEqual(types["ask-multiselect.txt"], null, "multiSelect — fail closed");
});

test("chegaralar: uzun prompt/detail/label kesiladi (…), truncated:true; 10+ variant yoki 0/takror kalit — null", () => {
  const base = fx("bash-curl.txt");
  const long = detectWithId("%1", base
    .replace("Do you want to proceed?", `Do you want ${"x".repeat(400)}?`)
    .replace(" Bash command", ` Bash command ${"z".repeat(400)}`)
    .replace("1. Yes", `1. Yes ${"y".repeat(400)}`));
  conformsOrNull(long, "uzun");
  assert.strictEqual(Array.from(long.prompt).length, 200);
  assert.ok(long.prompt.endsWith("…") && long.detail.endsWith("…"));
  assert.strictEqual(Array.from(long.options[0].label).length, 120);
  assert.strictEqual(long.truncated, true);
  // ko'p baytli belgilar: chegara code point'da
  const emoji = detectWithId("%1", base.replace("Do you want to proceed?", `Do you want ${"😀".repeat(300)}?`));
  conformsOrNull(emoji, "emoji");
  assert.strictEqual(Array.from(emoji.prompt).length, 200);

  const more = (n) => base.replace("4. No", ["4. No", ...Array.from({ length: n }, (_, i) => `   ${5 + i}. v${i}`)].join("\n"));
  const nine = detectWithId("%1", more(5)); // 1,2,(3 terminal),4..9 — ochiq 8 ta
  conformsOrNull(nine, "9 kalit");
  assert.strictEqual(nine.options.length, 8);
  assert.strictEqual(detectWithId("%1", more(5).replace("   9. v4", "   9. v4\n   1. v5")), null, "10 variant");
  assert.strictEqual(detectWithId("%1", base.replace("1. Yes", "0. Yes")), null, "0 kalit");
  assert.strictEqual(detectWithId("%1", base.replace("2. Yes, and", "1. Yes, and")), null, "takror kalit");
});

test("y/n dialogi: kalitlar y va n", () => {
  const p = detectWithId("%1", "$ rm -i a.txt\nrm: remove regular file 'a.txt'? (y/n)");
  conformsOrNull(p, "y/n");
  assert.deepStrictEqual(p.options.map((o) => o.key), ["y", "n"]);
});

test("enricher: waiting agentga permission qo'shiladi, natijaviy agent (v2 shaklida) Agent sxemasiga mos; boshqalarda maydon yo'q", async () => {
  // F-5a: ichki holatda agent — agentId bilan (pane'siz); v2 simida pane — chekkada (server/protocol/v2.js)
  const pane = (id) => `%${id.slice(2)}`;
  const agent = (agentId, state) => ({ role: "r", agentId, state, when: "", what: "", tokens: { today: 0, total: 0, ctx: 0, helpers: 0, parts: [] }, helpers: [] });
  const st = { agents: [agent("a_1", "waiting"), agent("a_2", "busy"), agent("a_3", "waiting"), { ...agent("a_4", "waiting"), permission: { stale: 1 } }] };
  const caps = { "%1": fx("plan.txt"), "%2": fx("bash-curl.txt"), "%3": fx("after-answer.txt"), "%4": fx("after-deny.txt") };
  // R2c: aniqlash adapterda — ofis tarkibi adapter snapshot'idan (observe), capture soxta; id <-> pane — adapter jadvali o'rnida
  const ops = createPermissionOps({ pollCapture: async (p) => caps[p] });
  ops.observe({ "cp-a": { agents: st.agents.map((a) => ({ pane: pane(a.agentId) })) } });
  const detect = async (office, ids) => {
    const { permissions } = await ops.detectPermission({ office, panes: ids.map(pane) });
    return Object.fromEntries(Object.entries(permissions).map(([p, v]) => [`a_${p.slice(1)}`, v]));
  };
  await createPermissionEnricher({ detect })(st, "cp-a");
  assert.strictEqual(st.agents[0].permission.type, "plan");
  assert.ok(Number.isInteger(st.agents[0].permission.since) && st.agents[0].permission.since > 1e12, "since — epoch ms");
  assert.ok(!("permission" in st.agents[1]), "busy — capture qilinmaydi");
  assert.ok(!("permission" in st.agents[2]));
  assert.ok(!("permission" in st.agents[3]), "eski permission o'chiriladi");
  const v2 = createV2({ localRef: pane, idOfPane: () => null }).state(st);
  for (const a of v2.agents) assert.deepStrictEqual(validate(Agent, a), []);
});
