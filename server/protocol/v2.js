// WS protokoli v2 chekkasi (docs/protocol-v3.md §6.4): server ichida agent/servis — barqaror id (agentId/serviceId),
// v2 simida — tmux `pane`. Tarjima faqat shu yerda: chiquvchi kadrlarda `pane := legacy.localRef(id)`, kiruvchi v2
// `pane` -> `legacy.idOfPane(office, pane)`, keyin umumiy (id bilan ishlaydigan) handler. ws.js va state-poller pane'ni
// faqat shu modul orqali ko'radi. legacy — in-process runtime'ning legacyPaneMap'i (port kontraktidan tashqari);
// berilmasa kiruvchi pane hech qanday id'ga aylanmaydi (amal rad etiladi), chiquvchi id — bo'sh pane.
// v3.js shu interfeysni takrorlaydi: state, screen, permissionResult, ref, target, logRef, conflict, kindOf, remember,
// notif, refField.
"use strict";

const { ERR_RUNTIME } = require("../runtime/port");

const PANE_RE = /^%\d+$/;

// permission-result'da klientga qaytariladigan qiymat: faqat qisqa satr (klient yuborganining o'zi — echo)
const echo = (x) => (typeof x === "string" && x.length <= 64 ? x : null);

function createV2(legacy = null) {
  const localRef = (id) => {
    if (!legacy || typeof id !== "string" || !id) return null;
    const p = legacy.localRef(id);
    return typeof p === "string" ? p : null;
  };
  // ichki obyekt -> v2: `key` (agentId/serviceId) o'sha joyda `pane` bo'ladi, maydonlar tartibi saqlanadi.
  // id'siz obyekt (eski shakldagi holat) o'zgarmaydi
  const withPane = (o, key) => {
    if (!o || typeof o !== "object" || !(key in o)) return o;
    const out = {};
    for (const [k, v] of Object.entries(o)) {
      if (k === key) out.pane = localRef(v) || "";
      else out[k] = v;
    }
    return out;
  };

  return {
    version: 2,
    refField: "pane", // answer_permission'da havola maydoni
    conflict: () => false,
    kindOf: () => null, // v2: pane turi kadrdan ko'rinmaydi (agentsOnly alohida)
    remember() {},
    notif: (n) => n, // hook yozuvi o'z pane'i bilan (v2 shakli)
    // Ofis holati (state.office): agents[i].agentId / services[i].serviceId -> pane
    state(st) {
      if (!st || typeof st !== "object") return st;
      const out = { ...st };
      if (Array.isArray(st.agents)) out.agents = st.agents.map((a) => withPane(a, "agentId"));
      if (Array.isArray(st.services)) out.services = st.services.map((x) => withPane(x, "serviceId"));
      return out;
    },
    // Ko'zgu kadri {t:"screen", target, ...} -> {t:"screen", pane, ...}; pane topilmasa (id unutilgan) — null (yuborilmaydi)
    screen(msg) {
      const { t, target, ...rest } = msg;
      const pane = localRef(target);
      return pane ? { t, pane, ...rest } : null;
    },
    // Kadrdagi agent/servis havolasi (klient yuborganicha, log uchun): v2 — pane satri yoki null
    ref: (m) => (m && typeof m.pane === "string" && m.pane ? m.pane : null),
    // Kiruvchi v2 kadri -> ichki id: avval klient ofisida, others berilsa (qayta ulanish qoidasi) boshqa ofislarda ham
    target(m, office, others = null) {
      const p = m && typeof m.pane === "string" ? m.pane : "";
      if (!legacy || !p) return null;
      let id = office ? legacy.idOfPane(office, p) : null;
      if (!id && others) {
        for (const o of others) {
          if (o !== office && (id = legacy.idOfPane(o, p))) break;
        }
      }
      return id || null;
    },
    // permission-result: klient yuborgan pane/id/choice qaytadi (echo)
    permissionResult(m, r) {
      const out = { t: "permission-result", ok: !!r.ok, pane: echo(m.pane), id: echo(m.id), choice: echo(m.choice) };
      if (!out.ok) out.err = r.err || ERR_RUNTIME;
      return out;
    },
    // Rad etilgan answer_permission logi uchun: `pane=<%N>|-` (pane matni emas, faqat id shakli)
    logRef: (m) => `pane=${PANE_RE.test(echo(m && m.pane) || "") ? m.pane : "-"}`,
  };
}

module.exports = { createV2, echo };
