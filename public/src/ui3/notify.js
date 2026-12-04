// Bildirishnomalar popover (design-system §7.7, screens S3). Ochiq = store.ui.notifOpen (bell topbar'da).
// Filtr: Hammasi / Ruxsat (warn yoki kind=permission) / Tugatdi / Xato (faqat kind=error bo'lsa); kun bo'yicha guruh,
// yangisi tepada, birinchi 50 ta + "Oldingilarini ko'rsatish". Yopish: Esc, tashqariga bosish → actions.setUi({ notifOpen: false }).
// Sarlavhada sukut tugmasi (notifications-spec §4): 1 soat / Bugun oxirigacha / O'chirish, "Tugatganda ham signal",
// "Brauzer bildirishnomalari" (Notification ruxsati faqat shu tugma bosilganda so'raladi).
// Yangi bildirishnomaga javob (toast, signal, eslatma) — notify-alerts.js, tab sarlavhasi/favicon — tabsignal.js (shu yerda ulanadi).
import { h, icon, setText, setAttr } from "./dom.js";
import { S, SN } from "./strings.js";
import { officeName } from "./util.js";
import { mountAlerts, isPerm, isError } from "./notify-alerts.js";
import { mount as mountTabSignal } from "./tabsignal.js";
import { notifyPrefs, endOfToday, devClock } from "./notify-prefs.js";

const PAGE = 50;
const FILTERS = ["all", "perm", "done", "error"];
const HOUR = 60 * 60 * 1000;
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

export function mount(el, ctx) {
  const { store, actions } = ctx;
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
  // sukut: tugma + menyu (popover ichida ochiladigan panel) + "Sukut 15:40 gacha · O'chirish" qatori
  const muteBtn = h("button", {
    type: "button", class: "co-iconbtn co-iconbtn--sm co-nq__btn", "aria-expanded": "false", "aria-controls": `${id}-quiet`,
    onclick: () => setMenu(menu.hidden),
  }, icon("bell-off"));
  const pick = (until) => () => { notifyPrefs.set({ quietUntil: until() }); setMenu(false); };
  const offBtn = h("button", { type: "button", class: "co-btn co-btn--ghost co-btn--sm", onclick: pick(() => 0) }, SN.off);
  const doneBox = h("input", { type: "checkbox", onchange: () => notifyPrefs.set({ doneSound: doneBox.checked }) });
  const osBtn = h("button", { type: "button", class: "co-btn co-btn--ghost co-btn--sm co-nq__os", onclick: onOs }, icon("bell", "co-icon--sm"), SN.os);
  const menu = h("div", { class: "co-nq__menu", id: `${id}-quiet`, role: "group", "aria-label": SN.quietMenu, hidden: true },
    h("div", { class: "co-nq__row" },
      h("button", { type: "button", class: "co-btn co-btn--sm", onclick: pick(() => devClock.now() + HOUR) }, SN.hour),
      h("button", { type: "button", class: "co-btn co-btn--sm", onclick: pick(() => endOfToday()) }, SN.today),
      offBtn),
    h("label", { class: "co-nq__check" }, doneBox, SN.doneSound),
    osBtn,
  );
  const quietText = h("span");
  const quietLine = h("div", { class: "co-nq__line", hidden: true }, icon("bell-off", "co-icon--sm"), quietText, " · ",
    h("button", { type: "button", class: "co-linkbtn", onclick: () => notifyPrefs.set({ quietUntil: 0 }) }, SN.off));

  const root = h("section", { class: "co-popover co-solid", role: "dialog", "aria-labelledby": `${id}-title`, id, hidden: true },
    h("header", { class: "co-popover__head" }, h("h2", { class: "co-popover__title", id: `${id}-title` }, S.notif.title), muteBtn, readAll),
    quietLine, menu,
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

  // ---------- sukut ----------
  function renderQuiet() {
    const p = notifyPrefs.get();
    const quiet = notifyPrefs.quiet();
    const label = quiet ? SN.until(hhmm(new Date(p.quietUntil))) : SN.quiet;
    setAttr(muteBtn, "title", label);
    setAttr(muteBtn, "aria-label", label);
    muteBtn.classList.toggle("is-active", quiet || !menu.hidden);
    quietLine.hidden = !quiet;
    setText(quietText, label);
    offBtn.hidden = !quiet;
    doneBox.checked = p.doneSound;
    const N = typeof Notification === "undefined" ? null : Notification;
    osBtn.hidden = !N;
    if (N) {
      const denied = N.permission === "denied";
      const on = p.os && N.permission === "granted";
      osBtn.disabled = denied;
      setAttr(osBtn, "aria-pressed", String(on));
      osBtn.classList.toggle("is-active", on);
      setAttr(osBtn, "title", denied ? SN.osDenied : on ? SN.osOn : null);
    }
  }
  function setMenu(open) {
    if (open === !menu.hidden) return;
    const had = menu.contains(document.activeElement);
    menu.hidden = !open;
    setAttr(muteBtn, "aria-expanded", String(open));
    renderQuiet();
    if (open) (menu.querySelector("button:not([hidden])") || muteBtn).focus();
    else if (had) muteBtn.focus();
  }
  // Notification.requestPermission faqat shu yerda (foydalanuvchi bosganda) chaqiriladi (N10)
  function onOs() {
    if (typeof Notification === "undefined") return;
    const p = notifyPrefs.get();
    if (Notification.permission === "granted") return notifyPrefs.set({ os: !p.os });
    if (Notification.permission !== "default") return renderQuiet();
    Promise.resolve(Notification.requestPermission()).then((r) => {
      if (r === "granted") notifyPrefs.set({ os: true }); else renderQuiet();
    }).catch(() => renderQuiet());
  }

  // ---------- ochish / yopish ----------
  let opener = null;
  let nextFilter = null;
  function renderOpen() {
    const open = isOpen();
    if (open === !root.hidden) return;
    if (open) {
      opener = document.activeElement;
      filter = nextFilter || "all";
      nextFilter = null;
      renderQuiet();
      limit = PAGE;
      root.hidden = false;
      renderTabs();
      renderList();
      list.scrollTop = 0;
      tabs[filter].focus();
    } else {
      const had = root.contains(document.activeElement);
      setMenu(false);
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
    if (!menu.hidden) return setMenu(false);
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

  // ---------- yangi bildirishnomalar (toast, signal, eslatma) va tab belgisi ----------
  // guruh toast "N xodim ishini tugatdi" bosilsa — popover "Tugatdi" filtri bilan
  function openDone() {
    if (isOpen()) { setFilter("done"); return; }
    nextFilter = "done";
    actions.setUi({ notifOpen: true });
  }
  const alerts = mountAlerts(ctx, { openDone });
  const tabSignal = mountTabSignal(ctx);
  const offPrefs = notifyPrefs.subscribe(renderQuiet);

  // ---------- boshlang'ich chizish va obunalar ----------
  renderOpen();
  sub((s) => s.ui.notifOpen, renderOpen);
  sub((s) => s.guest, renderOpen);
  sub((s) => s.notifs, () => { if (isOpen()) { renderTabs(); renderList(); } });
  sub((s) => s.readIds, () => { if (isOpen()) { renderTabs(); renderList(); } });

  return {
    destroy() {
      for (const off of offs) off();
      offPrefs();
      alerts.destroy();
      tabSignal.destroy();
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey);
      root.remove();
    },
  };
}
