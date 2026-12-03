// Servis shkafi menyusi (bus 'rack-menu'). Kamera tugmalari, "Boshqaruv ?" va klaviatura — ui3/hud.js da.
// TODO: menyu ui3'ga ko'chgach bu fayl o'chiriladi.
import { el } from "../core/format.js";

export function mount(wrap, { bus, actions }) {
  // servislar ko'p bo'lsa — shkaf bosilganda menyu
  let menu = null;
  bus.on("rack-menu", (services) => {
    if (menu) menu.remove();
    menu = el("div", "card rack-menu");
    for (const s of services) {
      const b = el("button", "btn", `${s.running ? "🟢" : "🔴"} ${s.name}${s.running ? "" : ` (kod ${s.code})`}`);
      b.onclick = (e) => { e.stopPropagation(); menu.remove(); menu = null; actions.openService(s.name); };
      menu.appendChild(b);
    }
    wrap.appendChild(menu);
    const m = menu;
    setTimeout(() => document.addEventListener("click", () => { m.remove(); if (menu === m) menu = null; }, { once: true }), 0);
  });
}
