const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

// Current compiled production service/worker, controlled transaction and clock
// boundaries only. No application/.env/database/HTTP/worker timer is started.
async function fixture(patch = {}) {
  const { OutboxService } = await import('../../dist/notifications/outbox.service.js');
  const { InvalidNotificationEvent, notificationTemplate } = await import('../../dist/notifications/notification-template.js');
  const branch = randomUUID(), user = randomUUID();
  const row = { id: randomUUID(), eventType: 'BRANCH_REVIEWED', aggregateId: branch, userId: user, dedupeKey: 'test-only:' + randomUUID(),
    status: 'PROCESSING', attempts: 8, lockedUntil: new Date(Date.now() + 60000), availableAt: new Date(), bookingId: null, changeRequestId: null, notificationId: null, ...patch };
  let notification = null, transactions = 0, creates = 0, failures = [], failUpdate = null;
  const eventReads = [], updates = [];
  const tx = {
    $queryRaw: async () => [],
    notificationOutbox: {
      findUnique: async args => { eventReads.push(args); return { ...row }; },
      update: async ({ data }) => { if (failUpdate) throw failUpdate; updates.push(data); Object.assign(row, data); return { ...row }; },
    },
    notification: {
      findUnique: async () => notification,
      create: async ({ data }) => { creates++; notification = { id: randomUUID(), ...data, readAt: null }; return notification; },
    },
  };
  const client = {
    $transaction: async work => {
      transactions++;
      if (failures.length) throw failures.shift();
      const original = structuredClone(row), saved = structuredClone(notification), count = creates;
      try { return await work(tx); }
      catch (error) { for (const key of Object.keys(row)) delete row[key]; Object.assign(row, original); notification = saved; creates = count; throw error; }
    },
    notificationOutbox: { updateMany: async ({ where, data }) => {
      if (where.id !== row.id || where.status !== row.status || where.attempts !== row.attempts || +where.lockedUntil !== +row.lockedUntil) return { count: 0 };
      updates.push(data); Object.assign(row, data); return { count: 1 };
    } },
  };
  return { row, client, service: new OutboxService({ client }), InvalidNotificationEvent, eventReads, updates,
    claim: () => ({ id: row.id, attempts: row.attempts, lockedUntil: row.lockedUntil }),
    setNotification: patch => notification = { id: randomUUID(), userId: row.userId, bookingId: row.bookingId, changeRequestId: row.changeRequestId,
      ...notificationTemplate({ ...row, payload: null }), readAt: new Date(), ...patch },
    retries: errors => failures = errors, failUpdate: error => failUpdate = error,
    get notification() { return notification; }, get creates() { return creates; }, get transactions() { return transactions; },
  };
}

test('LOGIC-008 baseline: transient failures back off and become terminal at eight attempts without resetting history', async () => {
  for (const attempts of [1, 2, 3, 7, 8, 9]) {
    const h = await fixture({ attempts }), claim = h.claim(), before = Date.now();
    assert.equal(await h.service.fail(claim, Error('TEST ONLY transient failure')), true);
    const after = Date.now(), delay = Math.min(60000, 1000 * 2 ** Math.min(attempts - 1, 6));
    assert.equal(h.row.status, attempts < 8 ? 'PENDING' : 'FAILED');
    assert.equal(h.row.attempts, attempts);
    assert.equal(h.row.lockedUntil, null);
    assert.ok(+h.row.availableAt >= before + delay && +h.row.availableAt <= after + delay);
    assert.equal(h.row.notificationId, null);
  }
});

test('LOGIC-008 baseline: invalid event is terminal on its first failure rather than blindly retried', async () => {
  const h = await fixture({ attempts: 1 });
  assert.equal(await h.service.fail(h.claim(), new h.InvalidNotificationEvent()), true);
  assert.equal(h.row.status, 'FAILED'); assert.equal(h.row.attempts, 1); assert.equal(h.creates, 0);
});

