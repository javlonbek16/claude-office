// Kichik DOM yordamchilari. Matn faqat textContent orqali (innerHTML yo'q).

const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * h("button", { class: "co-btn", "aria-label": "x", onclick: fn, style: { "--person": v } }, "matn", child)
 * - class: satr; style: obyekt (custom property ham); on*: hodisa; boolean true -> bo'sh atribut, false/null -> yo'q.
 */
export function h(tag, attrs, ...children) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === "class") node.className = v;
      else if (k === "style") for (const [p, val] of Object.entries(v)) { if (val != null) node.style.setProperty(p, val); }
      else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
      else if (k === "text") node.textContent = v;
      else node.setAttribute(k, v === true ? "" : String(v));
    }
  }
  append(node, children);
  return node;
}

function append(node, children) {
  for (const c of children) {
    if (c == null || c === false) continue;
    if (Array.isArray(c)) append(node, c);
    else node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

/** Sprite ikonka: <svg class="co-icon"><use href="icons.svg#i-bell"/></svg> */
export function icon(id, cls = "") {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", `co-icon${cls ? " " + cls : ""}`);
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(SVG_NS, "use");
  use.setAttribute("href", `icons.svg#i-${id}`);
  svg.append(use);
  return svg;
}

/** Ikonka almashtirish (mavjud <svg> ichidagi <use>). */
export function setIcon(svg, id) {
  const use = svg && svg.firstElementChild;
  const href = `icons.svg#i-${id}`;
  if (use && use.getAttribute("href") !== href) use.setAttribute("href", href);
}

/** O'zgargan bo'lsagina textContent yozadi. */
export function setText(node, text) {
  const t = text == null ? "" : String(text);
  if (node.textContent !== t) node.textContent = t;
}

/** Atribut: null/false -> olib tashlash. */
export function setAttr(node, name, value) {
  if (value == null || value === false) { if (node.hasAttribute(name)) node.removeAttribute(name); return; }
  const v = value === true ? "" : String(value);
  if (node.getAttribute(name) !== v) node.setAttribute(name, v);
}

/** Fokus tahrirlanadigan joydami (input, textarea, select, contenteditable, xterm). */
export function isEditable(target) {
  if (!target || !(target instanceof Element)) return false;
  if (target.closest(".xterm")) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

/** Global klaviatura yorlig'i uchun: modifikatorsiz va tahrir joyidan tashqarida. */
export const plainKey = (e) => !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat && !isEditable(e.target);

/**
 * Modal foni (scrim) bosilganda yopish — "click"da, pointerdown'da emas: pointerdown'da yopilsa keyingi
 * mousedown amali opener'ga qaytarilgan fokusni body'ga oladi. Bosish fonda boshlanib fonda tugashi kerak
 * (modal ichidan fonga yoki fondan modal ichiga sudrash yopmaydi).
 */
export function onScrimClick(root, fn) {
  // click target'iga tayanib bo'lmaydi: fonda bosib oyna ichida qo'yilsa Chrome click'ni umumiy ajdodga
  // (ya'ni scrim'ga) yuboradi. Shuning uchun down ham, up ham scrim'da bo'lishi kerak.
  let down = false;
  let up = false;
  root.addEventListener("pointerdown", (e) => { down = e.target === root; up = false; });
  root.addEventListener("pointerup", (e) => { up = e.target === root; });
  root.addEventListener("pointercancel", () => { down = up = false; });
  root.addEventListener("click", (e) => {
    const hit = down && up && e.target === root;
    down = up = false;
    if (hit) fn(e);
  });
}
