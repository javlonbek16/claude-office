// build.sh --commercial yordamchisi: THIRD_PARTY_NOTICES dan tijoriy build'ga kirmaydigan bo'limlarni olib tashlaydi.
//   node tools/notices-filter.mjs <out/THIRD_PARTY_NOTICES>
// Bo'lim — "=====" chiziqlari orasidagi sarlavha + keyingi "=====" sarlavhagacha matn. Sarlavhasida MARK bor bo'limlar
// (masalan ixtiyoriy shaxsiy "ow" paketi) va mundarijadagi ularning satri o'chiriladi. Bunday bo'lim topilmasa — xato
// (sarlavha o'zgarib, notijoriy matn jimgina tijoriy artefaktga o'tib ketmasin).
import fs from "node:fs";

const MARK = "tijoriy build'ga KIRMAYDI";
const file = process.argv[2];
const die = (m) => { console.error(`notices: ${m}`); process.exit(1); };
if (!file || !fs.existsSync(file)) die("fayl topilmadi");

const lines = fs.readFileSync(file, "utf8").split("\n");
const rule = (l) => /^={20,}\s*$/.test(l);
const out = [];
let removed = 0;
for (let i = 0; i < lines.length; ) {
  if (rule(lines[i])) {
    let j = i + 1;                                     // sarlavhaning yopuvchi chizig'i
    while (j < lines.length && !rule(lines[j])) j++;
    if (j < lines.length && lines.slice(i + 1, j).some((l) => l.includes(MARK))) {
      let k = j + 1;                                   // keyingi bo'lim boshi
      while (k < lines.length && !rule(lines[k])) k++;
      removed++; i = k; continue;
    }
  }
  if (!lines[i].includes(MARK)) out.push(lines[i]);   // mundarija satri
  i++;
}
if (!removed) die(`"${MARK}" bo'limi topilmadi`);
while (out.length && out[out.length - 1].trim() === "") out.pop();
fs.writeFileSync(file, out.join("\n") + "\n");
console.log(`notices: tijoriy build — ${removed} ta notijoriy bo'lim olib tashlandi`);
