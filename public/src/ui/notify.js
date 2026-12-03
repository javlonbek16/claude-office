// Toast, ovozli signal, bildirishnomalar paneli (o'qilgan/o'qilmagan), boshqa ofisdagi xodimni ochish.
// Xodim ishini tugatdi / ruxsat kutyapti — cpanel-hook yozadi, server yuboradi.
import { el, officeName, fmtNotifTime } from "../core/format.js";

export function mount(panel, { store, bus, ws, actions }) {
  const toasts = document.getElementById("toasts");
  const list = panel.querySelector("#notif-list");

  function toast({ text, warn, onClick, ms }) {
    const t = el("div", "toast" + (warn ? " warn" : ""), text);
    t.onclick = () => { t.remove(); onClick && onClick(); };
    toasts.appendChild(t);
    setTimeout(() => t.remove(), ms || (warn ? 12000 : 6000));
  }
  bus.on("toast", toast);

  let audio = null;
  function beep(freq) {
    try {
      audio = audio || new AudioContext();
      const o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.08, audio.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.25);
      o.connect(g).connect(audio.destination);
      o.start();
      o.stop(audio.currentTime + 0.25);
    } catch {}
  }

  // yangi bildirishnomalar: toast + signal (sahifa ochilgandagi eski tarix toast bo'lmaydi)
  const seen = new Set();
  function gotNew(items, initial) {
    for (const n of items || []) {
      if (seen.has(n.id)) continue;
      seen.add(n.id);
      if (initial) continue;
      toast({ text: `${officeName(n.sess)} · ${n.msg}`, warn: n.warn, onClick: () => actions.openNotif(n) });
      beep(n.warn ? 880 : 660);
    }
  }
  ws.on("notifs", (m) => gotNew(m.items, m.initial));
  ws.on("notif-add", (m) => gotNew(m.items, false));
  ws.on("toast", (m) => toast({ text: m.text }));

  function render() {
    const { notifs, readIds } = store.get();
    list.textContent = "";
    if (!notifs.length) list.appendChild(el("div", "notif-empty", "Hozircha bildirishnoma yo'q"));
    for (const n of [...notifs].reverse()) {
      const row = el("div", "notif" + (readIds.has(n.id) ? "" : " unread") + (n.warn ? " warn" : ""));
      row.append(el("div", "notif-msg", n.msg), el("div", "notif-meta", `${officeName(n.sess)} · ${fmtNotifTime(n.ts)}`));
      row.onclick = () => actions.openNotif(n);
      list.appendChild(row);
    }
  }
  store.subscribe((s) => [s.notifs, s.readIds], render);
  render();

  store.subscribe((s) => s.ui.notifOpen, (open) => (panel.hidden = !open));
  panel.hidden = !store.get().ui.notifOpen;
  panel.querySelector("#notif-readall").onclick = () => actions.markAllRead();
  panel.onclick = (ev) => ev.stopPropagation();
  // tashqariga bosilsa yopiladi (qo'ng'iroqcha tugmasining o'zi — topbar'da toggle qiladi)
  document.addEventListener("click", (ev) => {
    if (!store.get().ui.notifOpen) return;
    if (ev.target instanceof Element && ev.target.closest('.co-topbar [aria-haspopup="dialog"]')) return;
    actions.setUi({ notifOpen: false });
  });
}
