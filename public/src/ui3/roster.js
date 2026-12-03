// Xodimlar paneli — rail (design-system §7.3). Guruhlar: Sizni kutyapti → (To'xtagan) → Ishlayapti → Bo'sh → Servislar.
// Qator DOM'i role bo'yicha saqlanadi va faqat o'zgargan agent obyekti qayta chiziladi.
// Hover → actions.highlight(target|null); bosish → actions.openAgent(role); 1–9 → n-xodim; [ → yig'ish.
import { h, icon, setText, setAttr, plainKey } from "./dom.js";
import { S, STATE_LABEL } from "./strings.js";
import { officeName, initials, personVar, groupOf, GROUP_ORDER, agentWhat } from "./util.js";

export function mount(el, { store, actions }) {
  const offs = [];
  const sub = (sel, cb) => offs.push(store.subscribe(sel, cb));

  // ---------- DOM (bir marta) ----------
  const title = h("div", { class: "co-rail__title" }, S.staff);
  const subT = h("div", { class: "co-rail__sub" });
  const toggleBtn = h("button", { type: "button", class: "co-iconbtn co-iconbtn--sm", onclick: () => toggle() }, icon("panel"));
  const pillWaiting = h("span", { class: "co-pill", "data-state": "waiting" }, h("span", { class: "co-dot" }), h("span", { class: "co-num" }));
  const pillBusy = h("span", { class: "co-pill", "data-state": "busy" }, h("span", { class: "co-dot" }), h("span"));
  const pillIdle = h("span", { class: "co-pill", "data-state": "idle" }, h("span", { class: "co-dot" }), h("span"));
  const list = h("div", { class: "co-rail__list" });
  const root = h("aside", { class: "co-rail co-glass", "aria-label": S.staff },
    h("div", { class: "co-rail__head" }, h("div", { class: "co-rail__headtext" }, title, subT), toggleBtn),
    h("div", { class: "co-rail__summary" }, pillWaiting, pillBusy, pillIdle),
    list,
    h("div", { class: "co-rail__foot" }, icon("keyboard", "co-icon--sm"),
      h("span", null, h("span", { class: "co-kbd" }, "1"), "–", h("span", { class: "co-kbd" }, "9"), ` ${S.railHint} · `,
        h("span", { class: "co-kbd" }, "["), ` ${S.railHintCollapse}`)),
  );
  el.append(root);

  // ---------- agent qatorlari (role bo'yicha) ----------
  const recs = new Map();       // role -> rec
  const svcRecs = new Map();    // name -> rec
  const headers = new Map();    // guruh -> sarlavha elementi

  function header(key) {
    if (!headers.has(key)) headers.set(key, h("div", { class: "co-rail__group", role: "heading", "aria-level": "3" }));
    return headers.get(key);
  }

  function createRec(role) {
    const dot = h("span", { class: "co-dot" });
    const ini = h("span", { class: "co-avatar__ini" });
    const num = h("span", { class: "co-agent__num co-num", "aria-hidden": "true" });
    const name = h("span", { class: "co-agent__name" });
    const what = h("span", { class: "co-agent__what" });
    const helpers = h("span", { class: "co-agent__helpers", hidden: true });
    const when = h("span", { class: "co-num" });
    const model = h("span");
    const btn = h("button", {
      type: "button", class: "co-agent",
      onclick: () => actions.openAgent(role),
      onpointerenter: () => actions.highlight({ kind: "agent", role }),
      onpointerleave: () => actions.highlight(null),
      onfocus: () => actions.highlight({ kind: "agent", role }),
      onblur: () => actions.highlight(null),
    },
      h("span", { class: "co-avatar", "aria-hidden": "true" }, ini, dot),
      h("span", { class: "co-agent__body" }, h("span", { class: "co-agent__role" }, num, name), what, helpers),
      h("span", { class: "co-agent__side" }, when, model),
    );
    const answer = h("button", {
      type: "button", class: "co-btn co-btn--ghost co-btn--sm co-agent__answer co-owner-only", hidden: true,
      onclick: () => actions.openAgent(role),
    }, S.answer);
    const wrap = h("div", { class: "co-agent-row", "data-role": role }, btn, answer);
    return { wrap, btn, ini, num, name, what, helpers, when, model, answer, agent: null, n: 0, guest: null };
  }

  function updateRec(r, a, n, guest) {
    if (r.agent === a && r.n === n && r.guest === guest) return;
    r.agent = a; r.n = n; r.guest = guest;
    const st = STATE_LABEL[a.state] ? a.state : "off";
    setAttr(r.btn, "data-state", st);
    const pv = personVar(a.color);
    if (pv) r.btn.style.setProperty("--person", pv); else r.btn.style.removeProperty("--person");
    setText(r.ini, initials(a.role));
    setText(r.num, n <= 9 ? String(n) : "");
    r.num.hidden = n > 9;
    setText(r.name, a.role);
    setText(r.what, agentWhat(a));
    setText(r.when, st === "off" ? "" : a.when || "");
    setText(r.model, a.model || "");
    setAttr(r.btn, "title", `${a.role} — ${STATE_LABEL[st]}${a.when && st !== "off" ? ` · ${a.when}` : ""}`);
    setAttr(r.btn, "aria-keyshortcuts", n <= 9 ? String(n) : null);
    const hs = st === "busy" && Array.isArray(a.helpers) ? a.helpers : [];
    r.helpers.hidden = !hs.length;
    r.helpers.replaceChildren(...hs.map((x) => h("span", { class: "co-helper", title: x.desc || null }, icon("robot"), x.type || "")));
    r.answer.hidden = guest || !(st === "waiting" && a.permission);
  }

  function createSvcRec(name) {
    const what = h("span", { class: "co-agent__what" });
    const btn = h("button", {
      type: "button", class: "co-agent co-agent--service",
      onclick: () => actions.openService(name),
      onpointerenter: () => actions.highlight({ kind: "rack" }),
      onpointerleave: () => actions.highlight(null),
    },
      h("span", { class: "co-avatar", "aria-hidden": "true" }, icon("server"), h("span", { class: "co-dot" })),
      h("span", { class: "co-agent__body" }, h("span", { class: "co-agent__role" }, h("span", { class: "co-agent__name" }, name)), what),
    );
    const wrap = h("div", { class: "co-agent-row", "data-service": name }, btn);
    return { wrap, btn, what, svc: null };
  }

  function updateSvcRec(r, s) {
    if (r.svc === s) return;
    r.svc = s;
    const st = s.running ? "busy" : "error";
    setAttr(r.btn, "data-state", st);
    r.btn.style.setProperty("--person", s.running ? "var(--co-busy)" : "var(--co-error)");
    const txt = s.running ? S.serviceRunning : S.serviceStopped(s.code);
    setText(r.what, txt);
    setAttr(r.btn, "title", `${S.servicePrefix}: ${s.name} — ${txt}`);
  }

  /** Ro'yxat tugunlarini kerakli tartibga keltiradi (faqat joyi o'zgargan tugun ko'chadi). */
  function order(nodes) {
    for (let i = 0; i < nodes.length; i++) {
      if (list.children[i] !== nodes[i]) list.insertBefore(nodes[i], list.children[i] || null);
    }
    while (list.children.length > nodes.length) list.lastElementChild.remove();
  }

  function renderList() {
    const { office, guest } = store.get();
    const agents = office ? office.agents : [];
    const services = office ? office.services || [] : [];
    root.hidden = !office || (!agents.length && !services.length);

    const seen = new Set();
    const groups = { waiting: [], error: [], busy: [], idle: [] };
    agents.forEach((a, i) => {
      seen.add(a.role);
      let r = recs.get(a.role);
      if (!r) { r = createRec(a.role); recs.set(a.role, r); }
      updateRec(r, a, i + 1, !!guest);
      groups[groupOf(a.state)].push(r.wrap);
    });
    for (const role of [...recs.keys()]) if (!seen.has(role)) { recs.get(role).wrap.remove(); recs.delete(role); }

    const sseen = new Set();
    const svcNodes = services.map((s) => {
      sseen.add(s.name);
      let r = svcRecs.get(s.name);
      if (!r) { r = createSvcRec(s.name); svcRecs.set(s.name, r); }
      updateSvcRec(r, s);
      return r.wrap;
    });
    for (const n of [...svcRecs.keys()]) if (!sseen.has(n)) { svcRecs.get(n).wrap.remove(); svcRecs.delete(n); }

    const nodes = [];
    for (const g of GROUP_ORDER) {
      if (!groups[g].length) continue;
      const hd = header(g);
      setText(hd, `${S.groups[g]} · ${groups[g].length}`);
      nodes.push(hd, ...groups[g]);
    }
    if (svcNodes.length) {
      const hd = header("services");
      const up = services.filter((s) => s.running).length;
      setText(hd, `${S.groups.services} · ${up}/${services.length}`);
      nodes.push(hd, ...svcNodes);
    }
    order(nodes);

    // sarlavha va xulosa
    setText(subT, office ? S.staffSub(agents.length, officeName(office.sess)) : "");
    const cnt = (f) => agents.filter(f).length;
    const w = cnt((a) => a.state === "waiting");
    pillWaiting.hidden = !w;
    setText(pillWaiting.lastChild, S.sumWaitingPill(w));
    setAttr(pillWaiting, "title", S.sumWaiting(w));
    setText(pillBusy.lastChild, S.sumBusy(cnt((a) => a.state === "busy" || a.state === "talk")));
    setText(pillIdle.lastChild, S.sumIdle(cnt((a) => a.state === "idle" || a.state === "off")));
    renderSelection();
  }

  function renderSelection() {
    const cur = store.get().current;
    for (const [role, r] of recs) {
      const on = !!cur && cur.kind === "agent" && cur.role === role;
      r.btn.classList.toggle("is-selected", on);
      setAttr(r.btn, "aria-current", on ? "true" : null);
    }
    for (const [name, r] of svcRecs) {
      const on = !!cur && cur.kind === "service" && cur.name === name;
      r.btn.classList.toggle("is-selected", on);
      setAttr(r.btn, "aria-current", on ? "true" : null);
    }
  }

  // ---------- yig'ish: pref (ui.railCollapsed) + sheet ≥64vh da avtomatik + vaqtinchalik "peek" ----------
  let peek = false;
  const snapOf = (ui) => (ui.sheetMax ? 92 : ui.sheetSnap || 64);
  // mehmonda sheet ixcham karta (rail'ni yopmaydi) — avtomatik yig'ish yo'q
  const sheetSnap = () => { const { current, ui, guest } = store.get(); return current && !guest ? snapOf(ui) : null; };
  const autoCollapsed = () => (sheetSnap() || 0) >= 64;
  const looksCollapsed = () => getComputedStyle(title).display === "none";   // tor ekranda CSS o'zi yig'adi

  function renderCollapse() {
    const { ui } = store.get();
    const collapsed = (autoCollapsed() || !!ui.railCollapsed) && !peek;
    root.classList.toggle("is-collapsed", collapsed);
    root.classList.toggle("is-open", peek);
    const snap = sheetSnap();
    setAttr(root, "data-sheet", snap ? String(snap) : null);
    const label = collapsed || looksCollapsed() ? S.railExpand : S.railCollapse;
    setAttr(toggleBtn, "aria-label", label);
    setAttr(toggleBtn, "title", `${label} ( [ )`);
    setAttr(toggleBtn, "aria-expanded", String(!(collapsed || looksCollapsed())));
  }

  function toggle() {
    const ui = store.get().ui;
    if (peek) peek = false;
    else if (autoCollapsed() || (!ui.railCollapsed && looksCollapsed())) peek = true;
    else return actions.setUi({ railCollapsed: !ui.railCollapsed });
    renderCollapse();
  }

  // ---------- klaviatura ----------
  function onKey(e) {
    if (!plainKey(e) || root.hidden) return;
    const st = store.get();
    if (st.ui.modal) return;
    const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
    if (m) {
      const a = st.office && st.office.agents[Number(m[1]) - 1];
      if (!a) return;
      e.preventDefault();
      actions.openAgent(a.role);
    } else if (e.code === "BracketLeft") {
      e.preventDefault();
      toggle();
    }
  }
  document.addEventListener("keydown", onKey);

  // ---------- boshlang'ich chizish va obunalar ----------
  renderList();
  renderCollapse();
  sub((s) => s.office, renderList);
  sub((s) => s.guest, () => { renderList(); renderCollapse(); });
  sub((s) => s.current, () => { peek = false; renderSelection(); renderCollapse(); });
  sub((s) => s.ui.railCollapsed, renderCollapse);
  sub((s) => snapOf(s.ui), renderCollapse);

  return {
    destroy() {
      for (const off of offs) off();
      document.removeEventListener("keydown", onKey);
      root.remove();
    },
  };
}
