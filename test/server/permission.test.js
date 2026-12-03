'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { parse, detect, permissionId, detectWithId, answer } = require('../../server/permission.js');

const FX = path.join(__dirname, '..', 'fixtures', 'permission');
const fx = (name) => fs.readFileSync(path.join(FX, name), 'utf8');
const opts = (perm) => perm.options.map((o) => [o.key, o.label, o.kind]);

const AUTO = 'Yes, and switch to auto mode · auto mode handles these prompts for you';
const ACCEPT_EDITS = 'Yes, and switch to accept edits (auto-approve file edits and common file commands) for this session (shift+tab)';
const MKDIR_ALWAYS = "Yes, and don't ask again for mkdir -p /tmp/co-permfx/sub and touch /tmp/co-permfx/sub/a.txt commands in /tmp/co-permfx";

// --- haqiqiy fixture'lar ---

test('bash-curl: tool, 4 variant, typografik ’', () => {
  const p = detect(fx('bash-curl.txt'));
  assert.deepStrictEqual(p, {
    type: 'tool',
    prompt: 'Do you want to proceed?',
    detail: 'Bash command · Fetch HTTP headers from example.com · curl -sI https://example.com',
    options: [
      { key: '1', label: 'Yes', kind: 'allow' },
      { key: '2', label: 'Yes, and don’t ask again for: curl *', kind: 'allow_always' },
      { key: '3', label: AUTO, kind: 'other' },
      { key: '4', label: 'No', kind: 'deny' },
    ],
  });
  assert.deepStrictEqual(parse(fx('bash-curl.txt')).input, { mode: 'digit', cursor: 0 });
});

test('bash-mkdir: tool, 4 variant, oddiy apostrof', () => {
  const p = detect(fx('bash-mkdir.txt'));
  assert.strictEqual(p.type, 'tool');
  assert.strictEqual(p.prompt, 'Do you want to proceed?');
  assert.strictEqual(p.detail, 'Bash command · Create sub directory and empty file · mkdir -p /tmp/co-permfx/sub && touch /tmp/co-permfx/sub/a.txt');
  assert.deepStrictEqual(opts(p), [
    ['1', 'Yes', 'allow'],
    ['2', MKDIR_ALWAYS, 'allow_always'],
    ['3', AUTO, 'other'],
    ['4', 'No', 'deny'],
  ]);
});

test('bash-mkdir-wrapped (sintetik, 80 ustun): o\'ralgan label birlashtiriladi', () => {
  const p = detect(fx('bash-mkdir-wrapped.txt'));
  assert.deepStrictEqual(p, detect(fx('bash-mkdir.txt')));
});

test('write-create: tool, 3 variant, detail faylsiz kontent', () => {
  const p = detect(fx('write-create.txt'));
  assert.deepStrictEqual(p, {
    type: 'tool',
    prompt: 'Do you want to create hello.txt?',
    detail: 'Create file · hello.txt',
    options: [
      { key: '1', label: 'Yes', kind: 'allow' },
      { key: '2', label: ACCEPT_EDITS, kind: 'other' },
      { key: '3', label: 'No', kind: 'deny' },
    ],
  });
  assert.ok(!p.detail.includes('hi'));
});

test('write-create.ansi: ANSI/OSC tozalanadi, natija .txt bilan bir xil', () => {
  const raw = fx('write-create.ansi');
  assert.ok(raw.includes('\x1b['));
  assert.deepStrictEqual(detect(raw), detect(fx('write-create.txt')));
  assert.strictEqual(detectWithId('%3', raw).id, detectWithId('%3', fx('write-create.txt')).id);
});

test('edit: tool, diff detail\'ga tushmaydi', () => {
  const p = detect(fx('edit.txt'));
  assert.strictEqual(p.type, 'tool');
  assert.strictEqual(p.prompt, 'Do you want to make this edit to hello.txt?');
  assert.strictEqual(p.detail, 'Edit file · hello.txt');
  assert.deepStrictEqual(opts(p), [
    ['1', 'Yes', 'allow'],
    ['2', ACCEPT_EDITS, 'other'],
    ['3', 'No', 'deny'],
  ]);
});

