'use strict';
// Claude Code ruxsat dialoglarini pane matnidan aniqlash va javob yuborish (docs/architecture.md §3.6.1).
// R2c: tmux-cpanel adapterining qismi (AgentRuntime detectPermission/answerPermission) — TUI parseri, eskirish
// tekshiruvi (stale-guard), pane ofisga tegishliligi va tugmalar ketma-ketligi shu yerda; server faqat id va javob yuboradi.
// Sof modul — Node built-in va port konstantasi (wire xato kodi), terminal/state tashqaridan (deps) beriladi.
// Qoida: naqsh aniq mos kelmasa — null (fail closed).

const crypto = require('crypto');
const { ERR_RUNTIME } = require('../port');

const WINDOW = 80;
const MAX_PROMPT = 200;
const MAX_DETAIL = 200;
const MAX_LABEL = 120;
const PANE_RE = /^%\d+$/;

const OPTION_RE = /^(\s*)(❯\s*)?(\d)\.\s+(.+)$/;
const SEP_RE = /^\s*─{3,}\s*$/;
const DASH_RE = /^\s*╌{3,}\s*$/;
const FOOTER_RE = /^(Esc to cancel|Enter to (confirm|select)|Tab to amend|ctrl\+g to edit|shift\+tab to approve|[^·]{0,30}\bto navigate)\b/i;
const YN_RE = /(\(y\/n\)|\[y\/N\]|\[Y\/n\]|\[y\/n\])\s*:?\s*$/;
const CHIP_RE = /^\s*[☐☒✔✓]\s+(\S.*)$/;
const TABBAR_RE = /^\s*←.*→\s*$/;
const TOOL_PROMPT_RE = /^Do you want .+\?$/;
const PLAN_PROMPT_RE = /Would you like to proceed\?$/;
const TRUST_SENTENCE_RE = /[^.?!:]*\btrust\b[^.?!:]*\?/i;
const MULTISELECT_RE = /^\[[ xX✓✔×]\]/;
const CURSOR_RE = /^(\s*)❯/;
// Edit/Write dialogi: diff/fayl mazmuni detail'ga kirmaydi — UI to'liq ko'rmaydi (truncated).
const FILE_HEADER_RE = /^(edit|create|write|overwrite|update)\b.*\b(file|notebook)\b/i;
const FILE_PROMPT_RE = /^Do you want to (make this edit to|create|overwrite)\b/i;
const TRUST_LABELS = ['No, exit', 'Yes, I trust this folder'];
// Rejim/ishonchni o'zgartiradigan variantlar faqat terminaldan (security-review M7).
const TERMINAL_ONLY_RE = /auto mode|auto-accept|accept edits/i;
const SAFE_WORD_RE = /^[a-z_]{1,16}$/;
const ID_RE = /^[0-9a-f]{12}$/;

// --- matn tozalash ---

function stripAnsi(text) {
  return String(text)
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '') // OSC (giperhavola va h.k.)
    .replace(/\x1b[PX^_][^\x1b]*\x1b\\/g, '') // DCS/SOS/PM/APC
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '') // CSI
    .replace(/\x1b[()*+][0-9A-Za-z]/g, '') // charset
    .replace(/\x1b[@-Z\\-_]/g, '') // qolgan 2 belgili
    .replace(/\t/g, ' ')
    .replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, '');
}

function truncate(s, max) {
  const chars = Array.from(s);
  return chars.length > max ? chars.slice(0, max - 1).join('') + '…' : s;
}

// Tozalangan matn max'dan uzunmi (ya'ni UI'ga kesilgan holda boradimi).
const isCut = (s, max) => Array.from(clean(s, Infinity)).length > max;

function clean(s, max) {
  const t = String(s)
    .replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return truncate(t, max);
}

const isBlank = (l) => l.trim() === '';
const indentOf = (l) => l.length - l.trimStart().length;
const isFooter = (l) => FOOTER_RE.test(l.trim());
const isTrailer = (l) => isBlank(l) || SEP_RE.test(l) || isFooter(l);

