"use strict";
// Fleet hub testlari uchun: vaqtinchalik papka (haqiqiy ~/.config emas), hub (127.0.0.1, port 0), HTTP so'rov, admin API,
// juftlash so'rovi, soxta runner. h.add/h.revoke registry faylini to'g'ridan-to'g'ri yozadi (qo'lda tahrir kabi — hub qayta o'qiydi).
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const assert = require("node:assert");
const { WebSocket } = require("ws");
const { createHub } = require("../../../hub/fleet/server");
const registry = require("../../../hub/fleet/registry");

const CLI = path.join(__dirname, "..", "..", "..", "hub", "fleet", "cli.js");

function tmpFiles() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "co-fleet-"));
  const f = path.join(dir, "fleet");
  return {
    dir,
    registryFile: path.join(f, "registry.json"),
    stateFile: path.join(f, "state.json"),
    adminTokenFile: path.join(f, "admin.token"),
    auditFile: path.join(f, "audit.log"),
  };
}

// clock.offset — soxta vaqt siljishi (ms); hub now() = Date.now() + offset
async function startHub(t, { timeouts = {}, ...opts } = {}) {
  const { dir, ...files } = tmpFiles();
  const logs = [];
  const clock = { offset: 0 };
  const hub = createHub({
    port: 0, host: "127.0.0.1", ...files, log: (m) => logs.push(m), now: () => Date.now() + clock.offset,
    ...opts, timeouts: { sweepMs: 50, ...timeouts },
  });
  await hub.ready;
  t.after(async () => {
    await hub.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return {
    hub, port: hub.port, dir, files, logs, clock,
    add: (name, enterUrl = "http://127.0.0.1:7842") => registry.add(files.registryFile, name, { enterUrl }),
    revoke: (name) => registry.revoke(files.registryFile, name),
    audit: () => (fs.existsSync(files.auditFile) ? fs.readFileSync(files.auditFile, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse) : []),
  };
}

function request(port, { method = "GET", path: p = "/", headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method, path: p, headers, agent: false }, (res) => {
      let b = "";
      res.setEncoding("utf8");
      res.on("data", (d) => { b += d; });
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: b, json: () => JSON.parse(b) }));
    });
    req.on("error", reject);
    req.end(body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body));
  });
}

const originOf = (port) => `http://127.0.0.1:${port}`;

function post(port, p, body, { cookie, headers = {} } = {}) {
  return request(port, {
    method: "POST", path: p, body,
    headers: { Origin: originOf(port), "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}), ...headers },
  });
}

const get = (port, p, cookie, headers = {}) => request(port, { path: p, headers: { ...(cookie ? { Cookie: cookie } : {}), ...headers } });

const adminToken = (h) => fs.readFileSync(h.files.adminTokenFile, "utf8").trim();

function adminCode(h, headers = { Authorization: `Bearer ${adminToken(h)}` }) {
  return request(h.port, { method: "POST", path: "/fleet/admin/code", headers });
}

// Admin API: loopback, Bearer admin token; body bo'lsa JSON
function admin(h, method, p, body, headers = {}) {
  return request(h.port, {
    method, path: p, body,
    headers: { Authorization: `Bearer ${adminToken(h)}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
  });
}

// Juftlash (runner tomoni): Origin'siz, JSON
const pairPost = (port, p, body, headers = {}) => request(port, { method: "POST", path: p, body, headers: { "Content-Type": "application/json", ...headers } });

// Admin kod -> login -> "fleet_sess=..." (Cookie sarlavhasi uchun)
async function login(h, headers = {}) {
  const r = await adminCode(h);
  assert.equal(r.status, 200);
  const l = await post(h.port, "/fleet/api/login", { code: r.json().code }, { headers });
  assert.equal(l.status, 204);
  return l.headers["set-cookie"][0].split(";")[0];
}

async function devices(h, cookie) {
  const r = await get(h.port, "/fleet/api/devices", cookie);
  assert.equal(r.status, 200);
  return r.json().devices;
}

// Soxta runner: ws.opened (open yoki {status}), ws.closed (yopilish kodi), ws.next(t) — keyingi shu turdagi kadr
function runner(t, port, token, { headers = {}, path: p = "/fleet/v0/runner", ...wsOpts } = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}${p}`, {
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, ...wsOpts,
  });
  const queue = [], waiters = [];
  ws.on("error", () => {});
  ws.on("message", (d) => {
    const m = JSON.parse(d);
    const i = waiters.findIndex((w) => w.t === m.t);
    if (i >= 0) waiters.splice(i, 1)[0].resolve(m); else queue.push(m);
  });
  ws.closed = new Promise((resolve) => ws.on("close", (code) => resolve(code)));
  ws.opened = new Promise((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("unexpected-response", (req, res) => {
      reject(Object.assign(new Error(`http ${res.statusCode}`), { status: res.statusCode }));
      req.destroy();
    });
    ws.once("error", reject);
  });
  ws.opened.catch(() => {});
  ws.next = (type) => {
    const i = queue.findIndex((m) => m.t === type);
    if (i >= 0) return Promise.resolve(queue.splice(i, 1)[0]);
    return new Promise((resolve) => waiters.push({ t: type, resolve }));
  };
  ws.sendJson = (m) => ws.send(JSON.stringify(m));
  ws.hello = (extra = {}) => ws.sendJson({ t: "hello", v: 3, proto: "fleet/0", runnerVersion: "1.2.3", enter: true, ...extra });
  t.after(() => ws.terminate());
  return ws;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(fn, ms = 2000, step = 20) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error("until: shart bajarilmadi");
    await sleep(step);
  }
}

const STATE = {
  t: "fleet-state",
  offices: [{ office: "main", name: "Asosiy", agents: [{ agentId: "main:be-1", role: "be-1", status: "busy", model: "opus", pane: "%3", text: "maxfiy" }] }],
};

module.exports = { CLI, tmpFiles, startHub, request, post, get, originOf, adminToken, adminCode, admin, pairPost, login, devices, runner, sleep, until, STATE };
