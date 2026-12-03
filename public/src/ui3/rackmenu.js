// Servislar menyusi (eski ui/hud.js dagi rack-menu o'rnida; store-api §4): core actions.openRack() bir nechta servis
// bo'lsa bus "rack-menu" (Service[]) chiqaradi → kichik popover: nom, holat (data-state busy|error), chiqish kodi.
// Bosish / Enter → actions.openService(name). Klaviatura: ↑/↓, Home/End, Esc (fokus qaytadi); tashqariga bosish yopadi.
// Holat store'dan jonli yangilanadi; ofis almashsa yoki servis qolmasa — yopiladi.
import { h, icon, setText, setAttr } from "./dom.js";
import { S } from "./strings.js";

export function mount(el, { store, bus, actions }) {
  const offs = [];

  const titleId = "co-rackmenu-title";
  const count = h("span", { class: "co-muted co-num" });
  const list = h("div", { class: "co-rackmenu__list", role: "menu", "aria-labelledby": titleId });
  const root = h("div", { class: "co-popover co-solid co-rackmenu", hidden: true },
    h("div", { class: "co-popover__head" }, h("h2", { class: "co-popover__title", id: titleId }, S.rack.title), count),
    list);
  el.append(root);

  let names = null;     // payload'dagi servislar tartibi
  let opener = null;
  let sess = null;
  const items = new Map();   // name -> { btn, what }

  const services = () => {
    const o = store.get().office;
    const all = o ? o.services || [] : [];
    return (names || []).map((n) => all.find((s) => s.name === n)).filter(Boolean);
  };

  function item(name) {
    let it = items.get(name);
    if (it) return it;
    const what = h("span", { class: "co-rackmenu__what" });
    const btn = h("button", {
      type: "button", class: "co-rackmenu__item", role: "menuitem", tabindex: "-1",
      onclick: () => { close(false); actions.openService(name); },
      onpointerenter: () => actions.highlight({ kind: "rack" }),
    }, h("span", { class: "co-avatar", "aria-hidden": "true" }, icon("server"), h("span", { class: "co-dot" })),
      h("span", { class: "co-rackmenu__body" }, h("span", { class: "co-rackmenu__name" }, name), what));
    it = { btn, what };
    items.set(name, it);
    return it;
  }

  function render() {
    if (root.hidden) return;
    const svcs = services();
    if (!svcs.length) return close(false);
    const nodes = svcs.map((s) => {
      const it = item(s.name);
      const st = s.running ? "busy" : "error";
      setAttr(it.btn, "data-state", st);
      it.btn.style.setProperty("--person", s.running ? "var(--co-busy)" : "var(--co-error)");
      const txt = s.running ? S.serviceRunning : S.serviceStopped(s.code);
      setText(it.what, txt);
      setAttr(it.btn, "aria-label", `${s.name} — ${txt}`);
      return it.btn;
    });
    // faqat joyi o'zgargan tugun ko'chadi — fokusdagi qator yo'qolmasin
    nodes.forEach((n, i) => { if (list.children[i] !== n) list.insertBefore(n, list.children[i] || null); });
    while (list.children.length > nodes.length) list.lastElementChild.remove();
    setText(count, `${svcs.filter((s) => s.running).length}/${svcs.length}`);
  }

  function open(payload) {
    const arr = Array.isArray(payload) ? payload : [];
    if (!arr.length) return;
    names = arr.map((s) => s.name);
    sess = store.get().office ? store.get().office.sess : null;
    if (root.hidden) opener = document.activeElement;
    if (store.get().ui.notifOpen) actions.setUi({ notifOpen: false });   // bir vaqtda bitta popover
    root.hidden = false;
    render();
    const first = list.querySelector(".co-rackmenu__item");
    if (first) first.focus();
  }

  function close(restore = true) {
    if (root.hidden) return;
    const hadFocus = root.contains(document.activeElement);
    root.hidden = true;
    actions.highlight(null);
    if (restore && hadFocus && opener && opener.isConnected && opener !== document.body) opener.focus();
    opener = null;
  }

  // klaviatura: menyu ichida ↑/↓/Home/End; Esc (capture — sheet Esc'iga yetmasin)
  list.addEventListener("keydown", (e) => {
    const all = [...list.querySelectorAll(".co-rackmenu__item")];
    const i = all.indexOf(document.activeElement);
    let next = null;
    if (e.key === "ArrowDown") next = all[(i + 1) % all.length];
    else if (e.key === "ArrowUp") next = all[(i - 1 + all.length) % all.length];
    else if (e.key === "Home") next = all[0];
    else if (e.key === "End") next = all[all.length - 1];
    else if (e.key === "Tab") return close(false);
    if (!next) return;
    e.preventDefault();
    next.focus();
  });
  function onEsc(e) {
    if (e.key !== "Escape" || root.hidden) return;
    e.preventDefault();
    e.stopPropagation();
    close();
  }
  function onDown(e) {
    if (!root.hidden && !root.contains(e.target)) close(false);
  }
  document.addEventListener("keydown", onEsc, true);
  document.addEventListener("pointerdown", onDown, true);

  offs.push(bus.on("rack-menu", open));
  offs.push(store.subscribe((s) => (s.office ? s.office.services : null), () => {
    const o = store.get().office;
    if (!o || o.sess !== sess) close(false); else render();
  }));
  offs.push(store.subscribe((s) => s.ui.modal, (m) => { if (m) close(false); }));

  return {
    destroy() {
      for (const off of offs) off();
      document.removeEventListener("keydown", onEsc, true);
      document.removeEventListener("pointerdown", onDown, true);
      root.remove();
    },
  };
}
