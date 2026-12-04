// Agent va ofis amallari (AgentRuntime agentStatus, agentInfo, wake, sendTask, setModel, listConversations,
// openOffice): tmux pane parametrlari (@role, @launch, @label, @model), `cpanel-wake`, `cpanel-sessions`, `cpanel`.
// Tekshiruvlar (model ro'yxati, UUID, papka), klient xabarlari va poller — server/actions.js da.
"use strict";

// runFull/run/tmux — exec.js; spawn — child_process.spawn; cmd — config.runtime.commands; sleep — testda tez
function createAgentOps({ runFull, run, tmux, spawn, cmd, sleep }) {
  // tmux xatosi (tmux yo'q, pane yopilgan) — throw; chaqiruvchi klientga xato natijasini yuboradi
  async function tmuxOk(...args) {
    const r = await runFull(cmd.tmux, args);
    if (!r.ok) throw new Error(r.timedOut ? "tmux javob bermadi" : "tmux xatosi (pane yopilgan yoki tmux yo'q)");
    return r.stdout;
  }

  async function sendTask(pane, text) {
    await tmuxOk("send-keys", "-t", pane, "-l", "--", text);
    await sleep(400);
    await tmuxOk("send-keys", "-t", pane, "Enter");
  }

  // Claude ishlayaptimi; ishlamasa — uyg'otish mumkinmi (@launch bor). @launch faqat Claude ishlamasa so'raladi
  async function agentStatus(pane) {
    const running = (await tmuxOk("display", "-p", "-t", pane, "#{pane_current_command}")).trim() === "claude";
    const launchable = !running && !!(await tmux("show", "-pv", "-t", pane, "@launch")).trim();
    return { running, launchable };
  }

  // Pane bormi (yo'q bo'lsa throw), rol va ishga tushirish buyrug'i bor-yo'qligi (eski versiyada ochilgan panel — yo'q)
  async function agentInfo(pane) {
    await tmuxOk("display", "-p", "-t", pane, "#{pane_id}");
    const role = (await tmux("show", "-pv", "-t", pane, "@role")).trim();
    const launch = !!(await tmux("show", "-pv", "-t", pane, "@launch")).trim();
    return { role, launch };
  }

  // Uxlayotgan xodimni uyg'otish (Claude ochilib, tayyor bo'lguncha kutiladi)
  async function wake(pane) {
    await run(cmd.wake, ["--pane", pane, "--wait", "45"], { timeout: 60000, unlimited: true });
  }

  // /model global standart modelni ham o'zgartiradi — shuning uchun o'sha suhbatni yangi model bilan qayta ochamiz.
  // {ok:false, err:"not_exited"} — Claude yopilmadi; tmux xatosi — throw
  async function setModel(pane, model, sessionId) {
    const launch = (await tmux("show", "-pv", "-t", pane, "@launch")).trim();
    if (!launch) return { ok: false, err: "no_launch" };
    await sendTask(pane, "/exit");
    let exited = false;
    for (let i = 0; i < 40 && !exited; i++) {
      await sleep(250);
      exited = (await tmux("display", "-p", "-t", pane, "#{pane_current_command}")).trim() !== "claude";
    }
    if (!exited) return { ok: false, err: "not_exited" };
    const command = `${launch.replace("__MODEL__", model)} -r ${sessionId}`;
    await tmuxOk("send-keys", "-t", pane, `clear; ${command}`, "Enter");
    const label = (await tmux("show", "-pv", "-t", pane, "@label")).trim();
    await tmux("set", "-p", "-t", pane, "@model", model);
    await tmux("set", "-p", "-t", pane, "@label", label.replace(/\([^)]*\)$/, `(${model})`));
    return { ok: true };
  }

  async function listConversations(dir) {
    const out = await run(cmd.sessions, [dir || ".", "15"]);
    const list = out
      .split("\n")
      .filter(Boolean)
      .map((l) => {
        const [id, when, title] = l.split("\t");
        return { id, when, title };
      });
    return { list };
  }

  // cpanel stdin TTY bo'lmasa savol bermay, sessiyani fonda yaratadi. Ochilgan (yoki allaqachon ochiq) ofis nomini
  // `OFFICE=<nom>` qatorida aytadi — bir xil nomli papkalar farqlanadi; aytmasa office null (server nomni o'zi hosil qiladi)
  function openOffice(dir, resume) {
    return new Promise((resolve) => {
      const args = [dir];
      if (resume) args.push("-r", resume);
      let p;
      try {
        p = spawn(cmd.open, args, { stdio: ["ignore", "pipe", "pipe"], detached: true });
      } catch (e) {
        resolve({ ok: false, err: String((e && e.message) || e).trim(), office: null });
        return;
      }
      let err = "", out = "";
      p.stdout.on("data", (d) => (out += d));
      p.stderr.on("data", (d) => (err += d));
      p.on("error", (e) => (err += e.message));
      p.on("close", (code) => {
        const named = /^OFFICE=(\S+)/m.exec(out);
        resolve({ ok: code === 0, err: err.trim(), office: named ? named[1] : null });
      });
    });
  }

  return { agentStatus, agentInfo, wake, sendTask, setModel, listConversations, openOffice };
}

module.exports = { createAgentOps };
