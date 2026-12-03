// Ofisni yopish (design/close-office.md; kontrakt docs/tasks/close-office.md): ofis menyusi va tasdiq modali.
// topbar.js o'z el'iga mount qiladi va `openMenu(sess, anchor)` chaqiradi (faol tabdagi ⋯, tabda contextmenu, <720 — select yonidagi ⋯).
// Menyu: bitta band "Ofisni yopish…" (cp-javlonbek — aria-disabled + izoh). Modal (alertdialog, ui.modal === 'close-office'):
// ofis nomini (cp- siz) yozish; band/kutayotgan xodimlar bo'lsa amber blok va "roziman" checkbox (force:true). Sonlar faqat joriy
// ofis uchun store'dan (boshqa ofis xodimlari klientda yo'q — server err:'busy' ro'yxati bilan qaytaradi); cp-claude-office — alohida blok.
// Yuborish → actions.closeOffice → pending (Esc/scrim/Bekor ishlamaydi; tab spinneri — closing.js) → ws 'close-result' (office bo'yicha)
// yoki klient timeout. Natija §4: ok/unknown — toast, qolgan xatolar modal ichida. Boshqa joydan yopilsa — modal yopiladi + toast.
import { h, icon, setText, setAttr } from "./dom.js";
import { S } from "./strings.js";
import { officeName } from "./util.js";
import { shortRole } from "../ui/labels.js";
import { closingTracker } from "./closing.js";

export const SELF_OFFICE = "cp-claude-office";      // shu jamoa ofisi — alohida ogohlantirish
export const PERSONAL_OFFICE = "cp-javlonbek";      // shaxsiy ofis — UI'dan yopilmaydi (server ham rad etadi)
const CLIENT_TIMEOUT_S = 25;                         // server o'zi 20 s da timeout beradi — klient keyinroq
const LIST_MAX = 5;                                  // busy blokida qisqa nomlar, keyin "+N"
const MODAL = "close-office";
const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';
const T = S.closeOffice;

let seq = 0;

