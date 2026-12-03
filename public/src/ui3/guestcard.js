// Mehmon kartasi (design-system §7.6 "Mehmon", screens S5): mehmonda xodim/servis bosilsa sheet o'rniga pastda markazda
// ixcham karta — avatar, rol, holat pill, qisqa ish + yordamchilar, token, model, ✕; ostida 🔒 izoh. Terminal/composer yo'q.
// Ochiq = store.guest && store.current != null. Yopish: ✕ / Esc → actions.closeSheet().
// body.is-guest klassini ham shu modul boshqaradi (.co-owner-only elementlar mehmonda yashirinadi).
// el ga data-guestcard="open|closed" qo'yiladi (HUD kartadan yuqoriga ko'tariladi).
import { h, icon, setText, setAttr } from "./dom.js";
import { S, STATE_LABEL, stateLabel } from "./strings.js";
import { fmtTok, agentInitials, personVar, tokensOf, agentWhat } from "./util.js";

export function mount(el, { store, actions }) {
  const offs = [];
  const sub = (sel, cb) => offs.push(store.subscribe(sel, cb));

  // ---------- DOM (bir marta) ----------
  const avIni = h("span", { class: "co-avatar__ini" });
  const avIcon = icon("server");
  const nameT = h("span", { class: "co-sheet__title" });
  const pillT = h("span");
  const pillTime = h("span", { class: "co-pill__time" });
  const pill = h("span", { class: "co-pill" }, h("span", { class: "co-dot" }), pillT, pillTime);
  const whatB = h("b");
  const whatRest = h("span");
  const what = h("div", { class: "co-sheet__what" }, whatB, whatRest);
  const tokB = h("b");
  const tokChip = h("span", { class: "co-chip co-num", title: S.tip.title }, icon("token"), ` ${S.tokToday} `, tokB);
  const modelChip = h("span", { class: "co-chip", title: S.model });
  const closeBtn = h("button", { type: "button", class: "co-iconbtn", title: S.close, "aria-label": S.close, onclick: () => actions.closeSheet() }, icon("x"));
  const root = h("section", { class: "co-guestcard co-glass", role: "dialog", hidden: true },
    h("div", { class: "co-guestcard__head" },
      h("span", { class: "co-avatar co-avatar--lg", "aria-hidden": "true" }, avIni, avIcon, h("span", { class: "co-dot" })),
      h("div", { class: "co-guestcard__id" }, h("div", { class: "co-sheet__name" }, nameT, pill), what),
      tokChip, modelChip, closeBtn),
    h("div", { class: "co-guestcard__lock" }, icon("lock"), h("span", null, S.guestLock)),
  );
  el.append(root);

  // ---------- holat ----------
  function currentData() {
    const { current: c, office: o } = store.get();
    if (!c || !o) return null;
    return c.kind === "agent" ? o.agents.find((a) => a.role === c.role) || null : (o.services || []).find((x) => x.name === c.name) || null;
  }

  // ---------- render ----------
  let opener = null;
  function render() {
    const { guest, current: c } = store.get();
    document.body.classList.toggle("is-guest", !!guest);
    const d = guest ? currentData() : null;
    const open = !!d;
    if (open && root.hidden) opener = document.activeElement;
    if (!open && !root.hidden && root.contains(document.activeElement) && opener && opener.isConnected) opener.focus();
    root.hidden = !open;
    el.dataset.guestcard = open ? "open" : "closed";
    if (!open) return;

    const isAgent = c.kind === "agent";
    const st = isAgent ? (STATE_LABEL[d.state] ? d.state : "off") : (d.running ? "busy" : "error");
    setAttr(root, "data-state", st);
    setAttr(root, "data-kind", c.kind);
    const pv = isAgent ? personVar(d.color) : d.running ? "var(--co-busy)" : "var(--co-error)";
    if (pv) root.style.setProperty("--person", pv); else root.style.removeProperty("--person");

    const title = isAgent ? d.role : `${S.servicePrefix}: ${d.name}`;
    setText(nameT, title);
    setAttr(root, "aria-label", title);
    avIni.hidden = !isAgent;
    setAttr(avIcon, "hidden", isAgent);
    setText(avIni, isAgent ? agentInitials(store.get().office, d.role) : "");
    setText(pillT, isAgent ? stateLabel(st, true) : d.running ? S.serviceRunning : S.serviceStopped(d.code));
    setText(pillTime, isAgent && d.when && st !== "off" ? ` · ${d.when}` : "");

    const w = isAgent ? agentWhat(d) : "";
    const hs = isAgent && st === "busy" && Array.isArray(d.helpers) ? d.helpers.map((x) => x.type).filter(Boolean) : [];
    const sp = w.indexOf(" ");
    setText(whatB, sp > 0 ? w.slice(0, sp) : w);
    setText(whatRest, `${sp > 0 ? w.slice(sp) : ""}${hs.length ? `${w ? " · " : ""}${S.helpers.toLowerCase()} ${hs.join(", ")}` : ""}`);
    what.hidden = !w && !hs.length;

    tokChip.hidden = modelChip.hidden = !isAgent;
    if (isAgent) {
      setText(tokB, fmtTok(tokensOf(d).today));
      setText(modelChip, d.model || "");
      modelChip.hidden = !d.model;
    }
  }

  function onKey(e) {
    if (e.key !== "Escape" || e.defaultPrevented || root.hidden) return;
    const st = store.get();
    if (st.ui.modal || st.ui.notifOpen) return;
    e.preventDefault();
    actions.closeSheet();
  }
  document.addEventListener("keydown", onKey);

  // ---------- boshlang'ich chizish va obunalar ----------
  render();
  sub((s) => s.guest, render);
  sub((s) => s.current, render);
  sub(() => currentData(), render);

  return {
    destroy() {
      for (const off of offs) off();
      document.removeEventListener("keydown", onKey);
      root.remove();
      delete el.dataset.guestcard;
    },
  };
}
