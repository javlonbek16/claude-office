// Barqaror agent/servis id'lari (docs/protocol-v3.md §6.1): agentId = "a_" + sha256(office + "\0" + role) dan 16 hex,
// serviceId = "s_" + sha256(office + "\0srv:" + name) dan 16 hex. tmux pane (%N) faqat shu adapter ichida qoladi:
// har snapshot'da ofis bo'yicha id -> {office, kind, pane} jadvali qayta quriladi, port natijasida pane yo'q.
// Kolliziya (bir xil id ikki marta) — birinchisi qoladi, ikkinchisi tashlanadi va warn (id boshiga bir marta).
// Eskirgan natijalar: har listOffices/snapshot chaqiruvi boshlanishida tartib raqami (seq) oladi. Kech kelgan
// listOffices (masalan timeout'dan keyin) o'zidan keyin boshlangan snapshot ko'rgan yangi ofisni unutmaydi; kech kelgan
// snapshot o'zidan keyin boshlangan listOffices unutgan (yopilgan) ofisni qayta tiriltirmaydi.
"use strict";

const crypto = require("crypto");

const ID_RE = /^[as]_[0-9a-f]{16}$/;
const MAX_GONE = 256;
const hex16 = (s) => crypto.createHash("sha256").update(s).digest("hex").slice(0, 16);
const agentIdOf = (office, role) => "a_" + hex16(`${office}\0${role}`);
const serviceIdOf = (office, name) => "s_" + hex16(`${office}\0srv:${name}`);

// Obyekt nusxasi: `from` kaliti o'sha joyda `to` = val bo'ladi (maydonlar tartibi saqlanadi)
function swapKey(o, from, to, val) {
  const out = {};
  for (const [k, v] of Object.entries(o)) {
    if (k === from) out[to] = val;
    else out[k] = v;
  }
  if (!(from in o)) out[to] = val;
  return out;
}

function createIdRegistry({ warn = () => {} } = {}) {
  const byId = new Map();     // id -> { office, kind, pane }
  const offices = new Map();  // ofis -> { seq, panes: Map<pane, id>, agents: pane[], services: pane[] }
  const goneAt = new Map();   // unutilgan ofis -> listOffices seq
  const warned = new Set();

  function drop(office) {
    const o = offices.get(office);
    if (!o) return;
    for (const id of o.panes.values()) if (byId.get(id) && byId.get(id).office === office) byId.delete(id);
    offices.delete(office);
  }

  // snap: { <ofis>: {agents: [{role, pane, ...}], dir, services: [{name, pane, ...}]} | null } (state.snapshot natijasi).
  // Natija: { offices } — port uchun (pane o'rnida agentId/serviceId), { accepted } — qabul qilingan ofislar pane'li
  // ko'rinishda (ruxsat keshi uchun). null yoki yaroqsiz ofis — oxirgi jadval saqlanadi (poller kabi)
  function observe(snap, seq) {
    const out = {};
    const accepted = {};
    for (const [office, o] of Object.entries(snap || {})) {
      if (!o || !Array.isArray(o.agents) || (goneAt.get(office) || 0) > seq) {
        out[office] = null;
        continue;
      }
      drop(office);
      const entry = { seq, panes: new Map(), agents: [], services: [] };
      const add = (id, kind, pane) => {
        if (byId.has(id)) {
          if (!warned.has(id)) warn(`runtime: id kolliziyasi ${id} (${office}) — ikkinchisi tashlandi`);
          warned.add(id);
          return false;
        }
        byId.set(id, { office, kind, pane });
        if (typeof pane === "string" && pane) entry.panes.set(pane, id);
        entry[kind === "agent" ? "agents" : "services"].push(pane);
        return true;
      };
      const agents = [], services = [], rawAgents = [], rawServices = [];
      for (const a of o.agents) {
        if (!a || typeof a !== "object") continue;
        const id = agentIdOf(office, String(a.role == null ? "" : a.role));
        if (!add(id, "agent", a.pane)) continue;
        agents.push(swapKey(a, "pane", "agentId", id));
        rawAgents.push(a);
      }
      for (const x of Array.isArray(o.services) ? o.services : []) {
        if (!x || typeof x !== "object") continue;
        const id = serviceIdOf(office, String(x.name == null ? "" : x.name));
        if (!add(id, "service", x.pane)) continue;
        services.push(swapKey(x, "pane", "serviceId", id));
        rawServices.push(x);
      }
      offices.set(office, entry);
      goneAt.delete(office);
      out[office] = { ...o, agents, services };
      accepted[office] = { ...o, agents: rawAgents, services: rawServices };
    }
    return { offices: out, accepted };
  }

  // listOffices natijasi (null — xato, hech narsa o'zgarmaydi): ro'yxatda yo'q ofis unutiladi (tmux qayta ishga tushib
  // %N qayta ishlatilsa, begona pane eski ofisniki bo'lib qolmasin) — agar uni shu ro'yxatdan keyin boshlangan
  // snapshot ko'rmagan bo'lsa
  function forget(list, seq) {
    if (!Array.isArray(list)) return;
    for (const office of [...offices.keys()]) {
      if (list.includes(office) || offices.get(office).seq > seq) continue;
      drop(office);
      goneAt.set(office, seq);
      if (goneAt.size > MAX_GONE) goneAt.delete(goneAt.keys().next().value);
    }
    // kech kelgan ro'yxat yangiroq tombstone'ni o'chirmasin (security F-5a nit)
    for (const office of list) if ((goneAt.get(office) || 0) <= seq) goneAt.delete(office);
  }

  const entry = (id) => (typeof id === "string" && byId.get(id)) || null;

  // Ofis tarkibi isOfficePane shaklida ({agents: [{pane}], services: [{pane}]}); noma'lum ofis — null
  function members(office) {
    const o = offices.get(office);
    return o ? { agents: o.agents.map((pane) => ({ pane })), services: o.services.map((pane) => ({ pane })) } : null;
  }

  return {
    observe, forget, entry, members,
    resolve: (id) => {
      const e = entry(id);
      return e ? { office: e.office, kind: e.kind } : null;
    },
    idOfPane: (office, pane) => {
      const o = typeof office === "string" ? offices.get(office) : null;
      return (o && typeof pane === "string" && o.panes.get(pane)) || null;
    },
    known: () => [...offices.keys()],
  };
}

module.exports = { createIdRegistry, agentIdOf, serviceIdOf, swapKey, ID_RE };
