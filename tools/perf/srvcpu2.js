const fs = require("fs"); const WebSocket = require(process.argv[2] + "/node_modules/ws");
const pid = process.argv[3], secs = 20, hz = 100;
const cpu = () => { const f = fs.readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1].split(" "); return (+f[11] + +f[12] + +f[13] + +f[14]) / hz; };
const ws = new WebSocket("ws://127.0.0.1:7802/ws"); let watched = false;
ws.on("message", (d) => { const m = JSON.parse(d); if (m.t === "state" && !watched && m.office) { watched = true; ws.send(JSON.stringify({ t: "watch", pane: m.office.agents[0].pane })); } });
setTimeout(async () => { const a = cpu(); await new Promise((r) => setTimeout(r, secs * 1000)); console.log(`1 client + watch: total=${((cpu() - a) / secs * 100).toFixed(1)}% of 1 core`); process.exit(0); }, 3000);
