// Klient amallari: model almashtirish, topshiriq (uxlayotgan xodimni uyg'otib), suhbatlar ro'yxati, ofis ochish.
// Agent — ichki id (m.target, ws.js tekshirgan) va klient ofisi; runtime egalikni yana tekshiradi.
"use strict";

const fs = require("fs");
const path = require("path");
const config = require("./config");
const { copyNoFollow } = require("./safe-fs");
const { OFFICE_PREFIX, officeRepo } = require("./office-name");
const log = require("./log").createLogger("actions");

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_LAUNCH = "bu panel eski versiyada ochilgan — panelni qayta oching";

// models.json ga rol modelini yozadi. Fayl buzilgan bo'lsa (JSON emas yoki obyekt emas) — warn va ustidan yozishdan
// oldin <fayl>.bak zaxirasi; fayl yo'q bo'lsa jim (birinchi yozuv).
function saveModelFile(file, role, model) {
  let data = {};
  let raw = null;
  try { raw = fs.readFileSync(file, "utf8"); } catch (err) { if (err.code !== "ENOENT") throw err; }
  if (raw !== null) {
    let parsed;
    try { parsed = JSON.parse(raw); } catch {}
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) data = parsed;
    else {
      // .bak (yoki asl fayl) symlink bo'lsa throw — asl fayl ustidan yozilmaydi, zaxirasiz yo'qolmaydi (S-10)
      copyNoFollow(file, file + ".bak");
      log.warn(`actions: ${file} buzilgan — ${file}.bak ga zaxiralandi, yangidan yoziladi`);
    }
  }
  data[role] = model;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
}

// runtime — AgentRuntime (server/runtime/port.js): agent terminali va ofis hayot sikli amallari
function createActions({ runtime, sessions, poller, models = config.MODELS, modelsFile = config.MODELS_FILE }) {
  const saveModel = (role, model) => saveModelFile(modelsFile, role, model);

  async function model(client, m) {
    if (!m.target) return;
    // Noma'lum model — klient javobsiz qolmasin
    if (typeof m.model !== "string" || !models.includes(m.model)) {
      const st = ((poller.stateOf(client.office || "") || {}).agents || []).find((a) => a.agentId === m.target);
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
    const id = m.target;
    const office = client.office || "";
    const info = await runtime.call("agentInfo", { office, id });
    const role = (ctx.role = info.role);
    // band-bo'shligi poller keshidan (alohida holat so'rovi qilinmaydi)
    const st = ((poller.stateOf(office) || {}).agents || []).find((a) => a.agentId === id);
    const fail = (err) => client.send({ t: "model-result", ok: false, role, err });
    if (!info.launch) return fail(NO_LAUNCH);
    if (st && st.state === "busy") return fail(`${role} hozir band — ishini tugatgach almashtiring`);
    const live = (await sessions.liveSessions())[`${officeRepo(office)}-${role}`];
    if (!live) return fail(`${role} sessiyasi topilmadi`);
    const r = await runtime.call("setModel", { office, id, model: m.model, sessionId: live.sessionId });
    if (!r.ok) return fail(r.err === "not_exited" ? `${role} yopilmadi — keyinroq urinib ko'ring` : NO_LAUNCH);
    // model almashdi — faylga saqlash xatosi natijani buzmasin
    if (role) try { saveModel(role, m.model); } catch (err) { log.warn(`actions: models faylga yozilmadi: ${err.message}`); }
    client.send({ t: "model-result", ok: true, role, model: m.model });
    poller.activity(office);
  }

  async function task(client, m) {
    if (!m.target || !m.text) return;
    const office = client.office;
    const id = m.target;
    try {
      // xodim uxlab yotgan bo'lsa — avval uyg'otamiz (Claude ochilib, tayyor bo'lguncha)
      const st = await runtime.call("agentStatus", { office, id });
      if (!st.running && st.launchable) {
        client.send({ t: "toast", text: "⏰ xodim uyg'onyapti…" });
        await runtime.call("wake", { office, id });
        poller.activity(office); // uyg'onish tugadi — holat darhol
      }
      await runtime.call("sendTask", { office, id, text: String(m.text) });
      poller.activity(office);
    } catch (err) {
      client.send({ t: "toast", text: `✗ topshiriq yuborilmadi: ${err.message}` });
    }
  }

  async function convos(client, m) {
    const { list } = await runtime.call("listConversations", { dir: m.dir || "." });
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
    runtime.call("openOffice", { dir: m.dir, resume: m.resume || null }).then((r) => {
      client.send({ t: "opened", ok: r.ok, err: r.err });
      if (client.closed) return;
      // runtime ofis nomini aytmasa — papka nomidan (avvalgi qoida)
      const office = r.office || OFFICE_PREFIX + path.basename(m.dir).replace(/[^A-Za-z0-9_-]/g, "-").replace(/-+$/, "");
      poller.subscribe(client, office);
      poller.activity(office);
    }, (err) => client.send({ t: "opened", ok: false, err: err.message }));
  }

  return { model, task, convos, open };
}

module.exports = { createActions, saveModelFile };
