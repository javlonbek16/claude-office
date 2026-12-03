// ?demo — barcha holatlarni ko'rsatish uchun soxta holatlar (ko'rinishni sinash, QA, taqdimot).
// Natija deterministik: bir xil kirish — bir xil mazmun (store normalizatsiyasi eski obyektni saqlaydi).
const DEMO_STATES = [
  ["busy", "4m", "SendMessage warehouse-backend-backend-developer", ["jira"]], ["busy", "2m", "Agent jira", ["jira"]],
  ["idle", "5m", "", []], ["busy", "1m", "Agent reviewer", ["reviewer", "tester"]],
  ["busy", "3m", "Agent coder", ["coder", "runner"]], ["waiting", "1m", "Bash npm install — ruxsat?", []],
  ["busy", "40s", "Agent coder", ["coder"]], ["off", "", "", []], ["busy", "6m", "Agent Explore", ["Explore"]],
  ["busy", "2m", "Agent runner", ["runner", "tg-browser"]],
];
const TODAY = [2400000, 640000, 310000, 1800000, 920000, 0, 560000, 450000, 380000, 1100000];

export function demoOffice(office) {
  const agents = office.agents.map((a, i) => {
    const [state, when, what, helpers] = DEMO_STATES[i % DEMO_STATES.length];
    const today = TODAY[i % 10];
    return {
      ...a, state, when, what,
      helpers: helpers.map((type) => ({ type, desc: "" })),
      tokens: { today, total: today * 4, ctx: 30000 + i * 17000, helpers: Math.round(today * 0.4), parts: [today * 0.01, today * 0.12, today * 0.84, today * 0.03].map(Math.round) },
    };
  });
  const services = office.services.length ? office.services : [{ name: "app", running: true }, { name: "queue", running: false, code: "1" }, { name: "consumer", running: true }];
  return { ...office, agents, services };
}
