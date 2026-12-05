"use strict";
// Xotiradagi soxta AgentRuntime (R2b kontrakt testi va keyingi testlar uchun). Terminalsiz (terminal:false, V6):
// ekran/klaviatura op'lari "unsupported". Ofislar: { <ofis>: { dir, agents: [{role, pane?, state, model, dialog?}], services } }.
// F-5a: agent/servis tashqariga barqaror id bilan (tmux adapteri bilan bir xil formula: ofis + rol / servis nomi), pane
// (berilgan bo'lsa) faqat dunyo ichida qoladi. id oladigan op'lar egalikni tekshiradi: id chaqiruvchi ofisida va
// agent op'lari uchun agent bo'lishi shart, aks holda RuntimeError bad_args (answerPermission — err "pane").
// permissions:true — ruxsat op'lari (R2c): agentdagi `dialog` ({id, type, prompt, detail, options}) — ochiq ko'rinish;
// javob dialogni yopadi va `answered` ga yoziladi. permissions:false (standart) — ruxsat op'lari "unsupported".
const { createRuntime, RuntimeError } = require("../../server/runtime/port");
const { agentIdOf, serviceIdOf, swapKey } = require("../../server/runtime/tmux-cpanel/ids");

function createFakeRuntime({ offices = {}, conversations = {}, terminal = false, permissions = false } = {}) {
  const world = JSON.parse(JSON.stringify(offices));
  const sent = []; // [{id, text}] — sendTask yozuvlari
  const answered = []; // [{office, agentId, id, choice}] — answerPermission yozuvlari
  // id -> {office, kind, item} (dunyo har o'qishda — ofis ochish/yopishdan keyin ham to'g'ri)
  const find = (id) => {
    for (const [office, o] of Object.entries(world)) {
      for (const a of o.agents || []) if (agentIdOf(office, a.role) === id) return { office, kind: "agent", item: a };
      for (const x of o.services || []) if (serviceIdOf(office, x.name) === id) return { office, kind: "service", item: x };
    }
    return null;
  };
  const agentIn = (office, id) => {
    const e = find(id);
    return e && e.office === office && e.kind === "agent" ? e.item : null;
  };
  const need = (op, { office, id }) => {
    const a = agentIn(office, id);
    if (!a) throw new RuntimeError("bad_args", `${op}: id bu ofisga tegishli emas`);
    return a;
  };
  const strip = (o, key, id) => {
    const { pane, ...rest } = swapKey(o, "pane", key, id);
    return rest;
  };
  const permissionOps = {
    detectPermission: async ({ office, agentIds = [] }) => {
      const out = {};
      for (const id of agentIds) {
        const a = agentIn(office, id);
        if (a && a.dialog) out[id] = JSON.parse(JSON.stringify(a.dialog));
      }
      return { permissions: out };
    },
    // xato kodlari tmux adapteri bilan bir xil: begona agent — pane, eskirgan id — stale, variant — choice
    answerPermission: async ({ office, agentId, id, choice, confirm }) => {
      const a = agentIn(office, agentId);
      if (!a) return { ok: false, err: "pane", type: "-", kind: "-" };
      if (!a.dialog || a.dialog.id !== id) return { ok: false, err: "stale", type: "-", kind: "-" };
      const { type } = a.dialog;
      const opt = a.dialog.options.find((o) => o.key === choice);
      if (!opt) return { ok: false, err: "choice", type, kind: "-" };
      if (opt.kind === "allow_always" && confirm !== "always") return { ok: false, err: "choice", type, kind: opt.kind };
      delete a.dialog;
      a.state = "busy";
      answered.push({ office, agentId, id, choice });
      return { ok: true, type, kind: opt.kind };
    },
  };
  const { runtime, emit } = createRuntime({
    capabilities: { mirror: terminal, input: terminal, permissions, services: true, branch: false, terminal,
      task: true, model: true, open: true, close: true, convos: true },
    ops: {
      listOffices: async () => ({ offices: Object.keys(world) }),
      snapshot: async ({ offices: list = [] }) => ({
        offices: Object.fromEntries(list.map((s) => [s, world[s]
          ? {
            agents: world[s].agents.map(({ dialog, ...a }) => strip(a, "agentId", agentIdOf(s, a.role))),
            dir: world[s].dir || "",
            services: (world[s].services || []).map((x) => strip(x, "serviceId", serviceIdOf(s, x.name))),
          }
          : null])),
      }),
      resolve: async ({ id }) => {
        const e = find(id);
        return e ? { office: e.office, kind: e.kind } : { office: null, kind: null };
      },
      agentStatus: async (args) => {
        const a = need("agentStatus", args);
        return { running: a.state !== "off", launchable: a.state === "off" };
      },
      agentInfo: async (args) => ({ role: need("agentInfo", args).role, launch: true }),
      wake: async (args) => {
        need("wake", args).state = "idle";
        return {};
      },
      sendTask: async (args) => {
        need("sendTask", args).state = "busy";
        sent.push({ id: args.id, text: String(args.text) });
        return {};
      },
      setModel: async (args) => {
        need("setModel", args).model = String(args.model);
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
