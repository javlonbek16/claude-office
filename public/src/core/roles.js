// Rollar va ranglar — yagona manba (UI ham, sahna ham shu yerdan oladi).

// tmux rang nomlari → hex (cpanel'dagi @color)
export const TMUX_COLORS = {
  yellow: "#e5c07b", blue: "#61afef", green: "#98c379", colour141: "#b48ead",
  colour208: "#e07b39", magenta: "#c678dd", cyan: "#56b6c2", red: "#e06c75", colour39: "#4fb3e8", colour177: "#d787ff",
  colour45: "#00d7ff", colour214: "#ffaf00", colour118: "#87ff00", colour203: "#ff5f5f", colour99: "#875fff",
  colour37: "#00afaf", colour220: "#ffd700", colour170: "#d75fd7", white: "#e6e6e6",
};

// Yordamchilar (subagentlar) ranglari
export const HELPER_COLORS = {
  coder: "#61afef", tester: "#98c379", runner: "#b48ead", "gitlab-mr": "#e07b39",
  jira: "#c678dd", "tg-browser": "#56b6c2", reviewer: "#e5c07b", Explore: "#9aa5b8",
};

// Qisqa nomlar (kichik yorliqlar, kanban)
export const SHORT = {
  "team-lead": "lead", "system-architect": "sys-arch", "project-manager": "PM", "business-analyst": "BA",
  "backend-developer": "backend", "frontend-developer": "frontend", "qa-engineer": "QA", "devops-engineer": "DevOps", "mobile-developer": "mobile", "database-engineer": "DB-eng",
  "database-architect": "DB-arch", "security-engineer": "security",
  "ui-ux-designer": "UX", "technical-artist": "tech-art", "game-designer": "game-des",
};

// Eski rol nomlari
export const ALIAS = { boshqaruvchi: "team-lead" };

export const MODEL_LIST = ["opus", "sonnet", "haiku", "fable"];

export const DEFAULT_COLOR = "#8899aa";

// tmux @color → shaxsiy rang tokeni (design-system §2.4: 19 rang → 8 token). UI chip/halqa `--co-person-<token>` ni
// ko'rsatadi (ui3/util.js personVar); sahna ham shu tokenning hex'ini oladi — yorliq va xodim kiyimi bir xil tonda.
export const PERSON_TOKEN = {
  yellow: "yellow", colour220: "yellow",
  blue: "blue", colour39: "blue", colour45: "blue",
  green: "green", colour118: "green",
  colour141: "purple", colour99: "purple",
  colour208: "orange", colour214: "orange",
  magenta: "magenta", colour177: "magenta", colour170: "magenta",
  cyan: "cyan", colour37: "cyan",
  red: "red", colour203: "red",
};

const tokenHex = new Map();
function personHex(token) {
  if (!tokenHex.has(token)) {
    const v = typeof document !== "undefined" && typeof getComputedStyle === "function" ? getComputedStyle(document.documentElement).getPropertyValue(`--co-person-${token}`).trim() : "";
    if (!/^#[0-9a-f]{6}$/i.test(v)) return null;          // tokenlar hali yuklanmagan — keshlanmaydi
    tokenHex.set(token, v.toLowerCase());
  }
  return tokenHex.get(token);
}

// Agent rangi hex ko'rinishida (sahnaga tayyor holda beriladi): chip tokeni (tokens.css), u bo'lmasa (node testlari,
// tokensiz sahifa) — tmux rangining o'zi
export function colorOf(agent) {
  const c = agent && agent.color, t = c && PERSON_TOKEN[c];
  return (t && personHex(t)) || (c && TMUX_COLORS[c]) || DEFAULT_COLOR;
}
