#!/usr/bin/env node
"use strict";
// Fleet CLI: qurilmalar (add/revoke/set-enter-url) va juftlash (pending/approve/deny) — hub'ning lokal admin API'si orqali
// (registry.json'ning yagona yozuvchisi — hub); list (fayllarni faqat o'qiydi) va panel uchun bir martalik kod (login).
const http = require("http");
const registry = require("./registry");
const { readToken } = require("./admin");
const { readJson } = require("./files");
const { fromEnv } = require("./config");

const USAGE = `Foydalanish:
  node hub/fleet/cli.js add <name> [--enter-url <url>]            yangi qurilma, tokenni BIR marta chiqaradi
  node hub/fleet/cli.js set-enter-url <name> <url>                "Kirish" manzilini o'rnatish
  node hub/fleet/cli.js revoke <name>                             tokenni bekor qilish (hub ulanishni 4401 bilan uzadi)
  node hub/fleet/cli.js list                                      qurilmalar jadvali (tokensiz)
  node hub/fleet/cli.js pending                                   kutilayotgan juftlashlar (kod emas, faqat ishora)
  node hub/fleet/cli.js approve <kod> --name <n> [--enter-url <url>]  noutbuk ekranidagi kodni tasdiqlash
  node hub/fleet/cli.js deny <kod>                                juftlashni rad etish
  node hub/fleet/cli.js login                                     panel uchun bir martalik kod (60 s)
add/revoke/set-enter-url/pending/approve/deny/login uchun hub ishlab turishi kerak (127.0.0.1:CO_FLEET_PORT).
enter-url: https://<host>.ts.net[:port] yoki http://127.0.0.1:<port> | http://localhost:<port>`;

class UsageError extends Error {}
const out = (s) => process.stdout.write(s + "\n");

function table(rows, cols) {
  const w = cols.map((c) => Math.max(c.length, ...rows.map((r) => String(r[c] ?? "-").length)));
  const line = (vals) => vals.map((v, i) => String(v ?? "-").padEnd(w[i])).join("  ").trimEnd();
  return [line(cols), ...rows.map((r) => line(cols.map((c) => r[c])))].join("\n");
}

function list(cfg) {
  const rows = registry.list(cfg.registryFile);
  let st = {};
  try { st = (readJson(cfg.stateFile) || {}).devices || {}; } catch {}
  if (!rows.length) return out("qurilma yo'q");
  out(table(rows.map((d) => ({
    NAME: d.name, ID: d.id, ENTER_URL: d.enter_url, VERSION: st[d.id] && st[d.id].runner_version,
    LAST_SEEN: st[d.id] && st[d.id].last_seen_at, CREATED: d.created_at, REVOKED: d.revoked_at,
  })), ["NAME", "ID", "ENTER_URL", "VERSION", "LAST_SEEN", "CREATED", "REVOKED"]));
}

// Hub admin API (127.0.0.1): admin token faqat Authorization sarlavhasida. Qaytaradi {status, body} (body — JSON yoki null)
function adminRequest(cfg, method, path, body) {
  let token;
  try { token = readToken(cfg.adminTokenFile); } catch (e) {
    throw e.code === "ENOENT" ? new Error(`admin token fayli yo'q (${cfg.adminTokenFile}) — hub ishga tushganmi?`) : e;
  }
  const data = body === undefined ? "" : JSON.stringify(body);
  const headers = { Authorization: `Bearer ${token}`, "Content-Length": Buffer.byteLength(data) };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port: cfg.port, path, method, agent: false, headers }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (d) => { text += d; });
      res.on("end", () => {
        let json = null;
        try { json = text ? JSON.parse(text) : null; } catch {}
        resolve({ status: res.statusCode, body: json });
      });
    });
    req.on("error", (e) => reject(new Error(`hub'ga ulanmadi (127.0.0.1:${cfg.port}, ${e.code || e.message}) — hub ishga tushganmi?`)));
    req.end(data);
  });
}

// 200 bo'lmasa — hub xabari (message) yoki xato kodi bilan throw
async function adminCall(cfg, method, path, body) {
  const r = await adminRequest(cfg, method, path, body);
  if (r.status === 200 && r.body) return r.body;
  const b = r.body || {};
  throw new Error(b.message || (b.error ? `${b.error} (hub javobi ${r.status})` : `hub javobi ${r.status}`));
}

