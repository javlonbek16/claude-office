// Tab orqa fonda (notifications-spec §6): sarlavha "(N) Claude Office" / "⚠ (N) Claude Office", kutayotgan ruxsat bo'lsa
// favicon burchagida amber nuqta (joriy favicon canvas'ga chiziladi + nuqta). Tab ko'rinsa — asl sarlavha va favicon qaytadi.
// "Kutayotgan ruxsat": joriy ofisda waiting xodim yoki boshqa ofisdan o'qilmagan ruxsat bildirishnomasi (topbar nuqtasi bilan bir xil).
import { unreadCount, warnOffices } from "./util.js";

const SIZE = 32;
const DOT_R = 7;
const RING = 2;

function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export function mount({ store }) {
  let baseTitle = document.title;
  let baseIcon = null;    // { link, href } — o'zgartirishdan oldingi holat
  let dotHref = null;     // keshlangan nuqtali favicon
  let dotFor = null;      // qaysi asl href uchun chizilgan
  let drawing = null;     // chizilayotgan asl href
  let applied = false;
  let alive = true;

  const iconLink = () => document.querySelector('link[rel~="icon"]');

  function pending() {
    const { office, notifs, readIds } = store.get();
    if (office && office.agents.some((a) => a.state === "waiting")) return true;
    const warn = warnOffices(notifs, readIds);
    if (office) warn.delete(office.sess);
    return warn.size > 0;
  }

  function drawDot(href, done) {
    const canvas = document.createElement("canvas");
    canvas.width = SIZE;
    canvas.height = SIZE;
    const g = canvas.getContext("2d");
    const finish = (withImg) => {
      if (!withImg) {
        // asl favicon chizilmadi — brend kvadrati (DS: --co-accent)
        g.fillStyle = cssVar("--co-accent") || "coral";
        g.beginPath();
        g.roundRect(0, 0, SIZE, SIZE, SIZE / 4);
        g.fill();
      }
      const cx = SIZE - DOT_R - 1;
      const cy = DOT_R + 1;
      g.beginPath();
      g.arc(cx, cy, DOT_R, 0, Math.PI * 2);
      g.fillStyle = cssVar("--co-waiting") || "orange";
      g.fill();
      g.lineWidth = RING;
      g.strokeStyle = cssVar("--co-ink-900") || "black";
      g.stroke();
      try { done(canvas.toDataURL("image/png")); } catch { done(null); }
    };
    if (!href) return finish(false);
    const img = new Image();
    img.onload = () => {
      try { g.drawImage(img, 0, 0, SIZE, SIZE); finish(true); } catch { g.clearRect(0, 0, SIZE, SIZE); finish(false); }
    };
    img.onerror = () => finish(false);
    img.src = href;
  }

  function setIcon(on) {
    const link = iconLink();
    if (!on) {
      if (baseIcon && baseIcon.link.isConnected) baseIcon.link.href = baseIcon.href;
      baseIcon = null;
      return;
    }
    if (!link) return;
    if (!baseIcon) baseIcon = { link, href: link.getAttribute("href") || "" };
    const src = baseIcon.href;
    if (dotHref && dotFor === src) { link.href = dotHref; return; }
    if (drawing === src) return;
    drawing = src;
    drawDot(src, (url) => {
      drawing = null;
      if (!alive || !url) return;
      dotHref = url;
      dotFor = src;
      if (applied && document.hidden && pending() && baseIcon) baseIcon.link.href = url;
    });
  }

  function render() {
    if (!document.hidden) {
      if (applied) {
        document.title = baseTitle;
        setIcon(false);
        applied = false;
      }
      return;
    }
    if (!applied) { baseTitle = document.title; applied = true; }
    const { notifs, readIds } = store.get();
    const n = unreadCount(notifs, readIds);
    const warn = pending();
    const prefix = `${warn ? "⚠ " : ""}${n ? `(${n > 99 ? "99+" : n}) ` : ""}`;
    const t = `${prefix}${baseTitle}`;
    if (document.title !== t) document.title = t;
    setIcon(warn);
  }

  const offs = [
    store.subscribe((s) => s.notifs, render),
    store.subscribe((s) => s.readIds, render),
    store.subscribe((s) => (s.office ? s.office.agents : null), render),
  ];
  const onVis = () => render();
  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("focus", onVis);
  render();

  return {
    destroy() {
      alive = false;
      for (const off of offs) off();
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", onVis);
      if (applied) { document.title = baseTitle; setIcon(false); applied = false; }
    },
  };
}
