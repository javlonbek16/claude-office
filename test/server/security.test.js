'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { isOfficePane, paneAllowed, clientIp } = require('../../server/security.js');

const state = { agents: [{ pane: '%1' }, { pane: '%22' }], services: [{ pane: '%5' }] };

test('isOfficePane: agent va servis pane ruxsat', () => {
  assert.strictEqual(isOfficePane(state, '%1'), true);
  assert.strictEqual(isOfficePane(state, '%22'), true);
  assert.strictEqual(isOfficePane(state, '%5'), true);
  assert.strictEqual(paneAllowed, isOfficePane);
});

test('isOfficePane: begona yoki noto\'g\'ri pane rad', () => {
  assert.strictEqual(isOfficePane(state, '%2'), false);
  assert.strictEqual(isOfficePane(state, '1'), false);
  assert.strictEqual(isOfficePane(state, '%1 '), false);
  assert.strictEqual(isOfficePane(state, '%1;rm'), false);
  assert.strictEqual(isOfficePane(state, 'cp-x:0.1'), false);
  assert.strictEqual(isOfficePane(state, 1), false);
  assert.strictEqual(isOfficePane(state, undefined), false);
});

test('isOfficePane: state null yoki buzilgan → false', () => {
  assert.strictEqual(isOfficePane(null, '%1'), false);
  assert.strictEqual(isOfficePane(undefined, '%1'), false);
  assert.strictEqual(isOfficePane('x', '%1'), false);
  assert.strictEqual(isOfficePane({ agents: 'x', services: null }, '%1'), false);
  assert.strictEqual(isOfficePane({ agents: [null, 5, { pane: '%1' }] }, '%1'), true);
  assert.strictEqual(isOfficePane({ agents: [{ pane: '%9' }] }, '%9'), true);
});

const req = (remoteAddress, xff) => ({
  socket: { remoteAddress },
  headers: xff === undefined ? {} : { 'x-forwarded-for': xff },
});

test('clientIp: proxy sozlanmagan — XFF e\'tiborsiz (spoofing)', () => {
  assert.strictEqual(clientIp(req('10.0.0.9', '1.2.3.4')), '10.0.0.9');
  assert.strictEqual(clientIp(req('::ffff:10.0.0.9', '1.2.3.4'), {}), '10.0.0.9');
});

test('clientIp: ishonchsiz remote — XFF e\'tiborsiz', () => {
  assert.strictEqual(clientIp(req('10.0.0.9', '1.2.3.4'), { trustProxy: ['127.0.0.1'] }), '10.0.0.9');
});

test('clientIp: ishonchli proxy — XFF o\'ngdan', () => {
  const opts = { trustProxy: '127.0.0.1, 10.0.0.2' };
  assert.strictEqual(clientIp(req('::ffff:127.0.0.1', '1.2.3.4'), opts), '1.2.3.4');
  // Chap tomondagi soxta yozuv olinmaydi — o'ngdan birinchi ishonchsiz.
  assert.strictEqual(clientIp(req('127.0.0.1', '6.6.6.6, 1.2.3.4, 10.0.0.2'), opts), '1.2.3.4');
  assert.strictEqual(clientIp(req('127.0.0.1', ['6.6.6.6', '5.5.5.5']), opts), '5.5.5.5');
  assert.strictEqual(clientIp(req('127.0.0.1', '::ffff:8.8.8.8'), opts), '8.8.8.8');
});

test('clientIp: buzilgan XFF — o\'ngdagi oxirgi ko\'rilgan yozuv (L5)', () => {
  const opts = { trustProxy: ['127.0.0.1'] };
  assert.strictEqual(clientIp(req('127.0.0.1', 'evil'), opts), '127.0.0.1');
  assert.strictEqual(clientIp(req('127.0.0.1', '1.2.3.4, ,5.6.7.8'), opts), '5.6.7.8');
  assert.strictEqual(clientIp(req('127.0.0.1', 'x, 1.2.3.4'), opts), '1.2.3.4');
  assert.strictEqual(clientIp(req('127.0.0.1', 'x, 1.2.3.4:80'), opts), '127.0.0.1');
  assert.strictEqual(clientIp(req('127.0.0.1', '1.2.3.4:80'), opts), '127.0.0.1');
  assert.strictEqual(clientIp(req('127.0.0.1'), opts), '127.0.0.1');
});

test('clientIp: hammasi ishonchli → eng chapdagi', () => {
  const opts = { trustProxy: ['127.0.0.1', '10.0.0.2', '10.0.0.3'] };
  assert.strictEqual(clientIp(req('127.0.0.1', '10.0.0.3, 10.0.0.2'), opts), '10.0.0.3');
});

test('clientIp: remote yo\'q → bo\'sh satr', () => {
  assert.strictEqual(clientIp({ socket: {}, headers: {} }), '');
  assert.strictEqual(clientIp(null), '');
});
