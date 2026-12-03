// Servis to'xtashini aniqlash: poller enrich har tikda (state, sess) beradi, services[].running true -> false
// o'tishida bitta "error" hodisa. Birinchi ko'rishda to'xtagan, to'xtab turgan yoki butunlay yo'qolgan servis — hodisa emas.
"use strict";

const log = require("./log").createLogger("service-watch");

// onEvents(items) — notifs.add uchun; now() — ms
function createServiceWatcher({ onEvents = () => {}, now = Date.now } = {}) {
  const seen = new Map(); // sess -> Map<name, running>
  let seq = 0;

  function observe(state, sess) {
    const office = typeof sess === "string" ? sess : state && state.sess;
    if (typeof office !== "string" || !office) return [];
    const services = state && Array.isArray(state.services) ? state.services : [];
    const prev = seen.get(office) || new Map();
    const cur = new Map();
    const events = [];
    for (const s of services) {
      if (!s || typeof s.name !== "string" || !s.name || cur.has(s.name)) continue;
      const running = s.running === true;
      cur.set(s.name, running);
      if (prev.get(s.name) === true && !running) {
        const ms = now();
        const ts = ms / 1000; // hook kabi soniyada (kasr)
        events.push({
          id: `srv-${ms}-${office}-${s.name}-${++seq}`, ts, sess: office, office, role: "", service: s.name,
          kind: "error", msg: `${s.name} to'xtadi`, warn: false, key: `${office}:${s.name}:error`,
        });
      }
    }
    seen.set(office, cur);
    if (events.length) onEvents(events);
    return events;
  }

  return { observe };
}

// Poller'ning bitta enrich hook'iga bir nechta (state, sess) funksiyasi: ketma-ket, birining xatosi qolganini to'xtatmaydi
function composeEnrich(fns, { warn = log.warn } = {}) {
  const list = fns.filter((f) => typeof f === "function");
  return async function enrich(state, sess) {
    for (const f of list) {
      try { await f(state, sess); } catch (err) { warn(`enrich ${sess}: ${(err && err.message) || err}`); }
    }
  };
}

module.exports = { createServiceWatcher, composeEnrich };
