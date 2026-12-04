"use strict";
// Xotiradagi soxta AgentRuntime (R2b kontrakt testi va keyingi testlar uchun). Terminalsiz (terminal:false, V6):
// ekran/klaviatura op'lari "unsupported". Ofislar: { <ofis>: { dir, agents: [{role, pane, state, model, dialog?}], services } }.
// permissions:true — ruxsat op'lari (R2c): agentdagi `dialog` ({id, type, prompt, detail, options}) — ochiq ko'rinish;
// javob dialogni yopadi va `answered` ga yoziladi. permissions:false (standart) — ruxsat op'lari "unsupported".
const { createRuntime } = require("../../server/runtime/port");

function createFakeRuntime({ offices = {}, conversations = {}, terminal = false, permissions = false } = {}) {
  const world = JSON.parse(JSON.stringify(offices));
  const sent = []; // [{pane, text}] — sendTask yozuvlari
  const answered = []; // [{office, pane, id, choice}] — answerPermission yozuvlari
  const agentIn = (office, pane) => (world[office] ? world[office].agents.find((a) => a.pane === pane) || null : null);
  const permissionOps = {
    detectPermission: async ({ office, panes = [] }) => {
      const out = {};
      for (const p of panes) {
        const a = agentIn(office, p);
        if (a && a.dialog) out[p] = JSON.parse(JSON.stringify(a.dialog));
      }
      return { permissions: out };
    },
    // xato kodlari tmux adapteri bilan bir xil: begona pane — pane, eskirgan id — stale, variant — choice
    answerPermission: async ({ office, pane, id, choice, confirm }) => {
      const a = agentIn(office, pane);
      if (!a) return { ok: false, err: "pane", type: "-", kind: "-" };
      if (!a.dialog || a.dialog.id !== id) return { ok: false, err: "stale", type: "-", kind: "-" };
      const { type } = a.dialog;
      const opt = a.dialog.options.find((o) => o.key === choice);
      if (!opt) return { ok: false, err: "choice", type, kind: "-" };
      if (opt.kind === "allow_always" && confirm !== "always") return { ok: false, err: "choice", type, kind: opt.kind };
      delete a.dialog;
      a.state = "busy";
      answered.push({ office, pane, id, choice });
      return { ok: true, type, kind: opt.kind };
    },
  };
  const agentOf = (pane) => Object.values(world).flatMap((o) => o.agents).find((a) => a.pane === pane) || null;
  const need = (pane) => {
    const a = agentOf(pane);
    if (!a) throw new Error("agent topilmadi");
    return a;
  };
  const { runtime, emit } = createRuntime({
    capabilities: { mirror: terminal, input: terminal, permissions, services: true, branch: false, terminal,
      task: true, model: true, open: true, close: true, convos: true },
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
      ...(permissions ? permissionOps : {}),
    },
  });
  return Object.assign(runtime, { world, sent, answered, emit });
}

module.exports = { createFakeRuntime };
