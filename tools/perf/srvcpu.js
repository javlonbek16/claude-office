const fs = require("fs"); const WebSocket = require(process.argv[2] + "/node_modules/ws");
const pid = process.argv[3], secs = 20, hz = 100;
const cpu = () => { const f = fs.readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1].split(" "); return { self: (+f[11] + +f[12]) / hz, kids: (+f[13] + +f[14]) / hz }; };
async function run(k) { const socks = []; for (let i = 0; i < k; i++) socks.push(new WebSocket("ws://127.0.0.1:7799/ws"));
  await new Promise((r) => setTimeout(r, 2000)); const a = cpu(); await new Promise((r) => setTimeout(r, secs * 1000)); const b = cpu();
  socks.forEach((s) => s.close()); console.log(`clients=${k} node=${((b.self - a.self) / secs * 100).toFixed(1)}% children=${((b.kids - a.kids) / secs * 100).toFixed(1)}% total=${((b.self - a.self + b.kids - a.kids) / secs * 100).toFixed(1)}% of 1 core`);
  await new Promise((r) => setTimeout(r, 2000)); }
(async () => { for (const k of [0, 1, 3, 5]) await run(k); process.exit(0); })();
