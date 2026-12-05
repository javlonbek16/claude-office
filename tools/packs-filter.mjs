// build.sh yordamchisi: yig'ilgan public/ dagi paketlarni (ADR-0029) tekshiradi va filtrlaydi.
//   node tools/packs-filter.mjs <out/public> [--commercial] [--active <id>]
// --commercial: license.commercial=false paketlar (manifest papkasi + files[]) artefaktdan o'chiriladi va index.json'dan chiqariladi;
//               faol paket tijoriy bo'lmasa — xato. --active: index.json "active" (masalan shaxsiy jonli uchun ow).
// Har manifest domain/pack.js bilan tekshiriladi; xato bo'lsa build to'xtaydi (exit 1).
import fs from "node:fs";
import path from "node:path";
import { validatePack, validateIndex } from "../domain/pack.js";

const args = process.argv.slice(2);
const pub = args[0];
const commercial = args.includes("--commercial");
const ai = args.indexOf("--active"), active = ai >= 0 ? args[ai + 1] : "";
const die = (m) => { console.error(`packs: ${m}`); process.exit(1); };
if (!pub || !fs.existsSync(path.join(pub, "packs", "index.json"))) die("public/packs/index.json topilmadi");

const ixFile = path.join(pub, "packs", "index.json");
const ix = JSON.parse(fs.readFileSync(ixFile, "utf8"));
const errs = validateIndex(ix);
if (errs.length) die(`index.json: ${errs.join("; ")}`);
const packs = {};
for (const id of ix.packs) {
  const p = JSON.parse(fs.readFileSync(path.join(pub, "packs", id, "pack.json"), "utf8"));
  const e = validatePack(p);
  if (e.length || p.id !== id) die(`${id}/pack.json: ${[...e, p.id !== id ? "id papka nomiga teng emas" : ""].filter(Boolean).join("; ")}`);
  packs[id] = p;
}
if (active) {
  if (!packs[active]) die(`--active ${active}: bunday paket yo'q`);
  if (packs[active].kind !== "character") die(`--active ${active}: personaj paketi emas`);
  ix.active = active;
}
const removed = [];
if (commercial) {
  if (!packs[ix.active].license.commercial) die(`faol paket '${ix.active}' tijoriy emas (license.commercial=false) — --commercial bilan bo'lmaydi`);
  const keep = new Set(Object.values(packs).filter((p) => p.license.commercial).flatMap((p) => p.files));
  for (const p of Object.values(packs).filter((p) => !p.license.commercial)) {
    for (const f of p.files) if (!keep.has(f)) fs.rmSync(path.join(pub, f), { force: true });
    fs.rmSync(path.join(pub, "packs", p.id), { recursive: true, force: true });
    // paket papkalari bo'shab qolsa (masalan models/ow/) — o'chiriladi;
    // chuqurdan sayozga (models/ow/devices → models/ow), aks holda ota papka bo'sh qolib ketadi
    for (const d of [...new Set(p.files.map((f) => path.dirname(path.join(pub, f))))].sort((x, y) => y.length - x.length)) {
      try { if (!fs.readdirSync(d).length) fs.rmdirSync(d); } catch {}
    }
    removed.push(p.id);
  }
  ix.packs = ix.packs.filter((id) => !removed.includes(id));
}
fs.writeFileSync(ixFile, JSON.stringify(ix, null, 2) + "\n");
console.log(`packs: faol=${ix.active}${commercial ? ` · tijoriy build, olib tashlandi: ${removed.join(", ") || "—"}` : ""} · paketlar: ${ix.packs.join(", ")}`);
