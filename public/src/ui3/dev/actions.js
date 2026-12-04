// Harness uchun soxta actions: nomlar va imzolar stage2 core/actions.js @62ba2cb bilan bir xil.
// Server javoblari shu yerda taqlid qilinadi (store.set — ws.js o'rnida). Har chaqiruv jurnalga yoziladi.
import { officeFor, guestView } from "./fixtures.js";
import { can, targetOf } from "../../core/store.js";

const later = (fn) => Promise.resolve().then(fn);

export function createMockActions({ store, bus, ws, scene, log = () => {} }) {
  let taskHist = [];
  let pendingOpen = null;
  const office = () => store.get().office;
  const patchAgent = (match, fn) => {
    const o = office();
    if (!o) return;
    store.set({ office: { ...o, agents: o.agents.map((a) => (match(a) ? fn(a) : a)) } });
  };
  let A = null;   // jurnalli nusxa (ichki chaqiruvlar ham jurnalga tushadi)
  const allowed = (cap) => can(store.get(), cap);
  // ko'zgu: "watch" cap'siz yoki bo'sh id (mehmon) — yuborilmaydi
  const watch = (cur) => { if (allowed("watch")) ws.send({ t: "watch", ...(targetOf(cur) || { agentId: null }) }); };

  const api = {
    openAgent(role) {
      const a = office() && office().agents.find((x) => x.role === role);
      if (!a) return false;
      store.set({ current: { kind: "agent", role: a.role, agentId: a.agentId } });
      watch(store.get().current);
      return true;
    },
    openService(name) {
      const s = office() && office().services.find((x) => x.name === name);
      if (!s) return false;
      store.set({ current: { kind: "service", name: s.name, serviceId: s.serviceId } });
      watch(store.get().current);
      return true;
    },
    openRack() {
      const services = office() ? office().services : [];
      if (!services.length) return A.toast("Hozircha servis yo'q — runner'ga 'servislarni ishga tushir' deb yozing.");
      if (services.length === 1) return A.openService(services[0].name);
      bus.emit("rack-menu", services);
    },
    closeSheet() {
      if (!store.get().current) return;
      store.set({ current: null, ui: { ...store.get().ui, sheetMax: false } });
      watch(null);
    },
    switchOffice(sess) {
      A.closeSheet();
      ws.send({ t: "office", sess });
      later(() => {
        const o = officeFor(sess);
        store.set({ office: store.get().guest ? guestView(o) : o });
      });
    },
    sendTask(text) {
      const cur = store.get().current;
      text = String(text || "").trim();
      const target = targetOf(cur);
      if (!text || !target || !target.agentId || !allowed("task")) return false;
      ws.send({ t: "task", agentId: target.agentId, text });
      if (taskHist[taskHist.length - 1] !== text) taskHist.push(text);
      taskHist = taskHist.slice(-100);
      A.toast(`→ ${cur.role || cur.name} ga yuborildi`);
      return true;
    },
    setModel(model) {
      const cur = store.get().current;
      const target = targetOf(cur);
      if (!target || !target.agentId || !allowed("model")) return false;
      ws.send({ t: "model", agentId: target.agentId, model });
      A.toast(`${cur.role}: ${model} modeliga o'tkazilmoqda (suhbat saqlanadi)…`);
      later(() => {
        patchAgent((a) => a.role === cur.role, (a) => ({ ...a, model }));
        ws.emit("model-result", { ok: true, role: cur.role, model });
      });
      return true;
    },
    answerPermission(agentId, id, choice) {
      const st = store.get();
      if (!can(st, "permit") || st.proto < 2 || !agentId || !id) return false;
      ws.send({ t: "answer_permission", agentId, id, choice });
      store.set({ permPending: { ...st.permPending, [agentId]: id } });
      later(() => {
        const a = office() && office().agents.find((x) => x.agentId === agentId);
        const opt = a && a.permission && a.permission.options.find((o) => o.key === choice);
        patchAgent((x) => x.agentId === agentId, (x) => { const { permission, ...rest } = x; return { ...rest, state: opt && opt.kind === "deny" ? "idle" : "busy" }; });
        ws.emit("permission-result", { ok: true, agentId, id, choice });
        const p = { ...store.get().permPending };
        delete p[agentId];
        store.set({ permPending: p });
      });
      return true;
    },
    markRead(ids) {
      const readIds = new Set(store.get().readIds);
      for (const id of ids) readIds.add(id);
      store.set({ readIds });
    },
    markAllRead() { A.markRead(store.get().notifs.map((n) => n.id)); },
    openNotif(n) {
      A.markRead([n.id]);
      A.setUi({ notifOpen: false });
      const o = office();
      if (o && o.sess === n.sess) return openNotifAgent(n);
      pendingOpen = n;
      A.switchOffice(n.sess);
    },
    setUi(patch) { store.set({ ui: { ...store.get().ui, ...patch } }); },
    setQuality(level) { A.setUi({ quality: level }); scene.setQuality(level); },
    setTimeOfDay(mode) { A.setUi({ timeOfDay: mode }); scene.setTimeOfDay(mode); },
    skipScene() { scene.dispose(); A.setUi({ sceneState: "off" }); },
    highlight(target) { scene.setHighlight(target); },
    camera(action, arg) { scene.cameraCommand(action, arg); },   // arg: pan uchun { dx, dy } (hud.js)
    toast(text, opts = {}) { bus.emit("toast", { text, ...opts }); },
    loadConvos(dir) { return allowed("convos") && ws.send({ t: "convos", dir: String(dir || "").trim() }); },
    openOffice(dir, resume) {
      dir = String(dir || "").trim();
      if (!dir || !allowed("open")) return false;
      ws.send({ t: "open", dir, resume: resume || null });
      A.toast("Ofis ochilmoqda…");
      return true;
    },
    closeOffice(sess, { force } = {}) {
      if (!allowed("close") || !sess) return false;
      return ws.send({ t: "close_office", office: sess, confirm: "close", force: !!force });
    },
    taskHistory: () => taskHist.slice(),
    termInput: (data) => termSend({ t: "input", data }, "input"),
    termScroll: ({ up, n, x, y }) => termSend({ t: "scroll", up, n, x, y }, "watch"),
    termFit: (cols, rows) => termSend({ t: "fit", cols, rows }, "watch"),
  };

  function termSend(obj, cap) {
    const target = targetOf(store.get().current);
    return target && allowed(cap) ? ws.send({ ...obj, ...target }) : false;
  }
  function openNotifAgent(n) {
    const o = office();
    const a = o && ((n.agentId && o.agents.find((x) => x.agentId === n.agentId)) || o.agents.find((x) => x.role === n.role));
    if (a) A.openAgent(a.role);
  }
  store.subscribe((s) => s.office, (o) => {
    if (pendingOpen && o && o.sess === pendingOpen.sess) {
      const n = pendingOpen;
      pendingOpen = null;
      openNotifAgent(n);
    }
  });

  // jurnal o'rami
  const fmt = (v) => { try { return JSON.stringify(v); } catch { return String(v); } };
  A = {};
  for (const [k, fn] of Object.entries(api)) {
    A[k] = (...args) => { log("action", `${k}(${args.map(fmt).join(", ")})`); return fn(...args); };
  }
  return A;
}

/** Soxta sahna: chaqiruvlarni jurnalga yozadi (scene API kontrakti, architecture §3.4). */
export function createMockScene(log = () => {}) {
  const m = (name) => (...args) => log("scene", `${name}(${args.map((a) => JSON.stringify(a)).join(", ")})`);
  const subs = new Map();
  return {
    setHighlight: m("setHighlight"), focus: m("focus"), setViewportInsets: m("setViewportInsets"), setOverlayInsets: m("setOverlayInsets"),
    setTimeOfDay: m("setTimeOfDay"), setQuality: m("setQuality"), cameraCommand: m("cameraCommand"), dispose: m("dispose"),
    on: (name, cb) => { if (!subs.has(name)) subs.set(name, new Set()); subs.get(name).add(cb); return () => subs.get(name).delete(cb); },
    /** harness: sahna hodisasini taqlid qilish (progress / ready / error) */
    emit: (name, payload) => { for (const cb of [...(subs.get(name) || [])]) cb(payload); },
  };
}
