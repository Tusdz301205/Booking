const {currentClientFetch}=require('./current-client.cjs');
const { test } = require('node:test'), assert = require('node:assert/strict'), { randomUUID, randomBytes } = require('node:crypto');
const { bookingFixture } = require('./booking-fixture.cjs');
test('own calendar groups all Booking starts beyond page100 by complete persisted states/HCMC dates with strict scope, bounds and read-only snapshots', async () => {
  const url=await require('./isolated-db.cjs').isolatedDatabase();
  process.env.DATABASE_URL = url.href; process.env.JWT_ACCESS_SECRET = randomBytes(48).toString('hex'); process.env.JWT_REFRESH_SECRET = randomBytes(48).toString('hex');
  const { createApp } = await import('../../dist/main.js'), { PrismaService } = await import('../../dist/prisma/prisma.service.js'), app = await createApp();
  try {
    await app.listen(0, '127.0.0.1'); const db = app.get(PrismaService).client, base = (await app.getUrl()) + '/api/v1';
    assert.equal((await db.$queryRawUnsafe('SELECT current_database() AS name'))[0].name, process.env.TEST_DB_CONFIRM);
    const f = await bookingFixture(db), foreign = await bookingFixture(db), a = await f.account('CUSTOMER'), b = await f.account('CUSTOMER'), empty = await f.account('CUSTOMER'), admin = await f.account('PLATFORM_ADMIN');
    const states = ['PENDING', 'CONFIRMED', 'CHECKED_IN', 'COMPLETED', 'CANCELLED', 'NO_SHOW', 'REJECTED', 'EXPIRED'], ids = [];
    // Relational read-bound fixtures only. Every aggregate has real immutable
    // purchased units/contact/initial history and valid SQL status transitions;
    // this does not claim acceptance of lifecycle commands or cutoff policy.
    async function seed(startAt, status = 'CANCELLED', customer = a, fixture = f) {
      return db.$transaction(async tx => {
        const start = new Date(startAt), end = new Date(+start + 1800000);
        const row = await tx.booking.create({ data: { bookingCode: 'TEST-ONLY-CALENDAR-' + randomUUID(), branchId: fixture.branch.id, customerId: customer.profile.id, startAt: start, endAt: end, pendingExpiresAt: new Date(Date.now() + 3600000), totalOriginalAmount: 100, totalDiscountAmount: 0, totalEstimatedAmount: 100 } });
        await tx.bookingService.create({ data: { bookingId: row.id, serviceId: fixture.service.id, staffId: fixture.staff[0].id, categorySnapshotId: fixture.service.categoryId, selectionOrder: 0, unitOrdinal: 0, startAt: start, endAt: end, serviceNameSnapshot: 'TEST ONLY calendar purchase', categoryNameSnapshot: 'TEST ONLY category', durationSnapshot: 30, priceOriginalSnapshot: 100, discountSnapshot: 0, priceFinalSnapshot: 100 } });
        await tx.bookingContact.create({ data: { bookingId: row.id, name: 'PRIVATE calendar contact', phone: '0000000000' } }); await tx.bookingStatusHistory.create({ data: { bookingId: row.id, toStatus: 'PENDING' } });
        const chain = status === 'PENDING' ? [] : status === 'COMPLETED' ? ['CONFIRMED', 'CHECKED_IN', 'COMPLETED'] : status === 'CHECKED_IN' ? ['CONFIRMED', 'CHECKED_IN'] : status === 'NO_SHOW' ? ['CONFIRMED', 'NO_SHOW'] : [status];
        let previous = 'PENDING'; for (const next of chain) { await tx.booking.update({ where: { id: row.id }, data: { status: next, pendingExpiresAt: null, version: { increment: 1 } } }); await tx.bookingStatusHistory.create({ data: { bookingId: row.id, fromStatus: previous, toStatus: next, reason: 'TEST ONLY persisted-state read fixture' } }); previous = next; }
        ids.push(row.id); return row;
      });
    }
    for (let index = 0; index < 101; index++) await seed('2061-12-31T09:00:00+07:00');
    for (let index = 0; index < states.length; index++) await seed(`2061-12-31T${String(index).padStart(2, '0')}:00:00+07:00`, states[index]);
    await seed('2061-12-31T23:59:59+07:00'); await seed('2062-01-01T00:00:00+07:00'); await seed('2062-01-01T00:30:00+07:00', 'CANCELLED', a, foreign);
    await seed('2062-01-02T00:00:00+07:00'); // Exclusive upper-bound day.
    await seed('2061-12-30T23:59:59+07:00'); // Visit overlaps range but starts outside.
    await seed('2061-12-31T12:00:00+07:00', 'CANCELLED', b);
    const query = { from: '2061-12-31T00:00:00+07:00', to: '2062-01-02T00:00:00+07:00' };
    const get = async (extra = {}, actor = a, rawQuery) => {
      const path = '/bookings/mine/calendar-summary?' + (rawQuery ?? new URLSearchParams({ ...query, ...extra })), send = () => currentClientFetch(base + path, { headers: actor ? { Authorization: 'Bearer ' + actor.token } : {} });
      let response = await send(); if (response.status === 429) { const seconds = Number(response.headers.get('Retry-After')); assert.ok(Number.isFinite(seconds) && seconds >= 1 && seconds <= 60); await response.text(); for (let left = seconds * 1000 + 25; left > 0; left -= Math.min(left, 30000)) await new Promise(resolve => setTimeout(resolve, Math.min(left, 30000))); response = await send(); } return response;
    };
    const read = async (extra = {}, actor = a) => { const response = await get(extra, actor); assert.equal(response.status, 200, await response.clone().text()); return response.json(); };
    const capture = async () => ({ bookings: await db.booking.findMany({ where: { id: { in: ids } }, orderBy: { id: 'asc' } }), units: await db.bookingService.findMany({ where: { bookingId: { in: ids } }, orderBy: { id: 'asc' } }), histories: await db.bookingStatusHistory.count({ where: { bookingId: { in: ids } } }), audits: await db.auditLog.count({ where: { businessId: { in: [f.business.id, foreign.business.id] } } }), outbox: await db.notificationOutbox.count({ where: { bookingId: { in: ids } } }), violations: await db.bookingViolationEvent.count({ where: { customerId: { in: [a.profile.id, b.profile.id] } } }) });
    const before = await capture(), result = await read();
    assert.deepEqual(Object.keys(result).sort(), ['from', 'to', 'branchId', 'timezone', 'totalBookings', 'days', 'metric'].sort()); assert.equal(result.from, '2061-12-30T17:00:00.000Z'); assert.equal(result.to, '2062-01-01T17:00:00.000Z'); assert.equal(result.branchId, null); assert.equal(result.timezone, 'Asia/Ho_Chi_Minh'); assert.equal(result.totalBookings, 112);
    assert.deepEqual(result.days.map(day => [day.date, day.totalBookings]), [['2061-12-31', 110], ['2062-01-01', 2]]);
    for (const day of result.days) { assert.deepEqual(Object.keys(day).sort(), ['date', 'totalBookings', 'byStatus'].sort()); assert.deepEqual(Object.keys(day.byStatus).sort(), [...states].sort()); assert.equal(Object.values(day.byStatus).reduce((sum, count) => sum + count, 0), day.totalBookings); assert.ok(Object.values(day.byStatus).every(count => Number.isSafeInteger(count) && count >= 0)); }
    assert.equal(result.days[0].byStatus.CANCELLED, 103); for (const status of states.filter(value => value !== 'CANCELLED')) assert.equal(result.days[0].byStatus[status], 1);
    assert.equal((await read({ branchId: f.branch.id.toUpperCase() })).totalBookings, 111); assert.equal((await read({ branchId: foreign.branch.id })).totalBookings, 1); assert.equal((await read({ branchId: randomUUID() })).totalBookings, 0);
    assert.equal((await read({}, b)).totalBookings, 1); const zero = await read({}, empty); assert.equal(zero.totalBookings, 0); assert.deepEqual(zero.days, []);
    const exact42 = await read({ from: '2061-12-01T00:00:00+07:00', to: '2062-01-12T00:00:00+07:00' }); assert.equal(exact42.totalBookings, 114); assert.equal(exact42.days.length, 4);
    assert.equal((await get({}, null)).status, 401); for (const actor of [admin, { token: f.ownerToken }, { token: foreign.ownerToken }]) assert.equal((await get({}, actor)).status, 403);
    const invalid = [{ from: '' }, { to: '' }, { from: '2061-12-31' }, { from: '2061-12-31T00:00:00' }, { from: '2061-02-30T00:00:00+07:00' }, { from: query.to }, { to: query.from }, { from: '2061-12-31T00:00:00Z' }, { to: '2062-01-02T00:00:01+07:00' }, { to: '2062-02-12T00:00:00+07:00' }, { branchId: 'bad' }, { customerId: b.profile.id }, { page: 1 }, { limit: 100 }, { status: 'PENDING' }, { staffId: f.staff[0].id }];
    for (const extra of invalid) assert.equal((await get(extra)).status, 400, JSON.stringify(extra));
    assert.equal((await get({}, a, new URLSearchParams(query) + '&branchId=' + f.branch.id + '&branchId=' + foreign.branch.id)).status, 400);
    assert.deepEqual(await capture(), before, 'Aggregates are readonly: no status/time/history/audit/outbox/violation changes');
    await db.branch.update({ where: { id: f.branch.id }, data: { deletedAt: new Date() } }); await db.business.update({ where: { id: f.business.id }, data: { deletedAt: new Date() } }); const historical = await read({ branchId: f.branch.id }); assert.equal(historical.totalBookings, 111); assert.deepEqual(historical.days, (await read({ branchId: f.branch.id })).days);
    await db.userSession.update({ where: { id: a.session.id }, data: { revokedAt: new Date() } }); assert.equal((await get()).status, 401); await db.userRole.deleteMany({ where: { userId: b.user.id } }); assert.equal((await get({}, b)).status, 403);
  } finally { await app.close(); }
});