export function mount(el, { store, ws, actions }) {
  const offs = [];
  const sub = (sel, cb) => offs.push(store.subscribe(sel, cb));
  const st = () => store.get();
  const closing = closingTracker(ws, store);
  const id = `co-closeoffice-${++seq}`;

  // ================= menyu =================
  const menuTitle = h("div", { class: "co-menu__title", id: `${id}-mt` });
  const menuNote = h("div", { class: "co-menu__note", id: `${id}-mn`, hidden: true }, T.personal);
  const itemBtn = h("button", {
    type: "button", class: "co-menu__item co-menu__item--danger", role: "menuitem", tabindex: "-1", onclick: () => pick(),
  }, icon("power", "co-icon--sm"), h("span", null, T.item));
  const menu = h("div", { class: "co-popover co-solid co-menu", hidden: true },
    menuTitle, h("div", { class: "co-menu__list", role: "menu", "aria-labelledby": menuTitle.id }, itemBtn), menuNote);

  let menuSess = null;
  let menuOpener = null;

  function openMenu(sess, anchor) {
    if (st().guest || !sess) return;
    if (!menu.hidden && menuSess === sess && menuOpener === anchor) return closeMenu();   // ⋯ qayta bosildi
    closeMenu(false);
    if (st().ui.notifOpen) actions.setUi({ notifOpen: false });   // bir vaqtda bitta popover
    menuSess = sess;
    menuOpener = anchor || null;
    setText(menuTitle, officeName(sess));
    setAttr(menuTitle, "title", sess);
    const personal = sess === PERSONAL_OFFICE;
    setAttr(itemBtn, "aria-disabled", personal ? "true" : null);
    setAttr(itemBtn, "title", personal ? T.personal : null);
    setAttr(itemBtn, "aria-describedby", personal ? menuNote.id : null);
    menuNote.hidden = !personal;
    menu.hidden = false;
    place(anchor);
    setExpanded(true);
    itemBtn.focus();
  }

  // tab ostida chapdan (<720 — CSS bo'yicha o'ngdan); sig'masa — ekran kengligida
  function place(anchor) {
    menu.classList.remove("is-fit");
    if (!anchor || !anchor.getBoundingClientRect) return;
    const r = anchor.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    menu.style.setProperty("--menu-y", String(Math.round(r.bottom)));
    menu.style.setProperty("--menu-x", String(Math.round(r.left)));
    menu.style.setProperty("--menu-r", String(Math.round(vw - r.right)));
    const m = menu.getBoundingClientRect();
    if (m.left < 0 || m.right > vw) menu.classList.add("is-fit");
  }

  function setExpanded(v) {
    if (menuOpener && menuOpener.hasAttribute("aria-haspopup")) setAttr(menuOpener, "aria-expanded", String(v));
  }

  function closeMenu(restore = true) {
    if (menu.hidden) return;
    const had = menu.contains(document.activeElement);
    menu.hidden = true;
    setExpanded(false);
    const back = menuOpener && menuOpener.isConnected ? menuOpener : triggerFor(menuSess);
    if (restore && had && back) back.focus();
    menuOpener = null;
  }

  function pick() {
    if (!menuSess || menuSess === PERSONAL_OFFICE) return;
    const sess = menuSess;
    const from = menuOpener;
    closeMenu(false);
    openModal(sess, from);
  }

  // ↑/↓/Home/End — bandda qoladi (bitta band); Enter/Space — tugmaning o'zi; Tab — yopadi
  menu.addEventListener("keydown", (e) => {
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) { e.preventDefault(); itemBtn.focus(); }
    else if (e.key === "Tab") closeMenu(false);
  });

  /** Fokus qaytadigan joy: shu ofisning ko'rinib turgan ⋯ tugmasi, bo'lmasa tabi. */
  function triggerFor(sess) {
    if (!sess) return null;
    const esc = typeof CSS !== "undefined" && CSS.escape ? CSS.escape(sess) : sess;
    const vis = (sel) => [...el.querySelectorAll(sel)].find((x) => x.offsetParent !== null) || null;
    return vis(`[data-close-trigger][data-sess="${esc}"]`) || vis(`.co-tab[data-sess="${esc}"]`);
  }

  // ================= modal =================
  const titleT = h("h2", { class: "co-modal__title", id: `${id}-title` });
  const closeX = h("button", { type: "button", class: "co-iconbtn", title: S.close, "aria-label": S.close, onclick: () => cancel() }, icon("x"));

  const staffN = h("b", { class: "co-num" });
  const staffMeta = h("span");
  const svcN = h("b", { class: "co-num" });
  const svcMeta = h("span");
  const svcRow = h("div", { class: "co-closeoffice__stat" }, h("span", null, T.services), svcN, svcMeta);
  const stats = h("div", { class: "co-closeoffice__stats" },
    h("div", { class: "co-closeoffice__stat" }, h("span", null, T.staff), staffN, staffMeta), svcRow);

  const busyTitle = h("span");
  const busyList = h("div", { class: "co-callout__list" });
  const forceBox = h("input", { type: "checkbox", onchange: () => { forceOk = forceBox.checked; render(); } });
  const busyBox = h("div", { class: "co-callout", "data-tone": "waiting", id: `${id}-busy`, hidden: true },
    h("div", { class: "co-callout__title" }, icon("alert", "co-icon--sm"), busyTitle),
    busyList,
    h("p", { class: "co-callout__text" }, T.busyText),
    h("label", { class: "co-check" }, forceBox, h("span", null, T.force)));
  const selfBox = h("div", { class: "co-callout", "data-tone": "error", id: `${id}-self`, hidden: true },
    h("div", { class: "co-callout__title" }, icon("alert", "co-icon--sm"), T.selfTitle),
    h("p", { class: "co-callout__text" }, T.selfText));

  const nameT = h("div", { class: "co-closeoffice__name", id: `${id}-name` });
  const input = h("input", {
    id: `${id}-in`, class: "co-input co-input--mono", autocomplete: "off", autocapitalize: "none", spellcheck: "false",
    "aria-describedby": nameT.id, onfocus: () => input.scrollIntoView({ block: "center" }),
  });
  const okMark = h("span", { class: "co-closeoffice__ok", hidden: true }, icon("check"));
  const inWrap = h("div", { class: "co-input-wrap" }, input, okMark);

  const errText = h("span");
  const errLine = h("div", { class: "co-field__error", role: "alert", hidden: true }, icon("alert", "co-icon--sm"), errText);
  const cmdT = h("span");
  const copyBtn = h("button", {
    type: "button", class: "co-iconbtn co-iconbtn--sm", title: S.empty.copy, "aria-label": S.empty.copy, onclick: () => copy(T.cmd(sess)),
  }, icon("copy", "co-icon--sm"));
  const errCmd = h("div", { class: "co-codecopy", hidden: true }, h("span", { class: "t-dim", "aria-hidden": "true" }, "$"), cmdT, copyBtn);

  const note = h("span", { class: "co-modal__note", hidden: true }, T.pendingNote);
  const cancelBtn = h("button", { type: "button", class: "co-btn co-btn--ghost", onclick: () => cancel() }, T.cancel);
  const spin = h("span", { class: "co-spin", "aria-hidden": "true", hidden: true });
  const submitLabel = h("span");
  const submitBtn = h("button", { type: "submit", class: "co-btn co-btn--danger-solid" }, spin, submitLabel);
  const live = h("span", { class: "co-sr", "aria-live": "polite" });

  const modal = h("form", {
    class: "co-modal co-closeoffice", role: "alertdialog", "aria-modal": "true", "aria-labelledby": titleT.id,
    "aria-describedby": `${id}-desc`, tabindex: "-1", novalidate: true, onsubmit: (e) => { e.preventDefault(); submit(); },
  },
    h("header", { class: "co-modal__head" },
      h("span", { class: "co-modal__icon co-modal__icon--danger", "aria-hidden": "true" }, icon("power", "co-icon--lg")),
      h("div", { class: "co-modal__headtext" }, titleT, h("p", { class: "co-modal__desc", id: `${id}-desc` }, T.desc)),
      closeX),
    h("div", { class: "co-modal__body" },
      stats, busyBox, selfBox,
      h("div", { class: "co-field" },
        h("label", { class: "co-field__label", for: input.id }, T.typeLabel), nameT, inWrap,
        h("div", { class: "co-closeoffice__err" }, errLine, errCmd))),
    h("footer", { class: "co-modal__foot" }, note, cancelBtn, submitBtn),
    live,
  );
  const root = h("div", { class: "co-scrim", hidden: true }, modal);
  el.append(menu, root);

  // ---------- holat ----------
  let sess = null;            // modal ofisi
  let opener = null;
  let pending = false;
  let error = null;           // refused | personal | busy-request | failed | timeout | conn
  let retry = false;          // tugma matni "Qayta urinish" (failed, timeout)
  let forceOk = false;
  let serverBusy = null;      // err:'busy' ro'yxati (boshqa ofis uchun yagona manba)
  let serverFresh = false;    // joriy ofis: server ro'yxati keyingi state'gacha
  let prevBusy = new Set();
  let requested = null;       // close_office yuborilgan ofis (timeout'dan keyingi kech javob ham qabul qilinadi)
  let timer = null;
  const toasted = new Set();  // "yopildi" toast'i chiqqan ofislar (takrorlanmasin)

  const isOpen = () => !root.hidden;

  /** Band (busy) va kutayotgan (waiting) rollar; live — joriy ofis store'dan. */
  function busyInfo() {
    const o = st().office;
    if (o && o.sess === sess) {
      const agents = o.agents || [];
      const busy = agents.filter((a) => a.state === "busy").map((a) => a.role);
      const waiting = agents.filter((a) => a.state === "waiting").map((a) => a.role);
      if (!busy.length && !waiting.length && serverFresh && serverBusy) return { busy: serverBusy, waiting: [], live: true, agents, services: o.services || [] };
      return { busy, waiting, live: true, agents, services: o.services || [] };
    }
    return { busy: serverBusy || [], waiting: [], live: false, agents: [], services: [] };
  }

  const ERR = () => ({ refused: T.errRefused, personal: T.errPersonal || T.errRefused, "busy-request": T.errBusyReq, failed: T.errFailed, timeout: T.errTimeout, conn: T.errConn });

  function render() {
    if (!isOpen()) return;
    const info = busyInfo();
    const total = info.busy.length + info.waiting.length;
    // yangi band xodim paydo bo'lsa — rozilik qayta so'raladi (bilmagan busy'ni tasodifan majburlamaslik)
    const now = new Set([...info.busy, ...info.waiting]);
    for (const r of now) if (!prevBusy.has(r)) { forceOk = false; break; }
    prevBusy = now;
    if (!total) forceOk = false;
    forceBox.checked = forceOk;

    stats.hidden = !info.live;
    if (info.live) {
      setText(staffN, String(info.agents.length));
      setText(staffMeta, [info.busy.length ? T.running(info.busy.length) : "", info.waiting.length ? T.waiting(info.waiting.length) : ""]
        .filter(Boolean).map((x) => `· ${x}`).join(" "));
      const run = info.services.filter((s) => s.running).length;
      svcRow.hidden = !info.services.length;
      setText(svcN, String(info.services.length));
      setText(svcMeta, run ? `· ${T.running(run)}` : "");
    }

    busyBox.hidden = !total;
    setText(busyTitle, T.busyTitle(total));
    const names = [...info.busy.map(shortRole), ...info.waiting.map((r) => `${shortRole(r)} ${T.waitTag}`)];
    setText(busyList, names.slice(0, LIST_MAX).join(" · ") + (names.length > LIST_MAX ? ` ${T.moreN(names.length - LIST_MAX)}` : ""));
    selfBox.hidden = sess !== SELF_OFFICE;
    setAttr(modal, "aria-describedby", [`${id}-desc`, total ? busyBox.id : null, sess === SELF_OFFICE ? selfBox.id : null].filter(Boolean).join(" "));

    const match = input.value.trim() === officeName(sess);
    okMark.hidden = !match;
    const connOk = st().conn === "open";
    submitBtn.disabled = pending || !match || (total > 0 && !forceOk) || !connOk || error === "refused" || error === "personal";
    setAttr(submitBtn, "aria-busy", pending ? "true" : null);
    setAttr(submitBtn, "title", !connOk && !pending ? S.connTitle(st().conn) : null);
    spin.hidden = !pending;
    setText(submitLabel, pending ? T.pending : retry ? T.retry : total ? T.submitForce : T.submit);
    input.disabled = pending;
    forceBox.disabled = pending;
    cancelBtn.disabled = pending;
    closeX.disabled = pending;
    note.hidden = !pending;
    setAttr(modal, "aria-busy", pending ? "true" : null);

    const msg = (error && ERR()[error]) || "";
    errLine.hidden = !msg;
    setText(errText, msg);
    errCmd.hidden = error !== "failed";
    setText(cmdT, T.cmd(sess));
  }

  function openModal(target, from) {
    if (st().guest || !target) return;
    sess = target;
    opener = from || null;
    pending = false; error = null; retry = false; forceOk = false;
    serverBusy = null; serverFresh = false; prevBusy = new Set();
    input.value = "";
    setText(titleT, T.title(officeName(target)));
    setAttr(titleT, "title", target);
    setText(nameT, officeName(target));
    setText(live, "");
    root.hidden = false;
    if (st().ui.modal !== MODAL) actions.setUi({ modal: MODAL });   // boshqa komponentlar (sheet Esc, maslahatlar) modal ochiqligini bilsin
    render();
    input.focus();
  }

  function closeModal() {
    if (!isOpen()) return;
    const active = document.activeElement;
    const had = root.contains(active) || !active || active === document.body;
    root.hidden = true;
    const back = opener && opener.isConnected && opener.offsetParent !== null ? opener : triggerFor(sess);
    if (had && back) back.focus();
    opener = null;
    sess = null;
    if (st().ui.modal === MODAL) actions.setUi({ modal: null });
  }

  function cancel() { if (!pending) closeModal(); }

  function finishPending() {
    pending = false;
    if (timer) { clearTimeout(timer); timer = null; }
  }

  /** Natijadan keyin fokus: faol tugma (qayta urinish), aks holda input. */
  function focusAfter() {
    if (!isOpen()) return;
    (submitBtn.disabled ? input : submitBtn).focus();
  }

  function submit() {
    if (!isOpen() || pending) return;
    render();
    if (submitBtn.disabled) return;
    const info = busyInfo();
    const force = info.busy.length + info.waiting.length > 0;
    error = null;
    retry = false;
    if (actions.closeOffice(sess, { force }) === false) { error = "conn"; render(); return; }
    pending = true;
    requested = sess;
    closing.set(sess, "pending");
    if (timer) clearTimeout(timer);
    timer = setTimeout(onTimeout, CLIENT_TIMEOUT_S * 1000);
    if (modal.contains(document.activeElement)) modal.focus();   // boshqaruvlar disabled bo'ladi — fokus modalda qoladi
    render();
    setText(live, T.pending);
  }

  function onTimeout() {
    timer = null;
    if (!pending) return;
    finishPending();
    closing.set(sess, null);
    error = "timeout";
    retry = true;
    setText(live, "");
    render();
    focusAfter();
  }

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      actions.toast(S.empty.copied);
    } catch {
      actions.toast(S.empty.copyFail, { warn: true });
    }
  }

  // ---------- server javobi ----------
  offs.push(ws.on("close-result", (m) => {
    if (!m || typeof m.office !== "string" || m.office !== requested) return;
    const office = m.office;
    const here = isOpen() && sess === office;
    if (here) finishPending();
    requested = null;
    setText(live, "");
    if (m.ok) {
      closing.set(office, "closed");   // tab poller yangilanishida yo'qoladi
      const s = st();
      const next = s.office && s.office.sess === office ? (s.offices || []).find((x) => x !== office) : null;
      toasted.add(office);
      actions.toast(T.ok(officeName(office)), { state: "idle", meta: next ? T.okSwitched(officeName(next)) : T.okMeta });
      if (here) closeModal();
      return;
    }
    closing.set(office, null);
    if (m.err === "guest") { console.warn("close_office: mehmon rad etildi"); render(); return; }
    if (m.err === "unknown") {
      if (here) closeModal();
      actions.toast(T.already, { state: "idle" });
      return;
    }
    if (!here) return;   // modal yopilgan (timeout'dan keyin) — xato ko'rsatilmaydi
    if (m.err === "busy") {
      serverBusy = Array.isArray(m.busy) ? m.busy.map(String) : [];
      serverFresh = true;
      error = null;
      retry = false;
      render();
      if (!busyBox.hidden) forceBox.focus(); else focusAfter();
      return;
    }
    error = m.err === "refused" || m.err === "personal" ? m.err : m.err === "busy-request" ? "busy-request" : m.err === "timeout" ? "timeout" : "failed";
    retry = error === "failed" || error === "timeout";
    render();
    focusAfter();
  }));

  // boshqa klient/CLI yopdi (office-closing 'closed') — info toast; shu ofis modali ochiq bo'lsa yopiladi
  offs.push(closing.subscribe((office, state, msg) => {
    if (state !== "closed" || !msg || office === requested) return;
    if (!toasted.has(office)) { toasted.add(office); actions.toast(T.gone(officeName(office)), { state: "idle" }); }
    if (isOpen() && sess === office && !pending) closeModal();
  }));

  // ---------- klaviatura: Esc (menyu / modal), modal fokus tuzog'i ----------
  function onKey(e) {
    if (!menu.hidden && e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeMenu(); return; }
    if (!isOpen()) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancel(); return; }
    if (e.key !== "Tab") return;
    const f = [...modal.querySelectorAll(FOCUSABLE)].filter((x) => x.offsetParent !== null || x === document.activeElement);
    if (!f.length) { e.preventDefault(); modal.focus(); return; }
    const first = f[0];
    const last = f[f.length - 1];
    if (!modal.contains(document.activeElement) || document.activeElement === modal) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  function onDown(e) {
    if (menu.hidden || menu.contains(e.target)) return;
    if (menuOpener && menuOpener.contains(e.target)) return;   // ⋯ ning o'zi — click toggle qiladi
    closeMenu(false);
  }
  const onResize = () => closeMenu(false);
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("pointerdown", onDown, true);
  window.addEventListener("resize", onResize);
  root.addEventListener("pointerdown", (e) => { if (e.target === root) cancel(); });

  // ---------- obunalar ----------
  sub((s) => (s.office ? s.office.agents : null), () => {
    const o = st().office;
    if (isOpen() && o && o.sess === sess) { serverFresh = false; render(); }
  });
  sub((s) => (s.office ? s.office.services : null), render);
  sub((s) => (s.office ? s.office.sess : null), render);
  sub((s) => s.offices, (next, prev) => {
    const list = next || [];
    const before = prev || [];
    for (const x of [...toasted]) if (list.includes(x) && !before.includes(x)) toasted.delete(x);   // qayta ochildi
    if (!menu.hidden && menuSess && !list.includes(menuSess)) closeMenu(false);
    if (isOpen() && !pending && sess && !list.includes(sess)) {
      const gone = sess;
      closeModal();
      if (!toasted.has(gone)) { toasted.add(gone); actions.toast(T.gone(officeName(gone)), { state: "idle" }); }
    }
  });
  sub((s) => s.conn, (c) => {
    if (pending && c !== "open") {
      finishPending();
      closing.set(sess, null);
      requested = null;
      error = "conn";
      setText(live, "");
    }
    render();
  });
  sub((s) => s.guest, (g) => { if (g) { closeMenu(false); finishPending(); closeModal(); } });
  sub((s) => s.ui.modal, (m) => {
    if (m) closeMenu(false);
    if (m !== MODAL && isOpen() && !pending) closeModal();
  });
  input.addEventListener("input", render);

  return {
    openMenu,
    closeMenu,
    destroy() {
      for (const off of offs) off();
      if (timer) clearTimeout(timer);
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("resize", onResize);
      menu.remove();
      root.remove();
    },
  };
}
