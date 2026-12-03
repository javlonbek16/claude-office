// Boy tooltip (.co-tip--rich): anchor `.co-tipwrap` ichiga joylanadi, joylashuv CSS'da.
// Mazmun har ochilishda build() dan qayta olinadi; ochiq turganda — refresh() (komponent store obunasidan chaqiradi).
import { h } from "./dom.js";

let seq = 0;

/**
 * @param {HTMLElement} wrap   `.co-tipwrap` (position: relative)
 * @param {HTMLElement} anchor hover/fokus oladigan element (wrap ichida)
 * @param {() => Array<[string, string, boolean?] | string | { text: string, mono?: boolean }>} build  qatorlar: [label, qiymat, ichki?],
 *        sarlavha satri yoki { text } (oddiy qator; mono — buyruq/izoh). ichki (true) — oldingi qatorning tarkibiy qismi, chapdan siljiydi
 * @returns {{ refresh(): void, destroy(): void }}  refresh — ochiq bo'lsa mazmunni qayta oladi (store yangilanganda)
 */
export function richTip(wrap, anchor, build) {
  const id = `co-tip-${++seq}`;
  const tip = h("div", { class: "co-tip co-tip--rich", role: "tooltip", id, hidden: true });
  wrap.append(tip);
  anchor.setAttribute("aria-describedby", id);

  const render = () => {
    const rows = build() || [];
    tip.replaceChildren(...rows.map((r) => (typeof r === "string"
      ? h("div", { class: "co-tip__title" }, r)
      : !Array.isArray(r) ? h("div", { class: r.mono ? "co-tip__line co-tip__line--mono" : "co-tip__line" }, r.text)
        : h("div", { class: `co-tip__row${r[2] ? " co-tip__row--sub" : ""}` }, h("span", null, r[0]), h("b", { class: "co-num" }, r[1])))));
  };
  const show = () => { render(); tip.hidden = false; };
  const hide = () => { tip.hidden = true; };
  const onKey = (e) => { if (e.key === "Escape" && !tip.hidden) { e.stopPropagation(); hide(); } };

  anchor.addEventListener("pointerenter", show);
  anchor.addEventListener("pointerleave", hide);
  anchor.addEventListener("focus", show);
  anchor.addEventListener("blur", hide);
  anchor.addEventListener("keydown", onKey);
  return {
    refresh() { if (!tip.hidden) render(); },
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