test('trust-folder: raqamsiz, arrows rejimi', () => {
  const p = parse(fx('trust-folder.txt'));
  assert.deepStrictEqual(p, {
    type: 'trust',
    prompt: 'Is this a project you created or one you trust?',
    detail: '/tmp/co-permfx',
    options: [
      { key: '1', label: 'No, exit', kind: 'deny' },
      { key: '2', label: 'Yes, I trust this folder', kind: 'allow' },
    ],
    input: { mode: 'arrows', cursor: 0 },
  });
});

test('trust-numbered (eski, sintetik): digit rejimi', () => {
  const p = parse(fx('trust-numbered.txt'));
  assert.strictEqual(p.type, 'trust');
  assert.strictEqual(p.prompt, 'Do you trust the files in this folder?');
  assert.deepStrictEqual(opts(p), [['1', 'Yes, proceed', 'allow'], ['2', 'No, exit', 'deny']]);
  assert.strictEqual(p.input.mode, 'digit');
});

test('ask-question: tavsiflar va erkin matn variantlari tashlanadi', () => {
  const p = detect(fx('ask-question.txt'));
  assert.deepStrictEqual(p, {
    type: 'question',
    prompt: 'Which color do you prefer?',
    detail: 'Color',
    options: [
      { key: '1', label: 'Red', kind: 'other' },
      { key: '2', label: 'Green', kind: 'other' },
      { key: '3', label: 'Blue', kind: 'other' },
    ],
  });
});

test('ask-multi-tab: joriy bitta tanlovli tab', () => {
  const p = detect(fx('ask-multi-tab.txt'));
  assert.deepStrictEqual(p, {
    type: 'question',
    prompt: 'Pick a size',
    detail: '',
    options: [
      { key: '1', label: 'Small', kind: 'other' },
      { key: '2', label: 'Large', kind: 'other' },
    ],
  });
});

test('ask-multiselect: null', () => {
  assert.strictEqual(detect(fx('ask-multiselect.txt')), null);
});

test('ask-submit: footer yo\'q, baribir aniqlanadi', () => {
  const p = detect(fx('ask-submit.txt'));
  assert.deepStrictEqual(p, {
    type: 'question',
    prompt: 'Ready to submit your answers?',
    detail: '',
    options: [
      { key: '1', label: 'Submit answers', kind: 'allow' },
      { key: '2', label: 'Cancel', kind: 'deny' },
    ],
  });
});

test('plan: erkin matn varianti va uning maslahati tashlanadi', () => {
  const p = detect(fx('plan.txt'));
  assert.deepStrictEqual(p, {
    type: 'plan',
    prompt: 'Would you like to proceed?',
    detail: '1. Append a new line "bye" to /tmp/co-permfx/hello.txt.',
    options: [
      { key: '1', label: 'Yes, and use auto mode', kind: 'other' },
      { key: '2', label: 'Yes, manually approve edits', kind: 'allow' },
    ],
  });
});

test('plan: eski label\'lar', () => {
  const text = fx('plan.txt')
    .replace('1. Yes, and use auto mode', '1. Yes, and auto-accept edits')
    .replace('2. Yes, manually approve edits', '2. Yes, manually approve edits\n   3. No, keep planning')
    .replace('3. Tell Claude what to change', '4. Tell Claude what to change');
  assert.deepStrictEqual(opts(detect(text)), [
    ['1', 'Yes, and auto-accept edits', 'other'],
    ['2', 'Yes, manually approve edits', 'allow'],
    ['3', 'No, keep planning', 'deny'],
  ]);
});

for (const name of ['idle-3opt.txt', 'idle-after-plan.txt', 'after-answer.txt', 'after-deny.txt']) {
  test(`${name}: oddiy idle ekran → null`, () => {
    assert.strictEqual(parse(fx(name)), null);
  });
}

test('quoted-dialog-idle (sintetik): javobdagi iqtibos + ❯ kiritish maydoni → null', () => {
  assert.strictEqual(parse(fx('quoted-dialog-idle.txt')), null);
});

