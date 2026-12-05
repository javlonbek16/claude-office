# Claude Office

**A 3D office for a team of Claude Code agents.** Every employee is a separate Claude Code session with its own role, desk and terminal. A team lead takes your goal, splits it into tasks and hands them to the rest of the team; you watch the office work, answer permission requests and step in when needed — from the browser.

[O'zbekcha](README.uz.md) · [Roadmap](ROADMAP.md) · [Architecture](docs/architecture.md) · [Operator guide](docs/ops.md)

> **Status:** early, personal project being prepared for open source. Runs on Linux, single user, local machine. APIs and setup steps will change. Licence: **TBD**.

![Claude Office — the 3D office with the team at work](docs/assets/screenshot.png)

<!-- Placeholder: docs/assets/screenshot.png, demo.gif (frontend) and how-it-works.svg, session-lifecycle.svg, permission-flow.svg, architecture.svg (UI/UX) are being prepared. The links stay valid once the files land. -->

---

## What it is

- **One employee = one Claude Code session.** Each role (team lead, system architect, project manager, business analyst, backend and frontend developers, QA, database, security, UI/UX, …) runs as its own interactive Claude Code session in its own tmux window, with its own role prompt, model and tools.
- **The team lead runs the team.** You talk to the team lead; it breaks the goal into tasks, sends them to colleagues, tracks progress and reviews results. Colleagues message each other directly and can be given helper sub-agents (coder, tester, reviewer, runner).
- **The team can grow.** The team lead can hire a new role or a second copy of a busy role (for example `backend-developer-2`) and retire them later.
- **The office is the UI.** A browser app shows the team as people at desks in an isometric 3D room: who is working, who is idle, who is asleep, who is waiting for you. Click a person to open their live terminal, send a task, switch model or answer a permission prompt.

![Demo](docs/assets/demo.gif)

## How it works

![How it works: you → team lead → team → review/QA → result](docs/assets/how-it-works.svg)

1. **You → team lead.** You write a goal to the team lead (in the office UI or in its terminal).
2. **Team lead → team.** The lead plans the work and sends tasks to colleagues. Each colleague works in its own session and its own git worktree/branch, so parallel work does not collide.
3. **Review and QA.** Finished work goes to review (architect / security / reviewer sub-agent) and to QA, which checks it against the acceptance criteria. Problems go back to the author.
4. **Result.** The lead collects the reports and gives you a short summary; branches are merged by the agreed owner (for example the system architect).

### Sleep and wake

![Session lifecycle: working → idle → asleep → woken by a message or task](docs/assets/session-lifecycle.svg)

Idle employees fall asleep to save RAM: the Claude Code process exits but the desk and window stay (default: after 10 minutes idle, the team lead after 30). A sleeping employee wakes up automatically when a colleague sends it a message or when you send it a task from the office. In the office, sleeping people are shown without a status ring.

### Permissions

![Permission flow: dialog in the terminal → card in the office → server re-check → key sent](docs/assets/permission-flow.svg)

Claude Code asks before running tools. The office detects these dialogs and shows them as a card with buttons (**Yes / Yes, always / No**), so you can answer without opening the terminal:

- The answer is checked on the server: the dialog must still be on screen and unchanged, otherwise it is rejected as stale (no keystrokes land in the wrong place).
- "Yes, always" needs an extra confirmation that shows the full rule.
- Folder-trust dialogs and "auto mode / accept edits" options are never offered as buttons — answer them in the terminal.
- If a dialog is not recognised exactly, no buttons are shown (fail closed); you can always answer in the terminal.

Each answer attempt is written to an audit log (without screen text).

### Status colours

| Ring under the person | Meaning |
|---|---|
| green | working |
| amber | waiting for you (permission or question) |
| blue (faint) | idle: done, ready for the next task |
| red | a service in the office has stopped |
| none | asleep |

## Features

- 3D isometric office (three.js) with animated characters, camera controls and on-demand rendering.
- Team roster grouped by attention: *Waiting for you → Stopped → Working → Idle → Services*.
- Employee sheet: live terminal mirror (xterm.js), current activity, context-window gauge, today's tokens, model switch, task input.
- Notifications (permission requests, finished work) with filters; click to jump to the person.
- Open a new office for any project folder, or resume an earlier conversation.
- Several offices (projects) at once, one tab each.
- Read-only **guest mode** to show selected offices to others.
- Keyboard: `1`–`9` open an employee, `[` toggle roster, `Esc` close, `Q`/`E` rotate, `+`/`−` zoom, arrows/`WASD` pan, `Home` reset camera.

## Requirements

- Linux (the only tested platform), a desktop browser with WebGL 2.
- Node.js 22 (developed and tested on 22; older versions are untested), npm.
- tmux 3.x, Python 3.
- [Claude Code](https://docs.claude.com/en/docs/claude-code) CLI, signed in.
- **The panel CLI** (`cpanel`, `cpanel-state`, `cpanel-office` and the sleep/wake/hire helpers) and the role definitions for the agents.

> The panel CLI now lives in this repo under [`runner/cpanel/`](runner/cpanel). Install it with `tools/install-cpanel.sh` (dry-run by default: it only shows what differs from `~/.local/bin`; `--apply` copies the files and keeps a dated `.bak` of every file it replaces). The role prompts are **not published yet** — see [ROADMAP.md](ROADMAP.md#4-open-source-release).

## Install and run

```bash
git clone https://github.com/javlonbek16/claude-office.git
cd claude-office
npm install
node server.js            # → http://127.0.0.1:7788/
```

With the panel CLI installed, the usual way is:

```bash
cpanel ~/path/to/project  # start the team for a project (tmux)
cpanel-office             # start the office server if needed and open it in the browser
cpanel-office status | restart | stop
```

Useful settings (environment variables; full list in [docs/ops.md](docs/ops.md#2-muhit-ozgaruvchilari)):

| Variable | Default | Meaning |
|---|---|---|
| `OFFICE_PORT` | `7788` | HTTP/WebSocket port |
| `OFFICE_OWNER_TOKEN` | on | browser logs in with a one-time code from `cpanel-office`; `off` only for dev/QA |
| `OFFICE_GUEST` | — | `1` — read-only guest server (needs `OFFICE_PASSWORD`, ≥ 10 chars) |
| `OFFICE_CSP` | `enforce` | Content-Security-Policy: `enforce`, `report` (report-only) or `off` |
| `OFFICE_LOG_LEVEL` / `OFFICE_LOG_FORMAT` | `info` / `json` | Logging |

Health check: `curl -s http://127.0.0.1:7788/health` → `ok` (`degraded` / `fail` when the state source stops answering).

### Build a self-contained copy

```bash
./build.sh /tmp/claude-office-build     # no npm or internet needed; the folder is recreated
OFFICE_PORT=7801 node /tmp/claude-office-build/server.js
```

The output folder must be new, empty, or an earlier `build.sh` output (it has a `.co-build` marker); anything else is refused with exit 2 (also `/`, `$HOME` and its parents, the repo, its parents, and folders inside it except `dist/`). If an old build without the marker is refused, pick a new folder or delete the old one yourself.

### Tests

```bash
npm test               # server, WebSocket protocol, browser-side helpers and the boundary test
npm run test:arch      # boundary test only: require/import graph vs. the dependency rules
npm run test:deploy    # tools/deploy.sh in a sandbox (~3 min, heavy — one heavy job at a time)
```

`npm test` loads `test/setup.js`: a temporary `HOME` and `PATH` shims for `tmux` and `cpanel-*`, so a test that forgets its fake fails with "tashqi buyruq chaqirildi" instead of touching a real office. Shared helpers (`sleep`, `until`, `tmpDir`, `listen0`) live in `test/helpers/`.

QA tools (sandbox with fake offices, WebSocket probe, CPU and FPS measurements) live in `tools/qa/`.

## Architecture in short

![Architecture](docs/assets/architecture.svg)

```
Browser                                  Node.js server (no framework)            Machine
┌──────────────────────────┐   WS v2    ┌──────────────────────────────┐        ┌──────────────────────┐
│ HTML UI (roster, sheet,  │ ◀────────▶ │ ws.js      protocol, routing │        │ tmux: one session per│
│ notifications, modals)   │            │ state-poller one poll/office │ ─────▶ │ office, one window   │
│ store → UI and 3D scene  │   HTTP     │ pane-mirror terminal capture │        │ per employee         │
│ three.js scene (contract)│ ◀────────▶ │ actions    task/model/open   │        │ Claude Code sessions │
│ xterm.js terminal mirror │            │ permission dialog detection  │        │ state CLI (JSON)     │
└──────────────────────────┘            │ auth/owner guest + owner auth│        └──────────────────────┘
                                        └──────────────────────────────┘
```

- **Server** (`server/`): small modules, only dependency is `ws`. One state poll per watched office (1 s when busy, 2 s when idle, stops when no visible client). State is sent only when it changes. Terminal mirroring uses `tmux capture-pane` with an adaptive interval; input goes through `tmux send-keys` and only to panes of the current office.
- **Client** (`public/src/`): native ES modules + import map, no bundler. One-way data flow: WebSocket → store → UI and scene. The 3D scene is a black box behind a small API contract.
- **Protocol:** versioned WebSocket protocol (v3 since release G.2: opaque `agentId`/`serviceId` and capabilities; v2 and v1 clients still work). The version is fixed once per connection and every message is validated by a schema and a capability policy. Reference: [docs/protocol-v3.md](docs/protocol-v3.md), [docs/protocol-v2.md](docs/protocol-v2.md).
- Details and decisions: [docs/architecture.md](docs/architecture.md). The docs are currently in Uzbek; English versions are planned.

## Security

The office can type into terminals that run an AI agent with access to your machine. Treat it like a shell.

- **Owner mode is local-only.** The server binds to `127.0.0.1` and refuses requests with proxy headers, a foreign `Host` or a foreign `Origin`. **Never put a proxy, tunnel or port forward in front of the owner server.**
- **Owner token (on by default since release F.1):** the browser needs a cookie obtained with a one-time code from `cpanel-office`, so other local sites or processes cannot connect. `OFFICE_OWNER_TOKEN=off` is for dev/QA only.
- **Guest mode** is a separate, read-only server: password login with rate limits, only the offices you share, no terminals, no paths, no commands, no permission dialogs; every login and rejection is audited.
- **Permission answers** are re-checked on the server before any key is sent; trust dialogs are terminal-only.
- **Logs** never contain tokens, cookies, passwords, terminal text, task text or permission prompts.
- CSP headers (enforced by default; `OFFICE_CSP=report` switches back to report-only), strict input validation on every WebSocket frame.

Security review: [docs/security-review.md](docs/security-review.md). Please report vulnerabilities privately; a `SECURITY.md` with the contact will be added before the public release.

## Roadmap

More skills, office modes (full team / backend only / frontend only / DevOps only), a **business office** for marketing, content, SMM, sales and HR work, and the open-source release. See [ROADMAP.md](ROADMAP.md).

## Contributing

The project is not open for outside contributions yet. Until the public release:

- Work happens on feature branches; the system architect merges to `main`.
- Small steps, covered by tests, no behaviour change in refactors.
- Keep the repo free of secrets, personal paths and real session or company names.
- Run `npm test` before asking for a merge.

A `CONTRIBUTING.md` will follow with the open-source release.

## Licence

**TBD** — not chosen yet.

Third-party parts keep their own licences: three.js (MIT), xterm.js (MIT), ws (MIT), Office Worker characters by Tony Flanagan (CC BY 4.0, modified — see `public/models/ow/LICENSE.txt`), Quaternius character models and animations (CC0), fonts Inter and JetBrains Mono (SIL OFL), Lucide icons (ISC). See the `LICENSE.txt` / `README.md` files next to the assets.
