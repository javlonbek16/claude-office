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

// Agent rangi hex ko'rinishida (sahnaga tayyor holda beriladi)
export function colorOf(agent) {
  return (agent && TMUX_COLORS[agent.color]) || DEFAULT_COLOR;
}