// --- sintetik chekka holatlar ---

const toolScreen = (optionLines, footer = ' Esc to cancel · Tab to amend') => [
  '─'.repeat(60),
  ' Bash command',
  ' Run ls',
  '╌'.repeat(60),
  ' ls',
  '╌'.repeat(60),
  ' Do you want to proceed?',
  ...optionLines,
  '',
  footer,
  '',
].join('\n');

test('9 ta variant qabul, 10 ta → null', () => {
  const nine = [' ❯ 1. Yes', ...Array.from({ length: 7 }, (_, i) => `   ${i + 2}. Opt ${i + 2}`), '   9. No'];
  assert.strictEqual(detect(toolScreen(nine)).options.length, 9);
  const ten = [...nine.slice(0, 8), '   9. Opt 9', '   10. No'];
  assert.strictEqual(parse(toolScreen(ten)), null);
});

test('kalitlar ketma-ket bo\'lmasa yoki takrorlansa → null', () => {
  assert.strictEqual(parse(toolScreen([' ❯ 1. Yes', '   3. No'])), null);
  assert.strictEqual(parse(toolScreen([' ❯ 1. Yes', '   1. No'])), null);
  assert.strictEqual(parse(toolScreen([' ❯ 2. Yes', '   3. No'])), null);
});

test('❯ kursorsiz yoki deny variantisiz tool → null', () => {
  assert.strictEqual(parse(toolScreen(['   1. Yes', '   2. No'])), null);
  assert.strictEqual(parse(toolScreen([' ❯ 1. Yes', '   2. Maybe'])), null);
});

test('variantlardan keyin begona matn → null', () => {
  assert.strictEqual(parse(toolScreen([' ❯ 1. Yes', '   2. No'], ' some other output')), null);
  assert.ok(parse(toolScreen([' ❯ 1. Yes', '   2. No'])));
});

test('prompt variantlar ustida darhol turmasa (tool) → null', () => {
  const t = toolScreen([' ❯ 1. Yes', '   2. No']).replace(' Do you want to proceed?\n', ' Do you want to proceed?\n\n');
  assert.strictEqual(parse(t), null);
});

test('chegara oynada bo\'lmasa detail ""', () => {
  const t = [' Do you want to proceed?', ' ❯ 1. Yes', '   2. No', '', ' Esc to cancel'].join('\n');
  const p = detect(t);
  assert.strictEqual(p.detail, '');
  assert.strictEqual(p.type, 'tool');
});

test('faqat oxirgi 40 qator hisobga olinadi', () => {
  // Trust dialogi ──── chegarasini talab qiladi; chegara oynadan chiqib ketsa → null.
  const trust = (n) => [
    '─'.repeat(60),
    ...Array.from({ length: n }, (_, i) => ` filler ${i}`),
    '',
    ' Is this a project you trust?',
    '',
    ' ❯ No, exit',
    '   Yes, I trust this folder',
    '',
    ' Enter to confirm · Esc to cancel',
  ].join('\n');
  assert.strictEqual(parse(trust(30) + '\n'.repeat(20)).type, 'trust');
  assert.strictEqual(parse(trust(40)), null);
  const screen = toolScreen([' ❯ 1. Yes', '   2. No']);
  assert.ok(parse(screen + '\n'.repeat(60)));
});

test('y/n so\'rovlari', () => {
  for (const tail of ['(y/n)', '[y/N]', '[Y/n]', '[y/n]', '(y/n): ', '[y/N] ']) {
    const p = parse(`some output\nOverwrite file? ${tail}\n\n`);
    assert.strictEqual(p.type, 'tool', tail);
    assert.strictEqual(p.prompt, `Overwrite file? ${tail}`.trim());
    assert.deepStrictEqual(p.options, [
      { key: 'y', label: 'Yes', kind: 'allow' },
      { key: 'n', label: 'No', kind: 'deny' },
    ]);
    assert.strictEqual(p.input.mode, 'yn');
  }
  assert.strictEqual(parse('Overwrite file? (y/n)\nmore text\n'), null);
});

