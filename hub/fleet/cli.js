#!/usr/bin/env node
"use strict";
// Fleet CLI: registry.json'ning yagona yozuvchisi (add/revoke/set-enter-url), list va panel uchun bir martalik kod (login).
const http = require("http");
const registry = require("./registry");
const { readToken } = require("./admin");
const { createAudit } = require("./audit");
const { readJson } = require("./files");
const { fromEnv } = require("./config");

const USAGE = `Foydalanish:
  node hub/fleet/cli.js add <name> [--enter-url <url>]   yangi qurilma, tokenni BIR marta chiqaradi
  node hub/fleet/cli.js set-enter-url <name> <url>       "Kirish" manzilini o'rnatish
  node hub/fleet/cli.js revoke <name>                    tokenni bekor qilish (hub ulanishni 4401 bilan uzadi)
  node hub/fleet/cli.js list                             qurilmalar jadvali (tokensiz)
  node hub/fleet/cli.js login                            panel uchun bir martalik kod (60 s)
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

// Hub'dan (127.0.0.1) bir martalik kod: admin token faqat Authorization sarlavhasida
function login(cfg) {
  const token = readToken(cfg.adminTokenFile);
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: "127.0.0.1", port: cfg.port, path: "/fleet/admin/code", method: "POST", agent: false,
      headers: { Authorization: `Bearer ${token}`, "Content-Length": 0 },
    }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (d) => { body += d; });
      res.on("end", () => {
        if (res.statusCode !== 200) return reject(new Error(`hub javobi ${res.statusCode}`));
        try { resolve(JSON.parse(body).code); } catch { reject(new Error("hub javobi tushunarsiz")); }
      });
    });
    req.on("error", (e) => reject(new Error(`hub'ga ulanmadi (127.0.0.1:${cfg.port}, ${e.code || e.message}) — hub ishga tushganmi?`)));
    req.end();
  });
}

async function main(argv) {
  const [cmd, ...args] = argv;
  const cfg = fromEnv(process.env);
  const audit = createAudit(cfg.auditFile);
  switch (cmd) {
    case "add": {
      const name = args[0];
      let enterUrl = null;
      const rest = args.slice(1);
      if (rest.length) {
        if (rest[0] !== "--enter-url" || rest.length !== 2) throw new UsageError("add <name> [--enter-url <url>]");
        enterUrl = rest[1];
      }
      if (!name) throw new UsageError("add <name> [--enter-url <url>]");
      const { id, token } = registry.add(cfg.registryFile, name, { enterUrl });
      audit("add", { deviceId: id, name });
      out(`Qurilma qo'shildi: ${name} (id ${id})${enterUrl ? "" : " — enter-url yo'q, \"Kirish\" o'chiq"}`);
      out("DIQQAT: token faqat hozir ko'rsatiladi, qayta ko'rsatilmaydi. Runner'da ~/.config/claude-office/fleet.token ga (0600) saqlang:");
      out(token);
      return;
    }
    case "set-enter-url": {
      if (args.length !== 2) throw new UsageError("set-enter-url <name> <url>");
      const row = registry.setEnterUrl(cfg.registryFile, args[0], args[1]);
      audit("set-enter-url", { deviceId: row.id, name: row.name });
      return out(`${row.name}: enter-url = ${row.enter_url}`);
    }
    case "revoke": {
      if (args.length !== 1) throw new UsageError("revoke <name>");
      const row = registry.revoke(cfg.registryFile, args[0]);
      audit("revoke", { deviceId: row.id, name: row.name });
      return out(`${row.name}: token bekor qilindi (${row.revoked_at})`);
    }
    case "list":
      return list(cfg);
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
