const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const walletFixture = require('./booking-ui-harness.cjs');
const passwordFixture = require('./change-password-fixture.cjs');
const notifications = require('./notifications-fixture.cjs');

// Reproduce the observed Android Intl limitation without changing Node globals.
const nativeIntl = { NumberFormat: class {
  constructor(...args) { this.formatter = new Intl.NumberFormat(...args); }
  format(value) {
    if (typeof value === 'bigint') throw new TypeError('Cannot convert BigInt to number');
    return this.formatter.format(value);
  }
} };

test('wallet balances and payment history render exact VND even when native Intl refuses BigInt', async t => {
  const h = walletFixture.setup({ mode: 'wallet', intl: nativeIntl, handle: route => {
    if (route === '/wallet') return new Response(JSON.stringify({
      internalTest: false, wallet: { scope: 'LIVE_LAB', availableVnd: '9007199254740993', heldVnd: '0' },
      history: [{ id: 'TEST HISTORY', kind: 'REFUND', amountVnd: '30000', createdAt: '2026-10-18T00:00:00.000Z', availableAfterVnd: '9007199254740993', heldAfterVnd: '0' }],
      topUps: [], total: 1,
    }));
  } });
  t.after(h.dispose);
  const text = walletFixture.text(await h.paint());
  assert.match(text, /9\.007\.199\.254\.740\.993 đ/);
  assert.match(text, /30\.000 đ/);
  assert.match(text, /Cọc đang giữ: 0 đ/);
});

test('checkout wallet deposit preview renders on the same native Intl limitation without creating a booking', async t => {
  const h = walletFixture.setup({ mode: 'screen', intl: nativeIntl, handle: (route, init, fixture) => {
    if (route === '/bookings/preview-price') {
      const quote = fixture.quote(JSON.parse(init.body));
      return new Response(JSON.stringify({ ...quote, walletDeposit: {
        fundingSource: 'SIMULATED_WALLET', quote: 'a'.repeat(64), totalVnd: '100', depositVnd: '30', remainingVnd: '70', rateBps: 3000, cancellationHours: 2,
      } }));
    }
    if (route === '/wallet') return new Response(JSON.stringify({ internalTest: false, wallet: { scope: 'LIVE_LAB', availableVnd: '500000', heldVnd: '0' }, history: [], topUps: [], total: 0 }));
  } });
  t.after(h.dispose);
  const text = walletFixture.text(await h.paint());
  assert.match(text, /Tổng cọc.*30 đ/);
  assert.match(text, /Còn trả tại salon mỗi lần: 70 đ/);
  assert.equal(h.calls.filter(call => call.path === '/bookings').length, 0);
});

test('direct deposit details render amounts with native Intl BigInt support absent', async t => {
  const h = walletFixture.setup({ mode: 'deposit', intl: nativeIntl, handle: route => {
    if (/^\/payments\/bookings\//.test(route)) return new Response(JSON.stringify({ role: 'CUSTOMER', deposit: {
      id: randomUUID(), status: 'PAID', version: 1, environment: 'test', amountVnd: '30000', remainingVnd: '70000',
      canPay: false, cancellationHours: 2, storeReceivedAt: null, refunds: [],
    } }));
  } });
  t.after(h.dispose);
  const text = walletFixture.text(await h.paint());
  assert.match(text, /Tiền cọc: 30\.000 đ/);
  assert.match(text, /Còn trả tại cơ sở: 70\.000 đ/);
});

test('password form becomes editable after its first commit using only scheduled renders', t => {
  const f = passwordFixture.setup({ screen: true });
  t.after(f.dispose);
  const commit = () => {
    let tree = f.frame(), frames = 0;
    while (f.h.needsRender) {
      assert.ok(++frames < 10, 'Password readiness must settle without a render loop');
      tree = f.frame();
    }
    return tree;
  };
  let tree = commit();
  const editable = () => {
    const fields = passwordFixture.all(tree, 'TextField');
    assert.equal(fields.length, 3);
    for (const field of fields) assert.equal(field.props.editable, true);
    assert.equal(passwordFixture.all(tree, 'AppButton')[0].props.disabled, false);
  };
  editable();
  f.emit('background'); tree = commit();
  assert.equal(passwordFixture.all(tree, 'TextField').length, 0);
  f.emit('active'); tree = commit(); editable();
  f.focus(false); tree = commit();
  assert.equal(passwordFixture.all(tree, 'TextField').length, 0);
  f.focus(true); tree = commit(); editable();
  assert.equal(f.h.calls.length, 0);
});

function serverRow(type) {
  const row = notifications.row(type);
  if (type === 'WAITLIST_OFFERED') row.target = { kind: 'WAITLIST', id: randomUUID() };
  else if (type === 'CHAT_MESSAGE') row.target = { kind: 'CHAT', id: randomUUID() };
  else if (type === 'BUSINESS_REVIEWED') row.target = { kind: 'BUSINESS', id: randomUUID() };
  else if (type === 'BRANCH_REVIEWED' || type.startsWith('BRANCH_CHANGE_')) row.target = { kind: 'BRANCH', id: randomUUID() };
  else if (!type.startsWith('BOOKING_')) row.target = null;
  return row;
}

test('every current backend notification template can coexist in a customer inbox without exposing owner navigation', () => {
  const h = notifications.setup();
  const template = fs.readFileSync(path.resolve(__dirname, '../../src/notifications/notification-template.ts'), 'utf8');
  const types = [...template.matchAll(/^  ([A-Z_]+): \[/gm)].map(match => match[1]);
  assert.ok(types.includes('BOOKING_LIVE_LAB_REFUNDED') && types.includes('LIVE_LAB_TOPUP_PENDING'));
  const rows = types.map(serverRow), query = h.contract.notificationQuery({ limit: 100 });
  const result = h.contract.customerNotificationPage(notifications.page(rows, { limit: 100 }), query);
  assert.equal(result.items.length, types.length);
  assert.equal(result.unreadCount, types.length);
  for (const item of result.items) {
    if (item.type.startsWith('BOOKING_')) assert.ok(item.target);
    else if (item.type === 'WAITLIST_OFFERED') assert.equal(item.target.kind, 'WAITLIST');
    else if (item.type !== 'CHAT_MESSAGE') assert.equal(item.target, null);
    assert.equal(JSON.stringify(item).includes('STRIP_PRIVATE'), false);
  }
});

test('new wallet notifications retain receipt correlation and reject forged booking or owner targets', async () => {
  const h = notifications.setup();
  const refund = serverRow('BOOKING_WALLET_REFUNDED');
  const topUp = serverRow('LIVE_LAB_TOPUP_SUCCESS');
  const pending = h.api.list(); h.reply(0, notifications.page([refund, topUp]));
  const inbox = await pending;
  assert.equal(inbox.items.length, 2);
  const mark = h.api.markRead(topUp.id); h.reply(1, { ...topUp, readAt: notifications.instant(1000) });
  assert.equal((await mark).isRead, true);
  for (const bad of [
    { ...refund, target: { kind: 'BOOKING', id: randomUUID() } },
    { ...topUp, bookingId: randomUUID() },
    { ...topUp, target: { kind: 'BRANCH', id: randomUUID() } },
    { ...serverRow('BRANCH_CHANGE_REVIEWED'), target: { kind: 'CHAT', id: randomUUID() } },
  ]) assert.throws(() => h.contract.customerNotification(bad), error => error.status === 502);
});
