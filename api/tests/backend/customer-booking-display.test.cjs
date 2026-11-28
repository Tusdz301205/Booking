const {currentClientFetch}=require('./current-client.cjs');
const { test } = require('node:test'), assert = require('node:assert/strict'), { randomUUID, randomBytes } = require('node:crypto');
const { bookingFixture } = require('./booking-fixture.cjs');

test('own Booking list carries bounded purchased display units/current Staff without catalogue eligibility, private fields or reader side effects', async () => {
  const url=await require('./isolated-db.cjs').isolatedDatabase();
  process.env.DATABASE_URL = url.href; process.env.JWT_ACCESS_SECRET = randomBytes(48).toString('hex'); process.env.JWT_REFRESH_SECRET = randomBytes(48).toString('hex');
  const { createApp } = await import('../../dist/main.js'), { PrismaService } = await import('../../dist/prisma/prisma.service.js'), app = await createApp();
  try {
    await app.listen(0, '127.0.0.1'); const base = (await app.getUrl()) + '/api/v1', db = app.get(PrismaService).client;
    assert.equal((await db.$queryRawUnsafe('SELECT current_database() AS name'))[0].name, process.env.TEST_DB_CONFIRM);
    const f = await bookingFixture(db), foreign = await bookingFixture(db), a = await f.account('CUSTOMER'), b = await f.account('CUSTOMER'), admin = await f.account('PLATFORM_ADMIN');
    await db.branchBookingPolicy.update({ where: { branchId: f.branch.id }, data: { maxPendingBookings: 12 } });
    const variant = await db.serviceVariant.create({ data: { serviceId: f.service.id, code: 'TEST_ONLY_DISPLAY', name: 'TEST ONLY purchased variant', price: '12.34', durationMinutes: 3 } });
    const call = (path, actor = a.token, method = 'GET', body) => currentClientFetch(base + path, { method, headers: { ...(actor ? { authorization: 'Bearer ' + actor } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...(path === '/bookings' && method === 'POST' ? { 'idempotency-key': 'test-display-' + randomUUID() } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const json = async (path, actor = a.token) => { const response = await call(path, actor); assert.equal(response.status, 200, await response.clone().text()); return response.json(); };
    const comboResponse = await call('/combos/branch/' + f.branch.id, f.ownerToken, 'POST', { name: 'TEST ONLY purchased combo', price: '20.00', members: [{ serviceId: f.service.id, variantId: variant.id, quantity: 2, sortOrder: 0 }] });
    assert.equal(comboResponse.status, 201, await comboResponse.clone().text()); const combo = await comboResponse.json();
    const create = async (date, selections, actor = a.token, fixture = f) => {
      const response = await call('/bookings', actor, 'POST', { ...fixture.body(date), selections }); assert.equal(response.status, 201, await response.clone().text()); return response.json();
    };
    const mixed = await create('2062-01-01T09:00:00+07:00', [{ serviceId: f.service.id, variantId: variant.id, quantity: 2, staffId: f.staff[0].id }, { comboId: combo.id, quantity: 1, staffId: f.staff[0].id }, { serviceId: f.service.id, quantity: 1, staffId: f.staff[0].id }]);
    const bounded = await create('2062-01-02T09:00:00+07:00', [{ serviceId: f.service.id, variantId: variant.id, quantity: 100, staffId: f.staff[0].id }]);
    const ordinary = await create('2062-01-03T09:00:00+07:00', [{ serviceId: f.service.id, quantity: 1, staffId: f.staff[0].id }]);
    const otherCustomer = await create('2062-01-04T09:00:00+07:00', [{ serviceId: f.service.id, quantity: 1, staffId: f.staff[0].id }], b.token);
    const otherBusiness = await create('2062-01-05T09:00:00+07:00', [{ serviceId: foreign.service.id, quantity: 1, staffId: foreign.staff[0].id }], a.token, foreign);
    const allowed = ['id', 'selectionOrder', 'unitOrdinal', 'serviceId', 'variantId', 'comboId', 'serviceNameSnapshot', 'variantNameSnapshot', 'comboNameSnapshot', 'staffId', 'staff'].sort();
    function display(row) {
      assert.ok(Array.isArray(row.items), 'Own mine must expose purchased display units without a detail fanout');
      assert.equal(row.items.length, row.serviceUnitCount); assert.ok(row.items.length >= 1 && row.items.length <= 100); assert.equal(new Set(row.items.map(item => item.id)).size, row.items.length);
      for (const item of row.items) { assert.deepEqual(Object.keys(item).sort(), allowed); assert.deepEqual(Object.keys(item.staff).sort(), ['id', 'name']); assert.equal(item.staff.id, item.staffId); }
      assert.equal('contact' in row, false); assert.equal('note' in row, false);
    }
    let list = await json('/bookings/mine'); assert.equal(list.total, 4); list.items.forEach(display);
    const first = list.items.find(row => row.id === mixed.id), hundred = list.items.find(row => row.id === bounded.id);
    assert.equal(first.totalEstimatedAmount, '144.68'); assert.equal(first.items.length, 5);
    assert.deepEqual(first.items.map(item => [item.selectionOrder, item.unitOrdinal]), [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0]]);
    assert.ok(first.items.every(item => item.serviceNameSnapshot === f.service.name && item.staff.name === f.staff[0].name));
    assert.deepEqual(first.items.map(item => item.variantNameSnapshot), [variant.name, variant.name, variant.name, variant.name, null]);
    assert.deepEqual(first.items.map(item => item.comboNameSnapshot), [null, null, combo.name, combo.name, null]);
    assert.deepEqual(hundred.items.map(item => item.unitOrdinal), Array.from({ length: 100 }, (_, index) => index)); assert.equal(hundred.totalEstimatedAmount, '1234.00');
    const alias = await json('/bookings/my-appointments'); assert.deepEqual(alias, list);
    const p1 = await json('/bookings/mine?limit=1&page=1'), p2 = await json('/bookings/mine?limit=1&page=2'), p5 = await json('/bookings/mine?limit=1&page=5');
    assert.equal(p1.items[0].id, mixed.id); assert.equal(p2.items[0].id, bounded.id); display(p1.items[0]); display(p2.items[0]); assert.equal(p5.total, 4); assert.equal(p5.items.length, 0);
    const next = await json('/bookings/mine?futureOnly=true&limit=1'); assert.equal(next.items[0].id, mixed.id); display(next.items[0]);
    assert.equal((await json('/bookings/mine?branchId=' + foreign.branch.id)).items[0].id, otherBusiness.id);
    const onlyB = await json('/bookings/mine', b.token); assert.equal(onlyB.total, 1); assert.equal(onlyB.items[0].id, otherCustomer.id); onlyB.items.forEach(display);
    assert.equal((await call('/bookings/mine', null)).status, 401);
    for (const actor of [f.ownerToken, foreign.ownerToken, admin.token]) assert.equal((await call('/bookings/mine', actor)).status, 403);
    assert.equal((await call('/bookings/mine?customerId=' + b.profile.id)).status, 400); assert.equal((await call('/bookings/mine?limit=101')).status, 400);
    assert.equal((await call('/bookings/' + mixed.id, b.token)).status, 404);
    for (const [visit, actor] of [[mixed, a.token], [bounded, a.token], [ordinary, a.token], [otherCustomer, b.token], [otherBusiness, a.token]]) assert.equal((await call('/bookings/' + visit.id + '/cancel', actor, 'POST', { expectedVersion: 0, reason: 'TEST ONLY display history fixture cancellation' })).status, 200);
    // Dedicated synthetic catalogue retirement fixtures; purchased labels/prices
    // are immutable, while Staff.name is explicitly current joined metadata.
    await db.service.update({ where: { id: f.service.id }, data: { name: 'TEST ONLY changed live service', price: '999.00', durationMinutes: 90, deletedAt: new Date() } });
    await db.serviceVariant.update({ where: { id: variant.id }, data: { name: 'TEST ONLY changed live variant', price: '99.00', durationMinutes: 7, active: false, deletedAt: new Date() } });
    await db.combo.update({ where: { id: combo.id }, data: { name: 'TEST ONLY changed live combo', price: '88.00', active: false, deletedAt: new Date() } });
    await db.staffProfile.update({ where: { id: f.staff[0].id }, data: { name: 'TEST ONLY current renamed Staff', bio: 'PRIVATE STAFF BIO', publicVisible: false, isBookable: false, status: 'INACTIVE', deletedAt: new Date() } });
    await db.staffService.updateMany({ where: { staffId: f.staff[0].id }, data: { active: false } });
    await db.branch.update({ where: { id: f.branch.id }, data: { deletedAt: new Date() } });
    const ids = [mixed.id, bounded.id, ordinary.id, otherCustomer.id, otherBusiness.id];
    const state = async () => ({ bookings: await db.booking.findMany({ where: { id: { in: ids } }, orderBy: { id: 'asc' } }), units: await db.bookingService.findMany({ where: { bookingId: { in: ids } }, orderBy: { id: 'asc' } }), history: await db.bookingStatusHistory.count({ where: { bookingId: { in: ids } } }), audits: await db.auditLog.count({ where: { businessId: { in: [f.business.id, foreign.business.id] } } }), outbox: await db.notificationOutbox.count({ where: { bookingId: { in: ids } } }), violations: await db.bookingViolationEvent.count({ where: { customerId: { in: [a.profile.id, b.profile.id] } } }) });
    const before = await state(), historic = await json('/bookings/mine?tab=cancelled&branchId=' + f.branch.id); assert.equal(historic.total, 3); historic.items.forEach(display);
    const historicalMixed = historic.items.find(row => row.id === mixed.id); assert.equal(historicalMixed.status, 'CANCELLED'); assert.equal(historicalMixed.version, 1); assert.equal(historicalMixed.branch.available, false); assert.equal(historicalMixed.totalEstimatedAmount, first.totalEstimatedAmount);
    assert.deepEqual(historicalMixed.items, first.items.map(item => ({ ...item, staff: { ...item.staff, name: 'TEST ONLY current renamed Staff' } })));
    assert.equal(JSON.stringify(historic).includes('PRIVATE STAFF BIO'), false);
    assert.ok(historic.items.find(row => row.id === bounded.id).items.length === 100);
    const detail = await json('/bookings/' + mixed.id); assert.equal(detail.contact.phone, '0000000000'); assert.equal(detail.items.length, 5); assert.ok(detail.items.every(item => 'priceFinalSnapshot' in item));
    assert.equal((await json('/bookings/' + mixed.id + '/history')).total, 2);
    const sameAll = await json('/bookings/mine?tab=all'); assert.equal(sameAll.total, 4); assert.ok(sameAll.items.every(row => row.status === 'CANCELLED'));
    assert.deepEqual(await state(), before, 'Display reads must not expire/mutate/emit history, audit, violations or outbox');
  } finally { await app.close(); }
});
