// Ekran ko'zgusi uchun tmux amallari (AgentRuntime capture, sendInput, scroll, fit, restore): agent ekranini
// (capture-pane) o'qish, klaviaturani (send-keys) yuborish, g'ildirak va oyna o'lchami. tmux/tmuxNow/run — exec.js,
// viewCmd — config.runtime.commands.view (cpanel-view).
"use strict";

const FMT = "#{pane_width} #{pane_height} #{cursor_x} #{cursor_y} #{cursor_flag} #{pane_dead}";

function createPaneOps({ tmux, tmuxNow, run, viewCmd }) {
  // back — sichqonchani qabul qilmaydigan pane'lar (servis loglari) uchun tmux tarixidagi siljish (qatorlar).
  // Bitta tmux chaqiruvi: `display ... ; capture-pane ...` — birinchi qator o'lchamlar, qolgani ekran.
  // back > 0 da oraliq uchun qatorlar soni kerak: oxirgi ma'lum `rows`, u ham yo'q bo'lsa ikki chaqiruv.
  // urgent — kiritishdan keyingi birinchi capture: navbatsiz (tmuxNow), taymer capture'lari navbat bilan
  async function capture(pane, back = 0, knownRows = 0, urgent = false) {
    const tm = urgent ? tmuxNow : tmux;
    const parse = (info) => info.trim().split(" ").map(Number);
    const rangeFor = (rows) => (back > 0 && rows > 0 ? ["-S", String(-back), "-E", String(rows - 1 - back)] : []);
    let cols, rows, cx, cy, cursor, dead, screen;
    if (back > 0 && !(knownRows > 0)) {
      [cols, rows, cx, cy, cursor, dead] = parse(await tm("display", "-p", "-t", pane, FMT));
      screen = await tm("capture-pane", "-p", "-e", "-t", pane, ...rangeFor(rows));
    } else {
      const out = await tm("display", "-p", "-t", pane, FMT, ";", "capture-pane", "-p", "-e", "-t", pane, ...rangeFor(knownRows));
      const nl = out.indexOf("\n");
      [cols, rows, cx, cy, cursor, dead] = parse(nl < 0 ? out : out.slice(0, nl));
      screen = nl < 0 ? "" : out.slice(nl + 1);
    }
    return { screen, cols, rows, cx, cy, cursor: back > 0 ? 0 : cursor, dead, back };
  }

  function sendHex(pane, str) {
    const hex = [...Buffer.from(str, "utf8")].map((b) => b.toString(16).padStart(2, "0"));
    if (hex.length) return tmuxNow("send-keys", "-t", pane, "-H", ...hex);
  }

  // Sichqoncha g'ildiragi: Claude kabi sichqonchani qabul qiladigan dasturlarga SGR hodisasini yuboramiz
  // (o'zi scroll qiladi); qabul qilmaydiganlar uchun tmux tarixidan ko'rsatamiz.
  async function scroll(pane, up, n, x, y, back) {
    const [mouse, hist] = (await tmuxNow("display", "-p", "-t", pane, "#{mouse_any_flag} #{history_size}")).trim().split(" ").map(Number);
    if (mouse === 1) {
      const ev = `\x1b[<${up ? 64 : 65};${Math.max(1, x)};${Math.max(1, y)}M`;
      await sendHex(pane, ev.repeat(Math.min(10, Math.max(1, n))));
      return 0;
    }
    return Math.max(0, Math.min(hist || 0, back + (up ? 1 : -1) * 3 * n));
  }

  // Ofis drawer'i ochilganda agent oynasini drawer o'lchamiga moslaymiz (Claude ekranni qayta chizadi),
  // yopilganda tmux'ning odatiy o'lchamiga (eng oxirgi ulangan terminal) qaytaramiz.
  async function fitWindow(pane, cols, rows, prev) {
    if (!(cols >= 40 && cols <= 400 && rows >= 10 && rows <= 200)) return prev;
    const query = async () => (await tmux("display", "-p", "-t", pane, "#{window_id} #{window_panes} #{window_width} #{window_height} #{session_name}")).trim().split(" ");
    let [win, panes, w, h, sess] = await query();
    if (win && panes !== "1" && (await tmux("show", "-v", "-t", sess, "@grid")).trim() === "1") {
      // tmux "hammasi" ko'rinishi (bir oynada bir necha pane) — har bir agentni o'z oynasiga qaytaramiz
      await run(viewCmd, [sess], { unlimited: true });
      [win, panes, w, h] = await query();
    }
    if (!win || panes !== "1") return prev;
    // Asl o'lcham va window-size bir marta eslab qolinadi (drawer o'lchami o'zgarsa qayta yozilmaydi)
    const orig = prev && prev.win === win ? prev : {
      win, w, h, mode: (await tmux("show", "-wv", "-t", win, "window-size")).trim() || "latest",
    };
    await tmux("resize-window", "-t", win, "-x", String(cols), "-y", String(rows));
    return orig;
  }

  async function restoreWindow(orig) {
    if (!orig) return;
    // resize-window o'lchamni "manual" qilib qotiradi — avval asl o'lchamga qaytarib, keyin asl rejimni tiklaymiz
    await tmux("resize-window", "-t", orig.win, "-x", orig.w, "-y", orig.h);
    await tmux("set", "-w", "-t", orig.win, "window-size", orig.mode);
  }

  return { capture, sendHex, scroll, fitWindow, restoreWindow };
}

module.exports = { createPaneOps, FMT };