test('LOGIC-008 baseline: stale claims cannot deliver or mark a newer claim or DELIVERED row as failed', async () => {
  for (const change of ['attempts', 'lease', 'delivered']) {
    const h = await fixture(), old = h.claim();
    if (change === 'attempts') h.row.attempts++;
    if (change === 'lease') h.row.lockedUntil = new Date(+old.lockedUntil + 1);
    if (change === 'delivered') { h.row.status = 'DELIVERED'; h.row.lockedUntil = null; h.row.notificationId = randomUUID(); }
    const original = structuredClone(h.row);
    assert.equal(await h.service.deliver(old), false);
    assert.equal(await h.service.fail(old, Error('TEST ONLY obsolete worker')), false);
    assert.deepEqual(h.row, original); assert.equal(h.creates, 0); assert.equal(h.updates.length, 0);
  }
});

test('LOGIC-008 baseline: a matching existing inbox is reused without losing read status or copying private payload', async () => {
  const h = await fixture(); h.setNotification({});
  const original = structuredClone(h.notification), claim = h.claim();
  assert.equal(await h.service.deliver(claim), true);
  assert.equal(h.creates, 0); assert.equal(h.row.status, 'DELIVERED');
  assert.equal(h.row.notificationId, original.id); assert.deepEqual(h.notification, original);
  assert.ok(h.eventReads.every(read => read.select.payload === undefined));
  assert.equal(await h.service.deliver(claim), false);
  assert.equal(await h.service.fail(claim, Error('TEST ONLY lost response after commit')), false);
});

test('LOGIC-008 baseline: dedupe collision or failure during delivery cannot rewrite foreign inbox or commit a partial result', async () => {
  const h = await fixture(); h.setNotification({ userId: randomUUID() });
  const original = structuredClone(h.notification), row = structuredClone(h.row);
  await assert.rejects(h.service.deliver(h.claim()), h.InvalidNotificationEvent);
  assert.deepEqual(h.notification, original); assert.deepEqual(h.row, row); assert.equal(h.creates, 0);
  const failed = await fixture(); failed.failUpdate(Error('TEST ONLY update failure'));
  await assert.rejects(failed.service.deliver(failed.claim()), /TEST ONLY update failure/);
  assert.equal(failed.row.status, 'PROCESSING'); assert.equal(failed.row.notificationId, null); assert.equal(failed.notification, null);
});

test('LOGIC-008 baseline: transaction retries are bounded and only structured concurrency failures are retried', async () => {
  const h = await fixture(); h.retries([{ code: '40001' }, { code: '40P01' }, { code: 'P2034' }]);
  assert.equal(await h.service.deliver(h.claim()), true); assert.equal(h.transactions, 4); assert.equal(h.creates, 1);
  const exhausted = await fixture(); exhausted.retries(Array.from({ length: 5 }, () => ({ code: '40001' })));
  await assert.rejects(exhausted.service.deliver(exhausted.claim()), error => error.code === '40001');
  assert.equal(exhausted.transactions, 4); assert.equal(exhausted.creates, 0);
  const unknown = await fixture(); unknown.retries([Error('TEST ONLY text40001 must not be parsed')]);
  await assert.rejects(unknown.service.deliver(unknown.claim()), /must not be parsed/); assert.equal(unknown.transactions, 1);
});

test('LOGIC-008 baseline: worker does not overlap its own batch, classifies lost leases and routes delivery failures through fail', async () => {
  const { OutboxWorker } = await import('../../dist/notifications/outbox.worker.js');
  const ids = [randomUUID(), randomUUID(), randomUUID()], errors = [], delivered = [], stopped = [];
  let release;
  const outbox = {
    claim: () => new Promise(resolve => release = () => resolve(ids.map(id => ({ id })))),
    deliver: async claim => { delivered.push(claim.id); if (claim.id === ids[2]) throw Error('TEST ONLY retryable'); return claim.id === ids[0]; },
    fail: async (claim, error) => { errors.push({ id: claim.id, message: error.message }); return true; },
  };
  const worker = new OutboxWorker(outbox, { beforeDisconnect: callback => stopped.push(callback) });
  const first = worker.runBatch(3);
  assert.deepEqual(await worker.runBatch(3), { claimed: 0, delivered: 0, lost: 0, failed: 0, busy: true });
  release();
  assert.deepEqual(await first, { claimed: 3, delivered: 1, lost: 1, failed: 1, busy: false });
  assert.deepEqual(delivered, ids); assert.deepEqual(errors, [{ id: ids[2], message: 'TEST ONLY retryable' }]);
  await stopped[0]();
  assert.equal((await worker.runBatch()).busy, true);
});
