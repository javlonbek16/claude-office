// ui-dev-permit.html uchun ruxsat dialoglari (permission-protocol.md namunalari asosida). Har chaqiruv yangi obyekt.

const LONG_CMD = "curl -sS -X POST https://api.example.com/v2/import --data-binary @/home/everlast/Desktop/auth-service/tmp/export-2026-12-03.json "
  + "-H 'Content-Type: application/json' -H 'X-Trace: permit-preview' && jq '.items | length' /home/everlast/Desktop/auth-service/tmp/out.json "
  + "&& rm -rf /home/everlast/Desktop/auth-service/tmp/cache && npm run build -- --mode production --sourcemap false";

export const PERMS = {
  tool: () => ({
    id: "t1", type: "tool", prompt: "Do you want to proceed?",
    detail: "Bash command · npm install --save three@0.170 && npm run build",
    options: [
      { key: "1", label: "Yes", kind: "allow" },
      { key: "2", label: "Yes, and don't ask again for npm commands in /home/everlast/Desktop/auth-service", kind: "allow_always" },
      { key: "3", label: "No, and tell Claude what to do differently (esc)", kind: "deny" },
    ],
  }),
  // M7: auto mode varianti (3) public options'ga kirmaydi — key'lar 1, 2, 4
  gap: () => ({
    id: "t2", type: "tool", prompt: "Do you want to proceed?",
    detail: "Bash command · Fetch HTTP headers from example.com · curl -sI https://example.com",
    options: [
      { key: "1", label: "Yes", kind: "allow" },
      { key: "2", label: "Yes, and don't ask again for curl commands in /tmp/permqa", kind: "allow_always" },
      { key: "4", label: "No", kind: "deny" },
    ],
  }),
  plan: () => ({
    id: "p1", type: "plan", prompt: "Would you like to proceed?",
    detail: "Plan: sahna yorliqlarini diff bilan yangilash va render-on-demand loop",
    options: [
      { key: "1", label: "Yes, and use auto mode", kind: "other" },
      { key: "2", label: "Yes, manually approve edits", kind: "allow" },
      { key: "3", label: "No, keep planning", kind: "deny" },
    ],
  }),
  // server papka ishonchini faqat terminalda javob berishga qoldiradi: options bo'sh
  trust: () => ({
    id: "tr1", type: "trust", prompt: "Is this a project you created or one you trust?",
    detail: "/home/everlast/Desktop/new-repo",
    options: [],
  }),
  // variantli trust (ikki bosqichli "Yo'q, chiqish") — kod yo'lini sinash uchun
  trustExit: () => ({
    id: "tr2", type: "trust", prompt: "Is this a project you created or one you trust?",
    detail: "/home/everlast/Desktop/new-repo",
    options: [{ key: "1", label: "No, exit", kind: "deny" }],
  }),
  question: () => ({
    id: "q1", type: "question", prompt: "Qaysi ma'lumotlar bazasini ishlatamiz?", detail: "Database",
    options: [
      { key: "1", label: "PostgreSQL — mavjud klaster, migratsiyalar tayyor", kind: "other" },
      { key: "2", label: "SQLite — faqat lokal sinov uchun", kind: "other" },
      { key: "3", label: "MongoDB", kind: "other" },
    ],
  }),
  yn: () => ({
    id: "yn1", type: "tool", prompt: "Overwrite existing config? (y/n)", detail: "",
    options: [{ key: "y", label: "Yes", kind: "allow" }, { key: "n", label: "No", kind: "deny" }],
  }),
  unknown: () => ({
    id: "u1", type: "multiselect", prompt: "Pick toppings", detail: "",
    options: [{ key: "1", label: "Cheese", kind: "other" }],
  }),
  long: () => ({
    id: "l1", type: "tool", prompt: "Do you want to proceed?", detail: `Bash command · ${LONG_CMD}`,
    options: [
      { key: "1", label: "Yes", kind: "allow" },
      { key: "2", label: "Yes, and don't ask again for curl, jq and npm run build commands in /home/everlast/Desktop/auth-service and all of its subdirectories", kind: "allow_always" },
      { key: "3", label: "No", kind: "deny" },
    ],
  }),
  truncated: () => ({
    id: "e1", type: "tool", prompt: "Do you want to make this edit to scene.js?", detail: "Edit file · public/src/scene/index.js",
    truncated: true,
    options: [
      { key: "1", label: "Yes", kind: "allow" },
      { key: "2", label: "Yes, allow all edits during this session (shift+tab)", kind: "allow_always" },
      { key: "3", label: "No", kind: "deny" },
    ],
  }),
  xss: () => ({
    id: "x1", type: "tool", prompt: "Do you want <b>x</b> to proceed?", detail: "Bash command · echo '<img src=x onerror=alert(1)>' <b>x</b>",
    options: [
      { key: "1", label: "Yes", kind: "allow" },
      { key: "2", label: "<b>x</b> and don't ask again <img src=x onerror=alert(2)>", kind: "allow_always" },
      { key: "3", label: "Yes, and switch to auto mode <script>alert(3)</script> for the rest of this session please", kind: "other" },
      { key: "4", label: "No", kind: "deny" },
    ],
  }),
};

/** Bitta agentli ofis. */
export function officeWith(role, permission) {
  return {
    sess: "cp-preview", repo: "preview", dir: "/tmp/preview", branch: "main", services: [],
    agents: [{
      role, agentId: "a_dev9", state: "waiting", when: "1m", what: "", model: "opus", color: "yellow", helpers: [],
      tokens: { today: 0, total: 0, ctx: 0, helpers: 0, parts: [0, 0, 0, 0] },
      ...(permission ? { permission } : {}),
    }],
  };
}
