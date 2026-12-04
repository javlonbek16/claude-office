// Klient amallari: model almashtirish, topshiriq (uxlayotgan xodimni uyg'otib), suhbatlar ro'yxati, ofis ochish.
"use strict";

const fs = require("fs");
const path = require("path");
const childProcess = require("child_process");
const exec = require("./exec");
const config = require("./config");
const { OFFICE_PREFIX, officeRepo } = require("./office-name");
const log = require("./log").createLogger("actions");

const CMD = config.runtime.commands;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function createActions({
  run = exec.run, tmux = exec.tmux, runFull = exec.runFull, sessions, poller,
  models = config.MODELS, modelsFile = config.MODELS_FILE, spawn = childProcess.spawn,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
}) {
  function saveModel(role, model) {
    let data = {};
    try { data = JSON.parse(fs.readFileSync(modelsFile, "utf8")); } catch {}
    data[role] = model;
    fs.mkdirSync(path.dirname(modelsFile), { recursive: true });
    fs.writeFileSync(modelsFile, JSON.stringify(data, null, 2) + "\n");
  }

  // tmux xatosi (tmux yo'q, pane yopilgan) — throw; chaqiruvchi klientga xato natijasini yuboradi
  async function tmuxOk(...args) {
    const r = await runFull(CMD.tmux, args);
    if (!r.ok) throw new Error(r.timedOut ? "tmux javob bermadi" : "tmux xatosi (pane yopilgan yoki tmux yo'q)");
    return r.stdout;
  }

  async function sendTask(pane, text) {
    await tmuxOk("send-keys", "-t", pane, "-l", "--", text);
    await sleep(400);
    await tmuxOk("send-keys", "-t", pane, "Enter");
  }

  async function model(client, m) {
    if (!m.pane) return;
    // Noma'lum model — klient javobsiz qolmasin
    if (typeof m.model !== "string" || !models.includes(m.model)) {
      const st = ((poller.stateOf(client.office || "") || {}).agents || []).find((a) => a.pane === m.pane);
      return client.send({ t: "model-result", ok: false, role: (st && st.role) || "", err: "noma'lum model" });
    }
    const ctx = { role: "" };
    try {
      await switchModel(client, m, ctx);
    } catch (err) {
      client.send({ t: "model-result", ok: false, role: ctx.role, err: err.message });
    }
  }

  // ctx.role — xato bo'lsa ham model-result'da rol ko'rinsin
  async function switchModel(client, m, ctx) {
    const pane = m.pane;
    const office = client.office || "";
    await tmuxOk("display", "-p", "-t", pane, "#{pane_id}");
    const role = (ctx.role = (await tmux("show", "-pv", "-t", pane, "@role")).trim());
    const launch = (await tmux("show", "-pv", "-t", pane, "@launch")).trim();
    // band-bo'shligi poller keshidan (alohida cpanel-state chaqirilmaydi)
    const st = ((poller.stateOf(office) || {}).agents || []).find((a) => a.pane === pane);
    const fail = (err) => client.send({ t: "model-result", ok: false, role, err });
    if (!launch) return fail("bu panel eski versiyada ochilgan — panelni qayta oching");
    if (st && st.state === "busy") return fail(`${role} hozir band — ishini tugatgach almashtiring`);
    const live = (await sessions.liveSessions())[`${officeRepo(office)}-${role}`];
    if (!live) return fail(`${role} sessiyasi topilmadi`);
    // /model global standart modelni ham o'zgartiradi — shuning uchun o'sha suhbatni yangi model bilan qayta ochamiz
    await sendTask(pane, "/exit");
    let exited = false;
    for (let i = 0; i < 40 && !exited; i++) {
      await sleep(250);
      exited = (await tmux("display", "-p", "-t", pane, "#{pane_current_command}")).trim() !== "claude";
    }
    if (!exited) return fail(`${role} yopilmadi — keyinroq urinib ko'ring`);
    const cmd = `${launch.replace("__MODEL__", m.model)} -r ${live.sessionId}`;
    await tmuxOk("send-keys", "-t", pane, `clear; ${cmd}`, "Enter");
    const label = (await tmux("show", "-pv", "-t", pane, "@label")).trim();
    await tmux("set", "-p", "-t", pane, "@model", m.model);
    await tmux("set", "-p", "-t", pane, "@label", label.replace(/\([^)]*\)$/, `(${m.model})`));
    // model almashdi — faylga saqlash xatosi natijani buzmasin
    if (role) try { saveModel(role, m.model); } catch (err) { log.warn(`actions: models faylga yozilmadi: ${err.message}`); }
    client.send({ t: "model-result", ok: true, role, model: m.model });
    poller.activity(office);
  }

  async function task(client, m) {
    if (!m.pane || !m.text) return;
    const office = client.office;
    try {
      // xodim uxlab yotgan bo'lsa — avval uyg'otamiz (Claude ochilib, tayyor bo'lguncha)
      if ((await tmuxOk("display", "-p", "-t", m.pane, "#{pane_current_command}")).trim() !== "claude" && (await tmux("show", "-pv", "-t", m.pane, "@launch")).trim()) {
        client.send({ t: "toast", text: "⏰ xodim uyg'onyapti…" });
        await run(CMD.wake, ["--pane", m.pane, "--wait", "45"], { timeout: 60000, unlimited: true });
        poller.activity(office); // uyg'onish tugadi — holat darhol
      }
      await sendTask(m.pane, String(m.text));
      poller.activity(office);
    } catch (err) {
      client.send({ t: "toast", text: `✗ topshiriq yuborilmadi: ${err.message}` });
    }
  }

  async function convos(client, m) {
    const out = await run(CMD.sessions, [m.dir || ".", "15"]);
    const list = out
      .split("\n")
      .filter(Boolean)
      .map((l) => {
        const [id, when, title] = l.split("\t");
        return { id, when, title };
      });
    client.send({ t: "convos", dir: m.dir, list });
  }

  function open(client, m) {
    // resume — faqat suhbat UUID'si ("-" bilan boshlangan qiymat claude flag'i bo'lib o'qilmasin)
    if (m.resume && (typeof m.resume !== "string" || !UUID_RE.test(m.resume))) {
      client.send({ t: "opened", ok: false, err: "noto'g'ri suhbat id" });
      return;
    }
    if (!m.dir || !fs.existsSync(m.dir) || !fs.statSync(m.dir).isDirectory()) {
      client.send({ t: "opened", ok: false, err: `papka topilmadi: ${m.dir || "(bo'sh)"}` });
      return;
    }
    // cpanel stdin TTY bo'lmasa savol bermay, sessiyani fonda yaratadi
    const args = [m.dir];
    if (m.resume) args.push("-r", m.resume);
    const p = spawn(CMD.open, args, { stdio: ["ignore", "pipe", "pipe"], detached: true });
    let err = "", out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("error", (e) => (err += e.message));
    p.on("close", (code) => {
      client.send({ t: "opened", ok: code === 0, err: err.trim() });
      if (client.closed) return;
      // cpanel ochilgan (yoki allaqachon ochiq) ofis nomini aytadi — bir xil nomli papkalar farqlanadi
      const named = /^OFFICE=(\S+)/m.exec(out);
      const office = named ? named[1] : OFFICE_PREFIX + path.basename(m.dir).replace(/[^A-Za-z0-9_-]/g, "-").replace(/-+$/, "");
      poller.subscribe(client, office);
      poller.activity(office);
    });
  }

  return { model, task, convos, open };
}

module.exports = { createActions };
