const {test} = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {harness} = require('./payments-harness.cjs');
const {find, load, web} = require('./presentation-harness.cjs');
const settle = () => new Promise(resolve => setImmediate(resolve));
const clone = value => JSON.parse(JSON.stringify(value));
const topUp = () => ({id: 'TEST invoice', provider: 'SEPAY_LIVE', amountVnd: '100000', code: 'WLTESTONLY', status: 'PENDING', expiresAt: '2035-01-01T00:00:00Z', qrUrl: 'https://example.invalid/test-qr.png', receiverSnapshot: {accountName: 'TEST owner', bankCode: 'TEST', accountNumber: 'TEST number'}, receipts: []});
const wallet = () => ({internalTest: false, simulation: false, wallet: {scope: 'LIVE_LAB', availableVnd: '9007199254740993', heldVnd: '100000'}, history: [{id: 'TEST transfer', kind: 'HOLD', amountVnd: '100000', createdAt: '2026-11-04T00:00:00Z', availableAfterVnd: '9007199254740993', heldAfterVnd: '100000'}], topUps: [topUp()], total: 1, page: 1, limit: 20, liveLabEligible: true, topUpAvailable: true, topUpLimits: {minimum: '1000', maximum: '200000', total: '500000'}});
const corruptions = [
  ['invalid available balance', d => {d.wallet.availableVnd = 'invalid';}],
  ['number balance loses integer precision', d => {d.wallet.availableVnd = 9007199254740992;}],
  ['negative held balance', d => {d.wallet.heldVnd = '-1';}],
  ['missing balance', d => {delete d.wallet.availableVnd;}],
  ['null history', d => {d.history = null;}],
  ['nonarray topups', d => {d.topUps = {};}],
  ['invalid history amount', d => {d.history[0].amountVnd = '1e3';}],
  ['partial ledger snapshot', d => {d.history[0].heldAfterVnd = null;}],
  ['invalid history date', d => {d.history[0].createdAt = 'invalid';}],
  ['duplicate history', d => {d.history.push(clone(d.history[0]));d.total = 2;}],
  ['null topup row', d => {d.topUps[0] = null;}],
  ['invalid topup status', d => {d.topUps[0].status = {};}],
  ['unsafe QR URL', d => {d.topUps[0].qrUrl = 'javascript:TEST';}],
  ['invalid receiver', d => {d.topUps[0].receiverSnapshot.accountName = {};}],
  ['null receipt list', d => {d.topUps[0].receipts = null;}],
  ['duplicate topups', d => {d.topUps.push(clone(d.topUps[0]));}],
  ['invalid limit amount', d => {d.topUpLimits.minimum = 'invalid';}],
  ['inverted limits', d => {d.topUpLimits.minimum = '300000';}],
  ['enabled without limits', d => {d.topUpLimits = null;}],
  ['invalid capability flag', d => {d.topUpAvailable = 'true';}],
  ['invalid history count', d => {d.total = 0;}],
  ['missing internal marker', d => {delete d.internalTest;}],
];

test('Wallet boundary rejects malformed data before publishing any balance', async t => {
  for (const [name, change] of corruptions) await t.test(name, async t => {
    const h = await harness('wallet'); t.after(() => h.dispose()); h.render(); await h.flush();
    const data = wallet(); change(data); await h.reply(0, data);
    const view = h.render(); assert.equal(view.data, undefined, name); assert.match(view.error, /ví.*hợp lệ/i);
  });
});

test('Malformed wallet data renders a recoverable error and a later valid reload restores the screen', async t => {
  const h = await harness('wallet-screen'); t.after(() => h.dispose()); h.render(); await h.flush();
  await h.reply(0, {...wallet(), history: null});
  let tree; assert.doesNotThrow(() => {tree = h.render();});
  assert.ok(find(tree, node => node.props?.role === 'alert'));
  assert.equal(find(tree, node => node.props?.['aria-label'] === 'Số dư ví'), null);
  find(tree, node => node.props?.['aria-label'] === 'Tải lại ví').props.onClick(); h.render(); await h.flush();
  await h.reply(1, wallet()); tree = h.render();
  assert.ok(find(tree, node => node.props?.['aria-label'] === 'Số dư ví'));
});

test('Malformed topup ACK keeps the uncertain request key/body and does not publish unsafe QR data', async t => {
  const h = await harness('wallet'); t.after(() => h.dispose()); h.render(); await h.flush(); await h.reply(0, wallet());
  const pending = h.render().act('/wallet/topups', {amountVnd: '100000', provider: 'SEPAY_LIVE'}, {idempotent: true});
  h.posts[0].resolve({internalTest: false, simulation: false, topUp: {...topUp(), amountVnd: 'invalid'}});
  assert.equal(await pending, undefined); let view = h.render();
  assert.equal(view.busy, false); assert.equal(view.uncertain, true); assert.ok(view.error);
  const retry = view.act('/wallet/topups', {amountVnd: '200000', provider: 'SEPAY_LIVE'}, {idempotent: true});
  assert.deepEqual(h.posts[1], {...h.posts[0], resolve: h.posts[1].resolve, reject: h.posts[1].reject});
  h.posts[1].resolve({internalTest: false, simulation: false, topUp: topUp()});
  assert.equal((await retry).topUp.amountVnd, '100000'); assert.equal(h.render().uncertain, false);
});

test('Wallet DTO preserves exact large amounts, safe QR details and legacy absent ledger snapshots', async () => {
  const {parseWalletReply, parseWalletTopUpReply, formatWalletMoney} = await load(path.join(web, 'src/utils/walletReply.js'));
  const input = wallet(), parsed = parseWalletReply(input);
  assert.equal(parsed.wallet.availableVnd, '9007199254740993');
  assert.equal(formatWalletMoney(parsed.wallet.availableVnd), '9.007.199.254.740.993 đ');
  assert.equal(parsed.history[0].heldAfterVnd, '100000');
  assert.equal(parsed.topUps[0].receiverSnapshot.accountNumber, 'TEST number');
  assert.ok(Object.isFrozen(parsed.wallet)); assert.ok(Object.isFrozen(parsed.topUps[0]));
  input.wallet.availableVnd = '0'; input.topUps[0].receiverSnapshot.accountName = 'Changed';
  assert.equal(parsed.wallet.availableVnd, '9007199254740993'); assert.equal(parsed.topUps[0].receiverSnapshot.accountName, 'TEST owner');
  const legacy = wallet(); delete legacy.history[0].availableAfterVnd; delete legacy.history[0].heldAfterVnd;
  assert.equal(parseWalletReply(legacy).history[0].availableAfterVnd, null);
  assert.equal(parseWalletTopUpReply({internalTest: false, simulation: false, topUp: topUp()}).topUp.amountVnd, '100000');
});

test('Money formatting never turns malformed or missing amounts into a zero balance', async () => {
  const {formatWalletMoney} = await load(path.join(web, 'src/utils/walletReply.js'));
  for (const value of [undefined, null, 'invalid', '-1', '1.5', '1e3', 9007199254740992, {}, '']) {
    assert.equal(formatWalletMoney(value), '—');
  }
  assert.equal(formatWalletMoney('0'), '0 đ'); assert.equal(formatWalletMoney(150000n), '150.000 đ');
});