test('uzun label/prompt qisqartiriladi, boshqaruv belgilari olinadi', () => {
  const long = 'x'.repeat(300);
  const t = toolScreen([' ❯ 1. Yes', `   2. Yes, and switch ${long}`, '   3. No'])
    .replace('Do you want to proceed?', `Do you want ${long}?`);
  const p = detect(t);
  assert.strictEqual(Array.from(p.prompt).length, 200);
  assert.ok(p.prompt.endsWith('…'));
  assert.strictEqual(Array.from(p.options[1].label).length, 120);
  assert.ok(p.options[1].label.endsWith('…'));
  assert.ok(Array.from(p.detail).length <= 200);
  const ctl = detect(toolScreen([' ❯ 1. Yes', '   2. No\x07\x08 way']));
  assert.strictEqual(ctl.options[1].label, 'No way');
});

test('bo\'sh/noto\'g\'ri kirish → null', () => {
  assert.strictEqual(parse(''), null);
  assert.strictEqual(parse(null), null);
  assert.strictEqual(parse('\n\n\n'), null);
  assert.strictEqual(detect(undefined), null);
});

// --- id ---

test('permissionId: barqaror, pane va variantlarga bog\'liq', () => {
  const a = detectWithId('%1', fx('bash-curl.txt'));
  const b = detectWithId('%1', fx('bash-curl.txt'));
  assert.match(a.id, /^[0-9a-f]{12}$/);
  assert.strictEqual(a.id, b.id);
  assert.strictEqual(a.id, permissionId('%1', detect(fx('bash-curl.txt'))));
  assert.notStrictEqual(a.id, detectWithId('%2', fx('bash-curl.txt')).id);
  assert.notStrictEqual(a.id, detectWithId('%1', fx('bash-mkdir.txt')).id);
  const changed = fx('bash-curl.txt').replace('4. No', '4. No, and tell Claude what to do');
  assert.notStrictEqual(a.id, detectWithId('%1', changed).id);
  // Kursor holati id'ga ta'sir qilmaydi.
  const moved = fx('trust-folder.txt').replace('❯ No, exit', '  No, exit').replace('  Yes, I trust', '❯ Yes, I trust');
  assert.strictEqual(detectWithId('%1', moved).id, detectWithId('%1', fx('trust-folder.txt')).id);
  assert.strictEqual(detectWithId('%1', fx('idle-3opt.txt')), null);
});

// --- answer() ---

function makeDeps(pane, screens, over = {}) {
  const list = Array.isArray(screens) ? screens.slice() : [screens];
  const perm = detectWithId(pane, list[0]);
  const calls = [];
  const deps = {
    guest: false,
    state: { agents: [{ pane, permission: perm }], services: [{ pane: '%99' }] },
    capture: async () => (list.length > 1 ? list.shift() : list[0]),
    sendKeys: async (p, keys, o) => { calls.push([p, keys, o]); return true; },
    kick: () => { deps.kicked = (deps.kicked || 0) + 1; },
    ...over,
  };
  return { deps, calls, perm };
}

test('answer: mehmon → guest', async () => {
  const { deps, perm, calls } = makeDeps('%1', fx('bash-curl.txt'), { guest: true });
  assert.deepStrictEqual(await answer({ pane: '%1', id: perm.id, choice: '1' }, deps), { ok: false, err: 'guest' });
  assert.strictEqual(calls.length, 0);
});

test('answer: pane noto\'g\'ri, servis yoki ro\'yxatda yo\'q → pane', async () => {
  const { deps, perm } = makeDeps('%1', fx('bash-curl.txt'));
  for (const pane of ['%2', '%99', '1', '%1;x', undefined]) {
    assert.deepStrictEqual(await answer({ pane, id: perm.id, choice: '1' }, deps), { ok: false, err: 'pane' }, String(pane));
  }
  const denied = makeDeps('%1', fx('bash-curl.txt'), { isOfficePane: () => false });
  assert.deepStrictEqual(await answer({ pane: '%1', id: denied.perm.id, choice: '1' }, denied.deps), { ok: false, err: 'pane' });
});

