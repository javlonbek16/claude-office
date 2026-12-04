# Claude Office — Roadmap and vision

> Status: draft for discussion (2026-12). Nothing here is a promise or a date; order and scope are decided per release. [O'zbekcha README](README.uz.md)

## Vision

Claude Office should become a **configurable office of AI employees**: you pick the kind of office (a full software team, a backend-only team, a marketing team, …), the office hires the right roles with the right skills, and you run it from one place — watching the work, answering permission requests and approving anything that leaves the machine.

Principles for every direction below:

- **Config-driven.** Roles, skills, office types and tools are described in config files, not hard-coded in the server or the UI. Adding a role must not need a code change.
- **Human in the loop.** The agents prepare; a person approves anything irreversible or public (publishing, sending, paying, merging, deploying).
- **Local first and safe by default.** Owner mode stays local-only; sharing is read-only and opt-in.
- **Small, tested steps.** Clean code and architecture first; every release updates the README, the animations and the demo.

Directions:

1. [More skills](#1-more-skills)
2. [Office modes](#2-office-modes)
3. [Business office](#3-business-office)
4. [Open-source release](#4-open-source-release)

---

## 1. More skills

**Goal.** Give each role a library of ready, reusable skills (packaged instructions and checklists that Claude Code loads on demand), so employees do recurring work the same good way every time instead of improvising.

**Users.** Anyone running an office; role authors who want to share a proven way of working.

**MVP.**
- A `skills/` folder in the repo with a documented format and 5–10 starter skills, for example: code review checklist, writing a spec (TZ) with acceptance criteria, writing a test plan, release notes, security checklist for a change, database migration review, incident report.
- Role config lists which skills a role gets; the office shows a role's skills in the employee sheet.
- A short guide "how to write a skill" with one worked example.

**Open questions.**
- Skill format: plain Claude Code skills only, or an office-level wrapper (metadata: roles, required tools, language)?
- Language of the starter skills: English only, or English + Uzbek?
- Where do user-specific skills live so that they are not committed by accident?
- How do we measure that a skill helps (evals, QA return rate, time to done)?

---

## 2. Office modes

**Goal.** Start an office with only the roles the job needs, so small tasks do not spin up (and pay for) a full team.

**Users.** A developer working on one part of a system; a team that wants a dedicated DevOps or frontend crew next to the main office.

| Mode | Roles (starting set) | Typical work |
|---|---|---|
| **Full team** (today) | team lead, system architect, project manager, business analyst, backend and frontend developers, QA, database engineer and architect, security engineer | features end to end, from spec to QA |
| **Backend only** | team lead, backend developer, database engineer, QA, reviewer | APIs, business logic, migrations, integrations |
| **Frontend only** | team lead, frontend developer, UI/UX designer, QA | pages, components, accessibility, visual fixes |
| **DevOps only** | team lead, DevOps engineer, security engineer | CI/CD, containers, deploy scripts, monitoring, build failures |

**MVP.**
- Office type as a config file: name, roles, default models, skills, sleep timeouts.
- "Open office" dialog gets a mode selector; the panel CLI gets a `--mode` option.
- The team lead can still hire extra roles; the mode only sets the starting team.
- The 3D room adapts the number of desks to the team size.

**Open questions.**
- Can a running office switch mode, or only grow by hiring?
- Is the team lead always required, or can a one-person office talk to you directly?
- Default models per mode (cost vs quality)?
- Do modes share one project folder at the same time (e.g. backend office and frontend office on one repo)? If so, who owns `main`?

---

## 3. Business office

**Goal.** Use the same office model for online work outside software: marketing, content, social media, sales, HR, support. The team lead becomes an operations lead that turns a business goal into tasks for specialists.

**Users.** Small businesses, solo founders, marketing and sales teams, recruiters — people who work online but do not write code.

### Roles and example tasks

| Role | Useful tasks |
|---|---|
| **Marketer** | market and competitor research from public sources; positioning and value-proposition drafts; campaign plan with budget split and KPIs; landing-page copy; A/B test ideas; monthly performance summary from exported analytics |
| **Content manager** | content calendar for a month; blog articles and newsletters from a brief; rewriting text for different audiences and languages; SEO keyword clusters and meta descriptions; style guide and fact checking |
| **SMM specialist** | post series for each network with hashtags and visual briefs; replies to comments and DMs as drafts; weekly report from exported stats; trend and competitor account review |
| **Sales manager** | ideal customer profile and lead lists from public data; personalised outreach sequences; call scripts and objection handling; proposal and quotation drafts; CRM clean-up suggestions; pipeline summary |
| **HR / recruiter** | job descriptions; CV screening against criteria with reasons; interview question sets and scorecards; onboarding checklists and plans; internal policy drafts; employee survey summary |
| **Customer support** | FAQ and knowledge-base articles; reply templates; tagging and summarising support tickets; top-issues report for the product team |
| **Business analyst / finance assistant** | turning spreadsheets into summaries and charts; unit economics and simple forecasts; meeting notes to action items |

### MVP

- A **business office** type (config only, see §2) with three roles to start: marketer, content manager, SMM specialist, plus the operations lead.
- Work happens in a project folder of documents (Markdown, CSV, images) instead of a code repo; the office shows deliverables per task.
- Drafts only: nothing is posted, sent or published by an agent. Every external action needs the owner's approval in the office.
- Templates: brief → plan → drafts → review → final, with a reviewer role checking tone, facts and brand rules.

### Open questions

- Which integrations first (social networks, email, CRM, analytics, docs)? Via MCP servers? Who holds the credentials, and how are they kept out of logs and the repo?
- How does a non-developer install and run the office (no tmux, no terminal)? Packaged app, hosted version, or both?
- Approval UX for external actions: per item, per batch, or rules ("auto-approve internal docs")?
- Privacy and legal limits: personal data in CVs and lead lists, platform terms for automation, data retention.
- Pricing/cost visibility for non-technical users (tokens → money per task).
- What does the 3D office look like for business roles (desks, devices, props)?

---

## 4. Open-source release

**Goal.** Publish Claude Office so that anyone can install it, run their own team and contribute roles, skills and office types.

**Users.** Developers already using Claude Code; contributors; teams evaluating multi-agent workflows.

### Steps

1. **Make it self-contained.** Bring the panel CLI (team start in tmux, state reporting, sleep/wake, hire/retire, hooks) and generic role definitions into this repo or a sibling repo. Today they live outside the repo, so a fresh clone shows no offices.
2. **Generic roles.** Role prompts without company-specific tools or rules; integrations (issue trackers, chat, code hosting) become optional plugins.
3. **Clean-up audit.** No secrets, personal paths, real session or company names in code, docs, fixtures, screenshots or git history (security engineer audit).
4. **Docs in English.** README, architecture, protocol, operator guide; Uzbek kept as a translation.
5. **Repo hygiene.** Licence, `CONTRIBUTING.md`, `SECURITY.md`, code of conduct, issue and PR templates, CI running the test suites.
6. **Install path.** One-command install and a quick-start that works on a clean Linux machine; then macOS.
7. **Release.** Tagged version, demo GIF and screenshots, announcement.

### MVP

A fresh Linux machine: clone → install → start a full-team office for a sample project → see the team in the browser → send a task to the team lead → answer a permission request from the office. Tests pass in CI.

### Open questions

- **Licence** (MIT, Apache-2.0, AGPL, …) — the owner's decision.
- One repo or two (UI/server and panel CLI)?
- Rewrite the panel CLI (bash + Python today) in Node.js to have a single runtime?
- macOS support (tmux and process handling differ) — in the first release or later?
- Keep the history or publish from a fresh squashed history after the audit?
- Who reviews outside contributions, and what is the support promise?