function kindOf(label) {
  if (/^Yes$/i.test(label)) return 'allow';
  if (['Yes, proceed', 'Yes, I trust this folder', 'Submit answers', 'Yes, manually approve edits'].includes(label)) {
    return 'allow';
  }
  if (/^Yes,? and don['’]t ask again/i.test(label)) return 'allow_always';
  if (/^No\b/i.test(label) || label === 'Cancel') return 'deny';
  return 'other';
}

// trust dialogi butunlay terminal orqali; boshqalarida — auto mode / accept edits variantlari.
function terminalOnly(type, label) {
  return type === 'trust' || TERMINAL_ONLY_RE.test(label);
}

// Bo'sh qatorgacha (yoki stop indeksigacha) bo'lgan paragrafni yuqoriga qarab yig'adi.
function paragraphAbove(lines, end, stop) {
  const parts = [];
  for (let i = end; i > stop && !isBlank(lines[i]); i--) parts.unshift(lines[i].trim());
  return parts.join(' ');
}

function prevNonBlank(lines, i, stop) {
  for (let j = i; j > stop; j--) if (!isBlank(lines[j])) return j;
  return -1;
}

function lastIndex(lines, re, from, stop) {
  for (let j = from; j > stop; j--) if (re.test(lines[j])) return j;
  return -1;
}

// --- raqamlangan variantlar bloki ---

// Pastdan: oxirgi variant qatori, uning davomi, keyin faqat trailer bo'lishi shart.
function findNumberedBlock(lines, tail) {
  let last = -1;
  for (let i = tail; i >= 0; i--) {
    if (OPTION_RE.test(lines[i])) { last = i; break; }
  }
  if (last < 0) return null;
  const col = (l) => l.search(/\d/);
  const lastCol = col(lines[last]);
  for (let i = last + 1; i <= tail; i++) {
    if (isBlank(lines[i]) || indentOf(lines[i]) <= lastCol) return null;
  }
  // Yuqoriga: variantlar, chuqurroq qatorlar, blok ichidagi ──── ajratgich.
  let start = last;
  for (let i = last - 1; i >= 0; i--) {
    const l = lines[i];
    if (OPTION_RE.test(l)) { start = i; continue; }
    if (isBlank(l)) break;
    if (SEP_RE.test(l)) {
      const above = lines[i - 1];
      if (above !== undefined && !isBlank(above) && (OPTION_RE.test(above) || indentOf(above) > lastCol)) continue;
      break;
    }
    if (indentOf(l) > lastCol) continue;
    break;
  }
  // Blok boshidagi yetim chuqur qatorlar variant emas — start birinchi variantda.
  const entries = [];
  for (let i = start; i <= tail; i++) {
    const l = lines[i];
    const m = OPTION_RE.exec(l);
    if (m) {
      if (col(l) !== lastCol) return null;
      entries.push({ key: m[3], text: m[4].trim(), cursor: !!m[2], cont: [] });
    } else if (SEP_RE.test(l)) {
      continue;
    } else if (entries.length && indentOf(l) > lastCol) {
      entries[entries.length - 1].cont.push(l.trim());
    } else {
      return null;
    }
  }
  if (entries.length < 1 || entries.length > 9) return null;
  for (let k = 0; k < entries.length; k++) {
    if (entries[k].key !== String(k + 1)) return null;
  }
  if (entries.filter((e) => e.cursor).length !== 1) return null;
  if (entries.some((e) => MULTISELECT_RE.test(e.text))) return null;
  return { start, entries };
}

function buildOptions(entries, type) {
  const dropRe = type === 'question' ? /^(Type something\.?|Chat about this)$/i
    : type === 'plan' ? /^Tell Claude what to change\b/i
    : null;
  const options = [];
  let cursor = -1;
  for (const e of entries) {
    if (dropRe && dropRe.test(e.text)) continue;
    // question'da chuqur qatorlar — tavsif, label'ga qo'shilmaydi; boshqalarda — o'ralgan davomi.
    const raw = type === 'question' ? e.text : [e.text, ...e.cont].join(' ');
    const label = clean(raw, MAX_LABEL);
    if (!label) return null;
    const full = clean(raw, Infinity);
    if (e.cursor) cursor = options.length;
    options.push({ key: e.key, label, kind: kindOf(full), terminal: terminalOnly(type, full), cut: isCut(raw, MAX_LABEL) });
  }
  if (options.length < 1 || options.length > 9) return null;
  return { options, cursor };
}

// {text, file}: text — tozalanmagan detail, file — Edit/Write sarlavhasi.
function toolDetail(lines, border, prompt) {
  if (border < 0) return { text: '', file: false };
  let dash = -1;
  for (let i = border + 1; i < prompt; i++) if (DASH_RE.test(lines[i])) { dash = i; break; }
  const headerEnd = dash < 0 ? prompt : dash;
  const header = [];
  for (let i = border + 1; i < headerEnd; i++) {
    const t = lines[i].trim();
    if (t && !/^Tip:/.test(t)) header.push(t);
  }
  if (!header.length) return { text: '', file: false };
  if (/command/i.test(header[0]) && dash >= 0) {
    const body = [];
    for (let i = dash + 1; i < prompt && !DASH_RE.test(lines[i]); i++) {
      const t = lines[i].trim();
      if (t) body.push(t);
    }
    if (body.length) header.push(body.join(' '));
  }
  return { text: header.join(' · '), file: FILE_HEADER_RE.test(header[0]) };
}

// id uchun dialog bloki: top (yo'q bo'lsa oyna boshi) dan oxirgi qatorgacha, kesilmagan; kursor ❯ bo'shliqqa.
function rawBlock(lines, top) {
  return lines.slice(Math.max(top, 0)).map((l) => l.replace(CURSOR_RE, '$1 ')).join('\n');
}

// Umumiy yakun: prompt/detail tozalanadi, xom blok va truncated belgisi qo'shiladi.
// truncated: matn kesilgan, dialog chegarasi oynada yo'q (top < 0) yoki partial (Edit/Write).
function finish(lines, { type, prompt, detail, options, input, top, partial = false }) {
  const shown = clean(prompt, MAX_PROMPT);
  if (!shown) return null;
  const truncated = partial || top < 0 || isCut(prompt, MAX_PROMPT) || isCut(detail, MAX_DETAIL)
    || options.some((o) => !o.terminal && o.cut);
  return { type, prompt: shown, detail: clean(detail, MAX_DETAIL), options, input, raw: rawBlock(lines, top), truncated };
}

function parseNumbered(lines, tail) {
  const block = findNumberedBlock(lines, tail);
  if (!block) return null;
  const { start, entries } = block;
  const border = lastIndex(lines, SEP_RE, start - 1, -1);
  const p = prevNonBlank(lines, start - 1, border);
  if (p < 0) return null;

  let type;
  let prompt;
  let detail = '';
  let top = border;
  let partial = false;

  if (border >= 0 && border + 1 < lines.length && (CHIP_RE.test(lines[border + 1]) || TABBAR_RE.test(lines[border + 1]))) {
    if (p <= border + 1) return null;
    type = 'question';
    prompt = paragraphAbove(lines, p, border + 1);
    const chip = CHIP_RE.exec(lines[border + 1]);
    if (chip && !TABBAR_RE.test(lines[border + 1])) detail = chip[1];
  } else if (p === start - 1 && TOOL_PROMPT_RE.test(lines[p].trim())) {
    type = 'tool';
    prompt = lines[p].trim();
    const td = toolDetail(lines, border, p);
    detail = td.text;
    partial = td.file || FILE_PROMPT_RE.test(prompt);
  } else {
    const para = paragraphAbove(lines, p, border);
    if (PLAN_PROMPT_RE.test(para)) {
      let ctx = para;
      for (let i = border + 1; i < p; i++) ctx += ' ' + lines[i];
      if (!/\bplan\b/i.test(ctx)) return null;
      type = 'plan';
      prompt = 'Would you like to proceed?';
      const d2 = lastIndex(lines, DASH_RE, p - 1, -1);
      const d1 = d2 > 0 ? lastIndex(lines, DASH_RE, d2 - 1, -1) : -1;
      // Plan dialogi "Ready to code?" chegarasidan boshlanadi (plan matni id'ga kiradi).
      top = d1 >= 0 ? lastIndex(lines, SEP_RE, d1 - 1, -1) : -1;
      if (d1 >= 0) {
        for (let i = d1 + 1; i < d2; i++) {
          if (!isBlank(lines[i])) { detail = lines[i]; break; }
        }
      }
    } else {
      // Eski trust dialogi: savol dialog chegarasidan keyingi istalgan paragrafda bo'lishi mumkin.
      if (border < 0) return null;
      let region = '';
      for (let i = border + 1; i <= p; i++) region += ' ' + lines[i].trim();
      const m = TRUST_SENTENCE_RE.exec(region);
      if (!m) return null;
      type = 'trust';
      prompt = m[0];
    }
  }

  const built = buildOptions(entries, type);
  if (!built) return null;
  const kinds = built.options.map((o) => o.kind);
  if (type === 'tool' && !kinds.includes('deny')) return null;
  if (type === 'trust' && !(kinds.includes('allow') && kinds.includes('deny'))) return null;
  if (type !== 'trust' && built.options.every((o) => o.terminal)) return null;
  // plan: detail faqat birinchi qator — to'liq plan UI'da ko'rinmaydi, terminalda ko'rish kerak
  return finish(lines, {
    type, prompt, detail, options: built.options, input: { mode: 'digit', cursor: built.cursor }, top,
    partial: partial || type === 'plan',
  });
}

// Yangi trust dialogi: raqamsiz "❯ No, exit" / "  Yes, I trust this folder".
function parseTrustArrows(lines, tail) {
  if (tail < 1) return null;
  const items = [lines[tail - 1], lines[tail]].map((l) => {
    const m = /^\s*(❯\s*)?(\S.*)$/.exec(l);
    return m && { cursor: !!m[1], text: m[2].trim() };
  });
  if (items.some((x) => !x)) return null;
  const texts = items.map((x) => x.text);
  if (!TRUST_LABELS.every((t) => texts.includes(t)) || texts[0] === texts[1]) return null;
  if (items.filter((x) => x.cursor).length !== 1) return null;
  const top = tail - 2;
  if (top >= 0 && !isBlank(lines[top])) return null;

  const border = lastIndex(lines, SEP_RE, top, -1);
  if (border < 0) return null;
  let text = '';
  let detail = '';
  for (let i = border + 1; i <= top; i++) {
    text += ' ' + lines[i].trim();
    if (/^\s*Accessing workspace:\s*$/.test(lines[i]) && !detail) {
      const j = (() => { for (let k = i + 1; k <= top; k++) if (!isBlank(lines[k])) return k; return -1; })();
      if (j >= 0) detail = lines[j];
    }
  }
  const m = TRUST_SENTENCE_RE.exec(text);
  if (!m) return null;
  const options = items.map((x, i) => ({
    key: String(i + 1), label: clean(x.text, MAX_LABEL), kind: kindOf(x.text), terminal: true, cut: false,
  }));
  return finish(lines, {
    type: 'trust', prompt: m[0], detail, options, input: { mode: 'arrows', cursor: items.findIndex((x) => x.cursor) }, top: border,
  });
}

// Ichki natija: {type, prompt, detail, options (to'liq, terminal/cut belgisi bilan), input:{mode, cursor}, raw, truncated} yoki null.
function parse(text) {
  if (typeof text !== 'string' || !text) return null;
  let lines = stripAnsi(text).split(/\r?\n|\r/).map((l) => l.trimEnd());
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  if (!lines.length) return null;
  if (lines.length > WINDOW) lines = lines.slice(lines.length - WINDOW);

  const lastLine = lines[lines.length - 1].trim();
  if (YN_RE.test(lastLine)) {
    // y/n'da chegara yo'q: blok — butun oyna, truncated faqat prompt kesilsa.
    return finish(lines, {
      type: 'tool',
      prompt: lastLine,
      detail: '',
      options: [
        { key: 'y', label: 'Yes', kind: 'allow', terminal: false, cut: false },
        { key: 'n', label: 'No', kind: 'deny', terminal: false, cut: false },
      ],
      input: { mode: 'yn', cursor: -1 },
      top: 0,
    });
  }

  let tail = lines.length - 1;
  while (tail >= 0 && isTrailer(lines[tail])) tail--;
  if (tail < 0) return null;
  return parseNumbered(lines, tail) || parseTrustArrows(lines, tail);
}

function detect(text) {
  return toPublic(parse(text));
}

function toPublic(p) {
  if (!p) return null;
  const pub = {
    type: p.type,
    prompt: p.prompt,
    detail: p.detail,
    // Faqat terminaldan javob beriladigan variantlar ochiq ro'yxatga chiqmaydi; key'lar dialogdagi raqamligicha qoladi.
    options: p.options.filter((o) => !o.terminal).map((o) => ({ key: o.key, label: o.label, kind: o.kind })),
  };
  if (p.truncated) pub.truncated = true;
  return pub;
}

// id — ichki natijaning kesilmagan xom blokidan (buyruq va diff ham kiradi, kursor holati kirmaydi).
function permissionId(pane, perm) {
  if (!perm || typeof perm.raw !== 'string') throw new TypeError('permissionId: ichki parse natijasi kerak');
  const payload = JSON.stringify([pane, perm.type, perm.raw]);
  return crypto.createHash('sha1').update(payload).digest('hex').slice(0, 12);
}

// id ichki (to'liq) natijadan — answer() qayta capture'da xuddi shunday hisoblaydi.
function detectWithId(pane, text) {
  const p = parse(text);
  return p ? { id: permissionId(pane, p), ...toPublic(p) } : null;
}

// --- javob yuborish ---

const inFlight = new Set();

// Har urinish logga: natija, pane, type, kind — pane matni, prompt, detail, label hech qachon yozilmaydi.
async function answer(msg = {}, deps = {}) {
  const ctx = { type: '-', kind: '-' };
  const r = await answerChecked(msg || {}, deps, ctx);
  logAnswer(r, ctx, msg, deps);
  return r;
}

// answer() bilan bir xil, lekin logga yozmaydi: {ok, err?, type, kind} — log qatorini chaqiruvchi (server) yozadi
async function answerQuiet(msg = {}, deps = {}) {
  const ctx = { type: '-', kind: '-' };
  const r = await answerChecked(msg || {}, deps, ctx);
  return { ...r, type: ctx.type, kind: ctx.kind };
}

function logAnswer(r, ctx, msg, deps) {
  const pane = msg && typeof msg.pane === 'string' && PANE_RE.test(msg.pane) ? msg.pane : '-';
  const id = msg && typeof msg.id === 'string' && ID_RE.test(msg.id) ? msg.id : '-';
  const log = typeof deps.log === 'function' ? deps.log : console.warn;
  try {
    log(`answer_permission ${r.ok ? 'ok' : r.err} pane=${pane} type=${ctx.type} kind=${ctx.kind} id=${id}`);
  } catch (_) { /* log xatosi javobni buzmaydi */ }
}

const word = (x) => (typeof x === 'string' && SAFE_WORD_RE.test(x) ? x : '-');

// Variant UI'dan javob berilishi mumkinmi: terminal-only emas, allow_always faqat confirm:"always" bilan.
function choiceAllowed(type, opt, confirm) {
  if (!opt || typeof opt.label !== 'string' || opt.terminal || terminalOnly(type, opt.label)) return false;
  return opt.kind !== 'allow_always' || confirm === 'always';
}

async function answerChecked({ pane, id, choice, confirm }, deps, ctx) {
  if (deps.guest !== false) return { ok: false, err: 'guest' };
  const state = deps.state;
  const agents = state && Array.isArray(state.agents) ? state.agents : [];
  const agent = typeof pane === 'string' && PANE_RE.test(pane)
    ? agents.find((a) => a && typeof a === 'object' && a.pane === pane)
    : null;
  if (!agent) return { ok: false, err: 'pane' };
  // isOfficePane majburiy: berilmasa — rad (fail closed).
  if (typeof deps.isOfficePane !== 'function' || !deps.isOfficePane(state, pane)) return { ok: false, err: 'pane' };

  const cached = agent.permission;
  if (!cached || typeof id !== 'string' || cached.id !== id) return { ok: false, err: 'stale' };
  ctx.type = word(cached.type);
  const opt = typeof choice === 'string' && Array.isArray(cached.options)
    ? cached.options.find((o) => o && o.key === choice)
    : null;
  if (!opt) return { ok: false, err: 'choice' };
  ctx.kind = word(opt.kind);
  if (!choiceAllowed(cached.type, opt, confirm)) return { ok: false, err: 'choice' };
  if (inFlight.has(pane)) return { ok: false, err: 'stale' };
  inFlight.add(pane);
  try {
    // Kesh emas — ekran hozir qanday bo'lsa, shuni tekshiramiz.
    const fresh = await recapture(pane, id, deps);
    if (fresh.err) return { ok: false, err: fresh.err };
    const p = fresh.parsed;
    const idx = p.options.findIndex((o) => o.key === choice);
    if (idx < 0) return { ok: false, err: 'stale' };
    // Ekrandagi to'liq ro'yxat bo'yicha qayta: terminal-only yoki tasdiqsiz allow_always — rad.
    if (!choiceAllowed(p.type, p.options[idx], confirm)) return { ok: false, err: 'choice' };

    if (p.input.mode === 'digit') {
      // Raqam Enter'siz darhol tanlaydi.
      if (!(await send(deps, pane, [choice], true))) return { ok: false, err: ERR_RUNTIME };
    } else if (p.input.mode === 'yn') {
      if (!(await send(deps, pane, [choice], true))) return { ok: false, err: ERR_RUNTIME };
      if (!(await send(deps, pane, ['Enter'], false))) return { ok: false, err: ERR_RUNTIME };
    } else if (p.input.mode === 'arrows') {
      if (p.input.cursor < 0) return { ok: false, err: 'stale' };
      const delta = idx - p.input.cursor;
      if (delta !== 0) {
        const keys = new Array(Math.abs(delta)).fill(delta > 0 ? 'Down' : 'Up');
        if (!(await send(deps, pane, keys, false))) return { ok: false, err: ERR_RUNTIME };
        // Enter'dan oldin kursor haqiqatan tanlangan variantga kelganini tekshiramiz.
        const after = await recapture(pane, id, deps);
        if (after.err) return { ok: false, err: after.err };
        if (after.parsed.input.mode !== 'arrows' || after.parsed.input.cursor !== idx) {
          return { ok: false, err: 'stale' };
        }
      }
      if (!(await send(deps, pane, ['Enter'], false))) return { ok: false, err: ERR_RUNTIME };
    } else {
      return { ok: false, err: 'stale' };
    }

    if (typeof deps.kick === 'function') {
      try { deps.kick(); } catch (_) { /* kick xatosi javobni buzmaydi */ }
    }
    return { ok: true };
  } finally {
    inFlight.delete(pane);
  }
}

async function recapture(pane, id, deps) {
  let text;
  try {
    text = await deps.capture(pane);
  } catch (_) {
    return { err: ERR_RUNTIME };
  }
  const parsed = parse(text);
  if (!parsed || permissionId(pane, parsed) !== id) return { err: 'stale' };
  return { parsed };
}

async function send(deps, pane, keys, literal) {
  try {
    return (await deps.sendKeys(pane, keys, { literal })) === true;
  } catch (_) {
    return false;
  }
}

// Pane ofis holatidagi agent yoki servis pane'imi (server/security.js isOfficePane bilan bir xil qoida — adapter
// server/* ni require qilmaydi, chegara testi).
function isOfficePane(state, pane) {
  if (typeof pane !== 'string' || !PANE_RE.test(pane)) return false;
  if (!state || typeof state !== 'object') return false;
  for (const key of ['agents', 'services']) {
    const list = state[key];
    if (!Array.isArray(list)) continue;
    for (const it of list) {
      if (it && typeof it === 'object' && it.pane === pane) return true;
    }
  }
  return false;
}

// --- AgentRuntime op'lari (detectPermission, answerPermission) ---

// Ofis tarkibi adapterning o'zi qaytargan snapshot'dan (observe) — serverga ishonilmaydi; dialog keshi — oxirgi
// detectPermission natijasi (server poller'idagi agents[i].permission bilan bir xil manba, bir xil tik).
// pollCapture(pane) — poll navbatidagi capture (xato — ""), urgentCapture(pane) — navbatsiz, xato/bo'sh bo'lsa reject;
// sendKeys(pane, keys, {literal}) -> true | false | reject. detect — testlar uchun parser soxtasi (standart detectWithId).
function createPermissionOps({ pollCapture, urgentCapture, sendKeys, detect = detectWithId }) {
  const offices = new Map(); // ofis -> { agents: pane[], services: pane[], perms: Map<pane, natija> }
  const panesOf = (list) => (Array.isArray(list) ? list.filter((x) => x && typeof x === 'object' && typeof x.pane === 'string').map((x) => x.pane) : []);

  // snapshot natijasi {<ofis>: {agents, services} | null}: null (xato yoki qator yo'q) — oxirgi tarkib saqlanadi
  // (poller kabi); aniq `agents: []` — bo'sh tarkib. Ofisda endi yo'q pane'larning dialog keshi ham tashlanadi
  function observe(snap) {
    if (!snap || typeof snap !== 'object') return;
    for (const [office, o] of Object.entries(snap)) {
      if (!o || !Array.isArray(o.agents)) continue;
      const agents = panesOf(o.agents);
      const prev = offices.get(office);
      const perms = new Map(prev ? [...prev.perms].filter(([p]) => agents.includes(p)) : []);
      offices.set(office, { agents, services: panesOf(o.services), perms });
    }
  }

  // listOffices natijasi (null — xato, hech narsa o'zgarmaydi): ro'yxatda yo'q (yopilgan) ofis unutiladi — tmux qayta
  // ishga tushib %N qayta ishlatilsa, begona pane eski ofisniki bo'lib qolmasin. snapshot faqat ko'rinadigan ofislar
  // uchun so'raladi, shuning uchun unda yo'qlik ofis yopilganini bildirmaydi — manba faqat listOffices
  function forgetMissing(list) {
    if (!Array.isArray(list)) return;
    for (const office of offices.keys()) if (!list.includes(office)) offices.delete(office);
  }

  // panes — server so'ragan (waiting) agentlar; ofis agenti bo'lmagan pane o'qilmaydi. Kesh har chaqiruvda almashadi
  async function detectPermission({ office, panes }) {
    const entry = offices.get(office);
    const want = entry ? [...new Set(panes)].filter((p) => entry.agents.includes(p)) : [];
    const perms = new Map();
    await Promise.all(want.map(async (p) => {
      let perm = null;
      try { perm = detect(p, await pollCapture(p)); } catch (_) { perm = null; }
      if (perm) perms.set(p, perm);
    }));
    if (entry) entry.perms = perms;
    return { permissions: Object.fromEntries(perms) };
  }

  async function answerPermission({ office, pane, id, choice, confirm }) {
    const entry = offices.get(office);
    const state = entry
      ? { agents: entry.agents.map((p) => ({ pane: p, permission: entry.perms.get(p) })), services: entry.services.map((p) => ({ pane: p })) }
      : null;
    const msg = { pane, id, choice };
    if (confirm !== undefined) msg.confirm = confirm;
    return answerQuiet(msg, { guest: false, state, isOfficePane, capture: urgentCapture, sendKeys });
  }

  return { observe, forgetMissing, detectPermission, answerPermission };
}

module.exports = {
  parse,
  detect,
  permissionId,
  detectWithId,
  answer,
  answerQuiet,
  stripAnsi,
  isOfficePane,
  createPermissionOps,
  WINDOW,
};