test('answer: kesh id mos emas yoki permission yo\'q → stale', async () => {
  const { deps } = makeDeps('%1', fx('bash-curl.txt'));
  assert.deepStrictEqual(await answer({ pane: '%1', id: 'deadbeef0000', choice: '1' }, deps), { ok: false, err: 'stale' });
  deps.state.agents[0].permission = undefined;
  assert.deepStrictEqual(await answer({ pane: '%1', id: 'deadbeef0000', choice: '1' }, deps), { ok: false, err: 'stale' });
});

test('answer: variant kalitlarida yo\'q → choice', async () => {
  const { deps, perm, calls } = makeDeps('%1', fx('bash-curl.txt'));
  for (const choice of ['5', 'y', '12', '', 1, undefined]) {
    assert.deepStrictEqual(await answer({ pane: '%1', id: perm.id, choice }, deps), { ok: false, err: 'choice' }, String(choice));
  }
  assert.strictEqual(calls.length, 0);
});

test('answer: digit — Enter\'siz literal raqam, kick chaqiriladi', async () => {
  const { deps, perm, calls } = makeDeps('%1', fx('bash-curl.txt'));
  assert.deepStrictEqual(await answer({ pane: '%1', id: perm.id, choice: '2' }, deps), { ok: true });
  assert.deepStrictEqual(calls, [['%1', ['2'], { literal: true }]]);
  assert.strictEqual(deps.kicked, 1);
});

test('answer: ikki marta bosish — ikkinchisi stale (lock)', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const { deps, perm, calls } = makeDeps('%1', fx('bash-curl.txt'));
  const text = fx('bash-curl.txt');
  deps.capture = async () => { await gate; return text; };
  const first = answer({ pane: '%1', id: perm.id, choice: '1' }, deps);
  const second = await answer({ pane: '%1', id: perm.id, choice: '1' }, deps);
  assert.deepStrictEqual(second, { ok: false, err: 'stale' });
  release();
  assert.deepStrictEqual(await first, { ok: true });
  assert.strictEqual(calls.length, 1);
  // Lock bo'shatilgan.
  assert.deepStrictEqual(await answer({ pane: '%1', id: perm.id, choice: '1' }, deps), { ok: true });
});

test('answer: capture xatosi → tmux, lock bo\'shatiladi', async () => {
  const { deps, perm, calls } = makeDeps('%1', fx('bash-curl.txt'));
  deps.capture = async () => { throw new Error('secret pane text'); };
  const r = await answer({ pane: '%1', id: perm.id, choice: '1' }, deps);
  assert.deepStrictEqual(r, { ok: false, err: 'tmux' });
  assert.strictEqual(calls.length, 0);
  deps.capture = async () => fx('bash-curl.txt');
  assert.deepStrictEqual(await answer({ pane: '%1', id: perm.id, choice: '1' }, deps), { ok: true });
});

test('answer: qayta capture\'da dialog yo\'q yoki boshqa → stale', async () => {
  const { deps, perm, calls } = makeDeps('%1', fx('bash-curl.txt'));
  deps.capture = async () => fx('after-answer.txt');
  assert.deepStrictEqual(await answer({ pane: '%1', id: perm.id, choice: '1' }, deps), { ok: false, err: 'stale' });
  deps.capture = async () => fx('bash-mkdir.txt');
  assert.deepStrictEqual(await answer({ pane: '%1', id: perm.id, choice: '1' }, deps), { ok: false, err: 'stale' });
  assert.strictEqual(calls.length, 0);
  assert.strictEqual(deps.kicked, undefined);
});

test('answer: sendKeys false yoki throw → tmux, kick yo\'q', async () => {
  const { deps, perm } = makeDeps('%1', fx('bash-curl.txt'));
  deps.sendKeys = async () => false;
  assert.deepStrictEqual(await answer({ pane: '%1', id: perm.id, choice: '1' }, deps), { ok: false, err: 'tmux' });
  deps.sendKeys = async () => { throw new Error('x'); };
  assert.deepStrictEqual(await answer({ pane: '%1', id: perm.id, choice: '1' }, deps), { ok: false, err: 'tmux' });
  assert.strictEqual(deps.kicked, undefined);
});

