// Terminal ko'zgusi (xterm). Mantiq office.js dagidek: fitTerm, requestFit, selection-copy, wheel→scroll, charSize keshi.
// `screen` xabarlari store'siz, to'g'ridan-to'g'ri ws.on('screen') orqali keladi.
// Sheet (ui3/sheet.js) bergan terminalSlot ichiga joylanadi; sheet ochilishi/snap o'zgarishiga o'zi moslashadi.
import { el } from "../core/format.js";
import { can, isTarget } from "../core/store.js";

const FIT_FONT = 13;
const cssVar = (name, def) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || def;

export function mount(slot, { store, ws, actions }) {
  const termEl = el("div", "co-term co-xterm");
  const pill = el("div", "co-scrollpill");
  pill.hidden = true;
  slot.append(termEl, pill);
  const Terminal = globalThis.Terminal;   // vendor/xterm.js (klassik skript)
  const bg = cssVar("--co-terminal-bg", "#0f1117");
  const term = new Terminal({
    fontSize: 13, fontFamily: cssVar("--co-font-mono", "ui-monospace, 'DejaVu Sans Mono', monospace"), scrollback: 0,
    cursorBlink: false, theme: { background: bg },
  });
  // ichki o'lcham (padding'siz)
  function inner() {
    const cs = getComputedStyle(termEl);
    return {
      w: termEl.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight),
      h: termEl.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom),
    };
  }
  term.open(termEl);
  term.onData((data) => actions.termInput(data));
  let lastScreen = null;
  let lastStart = 0;   // ko'rsatilayotgan birinchi qator (ekran qirqilganda)
  const canType = () => can(store.get(), "input");   // terminalga yozish — "input" cap
  const current = () => store.get().current;

  // Nusxalash Claude terminalidagidek: tanlansa — qo'yib yuborilganda o'zi nusxalanadi.
  // Tanlash paytida ekran yangilanmaydi, aks holda tanlov o'chib ketadi.
  let selecting = false;
  termEl.addEventListener("mousedown", (ev) => { if (ev.button === 0) selecting = true; });
  document.addEventListener("mouseup", () => {
    if (!selecting) return;
    selecting = false;
    setTimeout(() => {
      const text = term.hasSelection() ? term.getSelection() : "";
      if (text.trim()) copyText(text).then((ok) => actions.toast(ok ? "Nusxalandi" : "Nusxalab bo'lmadi", { warn: !ok, ms: 1500 }));
      fitTerm();   // tanlash paytida kelgan ekranni chizamiz
    }, 0);
  });
  term.attachCustomKeyEventHandler((ev) => {
    if (ev.type === "keydown" && ev.ctrlKey && ev.shiftKey && ev.code === "KeyC") {
      if (term.hasSelection()) copyText(term.getSelection()).then((ok) => ok && actions.toast("Nusxalandi", { ms: 1500 }));
      return false;
    }
    return true;
  });
  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const ta = el("textarea");
      ta.value = text;
      ta.style.cssText = "position:fixed;opacity:0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      term.focus();
      return ok;
    }
  }

  // Sichqoncha g'ildiragi → agentga (Claude o'z tarixini scroll qiladi; servis logi — tmux tarixidan)
  termEl.addEventListener("wheel", (ev) => {
    if (!current() || !lastScreen) return;
    ev.preventDefault();
    ev.stopPropagation();
    const scr = termEl.querySelector(".xterm-screen").getBoundingClientRect();
    const x = Math.floor((ev.clientX - scr.left) / (scr.width / term.cols)) + 1;
    const y = Math.floor((ev.clientY - scr.top) / (scr.height / term.rows)) + 1 + lastStart;
    const n = Math.min(5, Math.max(1, Math.round(Math.abs(ev.deltaY) / 50)));
    actions.termScroll({ up: ev.deltaY < 0, n, x, y });
  }, { capture: true, passive: false });

  // Monospace belgi o'lchami (px) — terminal shriftida o'lchanadi
  const charCache = {};
  function charSize(font) {
    if (!charCache[font]) {
      const probe = el("span", null, "M".repeat(100));
      Object.assign(probe.style, { position: "absolute", visibility: "hidden", whiteSpace: "pre", fontFamily: term.options.fontFamily, fontSize: `${font}px`, lineHeight: "normal" });
      document.body.appendChild(probe);
      const r = probe.getBoundingClientRect();
      probe.remove();
      charCache[font] = { w: r.width / 100, h: Math.ceil(r.height) + 1 };
    }
    return charCache[font];
  }

  // Agent oynasini drawer o'lchamiga moslashni so'raymiz: Claude o'qiladigan shriftda butun ekranni qayta chizadi
  let fitTimer = null;
  function requestFit() {
    clearTimeout(fitTimer);
    fitTimer = setTimeout(() => {
      if (!current()) return;
      const c = charSize(FIT_FONT);
      const { w, h } = inner();
      const cols = Math.floor(w / c.w);
      const rows = Math.floor(h / c.h);
      if (cols < 2 || rows < 2) return;
      actions.termFit(cols, rows);
    }, 250);
  }

  function fitTerm() {
    if (!lastScreen || selecting) return;
    const { cols, rows } = lastScreen;
    if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 2 || rows < 2) return;
    const { w, h } = inner();
    if (w < 10 || h < 10) return;
    // Butun ekran sig'adigan eng katta shrift (14 dan 9 gacha); sig'masa — pastki qismi ko'rsatiladi
    let font = 14;
    while (font > 9) {
      const c = charSize(font);
      if (c.w * cols <= w && c.h * rows <= h) break;
      font--;
    }
    if (charSize(font).w * cols > w) font = Math.max(7, Math.floor(w / (cols * charSize(10).w / 10)));
    if (term.options.fontSize !== font) term.options.fontSize = font;
    const vis = Math.max(5, Math.min(rows, Math.floor(h / charSize(font).h)));
    if (term.cols !== cols || term.rows !== vis) term.resize(cols, vis);
    // Hamma qator sig'masa: oxiridagi bo'sh qatorlarni tashlab, mazmunli qismning pastini ko'rsatamiz
    const lines = lastScreen.screen.replace(/\n$/, "").split("\n");
    const plain = (l) => l.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").trim();
    let end = lines.length;
    if (vis < lines.length) {
      while (end > 0 && !plain(lines[end - 1])) end--;
      if (lastScreen.cursor) end = Math.max(end, lastScreen.cy + 1);
      end = Math.max(end, Math.min(lines.length, vis));
    }
    const start = Math.max(0, end - vis);
    lastStart = start;
    const shown = lines.slice(start, end);
    const cy = lastScreen.cy - start;
    let out = "\x1b[?25l\x1b[H\x1b[2J\x1b[0m" + shown.join("\r\n\x1b[0m");
    if (lastScreen.cursor && cy >= 0 && cy < vis) out += `\x1b[${cy + 1};${lastScreen.cx + 1}H\x1b[?25h`;
    term.write(out);
  }

  ws.on("screen", (m) => {
    const cur = current();
    if (!isTarget(cur, m)) return;
    lastScreen = m;
    fitTerm();
    pill.hidden = !(m.back > 0);
    if (m.back > 0) pill.textContent = `↑ tarixda ${m.back} qator yuqorida — pastga aylantiring`;
  });

  // sheet o'lchami o'zgarsa (snap, ⤢, oyna) — moslash
  let fitAfter = null;
  const refit = (ms = 320) => {
    clearTimeout(fitAfter);
    fitAfter = setTimeout(() => { if (current()) { fitTerm(); requestFit(); } }, ms);
  };
  new ResizeObserver(() => refit(120)).observe(termEl);
  window.addEventListener("resize", () => refit(120));

  // sheet ochildi/almashdi: tozalash, fokus keyingi tick'da (ochgan tugma terminalga tushmasin)
  store.subscribe((s) => s.current, (cur) => {
    lastScreen = null;
    pill.hidden = true;
    term.reset();
    if (!cur) return;
    setTimeout(() => { if (canType() && current()) term.focus(); }, 0);
    refit(320);
  });

  return {
    reset() { lastScreen = null; term.reset(); },
    focus() { if (canType()) term.focus(); },
    fit: fitTerm,
    requestFit,
  };
}
