// Domain urug'i (R1): vazifa va artefakt turlari — faqat turlar va sof tekshiruvlar. I/O, import va ijro muhiti
// (runtime) tushunchalari yo'q (test/arch "domain-pure" qoidasi). Hozircha hech kim import qilmaydi.

/**
 * Artefakt — vazifa natijasi (hujjat, kod o'zgarishi, rasm va h.k.).
 * `ref` — konnektordagi yo'l yoki havola; bulutga faqat metama'lumot chiqadi, mazmun emas.
 * @typedef {object} Artifact
 * @property {string} id
 * @property {string} kind
 * @property {string} ref
 * @property {"draft"|"review"|"final"|"approved"} status
 * @property {number} [size] baytlarda, manfiy bo'lmagan butun son
 */

/**
 * Vazifa — kim (rol), qaysi bosqichda, qanday natijalar bilan.
 * `goal` matni faqat lokalda qoladi, bulutga hech qachon yuborilmaydi (konnektordan faqat metama'lumot chiqadi).
 * @typedef {object} Task
 * @property {string} id
 * @property {string} kind
 * @property {string} stage
 * @property {string} role
 * @property {string} [goal]
 * @property {Artifact[]} artifacts
 */

/** @typedef {{ok: true} | {ok: false, err: string}} Validation */

export const ARTIFACT_STATUSES = Object.freeze(["draft", "review", "final", "approved"]);

const NAME_MAX = 128;    // id, kind, stage, role
const REF_MAX = 1024;
const GOAL_MAX = 65536;

const isObj = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const isStr = (v, max) => typeof v === "string" && v.length > 0 && v.length <= max;
const OK = Object.freeze({ ok: true });
const fail = (err) => ({ ok: false, err });

/**
 * @param {unknown} x
 * @returns {Validation} err — birinchi yaroqsiz maydon nomi ("artifact" — obyekt emas)
 */
export function validateArtifact(x) {
  if (!isObj(x)) return fail("artifact");
  for (const k of ["id", "kind"]) if (!isStr(x[k], NAME_MAX)) return fail(k);
  if (!isStr(x.ref, REF_MAX)) return fail("ref");
  if (!ARTIFACT_STATUSES.includes(x.status)) return fail("status");
  if (x.size !== undefined && !(Number.isSafeInteger(x.size) && x.size >= 0)) return fail("size");
  return OK;
}

/**
 * @param {unknown} x
 * @returns {Validation} err — birinchi yaroqsiz maydon nomi ("task" — obyekt emas; artefakt xatosi —
 *   "artifacts[<i>].<maydon>")
 */
export function validateTask(x) {
  if (!isObj(x)) return fail("task");
  for (const k of ["id", "kind", "stage", "role"]) if (!isStr(x[k], NAME_MAX)) return fail(k);
  if (x.goal !== undefined && !(typeof x.goal === "string" && x.goal.length <= GOAL_MAX)) return fail("goal");
  if (!Array.isArray(x.artifacts)) return fail("artifacts");
  for (let i = 0; i < x.artifacts.length; i++) {
    const r = validateArtifact(x.artifacts[i]);
    if (!r.ok) return fail(`artifacts[${i}].${r.err}`);
  }
  return OK;
}
