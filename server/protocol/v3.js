// WS protokoli v3 chekkasi (docs/protocol-v3.md §3, §6.4): simda agent — `agentId`, servis — `serviceId`, `pane` yo'q.
// Ichki model ham id bilan, shuning uchun tarjima deyarli yo'q: holat o'zicha ketadi, screen/permission-result klient
// yuborgan id'ni qaytaradi (echo), err "pane" -> "agent" (§7-3). v2.js bilan bir xil interfeys (ws.js va poller
// client.v bo'yicha tanlaydi); v3 bilan bog'liq kirish qoidalari (aynan bitta id) ham shu yerda.
"use strict";

const { ERR_RUNTIME } = require("../runtime/port");

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/; // server/ws-validate.js ID_RE bilan bir xil
const REF_TYPES = new Set(["watch", "fit", "scroll", "input"]); // agentId yoki serviceId — aynan bittasi
const MAX_KEYS = 8; // klient boshiga eslab qolinadigan id -> kalit (screen echo uchun)

const echo = (x) => (typeof x === "string" && x.length <= 64 ? x : null);
const nonEmpty = (x) => typeof x === "string" && x !== "";
// obyekt nusxasi `pane` kalitisiz (mehmon guestView'idagi bo'sh pane va eski shakldagi holat uchun)
const noPane = (o) => {
  if (!o || typeof o !== "object" || !("pane" in o)) return o;
  const { pane, ...rest } = o;
  return rest;
};

function createV3() {
  // Klient kadri qaysi kalit bilan (agentId|serviceId) qaysi id'ni so'ragani — screen javobida o'sha kalit qaytadi
  const keyOf = (client, id) => (client && client.refKeys && client.refKeys.get(id)) || "agentId";

  return {
    version: 3,
    refField: "agentId", // answer_permission'da havola maydoni (PERM_FIELD_ERR kaliti)
    state(st) {
      if (!st || typeof st !== "object") return st;
      const out = { ...st };
      if (Array.isArray(st.agents)) out.agents = st.agents.map(noPane);
      if (Array.isArray(st.services)) out.services = st.services.map(noPane);
      return out;
    },
    // Kadr havolasi: watch/fit/scroll/input — agentId yoki serviceId (bittasi), task/model/answer_permission — agentId
    ref(m) {
      if (!m) return null;
      if (REF_TYPES.has(m.t)) return nonEmpty(m.agentId) ? m.agentId : nonEmpty(m.serviceId) ? m.serviceId : null;
      return nonEmpty(m.agentId) ? m.agentId : null;
    },
    // Ikkala id ham berilgan kadr — jim tashlanadi (§7-1)
    conflict: (m) => !!m && REF_TYPES.has(m.t) && nonEmpty(m.agentId) && nonEmpty(m.serviceId),
    // Kutilgan tur: serviceId — servis, agentId — agent (boshqa turdagi id rad etiladi)
    kindOf: (m) => (m && nonEmpty(m.serviceId) && !nonEmpty(m.agentId) ? "service" : "agent"),
    // id simdan to'g'ridan-to'g'ri (egalik — authorizeAgent va runtime'da); others kerak emas — resolve().office
    target(m) {
      return this.ref(m);
    },
    // watch: qaysi kalit bilan so'ralgani eslab qolinadi (screen echo)
    remember(client, m, id) {
      if (!client || !id) return;
      if (!client.refKeys) client.refKeys = new Map();
      client.refKeys.delete(id);
      client.refKeys.set(id, nonEmpty(m.serviceId) && !nonEmpty(m.agentId) ? "serviceId" : "agentId");
      while (client.refKeys.size > MAX_KEYS) client.refKeys.delete(client.refKeys.keys().next().value);
    },
    screen(msg, client) {
      const { t, target, ...rest } = msg;
      return typeof target === "string" && target ? { t, [keyOf(client, target)]: target, ...rest } : null;
    },
    permissionResult(m, r) {
      const out = { t: "permission-result", ok: !!r.ok, agentId: echo(m.agentId), id: echo(m.id), choice: echo(m.choice) };
      if (!out.ok) out.err = r.err === "pane" ? "agent" : r.err || ERR_RUNTIME;
      return out;
    },
    logRef: (m) => `agent=${ID_RE.test(echo(m && m.agentId) || "") ? m.agentId : "-"}`,
    // Bildirishnoma: hook yozuvidagi pane o'rnida agentId (sess+role) yoki serviceId (sess+service), key o'zgarmaydi.
    // refOf(sess, kind, name) -> id | null; topilmasa id maydoni bo'lmaydi (sess va role baribir bor)
    notif(n, refOf) {
      if (!n || typeof n !== "object") return n;
      const svc = typeof n.service === "string" && n.service;
      const id = typeof n.sess === "string" && n.sess
        ? svc ? refOf(n.sess, "service", n.service) : typeof n.role === "string" && n.role ? refOf(n.sess, "agent", n.role) : null
        : null;
      const key = svc ? "serviceId" : "agentId";
      const out = {};
      for (const [k, v] of Object.entries(n)) {
        if (k === "pane") { if (id) out[key] = id; } else out[k] = v;
      }
      if (id && !(key in out)) out[key] = id;
      return out;
    },
  };
}

module.exports = { createV3, noPane };
