"use strict";
// Testlar uchun soxta klient va kutish yordamchilari
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fakeClient({ guest = false, v = 1 } = {}) {
  const sent = [];
  return {
    ws: { readyState: 1, send: (s) => sent.push(s) },
    office: null, v, visible: true, guest, mirror: null, sent,
    msgs: (t) => sent.map((s) => JSON.parse(s)).filter((m) => !t || m.t === t),
    send(obj) { sent.push(JSON.stringify(obj)); },
  };
}

// F-5a: router testlari uchun soxta id jadvali. states — { <ofis>: {agents: [{pane}], services: [{pane}]} };
// agent pane "%N" -> id "a_N", servis -> "s_N". runtime — faqat `resolve` op'i; legacy — legacyPaneMap (v2 chekkasi)
function fakeRefs(states) {
  const byId = new Map();
  const add = (office, list, kind, pre) => {
    for (const x of list || []) if (x && x.pane) byId.set(pre + x.pane.slice(1), { office, kind, pane: x.pane });
  };
  for (const [office, st] of Object.entries(states)) {
    add(office, st.agents, "agent", "a_");
    add(office, st.services, "service", "s_");
  }
  // capabilities — tmux adapteri kabi hammasi bor (egasi caps'i to'liq; policy.js)
  const runtime = {
    capabilities: Object.fromEntries(require("../../server/runtime/port").CAPABILITIES.map((k) => [k, true])),
    call: async (op, { id } = {}) => {
      if (op !== "resolve") throw new Error(`fakeRefs: ${op}`);
      const e = byId.get(id);
      return e ? { office: e.office, kind: e.kind } : { office: null, kind: null };
    },
  };
  const legacy = {
    localRef: (id) => (byId.get(id) || {}).pane || null,
    idOfPane: (office, pane) => {
      for (const [id, e] of byId) if (e.office === office && e.pane === pane) return id;
      return null;
    },
  };
  // pane -> id (testdagi kutilgan qiymatlar uchun)
  const id = (pane) => {
    for (const [k, e] of byId) if (e.pane === pane) return k;
    return null;
  };
  return { runtime, legacy, id, byId };
}

module.exports = { sleep, fakeClient, fakeRefs };