// Hub'dan bir martalik kod
async function login(cfg) {
  const r = await adminRequest(cfg, "POST", "/fleet/admin/code");
  if (r.status !== 200) throw new Error(`hub javobi ${r.status}`);
  if (!r.body || typeof r.body.code !== "string") throw new Error("hub javobi tushunarsiz");
  return r.body.code;
}

// <pozitsion...> [--bayroq <qiymat>]: faqat ruxsat etilgan bayroqlar, aks holda UsageError(usage)
function parseArgs(args, nPos, allowed, usage) {
  const pos = [], flags = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith("--")) {
      const k = args[i].slice(2);
      if (!allowed.includes(k) || i + 1 >= args.length || k in flags) throw new UsageError(usage);
      flags[k] = args[++i];
    } else pos.push(args[i]);
  }
  if (pos.length !== nPos) throw new UsageError(usage);
  return { pos, flags };
}

async function main(argv) {
  const [cmd, ...args] = argv;
  const cfg = fromEnv(process.env);
  switch (cmd) {
    case "add": {
      const { pos: [name], flags } = parseArgs(args, 1, ["enter-url"], "add <name> [--enter-url <url>]");
      const r = await adminCall(cfg, "POST", "/fleet/admin/devices", { name, enterUrl: flags["enter-url"] ?? null });
      out(`Qurilma qo'shildi: ${r.name} (id ${r.id})${r.enter_url ? "" : " — enter-url yo'q, \"Kirish\" o'chiq"}`);
      out("DIQQAT: token faqat hozir ko'rsatiladi, qayta ko'rsatilmaydi. Runner'da ~/.config/claude-office/fleet.token ga (0600) saqlang:");
      out(r.token);
      return;
    }
    case "set-enter-url": {
      if (args.length !== 2) throw new UsageError("set-enter-url <name> <url>");
      const row = await adminCall(cfg, "POST", "/fleet/admin/devices/enter-url", { name: args[0], enterUrl: args[1] });
      return out(`${row.name}: enter-url = ${row.enter_url}`);
    }
    case "revoke": {
      if (args.length !== 1) throw new UsageError("revoke <name>");
      const row = await adminCall(cfg, "POST", "/fleet/admin/devices/revoke", { name: args[0] });
      return out(`${row.name}: token bekor qilindi (${row.revoked_at})`);
    }
    case "list":
      return list(cfg);
    case "pending": {
      if (args.length) throw new UsageError("pending");
      const { pending } = await adminCall(cfg, "GET", "/fleet/admin/pair");
      if (!pending.length) return out("kutilayotgan juftlash yo'q");
      return out(table(pending.map((p) => ({
        HINT: p.hint, IP: p.ip, NAME: p.name, AGE: `${p.ageSec}s`, EXPIRES: `${p.expiresInSec}s`, STATUS: p.status,
      })), ["HINT", "IP", "NAME", "AGE", "EXPIRES", "STATUS"]));
    }
    case "approve": {
      const usage = "approve <kod> --name <n> [--enter-url <url>]";
      const { pos: [code], flags } = parseArgs(args, 1, ["name", "enter-url"], usage);
      if (!flags.name) throw new UsageError(usage);
      const r = await adminCall(cfg, "POST", "/fleet/admin/pair/approve", { user_code: code, name: flags.name, enterUrl: flags["enter-url"] ?? null });
      return out(`Tasdiqlandi: ${r.name} (${r.ip || "-"}) — noutbuk keyingi so'rovda tokenni oladi`);
    }
    case "deny": {
      if (args.length !== 1) throw new UsageError("deny <kod>");
      await adminCall(cfg, "POST", "/fleet/admin/pair/deny", { user_code: args[0] });
      return out("Juftlash rad etildi");
    }
    case "login": {
      const code = await login(cfg);
      out(`Kod: ${code}`);
      return out("60 s amal qiladi, bir martalik. Panelda (/fleet/) kiriting.");
    }
    default:
      throw new UsageError(cmd ? `noma'lum buyruq: ${cmd}` : "buyruq kerak");
  }
}

main(process.argv.slice(2)).catch((e) => {
  if (e instanceof UsageError) {
    process.stderr.write(`${e.message}\n\n${USAGE}\n`);
    process.exit(2);
  }
  process.stderr.write(`fleet: ${e.message}\n`);
  process.exit(1);
});
