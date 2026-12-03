// Tirik Claude sessiyalari va ularning yordamchilari (subagentlar). Async fs, natija 1 s keshlanadi
// va barcha ofislar uchun umumiy (har tikda har ofis uchun qayta o'qilmaydi).
"use strict";

const fs = require("fs");
const path = require("path");
const { CLAUDE_DIR } = require("./config");

const TTL = 1000;

function createSessions({ claudeDir = CLAUDE_DIR, ttl = TTL, now = Date.now } = {}) {
  let liveCache = null; // {at, promise}
  const helperCache = new Map(); // key -> {at, promise}

  // nom -> {sessionId, cwd} (<claudeDir>/sessions/<pid>.json)
  async function readLive() {
    const out = {};
    const dir = path.join(claudeDir, "sessions");
    let files = [];
    try { files = (await fs.promises.readdir(dir)).filter((f) => f.endsWith(".json")); } catch { return out; }
    await Promise.all(files.map(async (f) => {
      try {
        const info = JSON.parse(await fs.promises.readFile(path.join(dir, f), "utf8"));
        process.kill(info.pid, 0);
        if (info.name) out[info.name] = { sessionId: info.sessionId, cwd: info.cwd };
      } catch {}
    }));
    return out;
  }

  function liveSessions() {
    if (!liveCache || now() - liveCache.at >= ttl) liveCache = { at: now(), promise: readLive() };
    return liveCache.promise;
  }

  // Xodimning hozir ishlayotgan subagentlari (coder, tester, ...) — ofisda stol yonida shogird bo'lib chiqadi
  async function readHelpers(sess) {
    const proj = path.join(claudeDir, "projects", sess.cwd.replace(/[^A-Za-z0-9]/g, "-"), sess.sessionId, "subagents");
    let files = [];
    try { files = (await fs.promises.readdir(proj)).filter((f) => f.endsWith(".meta.json")).sort(); } catch { return []; }
    const t = Date.now();
    const found = await Promise.all(files.map(async (f) => {
      try {
        const jsonl = path.join(proj, f.replace(".meta.json", ".jsonl"));
        const age = t - (await fs.promises.stat(jsonl)).mtimeMs;
        if (age > 10 * 60 * 1000) return null;
        const meta = JSON.parse(await fs.promises.readFile(path.join(proj, f), "utf8"));
        if (meta.finished === true) return null;
        return { type: meta.agentType || "agent", desc: meta.description || "" };
      } catch { return null; }
    }));
    return found.filter(Boolean).slice(0, 4);
  }

  function activeHelpers(sess) {
    if (!sess || !sess.cwd || !sess.sessionId) return Promise.resolve([]);
    const key = `${sess.cwd}\0${sess.sessionId}`;
    let c = helperCache.get(key);
    if (!c || now() - c.at >= ttl) {
      c = { at: now(), promise: readHelpers(sess) };
      helperCache.set(key, c);
      // eskirgan yozuvlar to'planib qolmasin
      for (const [k, v] of helperCache) if (now() - v.at >= ttl * 10) helperCache.delete(k);
    }
    return c.promise;
  }

  return { liveSessions, activeHelpers };
}

module.exports = { createSessions };
