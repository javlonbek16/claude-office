// Connects to running server for N seconds, counts messages/bytes per type
const WebSocket = require(process.argv[2] + "/node_modules/ws");
const secs = Number(process.argv[3] || 20), watch = process.argv[4];
const ws = new WebSocket("ws://127.0.0.1:7788/ws");
const st = {}; let t0;
ws.on("open", () => { t0 = Date.now(); if (watch) setTimeout(() => ws.send(JSON.stringify({ t: "watch", pane: watch })), 500); });
ws.on("message", (d) => { const m = JSON.parse(d); const s = (st[m.t] ||= { n: 0, bytes: 0, max: 0 }); s.n++; s.bytes += d.length; s.max = Math.max(s.max, d.length);
  if (m.t === "state" && !st._sample) st._sample = { offices: m.offices.length, agents: m.office && m.office.agents.length, services: m.office && m.office.services.length }; });
setTimeout(() => { const dt = (Date.now() - t0) / 1000; for (const [k, v] of Object.entries(st)) if (v.n) console.log(k, "n=" + v.n, "per_s=" + (v.n / dt).toFixed(2), "avgB=" + Math.round(v.bytes / v.n), "maxB=" + v.max, "B/s=" + Math.round(v.bytes / dt)); console.log(JSON.stringify(st._sample)); ws.close(); process.exit(0); }, secs * 1000);
