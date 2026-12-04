// Harness uchun soxta actions: nomlar va imzolar stage2 core/actions.js @62ba2cb bilan bir xil.
// Server javoblari shu yerda taqlid qilinadi (store.set — ws.js o'rnida). Har chaqiruv jurnalga yoziladi.
import { officeFor, guestView } from "./fixtures.js";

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

  const api = {
    openAgent(role) {
      const a = office() && office().agents.find((x) => x.role === role);
      if (!a) return false;
      store.set({ current: { kind: "agent", role: a.role, pane: a.pane } });
      ws.send({ t: "watch", pane: a.pane });
      return true;
    },
    openService(name) {
      const s = office() && office().services.find((x) => x.name === name);
      if (!s) return false;
      store.set({ current: { kind: "service", name: s.name, pane: s.pane } });
      ws.send({ t: "watch", pane: s.pane });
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
      ws.send({ t: "watch", pane: null });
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
      if (!text || !cur) return false;
      ws.send({ t: "task", pane: cur.pane, text });
      if (taskHist[taskHist.length - 1] !== text) taskHist.push(text);
      taskHist = taskHist.slice(-100);
      A.toast(`→ ${cur.role || cur.name} ga yuborildi`);
      return true;
    },
    setModel(model) {
      const cur = store.get().current;
      if (!cur || cur.kind !== "agent") return false;
      ws.send({ t: "model", pane: cur.pane, model });
      A.toast(`${cur.role}: ${model} modeliga o'tkazilmoqda (suhbat saqlanadi)…`);
      later(() => {
        patchAgent((a) => a.role === cur.role, (a) => ({ ...a, model }));
        ws.emit("model-result", { ok: true, role: cur.role, model });
      });
      return true;
    },
    answerPermission(pane, id, choice) {
      const st = store.get();
      if (st.guest || st.proto < 2 || !pane || !id) return false;
      ws.send({ t: "answer_permission", pane, id, choice });
      store.set({ permPending: { ...st.permPending, [pane]: id } });
      later(() => {
        const a = office() && office().agents.find((x) => x.pane === pane);
        const opt = a && a.permission && a.permission.options.find((o) => o.key === choice);
        patchAgent((x) => x.pane === pane, (x) => { const { permission, ...rest } = x; return { ...rest, state: opt && opt.kind === "deny" ? "idle" : "busy" }; });
        ws.emit("permission-result", { ok: true, pane, id, choice });
        const p = { ...store.get().permPending };
        delete p[pane];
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
    loadConvos(dir) { return ws.send({ t: "convos", dir: String(dir || "").trim() }); },
    openOffice(dir, resume) {
      dir = String(dir || "").trim();
      if (!dir) return false;
      ws.send({ t: "open", dir, resume: resume || null });
      A.toast("Ofis ochilmoqda…");
      return true;
    },
    closeOffice(sess, { force } = {}) {
      if (store.get().guest || !sess) return false;
      return ws.send({ t: "close_office", office: sess, confirm: "close", force: !!force });
    },
    taskHistory: () => taskHist.slice(),
    termInput: (data) => termSend({ t: "input", data }),
    termScroll: ({ up, n, x, y }) => termSend({ t: "scroll", up, n, x, y }),
    termFit: (cols, rows) => termSend({ t: "fit", cols, rows }),
  };

  function termSend(obj) {
    const cur = store.get().current;
    return cur ? ws.send({ ...obj, pane: cur.pane }) : false;
  }
  function openNotifAgent(n) {
    const o = office();
    const a = o && (o.agents.find((x) => x.pane === n.pane) || o.agents.find((x) => x.role === n.role));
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
