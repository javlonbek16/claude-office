// QA WS zondi: ulanadi, xabarlar yuboradi, kelganlarini turi bo'yicha sanaydi va vaqt chizig'ini chiqaradi.
// Protokol (P-*), xavfsizlik (SEC-01..03, G-05) va trafik (PF-S8) testlari uchun.
//
//   node tools/qa/ws-probe.js --port 7781 [--hello 2] [--office cp-qa-sandbox] [--secs 10]
//        [--send '<json>' --at <ms>]...   (har --send dan keyin ixtiyoriy --at: ochilgandan keyin necha ms da)
//        [--cookie 'co_guest=…'] [--origin http://evil.test] [--log] [--quiet-after <ms>] [--json] [--sandbox] [--no-token]
//
// Xavfsizlik (security Q2): hello/visibility/office/watch/convos dan boshqa xabarlar (input, task, model, fit, scroll,
// open, answer…) faqat `--sandbox` bilan yuboriladi. Shunda ham server sandbox ekani tekshiriladi: birinchi `state`
// dagi offices faqat cp-qa-* bo'lishi kerak va pane qa-co tmux socket'ida bo'lishi kerak. Aks holda xabar
// yuborilmaydi, stderr'ga "bloklandi" yoziladi va exit 3. Xavfli xabarlar birinchi `state` kelguncha kutadi.
//
// --quiet-after N: N ms dan keyin kelgan `state` xabarlari alohida sanaladi (P-03 "o'zgarmaganda 0 ta").
// --log: har xabar: vaqt, turi, hajmi, qisqa mazmuni.
const path = require("path");
const WebSocket = require(path.join(__dirname, "../../node_modules/ws"));
const { decide, observe } = require("./ws-guard.js");
const { authHeaders } = require("./owner.js");

const a = process.argv.slice(2);
const opt = { port: 7781, secs: 10, sends: [], log: false, json: false };
for (let i = 0; i < a.length; i++) {
  const k = a[i], v = a[i + 1];
  if (k === "--port") (opt.port = +v), i++;
  else if (k === "--hello") (opt.hello = +v), i++;
  else if (k === "--office") (opt.office = v), i++;
  else if (k === "--secs") (opt.secs = +v), i++;
  else if (k === "--send") opt.sends.push({ msg: v, at: 500 }), i++;
  else if (k === "--at") (opt.sends[opt.sends.length - 1].at = +v), i++;
  else if (k === "--cookie") (opt.cookie = v), i++;
  else if (k === "--origin") (opt.origin = v), i++;
  else if (k === "--quiet-after") (opt.quietAfter = +v), i++;
  else if (k === "--log") opt.log = true;
  else if (k === "--json") opt.json = true;
  else if (k === "--sandbox") opt.sandbox = true;
  else if (k === "--no-token") opt.noToken = true;
  else { console.error("noma'lum parametr:", k); process.exit(2); }
}

// Egasi tokeni (Reliz B): X-Office-Token avtomatik (--sandbox bo'lsa sandbox HOME'dagi fayl); --no-token — tokensiz sinov
const headers = opt.noToken ? {} : authHeaders({ sandbox: !!opt.sandbox });
if (opt.cookie) headers.Cookie = opt.cookie;
if (opt.origin) headers.Origin = opt.origin;
const ws = new WebSocket(`ws://127.0.0.1:${opt.port}/ws`, { headers });
const st = {}, timeline = [];
let t0 = 0, quietStates = 0, firstStateMs = null, blockedAny = false;
const guard = { claimSandbox: !!opt.sandbox, mode: "pending", blocked: [] };
const isSafe = (raw) => { try { return ["hello", "visibility", "office", "watch", "convos"].includes(JSON.parse(raw).t); } catch { return false; } };
const waitState = [];   // birinchi state'ni kutayotgan xavfli xabarlar
function guardedSend(raw) {
  const d = decide(raw, guard);
  if (!d.ok) { blockedAny = true; console.error(`bloklandi (${d.why}): ${raw.slice(0, 120)}`); return; }
  ws.send(raw);
  if (opt.log) console.log(`+${Date.now() - t0}ms >> ${raw.length > 160 ? raw.slice(0, 160) + "…" : raw}`);
}

const brief = (m) => {
  if (m.t === "state") {
    const o = m.office || {};
    return `${o.sess || "-"} offices=${(m.offices || []).length} ` + (o.agents || []).map((x) => `${x.role}:${x.state}`).join(",");
  }
  if (m.t === "screen") return `pane=${m.pane} ${m.cols}x${m.rows} back=${m.back}`;
  if (m.t === "notifs" || m.t === "notif-add") return `items=${(m.items || []).length} initial=${!!m.initial}`;
  const s = JSON.stringify(m);
  return s.length > 160 ? s.slice(0, 160) + "…" : s;
};

ws.on("unexpected-response", (_req, res) => { console.log(`HTTP ${res.statusCode} (WS rad etildi)`); process.exit(0); });
ws.on("error", (e) => { console.log("WS xato:", e.message); process.exit(1); });
ws.on("close", (code) => { if (opt.log) console.log(`+${Date.now() - t0}ms close code=${code}`); });
ws.on("open", () => {
  t0 = Date.now();
  const q = [];
  if (opt.hello) q.push({ msg: JSON.stringify({ t: "hello", v: opt.hello }), at: 0 });
  if (opt.office) q.push({ msg: JSON.stringify({ t: "office", sess: opt.office }), at: 0 });
  for (const s of [...q, ...opt.sends]) setTimeout(() => {
    if (ws.readyState !== 1) return;
    if (!isSafe(s.msg) && guard.mode === "pending") waitState.push(s.msg); else guardedSend(s.msg);
  }, s.at);
});
ws.on("message", (d) => {
  const ms = Date.now() - t0;
  observe(d, guard, false);
  if (guard.mode !== "pending" && waitState.length) waitState.splice(0).forEach(guardedSend);
  let m;
  try { m = JSON.parse(d); } catch { m = { t: "?raw" }; }
  const s = (st[m.t] ||= { n: 0, bytes: 0, max: 0 });
  s.n++; s.bytes += d.length; s.max = Math.max(s.max, d.length);
  if (m.t === "state" && firstStateMs === null) firstStateMs = ms;
  if (m.t === "state" && opt.quietAfter != null && ms > opt.quietAfter) quietStates++;
  timeline.push({ ms, t: m.t, bytes: d.length, brief: brief(m) });
  if (opt.log) console.log(`+${ms}ms << ${m.t} ${d.length}B ${brief(m)}`);
});

setTimeout(() => {
  const dt = (Date.now() - t0) / 1000;
  const sum = {};
  for (const [k, v] of Object.entries(st)) sum[k] = { n: v.n, per_s: +(v.n / dt).toFixed(2), avgB: Math.round(v.bytes / v.n), maxB: v.max };
  const out = { port: opt.port, secs: +dt.toFixed(1), firstStateMs, types: sum };
  if (opt.quietAfter != null) out.statesAfterQuiet = quietStates;
  if (opt.json) out.timeline = timeline;
  console.log(JSON.stringify(out, null, opt.json ? 0 : 1));
  if (waitState.length) { blockedAny = true; waitState.forEach((r) => console.error(`bloklandi (state kelmadi): ${r.slice(0, 120)}`)); }
  ws.close();
  setTimeout(() => process.exit(blockedAny ? 3 : 0), 200);
}, opt.secs * 1000);
