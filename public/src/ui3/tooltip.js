// Boy tooltip (.co-tip--rich): anchor `.co-tipwrap` ichiga joylanadi, joylashuv CSS'da.
// Mazmun har ochilishda build() dan qayta olinadi (eng yangi holat).
import { h } from "./dom.js";

let seq = 0;

/**
 * @param {HTMLElement} wrap   `.co-tipwrap` (position: relative)
 * @param {HTMLElement} anchor hover/fokus oladigan element (wrap ichida)
 * @param {() => Array<[string, string] | string>} build  qatorlar: [label, qiymat] yoki sarlavha satri
 * @returns {{ destroy(): void }}
 */
export function richTip(wrap, anchor, build) {
  const id = `co-tip-${++seq}`;
  const tip = h("div", { class: "co-tip co-tip--rich", role: "tooltip", id, hidden: true });
  wrap.append(tip);
  anchor.setAttribute("aria-describedby", id);

  const show = () => {
    const rows = build() || [];
    tip.replaceChildren(...rows.map((r) => (typeof r === "string"
      ? h("div", { class: "co-tip__title" }, r)
      : h("div", { class: "co-tip__row" }, h("span", null, r[0]), h("b", { class: "co-num" }, r[1])))));
    tip.hidden = false;
  };
  const hide = () => { tip.hidden = true; };
  const onKey = (e) => { if (e.key === "Escape" && !tip.hidden) { e.stopPropagation(); hide(); } };

  anchor.addEventListener("pointerenter", show);
  anchor.addEventListener("pointerleave", hide);
  anchor.addEventListener("focus", show);
  anchor.addEventListener("blur", hide);
  anchor.addEventListener("keydown", onKey);
  return {
    destroy() {
      anchor.removeEventListener("pointerenter", show);
      anchor.removeEventListener("pointerleave", hide);
      anchor.removeEventListener("focus", show);
      anchor.removeEventListener("blur", hide);
      anchor.removeEventListener("keydown", onKey);
      tip.remove();
    },
  };
}
