// `node --test test/client` papkani modul sifatida yuklaydi (Node 22 papkani o'zi ochmaydi) — barcha *.test.js shu yerdan
import { readdirSync } from "node:fs";
const dir = new URL("./", import.meta.url);
for (const f of readdirSync(dir).filter((f) => f.endsWith(".test.js")).sort()) await import(new URL(f, dir));
