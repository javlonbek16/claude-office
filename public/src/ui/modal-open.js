// "Ofis ochish" oynasi: papka, suhbatlar ro'yxati, ochish.
import { el } from "../core/format.js";

export function mount(modal, { store, ws, actions }) {
  const dir = modal.querySelector("#m-dir");
  const box = modal.querySelector("#m-convos");
  const close = () => actions.setUi({ modal: null });

  store.subscribe((s) => s.ui.modal, (m) => {
    const open = m === "open-office";
    if (open) {
      const o = store.get().office;
      dir.value = o ? o.dir : "";
      box.textContent = "";
    }
    modal.hidden = !open;
  });
  modal.hidden = store.get().ui.modal !== "open-office";

  modal.querySelector("#m-cancel").onclick = close;
  modal.querySelector("#m-load").onclick = () => actions.loadConvos(dir.value);
  modal.querySelector("#m-go").onclick = () => {
    const pick = modal.querySelector("input[name=convo]:checked");
    if (actions.openOffice(dir.value, pick && pick.value ? pick.value : null)) close();
  };

  ws.on("convos", (m) => {
    box.textContent = "";
    const add = (value, text, sub, checked) => {
      const l = el("label");
      const r = el("input");
      Object.assign(r, { type: "radio", name: "convo", value, checked });
      l.append(r, text);
      if (sub) l.append(" ", el("small", null, sub));
      box.appendChild(l);
    };
    add("", "Yangi suhbat", "", true);
    for (const c of m.list || []) add(c.id, c.title, c.when, false);
  });
  ws.on("opened", (m) => actions.toast(m.ok ? "✓ Ofis ochildi" : `Ofis ochilmadi: ${m.err || "xato"}`, { warn: !m.ok }));
}
