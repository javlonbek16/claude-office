// Bildirishnomalar popover (design-system §7.7, screens S3). Ochiq = store.ui.notifOpen (bell topbar'da).
// Filtr: Hammasi / Ruxsat (warn yoki kind=permission) / Tugatdi / Xato (faqat kind=error bo'lsa); kun bo'yicha guruh,
// yangisi tepada, birinchi 50 ta + "Oldingilarini ko'rsatish". Yopish: Esc, tashqariga bosish → actions.setUi({ notifOpen: false }).
// Yangi bildirishnoma (ws notif-add / notifs, initial emas) → toast + qisqa signal (S3).
import { h, icon, setText, setAttr } from "./dom.js";
import { S } from "./strings.js";
import { officeName } from "./util.js";

const PAGE = 50;
const FILTERS = ["all", "perm", "done", "error"];
const isPerm = (n) => !!n.warn || n.kind === "permission";
const isError = (n) => n.kind === "error";
const MATCH = { all: () => true, perm: isPerm, error: isError, done: (n) => !isPerm(n) && !isError(n) };
const stateOf = (n) => (isPerm(n) ? "waiting" : isError(n) ? "error" : "busy");
const ICON = { waiting: "alert", error: "server", busy: "check" };

const pad = (x) => String(x).padStart(2, "0");
const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const dayKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
function dayLabel(d, now) {
  if (dayKey(d) === dayKey(now)) return S.notif.today;
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (dayKey(d) === dayKey(y)) return S.notif.yesterday;
  return `${d.getDate()}-${S.months[d.getMonth()]}${d.getFullYear() !== now.getFullYear() ? ` ${d.getFullYear()}` : ""}`;
}

let seq = 0;

