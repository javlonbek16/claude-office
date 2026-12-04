// Kiyimlar: Blender headless (blender/garments.py) → skeletni aslga tenglash (garments-post.mjs) → src/garments/.
// Blender kerak (snap: /snap/bin/blender). Natija src/garments/{male,female}.glb + .json repoga kiradi;
// build.mjs garments ularni gltfpack qilib public/models/humans/garments/ ga yozadi (Blender'siz).
//   node tools/assets/garments.mjs
import { execFileSync } from "node:child_process";
import { mkdirSync, copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, ".out"), DST = join(HERE, "src/garments");
mkdirSync(OUT, { recursive: true }); mkdirSync(DST, { recursive: true });
const BLENDER = process.env.BLENDER || "blender";
for (const g of ["male", "female"]) {
  const raw = join(OUT, `garments_${g}_raw.glb`);
  // snap Blender /tmp'ni ko'rmasligi mumkin — ish katalogi $HOME
  execFileSync(BLENDER, ["-b", "--factory-startup", "--python", join(HERE, "blender/garments.py"), "--", join(HERE, `src/humans/${g}.glb`), raw, g],
    { cwd: homedir(), stdio: ["ignore", "ignore", "inherit"] });
  execFileSync("node", [join(HERE, "garments-post.mjs"), raw, join(HERE, `src/humans/${g}.glb`), join(DST, `${g}.glb`)], { stdio: "inherit" });
  copyFileSync(raw.replace(/\.glb$/, ".json"), join(DST, `${g}.json`));
  // sochlar (blender/hair.py) — xuddi shu yo'l bilan src/hair/
  const hraw = join(OUT, `hair_${g}_raw.glb`), HDST = join(HERE, "src/hair"); mkdirSync(HDST, { recursive: true });
  execFileSync(BLENDER, ["-b", "--factory-startup", "--python", join(HERE, "blender/hair.py"), "--", join(HERE, `src/humans/${g}.glb`), hraw, g],
    { cwd: homedir(), stdio: ["ignore", "ignore", "inherit"] });
  execFileSync("node", [join(HERE, "garments-post.mjs"), hraw, join(HERE, `src/humans/${g}.glb`), join(HDST, `${g}.glb`)], { stdio: "inherit" });
  copyFileSync(hraw.replace(/\.glb$/, ".json"), join(HDST, `${g}.json`));
}
