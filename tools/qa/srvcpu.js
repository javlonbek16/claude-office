// QA server CPU o'lchovi (PF-S*). tools/perf/srvcpu.js asosida, port/ofis/visibility/watch parametrlari bilan.
// CPU = node jarayoni + tugagan bola jarayonlar (cpanel-state, tmux) + tirik avlodlar (cpanel-state --serve), 1 yadroga nisbatan.
//
//   node tools/qa/srvcpu.js --port 7781 [--pid N] [--clients 0,1,3,5] [--secs 20] [--settle 3]
//        [--office cp-x | --offices cp-a,cp-b,cp-c] [--hello 2] [--hidden] [--watch %pane] [--count-exec] [--sandbox]
// Egasi tokeni (Reliz B) avtomatik: --sandbox bo'lsa sandbox HOME'dagi fayldan, aks holda ~/.config/cpanel/office-owner.token.
//
// --pid berilmasa port bo'yicha topiladi (ss -ltnp).
// --hidden: har klient {t:"visibility",hidden:true} yuboradi (PF-S6). --hello 2 avtomatik qo'shiladi.
// --watch: birinchi klient shu pane'ni kuzatadi (PF-S7). Faqat sandbox pane'i bering, jonli ofisniki emas.
// --count-exec: oyna davomida har 200 ms da cpanel-state/tmux bola jarayonlarini sanaydi (PF-S1, P-06, P-17).
const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");
const WebSocket = require(path.join(__dirname, "../../node_modules/ws"));
const { authHeaders } = require("./owner.js");

const a = process.argv.slice(2);
const opt = { port: 7781, clients: [0, 1, 3, 5], secs: 20, settle: 3 };
for (let i = 0; i < a.length; i++) {
  const k = a[i], v = a[i + 1];
  if (k === "--port") (opt.port = +v), i++;
  else if (k === "--pid") (opt.pid = +v), i++;
  else if (k === "--clients") (opt.clients = v.split(",").map(Number)), i++;
  else if (k === "--secs") (opt.secs = +v), i++;
  else if (k === "--settle") (opt.settle = +v), i++;
  else if (k === "--office") (opt.offices = [v]), i++;
  else if (k === "--offices") (opt.offices = v.split(",")), i++;
  else if (k === "--hello") (opt.hello = +v), i++;
  else if (k === "--hidden") opt.hidden = true;
  else if (k === "--watch") (opt.watch = v), i++;
  else if (k === "--count-exec") opt.countExec = true;
  else if (k === "--sandbox") opt.sandbox = true;
  else { console.error("noma'lum parametr:", k); process.exit(2); }
}
if (opt.hidden && !opt.hello) opt.hello = 2;
if (!opt.pid) {
  const m = /pid=(\d+)/.exec(execSync(`ss -ltnpH 'sport = :${opt.port}'`).toString());
  if (!m) { console.error(`port ${opt.port} da server topilmadi`); process.exit(1); }
  opt.pid = +m[1];
}
const FORBIDDEN = [7788, 7799, 3200, 3410, 3500, 3600, 7890, 10000]; // ishlab turgan nusxa va internetga ochiq (Funnel) portlar
if (FORBIDDEN.includes(opt.port)) { console.error(`${opt.port} — taqiqlangan port (architecture §6.1)`); process.exit(1); }

const HZ = 100;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// CPU: node (utime+stime) + tugagan bolalar (cutime+cstime) + TIRIK avlodlar (masalan `cpanel-state --serve`):
// tirik bolaning CPU'si u tugamaguncha cutime'ga tushmaydi, shuning uchun alohida qo'shiladi.
const statTicks = (p) => { const f = fs.readFileSync(`/proc/${p}/stat`, "utf8").split(") ")[1].split(" "); return { self: +f[11] + +f[12], kids: +f[13] + +f[14] }; };
const descendants = (p) => { let out = []; try { out = execSync(`pgrep -P ${p}`, { stdio: ["ignore", "pipe", "ignore"] }).toString().split("\n").filter(Boolean).map(Number); } catch {} return out.flatMap((k) => [k, ...descendants(k)]); };
const cpu = () => {
  const me = statTicks(opt.pid); const live = {};
  for (const k of descendants(opt.pid)) { try { const t = statTicks(k); live[k] = t.self + t.kids; } catch {} }
  return { self: me.self / HZ, kids: me.kids / HZ, live };
};
const liveDelta = (a, b) => Object.entries(b.live).reduce((s, [k, v]) => s + (v - (a.live[k] || 0)), 0) / HZ;
const kids = () => {
  try {
    const out = execSync(`ps -o comm= --ppid ${opt.pid}`).toString().split("\n").filter(Boolean);
    return { cpanelState: out.filter((c) => c.startsWith("cpanel-state") || c === "python3").length, tmux: out.filter((c) => c === "tmux").length, all: out.length };
  } catch { return { cpanelState: 0, tmux: 0, all: 0 }; }
};

async function run(k) {
  const socks = [];
  for (let i = 0; i < k; i++) {
    const ws = new WebSocket(`ws://127.0.0.1:${opt.port}/ws`, { headers: authHeaders({ sandbox: !!opt.sandbox }) });
    ws.on("error", () => {});
    ws.on("open", () => {
      if (opt.hello) ws.send(JSON.stringify({ t: "hello", v: opt.hello }));
      if (opt.offices) ws.send(JSON.stringify({ t: "office", sess: opt.offices[i % opt.offices.length] }));
      if (opt.hidden) ws.send(JSON.stringify({ t: "visibility", hidden: true }));
      if (opt.watch && i === 0) setTimeout(() => ws.send(JSON.stringify({ t: "watch", pane: opt.watch })), 300);
    });
    socks.push(ws);
  }
  await sleep(opt.settle * 1000);
  const c0 = cpu();
  let peak = { cpanelState: 0, tmux: 0, all: 0 }, samples = 0, withState = 0, iv;
  if (opt.countExec) iv = setInterval(() => {
    const x = kids(); samples++; if (x.cpanelState) withState++;
    for (const key of Object.keys(peak)) peak[key] = Math.max(peak[key], x[key]);
  }, 200);
  await sleep(opt.secs * 1000);
  const c1 = cpu();
  if (iv) clearInterval(iv);
  socks.forEach((s) => s.close());
  const pct = (x) => +((x / opt.secs) * 100).toFixed(1);
  const ld = liveDelta(c0, c1);
  const r = { clients: k, node: pct(c1.self - c0.self), children: pct(c1.kids - c0.kids), liveChildren: pct(ld), total: pct(c1.self - c0.self + c1.kids - c0.kids + ld) };
  if (opt.countExec) Object.assign(r, { peakChildren: peak, cpanelStateSeenPct: samples ? Math.round((withState / samples) * 100) : 0 });
  console.log(JSON.stringify(r));
  await sleep(2000);
  return r;
}

(async () => {
  const load = fs.readFileSync("/proc/loadavg", "utf8").split(" ").slice(0, 3).join(" ");
  console.log(JSON.stringify({ port: opt.port, pid: opt.pid, load, secs: opt.secs, offices: opt.offices || "standart", hello: opt.hello || 1, hidden: !!opt.hidden, watch: opt.watch || null }));
  const res = [];
  for (const k of opt.clients) res.push(await run(k));
  const base = res.find((r) => r.clients === 1);
  if (base) for (const r of res) if (r.clients > 1) console.log(`farq ${r.clients} vs 1 klient: ${(r.total - base.total).toFixed(1)} p.p.`);
  process.exit(0);
})();
