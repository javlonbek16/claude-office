// Foydalanuvchi niyatlari → store o'zgarishi va server xabarlari. UI store'ni o'zi yozmaydi, shu funksiyalarni chaqiradi.
// Ro'yxat va imzolar: docs/tasks/store-api.md §3.
import { officeName } from "./format.js";

export function createActions({ store, ws, bus, prefs, scene = () => null }) {
  let taskHist = prefs.taskHistory();
  let pendingOpen = null;   // boshqa ofisdagi xodim — ofis almashgach ochiladi
  const office = () => store.get().office;
  const toast = (text, opts = {}) => bus.emit("toast", { text, ...opts });

  function openAgent(role) {
    const o = office();
    const a = o && o.agents.find((x) => x.role === role);
    if (!a) return false;
    store.set({ current: { kind: "agent", role: a.role, pane: a.pane } });
    return true;
  }
  function openService(name) {
    const o = office();
    const s = o && o.services.find((x) => x.name === name);
    if (!s) return false;
    store.set({ current: { kind: "service", name: s.name, pane: s.pane } });
    return true;
  }
  function openRack() {
    const services = office() ? office().services : [];
    if (!services.length) return toast("Hozircha servis yo'q — runner'ga 'servislarni ishga tushir' deb yozing.");
    if (services.length === 1) return openService(services[0].name);
    bus.emit("rack-menu", services);
  }
  function closeSheet() {
    if (!store.get().current) return;
    store.set({ current: null, ui: { ...store.get().ui, sheetMax: false } });
  }
  function switchOffice(sess) {
    closeSheet();
    ws.send({ t: "office", sess });
  }
  function sendTask(text) {
    const cur = store.get().current;
    text = String(text || "").trim();
    if (!text || !cur) return false;
    ws.send({ t: "task", pane: cur.pane, text });
    if (taskHist[taskHist.length - 1] !== text) taskHist.push(text);
    taskHist = taskHist.slice(-100);
    prefs.saveTaskHistory(taskHist);
    toast(`→ ${cur.role || cur.name} ga yuborildi`);
    return true;
  }
  function setModel(model) {
    const cur = store.get().current;
    if (!cur || cur.kind !== "agent") return false;
    ws.send({ t: "model", pane: cur.pane, model });
    toast(`${cur.role}: ${model} modeliga o'tkazilmoqda (suhbat saqlanadi)…`);
    return true;
  }
  // opts.confirm: "always" — allow_always varianti uchun majburiy (server confirm'siz err:'choice' qaytaradi)
  function answerPermission(pane, id, choice, opts = {}) {
    const st = store.get();
    if (st.guest || st.proto < 2 || !pane || !id) return false;
    const msg = { t: "answer_permission", pane, id, choice };
    if (opts.confirm) msg.confirm = opts.confirm;
    if (!ws.send(msg)) return false;
    store.set({ permPending: { ...st.permPending, [pane]: id } });
    return true;
  }
  const clearPending = (pane) => {
    const p = { ...store.get().permPending };
    delete p[pane];
    store.set({ permPending: p });
  };
  ws.on("permission-result", (m) => { if (store.get().permPending[m.pane] === m.id) clearPending(m.pane); });
  // state'da shu pane'dagi dialog id'si o'zgarsa yoki yo'qolsa — pending tugaydi
  store.subscribe((s) => s.office, (o) => {
    const pend = store.get().permPending;
    for (const pane of Object.keys(pend)) {
      const a = o && o.agents.find((x) => x.pane === pane);
      if (!a || !a.permission || a.permission.id !== pend[pane]) clearPending(pane);
    }
  });
  const termSend = (obj) => {
    const cur = store.get().current;
    return cur ? ws.send({ ...obj, pane: cur.pane }) : false;
  };
  function markRead(ids) {
    const readIds = new Set(store.get().readIds);
    for (const id of ids) readIds.add(id);
    store.set({ readIds });
    prefs.saveReadIds(readIds);
  }
  const markAllRead = () => markRead(store.get().notifs.map((n) => n.id));
  function openNotifAgent(n) {
    const o = office();
    const a = o && (o.agents.find((x) => x.pane === n.pane) || o.agents.find((x) => x.role === n.role));
    if (a) openAgent(a.role);
  }
  function openNotif(n) {
    markRead([n.id]);
    setUi({ notifOpen: false });
    const o = office();
    if (o && o.sess === n.sess) return openNotifAgent(n);
    pendingOpen = n;
    switchOffice(n.sess);
  }
  // ofis almashgach kutilayotgan xodimni ochish
  store.subscribe((s) => s.office, (o) => {
    if (pendingOpen && o && o.sess === pendingOpen.sess) {
      const n = pendingOpen;
      pendingOpen = null;
      openNotifAgent(n);
    }
  });
  function setUi(patch) {
    const ui = { ...store.get().ui, ...patch };
    store.set({ ui });
    if ("sheetSnap" in patch || "railCollapsed" in patch || "timeOfDay" in patch) prefs.saveUi(ui);
  }
  // opts.save=false — avtomatik tanlov (mehmon/touch), prefs'ga yozilmaydi
  function setQuality(level, opts = {}) {
    setUi({ quality: level });
    if (opts.save !== false) prefs.saveQuality(level);
    const sc = scene();
    if (sc) sc.setQuality(level);
  }
  function setTimeOfDay(mode) {
    setUi({ timeOfDay: mode });
    const sc = scene();
    if (sc && sc.setTimeOfDay) sc.setTimeOfDay(mode);
  }
  // "Sahnasiz davom etish": 3D sahna to'xtatiladi (resurslar bo'shatiladi), UI ishlayveradi
  function skipScene() {
    const sc = scene();
    if (sc) sc.dispose();
    setUi({ sceneState: "off" });
  }
  function highlight(target) {
    const sc = scene();
    if (sc && sc.setHighlight) sc.setHighlight(target);
  }
  // arg: masalan pan uchun { dx, dy } (ui3/hud klaviaturasi)
  function camera(action, arg) {
    const sc = scene();
    if (sc && sc.cameraCommand) sc.cameraCommand(action, arg);
  }

  return {
    openAgent, openService, openRack, closeSheet, switchOffice, sendTask, setModel, answerPermission,
    markRead, markAllRead, openNotif, setUi, setQuality, setTimeOfDay, highlight, camera, toast, skipScene,
    loadConvos: (dir) => ws.send({ t: "convos", dir: String(dir || "").trim() }),
    openOffice(dir, resume) {
      dir = String(dir || "").trim();
      if (!dir) return false;
      ws.send({ t: "open", dir, resume: resume || null });
      toast("Ofis ochilmoqda…");
      return true;
    },
    // Ofisni yopish (docs/tasks/close-office.md §2): javob — ws 'close-result' (ui3/closeoffice.js). Mehmonda — no-op.
    closeOffice(sess, { force } = {}) {
      if (store.get().guest || !sess) return false;
      return ws.send({ t: "close_office", office: sess, confirm: "close", force: !!force });
    },
    taskHistory: () => taskHist.slice(),
    termInput: (data) => termSend({ t: "input", data }),
    termScroll: ({ up, n, x, y }) => termSend({ t: "scroll", up, n, x, y }),
    termFit: (cols, rows) => termSend({ t: "fit", cols, rows }),
    officeName,
  };
}