export function mount(el, { store, ws, actions }) {
  const offs = [];
  const sub = (sel, cb) => offs.push(store.subscribe(sel, cb));
  const id = `co-notif-${++seq}`;

  // ---------- DOM (bir marta) ----------
  const readAll = h("button", {
    type: "button", class: "co-btn co-btn--ghost co-btn--sm", title: S.notif.readAllTitle,
    onclick: () => actions.markAllRead(),
  }, icon("checkall", "co-icon--sm"), S.notif.readAll);
  const tabs = {};
  const permCount = h("span", { class: "co-count co-count--warning co-num", hidden: true });
  for (const f of FILTERS) {
    tabs[f] = h("button", {
      type: "button", role: "tab", id: `${id}-tab-${f}`, "aria-controls": `${id}-list`,
      onclick: () => setFilter(f),
    }, S.notif[f], f === "perm" ? permCount : null);
  }
  const seg = h("div", { class: "co-seg", role: "tablist", "aria-label": S.notif.filters }, FILTERS.map((f) => tabs[f]));
  const list = h("div", { class: "co-popover__list", id: `${id}-list`, role: "tabpanel" });
  const moreBtn = h("button", { type: "button", class: "co-btn co-btn--ghost co-btn--sm", onclick: () => { limit += PAGE; renderList(); } });
  const foot = h("footer", { class: "co-popover__foot", hidden: true }, moreBtn);
  const root = h("section", { class: "co-popover co-solid", role: "dialog", "aria-labelledby": `${id}-title`, id, hidden: true },
    h("header", { class: "co-popover__head" }, h("h2", { class: "co-popover__title", id: `${id}-title` }, S.notif.title), readAll),
    h("div", { class: "co-popover__bar" }, seg),
    list, foot,
  );
  el.append(root);

  // ---------- holat ----------
  let filter = "all";
  let limit = PAGE;
  const isOpen = () => !!store.get().ui.notifOpen && !store.get().guest;

  function setFilter(f) {
    if (f === filter) return;
    filter = f;
    limit = PAGE;
    renderTabs();
    renderList();
    list.scrollTop = 0;
  }

  // ---------- render ----------
  function renderTabs() {
    const { notifs, readIds } = store.get();
    const hasErr = notifs.some((n) => n && isError(n));
    if (!hasErr && filter === "error") filter = "all";
    tabs.error.hidden = !hasErr;
    for (const f of FILTERS) {
      const on = f === filter;
      tabs[f].classList.toggle("is-active", on);
      setAttr(tabs[f], "aria-selected", String(on));
      setAttr(tabs[f], "tabindex", on ? "0" : "-1");
    }
    const unreadPerm = notifs.reduce((n, x) => n + (x && isPerm(x) && !readIds.has(x.id) ? 1 : 0), 0);
    permCount.hidden = !unreadPerm;
    setText(permCount, unreadPerm > 99 ? "99+" : String(unreadPerm));
    setAttr(tabs.perm, "aria-label", unreadPerm ? `${S.notif.perm}, ${unreadPerm} ${S.notif.unread}` : null);
    readAll.disabled = !notifs.some((x) => x && !readIds.has(x.id));
    setAttr(list, "aria-labelledby", tabs[filter].id);
  }

  function row(n, unread) {
    const st = stateOf(n);
    const msg = String(n.msg || "");
    const role = n.role && msg.startsWith(n.role) ? n.role : "";
    const d = new Date((n.ts || 0) * 1000);
    return h("button", {
      type: "button", class: `co-notif${unread ? " is-unread" : ""}`, "data-state": st,
      "aria-label": `${msg} · ${officeName(n.sess)} · ${hhmm(d)}${unread ? ` · ${S.notif.unread}` : ""}`,
      onclick: () => actions.openNotif(n),
    },
      h("span", { class: "co-notif__icon", "aria-hidden": "true" }, icon(ICON[st])),
      h("span", { class: "co-notif__body" },
        h("span", { class: "co-notif__msg" }, role ? [h("b", null, role), msg.slice(role.length)] : msg),
        h("span", { class: "co-notif__meta" }, h("span", { class: "co-chip", title: officeName(n.sess) }, officeName(n.sess)), h("span", { class: "co-num" }, hhmm(d)))),
    );
  }

  function renderList() {
    if (!isOpen()) return;
    const { notifs, readIds } = store.get();
    const items = notifs.filter((n) => n && MATCH[filter](n)).sort((a, b) => (b.ts || 0) - (a.ts || 0));
    const shown = items.slice(0, limit);
    const now = new Date();
    const nodes = [];
    let lastDay = null;
    for (const n of shown) {
      const d = new Date((n.ts || 0) * 1000);
      const k = dayKey(d);
      if (k !== lastDay) { lastDay = k; nodes.push(h("div", { class: "co-notif__group", role: "heading", "aria-level": "3" }, dayLabel(d, now))); }
      nodes.push(row(n, !readIds.has(n.id)));
    }
    if (!items.length) {
      const all = !notifs.length;
      nodes.push(h("div", { class: "co-notif__empty" },
        h("span", { class: "co-empty__art", "aria-hidden": "true" }, icon("bell")),
        h("div", { class: "co-notif__empty-title" }, all ? S.notif.empty : S.notif.emptyFilter),
        all ? h("div", { class: "co-notif__empty-text" }, S.notif.emptyText) : null));
    }
    // fokus qayta chizishda yo'qolmasin
    const focusIdx = list.contains(document.activeElement) ? [...list.querySelectorAll("button")].indexOf(document.activeElement) : -1;
    list.replaceChildren(...nodes);
    if (focusIdx >= 0) (list.querySelectorAll("button")[focusIdx] || tabs[filter]).focus();
    const rest = items.length - shown.length;
    foot.hidden = rest <= 0;
    setText(moreBtn, S.notif.more(rest));
  }

  // ---------- ochish / yopish ----------
  let opener = null;
  function renderOpen() {
    const open = isOpen();
    if (open === !root.hidden) return;
    if (open) {
      opener = document.activeElement;
      filter = "all";
      limit = PAGE;
      root.hidden = false;
      renderTabs();
      renderList();
      list.scrollTop = 0;
      tabs[filter].focus();
    } else {
      const had = root.contains(document.activeElement);
      root.hidden = true;
      list.replaceChildren();
      if (had && opener && opener.isConnected) opener.focus();
      opener = null;
    }
  }
  const close = () => actions.setUi({ notifOpen: false });

  // tashqariga bosish: popover'ni ochgan tugma (aria-expanded="true") o'zi yopadi
  function onPointer(e) {
    if (root.hidden || !(e.target instanceof Element)) return;
    if (root.contains(e.target) || e.target.closest('[aria-expanded="true"]')) return;
    close();
  }
  function onKey(e) {
    if (root.hidden || e.defaultPrevented || e.key !== "Escape") return;
    if (store.get().ui.modal) return;
    e.preventDefault();
    close();
  }
  // segment: ←/→ (tablist klaviaturasi)
  seg.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const vis = FILTERS.filter((f) => !tabs[f].hidden);
    const i = vis.indexOf(filter) + (e.key === "ArrowRight" ? 1 : -1);
    const f = vis[(i + vis.length) % vis.length];
    e.preventDefault();
    setFilter(f);
    tabs[f].focus();
  });
  document.addEventListener("pointerdown", onPointer, true);
  document.addEventListener("keydown", onKey);

  // ---------- yangi bildirishnomalar: toast + signal ----------
  const seen = new Set();
  let audio = null;
  function beep(freq) {
    // foydalanuvchi sahifa bilan hali ishlamagan bo'lsa brauzer ovozga ruxsat bermaydi (konsolda ogohlantirish) — o'tkazib yuboramiz
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    try {
      audio = audio || new AudioContext();
      if (audio.state === "suspended") audio.resume().catch(() => {});
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.08, audio.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.25);
      o.connect(g).connect(audio.destination);
      o.start();
      o.stop(audio.currentTime + 0.25);
    } catch { /* ovoz yo'q */ }
  }
  function gotNew(items, initial) {
    for (const n of items || []) {
      if (!n || seen.has(n.id)) continue;
      seen.add(n.id);
      if (initial || store.get().guest) continue;
      actions.toast(n.msg || "", {
        warn: isPerm(n), state: stateOf(n), meta: `${officeName(n.sess)} · ${S.notif.now}`,
        onClick: () => actions.openNotif(n),
      });
      beep(isPerm(n) ? 880 : 660);
    }
  }
  for (const n of store.get().notifs) if (n) seen.add(n.id);   // sahifa ochilgandagi tarix toast bo'lmaydi
  offs.push(ws.on("notifs", (m) => gotNew(m.items, m.initial)));
  offs.push(ws.on("notif-add", (m) => gotNew(m.items, false)));

  // ---------- boshlang'ich chizish va obunalar ----------
  renderOpen();
  sub((s) => s.ui.notifOpen, renderOpen);
  sub((s) => s.guest, renderOpen);
  sub((s) => s.notifs, () => { if (isOpen()) { renderTabs(); renderList(); } });
  sub((s) => s.readIds, () => { if (isOpen()) { renderTabs(); renderList(); } });

  return {
    destroy() {
      for (const off of offs) off();
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey);
      root.remove();
    },
  };
}