test('answer: y/n — literal harf, keyin Enter', async () => {
  const { deps, perm, calls } = makeDeps('%4', 'Overwrite file? (y/n)\n');
  assert.deepStrictEqual(await answer({ pane: '%4', id: perm.id, choice: 'n' }, deps), { ok: true });
  assert.deepStrictEqual(calls, [
    ['%4', ['n'], { literal: true }],
    ['%4', ['Enter'], { literal: false }],
  ]);
});

const trustMoved = () => fx('trust-folder.txt')
  .replace('❯ No, exit', '  No, exit')
  .replace('  Yes, I trust', '❯ Yes, I trust');

test('answer: arrows — kursor to\'g\'ri joyga keldi → Down, keyin Enter', async () => {
  const { deps, perm, calls } = makeDeps('%7', [fx('trust-folder.txt'), trustMoved()]);
  assert.deepStrictEqual(await answer({ pane: '%7', id: perm.id, choice: '2' }, deps), { ok: true });
  assert.deepStrictEqual(calls, [
    ['%7', ['Down'], { literal: false }],
    ['%7', ['Enter'], { literal: false }],
  ]);
  assert.strictEqual(deps.kicked, 1);
});

test('answer: arrows — kursor allaqachon tanlovda → faqat Enter', async () => {
  const { deps, perm, calls } = makeDeps('%7', fx('trust-folder.txt'));
  assert.deepStrictEqual(await answer({ pane: '%7', id: perm.id, choice: '1' }, deps), { ok: true });
  assert.deepStrictEqual(calls, [['%7', ['Enter'], { literal: false }]]);
});

test('answer: arrows — yuqoriga harakat Up', async () => {
  const { deps, perm, calls } = makeDeps('%7', [trustMoved(), fx('trust-folder.txt')]);
  assert.deepStrictEqual(await answer({ pane: '%7', id: perm.id, choice: '1' }, deps), { ok: true });
  assert.deepStrictEqual(calls, [
    ['%7', ['Up'], { literal: false }],
    ['%7', ['Enter'], { literal: false }],
  ]);
});

test('answer: arrows — kursor siljimadi → Enter yo\'q, stale', async () => {
  const { deps, perm, calls } = makeDeps('%7', fx('trust-folder.txt'));
  assert.deepStrictEqual(await answer({ pane: '%7', id: perm.id, choice: '2' }, deps), { ok: false, err: 'stale' });
  assert.deepStrictEqual(calls, [['%7', ['Down'], { literal: false }]]);
  assert.strictEqual(deps.kicked, undefined);
});

test('answer: arrows — harakatdan keyin dialog yo\'qoldi → stale, capture xatosi → tmux', async () => {
  const a = makeDeps('%7', [fx('trust-folder.txt'), fx('idle-3opt.txt')]);
  assert.deepStrictEqual(await answer({ pane: '%7', id: a.perm.id, choice: '2' }, a.deps), { ok: false, err: 'stale' });
  assert.strictEqual(a.calls.length, 1);

  const b = makeDeps('%7', fx('trust-folder.txt'));
  let n = 0;
  b.deps.capture = async () => { if (n++ === 0) return fx('trust-folder.txt'); throw new Error('x'); };
  assert.deepStrictEqual(await answer({ pane: '%7', id: b.perm.id, choice: '2' }, b.deps), { ok: false, err: 'tmux' });
  assert.deepStrictEqual(b.calls, [['%7', ['Down'], { literal: false }]]);
});

test('answer: arrows — Down yuborilmadi → tmux', async () => {
  const { deps, perm } = makeDeps('%7', fx('trust-folder.txt'));
  deps.sendKeys = async () => false;
  assert.deepStrictEqual(await answer({ pane: '%7', id: perm.id, choice: '2' }, deps), { ok: false, err: 'tmux' });
});
