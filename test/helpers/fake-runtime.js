"use strict";
// Xotiradagi soxta AgentRuntime (R2b kontrakt testi va keyingi testlar uchun). Terminalsiz (terminal:false, V6):
// ekran/klaviatura op'lari "unsupported". Ofislar: { <ofis>: { dir, agents: [{role, pane, state, model}], services } }.
const { createRuntime } = require("../../server/runtime/port");

function createFakeRuntime({ offices = {}, conversations = {}, terminal = false } = {}) {
  const world = JSON.parse(JSON.stringify(offices));
  const sent = []; // [{pane, text}] — sendTask yozuvlari
  const agentOf = (pane) => Object.values(world).flatMap((o) => o.agents).find((a) => a.pane === pane) || null;
  const need = (pane) => {
    const a = agentOf(pane);
    if (!a) throw new Error("agent topilmadi");
    return a;
  };
  const { runtime, emit } = createRuntime({
    capabilities: { mirror: terminal, input: terminal, permissions: false, services: true, branch: false, terminal },
    ops: {
      listOffices: async () => ({ offices: Object.keys(world) }),
      snapshot: async ({ offices: list = [] }) => ({
        offices: Object.fromEntries(list.map((s) => [s, world[s]
          ? { agents: world[s].agents.map((a) => ({ ...a })), dir: world[s].dir || "", services: (world[s].services || []).map((x) => ({ ...x })) }
          : null])),
      }),
      agentStatus: async ({ pane }) => {
        const a = need(pane);
        return { running: a.state !== "off", launchable: a.state === "off" };
      },
      agentInfo: async ({ pane }) => ({ role: need(pane).role, launch: true }),
      wake: async ({ pane }) => {
        need(pane).state = "idle";
        return {};
      },
      sendTask: async ({ pane, text }) => {
        need(pane).state = "busy";
        sent.push({ pane, text: String(text) });
        return {};
      },
      setModel: async ({ pane, model }) => {
        need(pane).model = String(model);
        return { ok: true };
      },
      openOffice: async ({ dir }) => {
        const office = `cp-${String(dir).split("/").filter(Boolean).pop() || "x"}`;
        world[office] ||= { dir, agents: [], services: [] };
        return { ok: true, err: "", office };
      },
      closeOffice: async ({ office }) => {
        if (!world[office]) return { ok: false, err: "unknown" };
        delete world[office];
        return { ok: true };
      },
      listConversations: async ({ dir }) => ({ list: (conversations[dir] || []).map((c) => ({ ...c })) }),
    },
  });
  return Object.assign(runtime, { world, sent, emit });
}

module.exports = { createFakeRuntime };
