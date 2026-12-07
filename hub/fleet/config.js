"use strict";
// Fleet hub sozlamalari (env). index.js va cli.js umumiy ishlatadi.
const os = require("os");
const path = require("path");

const DEFAULT_PORT = 7841;
const LIVE_PORTS = [7788, 7799];           // jonli ofis va mehmon — hub hech qachon bu portlarda emas

function parsePort(v) {
  if (v == null || v === "") return DEFAULT_PORT;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error(`CO_FLEET_PORT=${v}: 1..65535 butun son kerak`);
  if (LIVE_PORTS.includes(n)) throw new Error(`CO_FLEET_PORT=${v}: jonli ofis porti, hub uchun ishlatilmaydi`);
  return n;
}

function fromEnv(env = process.env) {
  const dir = path.join(os.homedir(), ".config", "claude-office", "fleet");
  const registryFile = env.CO_FLEET_REGISTRY || path.join(dir, "registry.json");
  return {
    port: parsePort(env.CO_FLEET_PORT),
    registryFile,
    stateFile: env.CO_FLEET_STATE || path.join(path.dirname(registryFile), "state.json"),
    adminTokenFile: env.CO_FLEET_ADMIN_TOKEN_FILE || path.join(dir, "admin.token"),
    auditFile: env.CO_FLEET_AUDIT || path.join(dir, "audit.log"),
    origins: env.CO_FLEET_ORIGINS ? env.CO_FLEET_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean) : null,
    secure: env.CO_FLEET_SECURE === "1",
  };
}

module.exports = { fromEnv, parsePort, DEFAULT_PORT, LIVE_PORTS };
