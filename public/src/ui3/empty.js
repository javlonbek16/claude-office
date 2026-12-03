// Bo'sh holat (design-system §7.10, §7.11, screens S6):
// - ochiq ofis yo'q → markazda karta "Ofis hali bo'sh" + "Ofis ochish" (faqat egasi) + `cpanel ~/loyiha` nusxa tugmasi;
// - ofis bor, xodim yo'q → "Ofisda hali xodim yo'q" (CTA'siz);
// - aloqa uzilib tiklansa → toast "Aloqa tiklandi" (pill — topbar.js).
// el ga data-empty="none|office|agents" qo'yiladi (sahna xiralashtirish/attract uchun main.js shunga qaraydi).
import { h, icon, setText } from "./dom.js";
import { S } from "./strings.js";

export function mount(el, { store, actions }) {
  const offs = [];
  const sub = (sel, cb) => offs.push(store.subscribe(sel, cb));

  // ---------- DOM (bir marta) ----------
  const title = h("h2", { class: "co-empty__title" });
  const text = h("p", { class: "co-empty__text" });
  const cta = h("button", {
    type: "button", class: "co-btn co-btn--primary co-btn--lg co-btn--block co-owner-only",
    onclick: () => actions.setUi({ modal: "open-office" }),
  }, icon("plus"), S.openOffice);
  const copyBtn = h("button", {
    type: "button", class: "co-iconbtn co-iconbtn--sm", title: S.empty.copy, "aria-label": S.empty.copy, onclick: () => copy(),
  }, icon("copy", "co-icon--sm"));
  const cmd = h("div", { class: "co-empty__cmd co-owner-only" },
    h("div", { class: "co-empty__or" }, S.empty.or),
    h("div", { class: "co-codecopy" }, h("span", { class: "t-dim", "aria-hidden": "true" }, "$"), h("span", null, S.modal.cmd), copyBtn));
  const root = h("section", { class: "co-empty co-glass", role: "region", "aria-label": S.empty.region, hidden: true },
    h("span", { class: "co-empty__art", "aria-hidden": "true" }, icon("users")),
    title, text, cta, cmd);
  el.append(root);

  async function copy() {
    try {
      await navigator.clipboard.writeText(S.modal.cmd);
      actions.toast(S.empty.copied);
    } catch {
      actions.toast(S.empty.copyFail, { warn: true });
    }
  }

  // ---------- render ----------
  function kind() {
    const { office } = store.get();
    if (!office) return "office";
    return !(office.agents || []).length && !(office.services || []).length ? "agents" : "none";
  }

  function render() {
    const k = kind();
    const guest = !!store.get().guest;
    el.dataset.empty = k;
    root.hidden = k === "none";
    if (k === "none") return;
    root.dataset.kind = k;
    setText(title, k === "office" ? S.empty.title : S.empty.noAgentsTitle);
    setText(text, k === "agents" ? S.empty.noAgentsText : guest ? S.empty.guestText : S.empty.text);
    cta.hidden = k !== "office" || guest;
    cmd.hidden = k !== "office" || guest;
  }

  // aloqa tiklandi (oldin ochiq bo'lgan bo'lsa)
  let wasOpen = store.get().conn === "open";
  let lost = false;
  function renderConn() {
    const c = store.get().conn;
    if (c === "open") {
      if (lost && wasOpen) actions.toast(S.empty.connBack);
      wasOpen = true;
      lost = false;
    } else if (wasOpen) lost = true;
  }

  // ---------- boshlang'ich chizish va obunalar ----------
  render();
  sub(kind, render);
  sub((s) => s.guest, render);
  sub((s) => s.conn, renderConn);

  return {
    destroy() {
      for (const off of offs) off();
      root.remove();
      delete el.dataset.empty;
    },
  };
}
