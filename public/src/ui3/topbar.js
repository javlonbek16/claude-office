// Topbar (design-system §7.1, §7.11): brend, ofis tablari, branch/token chiplar, ulanish pill,
// bell + son, "Ofis ochish", mehmon chipi. Store'ni o'qiydi, o'zgartirish — faqat ctx.actions orqali.
// Ofis menyusi (design/close-office.md §1, egasi): faol tabda ⋯ (div.co-tabgroup), istalgan tabda contextmenu, <720 — select yonida ⋯;
// menyu va yopish modali — closeoffice.js (shu el ichida). Yopilayotgan ofis tabida spinner — closing.js.
import { h, icon, setIcon, setText, setAttr } from "./dom.js";
import { S, SN } from "./strings.js";
import { notifyPrefs } from "./notify-prefs.js";
import { fmtTok, fmtInt, officeName, sumTokens, warnOffices, unreadCount } from "./util.js";
import { richTip } from "./tooltip.js";
import { mount as mountCloseOffice } from "./closeoffice.js";
import { closingTracker } from "./closing.js";
import { can } from "../core/store.js";

export function mount(el, ctx) {
  const { store, actions } = ctx;
  const offs = [];
  const closing = closingTracker(ctx.ws, store);
  const sub = (sel, cb) => offs.push(store.subscribe(sel, cb));

  // ---------- DOM (bir marta) ----------
  const tabs = h("nav", { class: "co-tabs", "aria-label": S.offices });
  const empty = h("span", { class: "co-topbar__empty", hidden: true }, S.noOffice);
  // mehmonga bitta ofis ulashilgan: tablar o'rnida oddiy matn (guest-mode.md §1); .co-tabs DOM'dan olinadi
  const officeText = h("span", { class: "co-topbar__office" });
  // <720 (DS §11): tablar o'rnida ofis <select> va rail o'rnida "Xodimlar" tugmasi (bottom drawer — roster.js, ui.railDrawer)
  const officeSelect = h("select", { "aria-label": S.offices, onchange: () => { if (store.get().office?.sess !== officeSelect.value) actions.switchOffice(officeSelect.value); } });
  const officeSel = h("label", { class: "co-select co-topbar__office-select" }, officeSelect, icon("chevdown"));
  // <720: joriy ofis menyusi (44×44)
  const officeMore = h("button", {
    type: "button", class: "co-iconbtn co-topbar__more co-owner-only", "aria-haspopup": "menu", "aria-expanded": "false", "data-close-trigger": "",
    onclick: () => { const o = store.get().office; if (o) closer.openMenu(o.sess, officeMore); },
  }, icon("more", "co-icon--lg"));
  const staffBtn = h("button", {
    type: "button", class: "co-iconbtn co-topbar__staff", title: S.staff, "aria-label": S.staff, "aria-expanded": "false",
    onclick: () => actions.setUi({ railDrawer: !store.get().ui.railDrawer }),
  }, icon("users", "co-icon--lg"));

  const connIcon = icon("wifi");
  const connPill = h("span", { class: "co-conn", role: "status", "aria-live": "polite", hidden: true }, connIcon, h("span"));
  const branchB = h("b");
  const branch = h("span", { class: "co-chip", title: S.branch }, icon("branch"), branchB);
  const tokB = h("b");
  const tokChip = h("span", { class: "co-chip co-chip--accent co-num", tabindex: "0" }, icon("token"), ` ${S.tokToday} `, tokB);
  const tokWrap = h("span", { class: "co-tipwrap" }, tokChip);
  // egasi: mehmonga ulashilgan ofislar (store.guestShare, faqat o'qish) — pill + boy tooltip
  const shareT = h("span");
  const sharePill = h("span", { class: "co-pill co-share", "data-state": "idle", tabindex: "0" }, icon("eye", "co-icon--sm"), shareT);
  const shareWrap = h("span", { class: "co-tipwrap", hidden: true }, sharePill);
  const meta = h("div", { class: "co-topbar__meta" }, connPill, shareWrap, branch, tokWrap);

  const guestChip = h("span", { class: "co-guest-chip", title: S.guestTitle, "aria-label": S.guestChip, hidden: true }, icon("eye", "co-icon--sm"),
    h("span", { class: "co-guest-chip__text" }, S.guestChip));
  let countEl = null;
  const bellIcon = icon("bell", "co-icon--lg");
  const bell = h("button", {
    type: "button", class: "co-iconbtn co-owner-only", "aria-expanded": "false", "aria-haspopup": "dialog",
    title: S.bell(0), "aria-label": S.bell(0),
    onclick: () => actions.setUi({ notifOpen: !store.get().ui.notifOpen }),
  }, bellIcon);
  const openBtn = h("button", {
    type: "button", class: "co-btn co-btn--primary co-owner-only co-topbar__open", "aria-label": S.openOffice,
    onclick: () => actions.setUi({ modal: "open-office" }),
  }, icon("plus"), h("span", { class: "co-btn__label" }, S.openOffice));

  const root = h("header", { class: "co-topbar co-glass", role: "banner" },
    h("div", { class: "co-brand" }, h("span", { class: "co-brand__mark" }, icon("logo")), h("span", { class: "co-brand__text" }, S.brand)),
    h("span", { class: "co-topbar__sep" }),
    tabs, empty, officeSel, officeMore, staffBtn,
    h("span", { class: "co-topbar__spacer" }),
    meta,
    h("span", { class: "co-topbar__sep" }),
    guestChip, bell, openBtn,
  );
  el.append(root);
  const closer = mountCloseOffice(el, ctx);

  const tip = richTip(tokWrap, tokChip, () => {
    const o = store.get().office;
    const t = sumTokens(o ? o.agents : []);
    const [tin, tcw, tcr, tout] = t.parts;
    return [
      S.tokTitle,
      [S.tip.today, fmtInt(t.today)],
      [S.tip.helpers, fmtInt(t.helpers), true],
      [S.tip.in, fmtInt(tin), true],
      [S.tip.cacheWrite, fmtInt(tcw), true],
      [S.tip.cacheRead, fmtInt(tcr), true],
      [S.tip.out, fmtInt(tout), true],
    ];
  });

  const shareTip = richTip(shareWrap, sharePill, () => {
    const g = shareOf();
    if (!g) return [];
    return [S.share.title, ...g.offices.map((s) => ({ text: officeName(s) })), { text: g.showBranch ? S.share.branchOn : S.share.branchOff },
      { text: S.share.hint, mono: true }];
  });
  /** Egasi ko'rinishida faol ulashish (mehmonda yoki o'chiq bo'lsa null). */
  function shareOf() {
    const { guestShare: g, guest } = store.get();
    return !guest && g && g.enabled && Array.isArray(g.offices) ? g : null;
  }
  function renderShare() {
    const g = shareOf();
    shareWrap.hidden = !g;
    setText(shareT, g ? S.share.pill(g.offices.length) : "");
    shareTip.refresh();
  }

  // ---------- render qismlari ----------
  const tabMap = new Map();   // sess -> { btn, dot, spin }

  function renderTabs() {
    const { offices, office } = store.get();
    const active = office ? office.sess : null;
    tabMap.clear();
    const g = shareOf();
    const canClose = can(store.get(), "close");   // ofis menyusi (yopish) — "close" cap
    const list = (offices || []).map((sess) => {
      const dot = h("span", { class: "co-dot", "data-state": "waiting", title: S.tabWarn, hidden: true });
      const spin = h("span", { class: "co-spin co-tab__spin", "aria-hidden": "true", hidden: true });
      const isActive = sess === active;
      const shared = !!g && g.offices.includes(sess);
      const btn = h("button", {
        type: "button", class: `co-tab${isActive ? " is-active" : ""}`, "aria-current": isActive ? "page" : null,
        title: shared ? S.share.tab(officeName(sess)) : sess, "data-sess": sess,
        onclick: () => { if (store.get().office?.sess !== sess) actions.switchOffice(sess); },
        // o'ng tugma / uzoq bosish / Shift+F10 — shu ofis menyusi, ofis almashmaydi (mehmonda — brauzer menyusi)
        oncontextmenu: canClose ? (e) => { e.preventDefault(); closer.openMenu(sess, btn); } : null,
      }, spin, dot, h("span", { class: "co-tab__name" }, officeName(sess)),   // uzun nom ellipsis, to'liq — title (E3)
      shared ? icon("eye", "co-icon--sm co-tab__shared") : null);
      tabMap.set(sess, { btn, dot, spin });
      if (!isActive || !canClose) return btn;
      const more = h("button", {
        type: "button", class: "co-tab__more", "aria-haspopup": "menu", "aria-expanded": "false", "data-close-trigger": "", "data-sess": sess,
        "aria-label": S.closeOffice.more(officeName(sess)), title: S.closeOffice.more(officeName(sess)),
        onclick: () => closer.openMenu(sess, more),
      }, icon("more", "co-icon--sm"));
      return h("div", { class: "co-tabgroup" }, btn, more);
    });
    tabs.replaceChildren(...list);
    // tor ekran: ofis select (1 ta bo'lsa ham egasiga; mehmonda 1 ta — oddiy matn)
    officeSelect.replaceChildren(...(offices || []).map((sess) => h("option", { value: sess }, officeName(sess))));
    if (active) officeSelect.value = active;
    officeSel.classList.toggle("is-empty", !list.length || (!!store.get().guest && list.length === 1));
    const single = !!store.get().guest && list.length === 1;
    if (single) {
      setText(officeText, officeName(offices[0]));
      setAttr(officeText, "title", offices[0]);
      if (tabs.isConnected) tabs.replaceWith(officeText);
    } else if (officeText.isConnected) officeText.replaceWith(tabs);
    tabs.hidden = !list.length;
    empty.hidden = !!list.length;
    renderDots();
    renderClosing();
    revealActive();
  }

  // yopilayotgan ofis (pending/closing/closed): nuqta o'rnida spinner, nom muted, aria-busy (close-office.md §3)
  function renderClosing() {
    for (const [sess, { btn, spin }] of tabMap) {
      const on = closing.isClosing(sess);
      spin.hidden = !on;
      btn.classList.toggle("is-closing", on);
      setAttr(btn, "aria-busy", on ? "true" : null);
    }
    renderDots();
  }

  // Tablar sig'masa: gorizontal scroll (g'ildirak ham), faol tab ko'rinishda, fade mask faqat davomi bor tomonda.
  function renderScroll() {
    const max = tabs.scrollWidth - tabs.clientWidth;
    tabs.classList.toggle("is-scroll-start", tabs.scrollLeft > 1);
    tabs.classList.toggle("is-scroll-end", max - tabs.scrollLeft > 1);
  }
  function revealActive() {
    const act = tabs.querySelector(".co-tabgroup") || tabs.querySelector(".co-tab.is-active");
    // faol tab markazga (chetlarda brauzer cheklaydi va o'sha tomondagi fade olib tashlanadi); .co-tabs — offsetParent
    if (act && tabs.scrollWidth > tabs.clientWidth) tabs.scrollLeft = act.offsetLeft - (tabs.clientWidth - act.offsetWidth) / 2;
    renderScroll();
  }
  tabs.addEventListener("scroll", renderScroll, { passive: true });
  tabs.addEventListener("wheel", (e) => {
    if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || tabs.scrollWidth <= tabs.clientWidth) return;
    e.preventDefault();
    tabs.scrollLeft += e.deltaY;
  }, { passive: false });
  const ro = typeof ResizeObserver === "function" ? new ResizeObserver(revealActive) : null;
  if (ro) ro.observe(tabs);

  function renderDots() {
    const { notifs, readIds } = store.get();
    const warn = warnOffices(notifs, readIds);
    for (const [sess, { dot }] of tabMap) dot.hidden = !warn.has(sess) || closing.isClosing(sess);
  }

  let lastCount = 0;
  function renderBell() {
    const { notifs, readIds } = store.get();
    const n = unreadCount(notifs, readIds);
    // sukut (notifications-spec §4): bell-off, title "Sukut 15:40 gacha"
    const quiet = notifyPrefs.quiet();
    const until = new Date(notifyPrefs.get().quietUntil);
    const label = quiet ? `${SN.until(`${String(until.getHours()).padStart(2, "0")}:${String(until.getMinutes()).padStart(2, "0")}`)} · ${S.bell(n)}` : S.bell(n);
    setIcon(bellIcon, quiet ? "bell-off" : "bell");
    bell.classList.toggle("is-quiet", quiet);
    setAttr(bell, "aria-label", label);
    setAttr(bell, "title", label);
    if (!n) { if (countEl) { countEl.remove(); countEl = null; } }
    else if (!countEl || n > lastCount) {
      // yangi element — pop animatsiyasi qayta ishlaydi
      const next = h("span", { class: "co-count co-num", "aria-hidden": "true" }, n > 99 ? "99+" : String(n));
      if (countEl) countEl.replaceWith(next); else bell.append(next);
      countEl = next;
    } else setText(countEl, n > 99 ? "99+" : String(n));
    lastCount = n;
  }

  function renderOffice() {
    const o = store.get().office;
    branch.hidden = !(o && o.branch);
    setText(branchB, o ? o.branch : "");
    tokWrap.hidden = !o;
  }

  function renderTokens() {
    const o = store.get().office;
    setText(tokB, fmtTok(sumTokens(o ? o.agents : []).today));
    tip.refresh();
  }

  let wasOpen = false;
  function renderConn() {
    const c = store.get().conn;
    if (c === "open") wasOpen = true;
    connPill.hidden = c === "open";
    // denied: qayta ulanish to'xtagan — "Qayta ulanmoqda…" emas (banner — empty.js)
    setText(connPill.lastChild, c === "denied" ? S.deniedPill : wasOpen || c === "closed" ? S.reconnecting : S.connecting);
    setIcon(connIcon, c === "denied" ? "lock" : "wifi");
    setAttr(connPill, "title", c === "denied" ? S.deniedTitle : null);
    setAttr(connPill, "data-conn", c);
  }

  function renderGuest() {
    const g = !!store.get().guest;
    const o = store.get().office;
    officeMore.hidden = !can(store.get(), "close") || !o;
    setAttr(officeMore, "aria-label", o ? S.closeOffice.more(officeName(o.sess)) : null);
    setAttr(officeMore, "title", o ? S.closeOffice.more(officeName(o.sess)) : null);
    setAttr(officeMore, "data-sess", o ? o.sess : null);
    guestChip.hidden = !g;
    bell.hidden = g;
    openBtn.hidden = !can(store.get(), "open");
  }

  function renderStaff() {
    const { ui, office } = store.get();
    setAttr(staffBtn, "aria-expanded", String(!!ui.railDrawer));
    staffBtn.classList.toggle("is-active", !!ui.railDrawer);
    staffBtn.classList.toggle("is-empty", !office || !((office.agents || []).length || (office.services || []).length));
  }

  function renderNotifOpen() {
    const open = !!store.get().ui.notifOpen;
    bell.classList.toggle("is-active", open);
    setAttr(bell, "aria-expanded", String(open));
  }

  // ---------- boshlang'ich chizish va obunalar ----------
  renderShare(); renderTabs(); renderStaff(); renderBell(); renderOffice(); renderTokens(); renderConn(); renderGuest(); renderNotifOpen();

  sub((s) => s.offices, renderTabs);
  sub((s) => (s.office ? s.office.sess : null), renderTabs);
  sub((s) => s.notifs, () => { renderDots(); renderBell(); });
  sub((s) => s.readIds, () => { renderDots(); renderBell(); });
  sub((s) => s.office, renderOffice);
  sub((s) => (s.office ? s.office.agents : null), renderTokens);
  sub((s) => s.conn, renderConn);
  sub((s) => s.guest, () => { renderGuest(); renderTabs(); renderShare(); });
  sub((s) => s.caps, () => { renderGuest(); renderTabs(); });
  sub((s) => s.guestShare, () => { renderTabs(); renderShare(); });
  sub((s) => s.ui.notifOpen, renderNotifOpen);
  sub((s) => s.ui.railDrawer, renderStaff);
  sub((s) => s.office, renderStaff);
  sub((s) => (s.office ? s.office.sess : null), renderGuest);
  offs.push(closing.subscribe(renderClosing));
  offs.push(notifyPrefs.subscribe(renderBell));

  return {
    destroy() {
      for (const off of offs) off();
      if (ro) ro.disconnect();
      tip.destroy();
      shareTip.destroy();
      closer.destroy();
      root.remove();
    },
  };
}
