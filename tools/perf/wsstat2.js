const WebSocket = require(process.argv[2] + "/node_modules/ws");
const secs = Number(process.argv[3] || 20);
const ws = new WebSocket("ws://127.0.0.1:7788/ws");
const uniq = new Set(); let n = 0, scr = 0, scrB = 0, pane = null, t0, tw;
ws.on("open", () => { t0 = Date.now(); ws.send(JSON.stringify({ t: "office", sess: "cp-claude-office" })); });
ws.on("message", (d) => { const m = JSON.parse(d);
  if (m.t === "state" && m.office && m.office.sess === "cp-claude-office") { n++; uniq.add(d.toString());
    if (!pane) { const a = m.office.agents.find((x) => x.role === "technical-artist" || x.state === "busy"); if (a) { pane = a.pane; tw = Date.now(); ws.send(JSON.stringify({ t: "watch", pane })); console.log("watch", a.role, pane, a.state); } } }
  if (m.t === "screen") { scr++; scrB += d.length; } });
setTimeout(() => { const dw = (Date.now() - tw) / 1000; console.log("state msgs", n, "unique", uniq.size, "| screen msgs", scr, "per_s", (scr / dw).toFixed(2), "avgB", Math.round(scrB / Math.max(1, scr)), "B/s", Math.round(scrB / dw)); process.exit(0); }, secs * 1000);
