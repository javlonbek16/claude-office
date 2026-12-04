// Ofis holati manbasi (poller adapteri): listOffices() va fetchStates(sessList). Agent holati, servislar va papka
// runtime'dan (AgentRuntime listOffices/snapshot); bu yerda faqat runtime'ga bog'liq bo'lmagan qism qo'shiladi:
// repo nomi, sessiyalardagi yordamchilar (sessions.js) va git branch.
"use strict";

const fsp = require("fs").promises;
const path = require("path");
const { officeRepo } = require("./office-name");

// `git -C dir branch --show-current` o'rniga exec'siz: dir'dan yuqoriga (/ gacha) `.git` qidiriladi — papka
// yoki worktree/submodul fayli `gitdir: <yo'l>` (nisbiy yo'l .git turgan papkaga nisbatan), so'ng HEAD o'qiladi:
// `ref: refs/heads/<nom>` -> nom, detached yoki boshqa holat -> "". Kesh: dir -> HEAD yo'li va HEAD
// (mtime, inode, hajm) bo'yicha branch — o'zgarmagan tikda ofisga bitta stat. Har qanday xato -> "" (avvalgidek).
function createGitHeads(fs = fsp) {
  const cache = new Map(); // dir -> { head, key, branch }
  const stat = (p) => fs.stat(p).catch(() => null);

  async function findHead(dir) {
    const st = await stat(dir);
    if (!st || !st.isDirectory()) return null; // git -C mavjud bo'lmagan papka — xato
    for (let d = path.resolve(dir); ; d = path.dirname(d)) {
      const dotgit = path.join(d, ".git");
      const s = await stat(dotgit);
      if (s && s.isFile()) {
        const m = /^gitdir: (.+?)\s*$/.exec(await fs.readFile(dotgit, "utf8"));
        return m ? path.join(path.resolve(d, m[1]), "HEAD") : null; // git ham yuqoriga davom etmaydi
      }
      if (s && s.isDirectory() && (await stat(path.join(dotgit, "HEAD")))) return path.join(dotgit, "HEAD");
      if (path.dirname(d) === d) return null;
    }
  }

  async function branch(dir) {
    try {
      let c = cache.get(dir);
      if (!c) {
        const head = await findHead(dir);
        if (!head) return "";
        cache.set(dir, (c = { head, key: "", branch: "" }));
      }
      const st = await stat(c.head);
      if (!st) {
        cache.delete(dir); // repo ko'chgan/o'chgan — keyingi tikda qayta qidiriladi
        return "";
      }
      const key = `${st.mtimeMs}:${st.ino}:${st.size}`;
      if (key !== c.key) {
        const m = /^ref:\s*refs\/heads\/(.+?)\s*$/.exec(await fs.readFile(c.head, "utf8"));
        c.branch = m ? m[1] : "";
        c.key = key;
      }
      return c.branch;
    } catch {
      return "";
    }
  }

  return { branch };
}

// runtime — AgentRuntime (server/runtime/port.js); sessions — createSessions()
function createSource({ runtime, sessions }) {
  async function listOffices() {
    return (await runtime.call("listOffices", {})).offices;
  }

  // Runtime holatiga yordamchilar, repo va branch qo'shiladi. liveP — tikning liveSessions va'dasi (snapshot bilan parallel)
  async function assemble(sess, snap, liveP) {
    const live = await liveP;
    const { agents: rows, dir, services } = snap;
    const repo = officeRepo(sess);
    const agents = await Promise.all(rows.map(async (r) => ({
      ...r, helpers: await sessions.activeHelpers(live[`${repo}-${r.role}`]),
    })));
    const branch = dir ? await gitBranch(dir) : "";
    return { sess, repo, dir, branch, agents, services };
  }

  const heads = createGitHeads();
  const gitBranch = (dir) => heads.branch(dir);

  // sessList -> Map<sess, state|null> (null — xato, poller oxirgi holatni saqlaydi).
  // Bitta ofisni yig'ishdagi xato faqat shu ofisni null qiladi, qolganlariga ta'sir qilmaydi
  async function fetchStates(sessList) {
    if (!sessList.length) return new Map();
    // liveSessions runtime snapshot'i bilan parallel (R2b'gacha holat snapshot'i bilan parallel edi); xatosi faqat
    // assemble'da (shu ofis null) — ishlov berilmagan rad etish qolmasin
    const liveP = Promise.resolve().then(() => sessions.liveSessions());
    liveP.catch(() => {});
    const { offices } = await runtime.call("snapshot", { offices: sessList });
    const out = new Map();
    await Promise.all(sessList.map(async (s) => {
      const r = offices[s];
      let st = null;
      if (r) try { st = await assemble(s, r, liveP); } catch {}
      out.set(s, st);
    }));
    return out;
  }

  return { listOffices, fetchStates };
}

module.exports = { createSource, createGitHeads };
