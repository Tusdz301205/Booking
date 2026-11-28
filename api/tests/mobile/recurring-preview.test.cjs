const { test } = require('node:test'), assert = require('node:assert/strict'), { randomUUID } = require('node:crypto');
const { setup } = require('./recurring-preview-fixture.cjs'), { session } = require('./booking-create-harness.cjs');
const plain = value => JSON.parse(JSON.stringify(value)), error = status => value => value.name === 'ApiError' && value.status === status;
const settle = () => new Promise(resolve => setImmediate(resolve));
test('canonical HCMC calendar handles month clamp then recovery, leap centuries, weekly/biweekly year boundary and endDate inclusive without truncation', () => {
  const h = setup(), input = { frequency: 'MONTHLY', startDate: '2028-01-31', preferredTime: '00:00', occurrenceCount: 3, endDate: '2028-03-31' };
  assert.deepEqual(Array.from(h.calendar(input).starts), ['2028-01-30T17:00:00.000Z', '2028-02-28T17:00:00.000Z', '2028-03-30T17:00:00.000Z']);
  assert.equal(h.calendar({ ...input, startDate: '2100-01-31', endDate: '2100-03-31' }).starts[1], '2100-02-27T17:00:00.000Z');
  assert.equal(h.calendar({ ...input, frequency: 'WEEKLY', startDate: '2027-12-25', preferredTime: '23:59', endDate: undefined }).starts[2], '2028-01-08T16:59:00.000Z');
  assert.equal(h.calendar({ ...input, frequency: 'BIWEEKLY', startDate: '2027-12-25', endDate: undefined }).starts[2], '2028-01-21T17:00:00.000Z');
  assert.equal(h.calendar({ ...input, startDate: '2028-02-29', occurrenceCount: 12, endDate: undefined }).starts.length, 12);
  for (const patch of [{ endDate: '2028-03-30' }, { startDate: '2028-02-30' }, { preferredTime: '24:00' }, { preferredTime: '9:00' }, { frequency: 'DAILY' }, { occurrenceCount: 13 }, { occurrenceCount: 0 }, { occurrenceCount: '3' }, { endDate: null }, { startDate: '9999-12-31', occurrenceCount: 2, endDate: undefined }]) assert.throws(() => h.calendar({ ...input, ...patch }), error(400));
});
test('strict canonical recipe preserves order/Variant/Combo quantities, pins SAME_STAFF and rejects retired fields or conflicting resource modes before I/O', async () => {
  const h = setup(), input = { ...h.input, selections: [{ comboId: h.comboId, quantity: 2 }, { serviceId: h.serviceId, variantId: h.variantId, quantity: 3 }], staffMode: 'SAME_STAFF', staffId: h.staffId.toUpperCase() };
  const canonical = h.contract.recurringPreviewInput(input); assert.equal(canonical.staffId, h.staffId); assert.equal(canonical.selections[0].comboId, h.comboId); assert.ok(canonical.selections.every(row => row.staffId === h.staffId)); assert.ok(Object.isFrozen(canonical.selections[0])); input.selections[0].quantity = 99; assert.equal(canonical.selections[0].quantity, 2);
  for (const patch of [{ skipConflicts: true }, { customerId: randomUUID() }, { contact: {} }, { totalEstimatedAmount: '0' }, { staffMode: 'SAME_STAFF' }, { staffMode: 'ANY_AVAILABLE', staffId: h.staffId }, { staffMode: 'ANY_AVAILABLE', selections: [{ serviceId: h.serviceId, quantity: 1, staffId: h.staffId }] }, { staffMode: 'SAME_STAFF', staffId: h.staffId, selections: [{ serviceId: h.serviceId, quantity: 1, staffId: randomUUID() }] }]) await assert.rejects(h.api.preview({ ...h.input, ...patch }, h.businessId), error(400));
  assert.equal(h.calls.length, 0);
});
test('one private currentCustomer POST returns minimal deeply frozen complete preview without credentials/key/Customer selector or private fields', async () => {
  const h = setup(), controller = new AbortController(), pending = h.api.preview(h.input, h.businessId, undefined, { signal: controller.signal }), call = h.calls[0];
  assert.equal(call.url, 'https://mobile-test.invalid/api/v1/recurring/preview'); assert.equal(call.init.method, 'POST'); assert.equal(call.init.credentials, 'omit'); assert.equal(call.init.signal, controller.signal); assert.equal(call.init.headers.get('Authorization'), 'Bearer TEST ONLY ACCESS'); for (const key of ['Cookie', 'Idempotency-Key']) assert.equal(call.init.headers.has(key), false);
  assert.deepEqual(JSON.parse(call.init.body), h.input); h.input.occurrenceCount = 1; const request = JSON.parse(call.init.body), body = h.page(request); body.privateSecret = 'PRIVATE'; body.customerPolicy.customerId = randomUUID(); body.occurrences[0].privateReason = 'PRIVATE'; h.reply(0, body); const result = await pending;
  assert.equal(result.occurrences.length, 3); assert.equal(result.occurrences[0].quote.totalEstimatedAmount, '90.00'); assert.equal(JSON.stringify(result).includes('PRIVATE'), false); assert.equal('customerId' in result.customerPolicy, false);
  for (const value of [result, result.customerPolicy, result.blockingReasons, result.occurrences, result.occurrences[0], result.occurrences[0].quote, result.occurrences[0].quote.items[0], result.occurrences[0].assignments[0]]) assert.ok(Object.isFrozen(value)); assert.equal(h.calls.length, 1);
});
test('one conflict retains every occurrence/price and exact reason without assignments or partial-success permission', () => {
  const h = setup(), body = h.page(); body.occurrences[1] = { ...body.occurrences[1], available: false, reasonCode: 'STAFF_UNAVAILABLE', assignments: [] }; body.canCreate = false;
  const result = h.contract.recurringPreview(body, h.contract.recurringPreviewInput(h.input), h.businessId); assert.equal(result.occurrences.length, 3); assert.deepEqual(Array.from(result.occurrences, item => item.available), [true, false, true]); assert.equal(result.occurrences[1].quote.items.length, 1); assert.equal(result.occurrences[1].assignments.length, 0); assert.equal(result.canCreate, false); assert.equal(result.reservation, false);
  body.canCreate = true; assert.throws(() => h.contract.recurringPreview(body, h.input, h.businessId), error(502));
});
test('warning/active restriction/caps stay explicit blockers, acknowledgment cannot silently make server canCreate true or score alone activate restriction', () => {
  const h = setup(); for (const [score, restriction, reasons] of [[3, null, ['WARNING_ACKNOWLEDGMENT_REQUIRED']], [0, { active: true, startsAt: '2061-12-31T00:00:00.000Z', endsAt: '2062-01-30T00:00:00.000Z' }, ['CUSTOMER_RESTRICTED']], [4, null, ['FUTURE_BOOKING_LIMIT', 'PENDING_BOOKING_LIMIT']]]) {
    const body = { ...h.page(), customerPolicy: h.policy(score, restriction), blockingReasons: reasons, canCreate: false }; const result = h.contract.recurringPreview(body, h.input, h.businessId); assert.equal(result.canCreate, false); assert.deepEqual(Array.from(result.blockingReasons), reasons); assert.equal(result.customerPolicy.selfBookingAllowed, !restriction?.active);
    assert.throws(() => h.contract.recurringPreview({ ...body, canCreate: true }, h.input, h.businessId), error(502));
    if (score === 3 || restriction?.active) assert.throws(() => h.contract.recurringPreview({ ...body, blockingReasons: [], canCreate: true }, h.input, h.businessId), error(502));
    else assert.equal(h.contract.recurringPreview({ ...body, blockingReasons: [], canCreate: true }, h.input, h.businessId).customerPolicy.selfBookingAllowed, true);
  }
});
test('Branch and Business echoes reject cross-scope409; wrong calendar/ordinal/count/policy/times/amounts/blockers cannot publish successful data', () => {
  const h = setup(), parse = body => h.contract.recurringPreview(body, h.input, h.businessId);
  assert.throws(() => parse({ ...h.page(), branchId: randomUUID() }), error(409)); const wrong = h.page(); wrong.customerPolicy.businessId = randomUUID(); assert.throws(() => parse(wrong), error(409));
  for (const mutate of [b => { b.policy = 'PARTIAL'; }, b => { b.reservation = true; }, b => { b.timezone = 'UTC'; }, b => { b.frequency = 'WEEKLY'; }, b => { b.occurrences.pop(); }, b => { b.occurrences[1].ordinal = 0; }, b => { b.occurrences[0].startAt = b.occurrences[1].startAt; }, b => { b.occurrences[0].endAt = b.occurrences[0].startAt; }, b => { b.occurrences[0].totalEstimatedAmount = '0.00'; }, b => { b.blockingReasons = ['UNKNOWN']; }, b => { b.blockingReasons = ['FUTURE_BOOKING_LIMIT', 'FUTURE_BOOKING_LIMIT']; }, b => { b.customerPolicy.acknowledgmentRequired = true; }]) { const body = h.page(); mutate(body); assert.throws(() => parse(body), error(502)); }
});
test('ordered Variant/Combo unit totals and per-unit assignment correlation preserve requested Staff; malformed timeline cannot substitute catalogue identities', () => {
  const h = setup(), input = { ...h.input, staffMode: 'SAME_STAFF', staffId: h.staffId, selections: [{ serviceId: h.serviceId, variantId: h.variantId, quantity: 2 }, { comboId: h.comboId, quantity: 1 }] }, canonical = h.contract.recurringPreviewInput(input), body = h.page(input), result = h.contract.recurringPreview(body, canonical, h.businessId);
  assert.equal(result.occurrences[0].quote.items.length, 4); assert.equal(result.occurrences[0].quote.totalEstimatedAmount, '330.00'); assert.ok(result.occurrences.every(row => row.assignments.every(item => item.staffId === h.staffId)));
  for (const mutate of [b => { b.occurrences[0].assignments[0].staffId = randomUUID(); }, b => { b.occurrences[0].assignments[1].unitOrdinal = 0; }, b => { b.occurrences[0].assignments[0].end = b.occurrences[0].endAt; }, b => { b.occurrences[0].assignments.pop(); }]) { const bad = plain(body); mutate(bad); assert.throws(() => h.contract.recurringPreview(bad, canonical, h.businessId), value => [409, 502].includes(value.status)); }
});
test('Guest, stale lease, changed identity and expired grant cannot dispatch or publish private preview; held errors cannot poison another Customer', async () => {
  const guest = setup({ guest: true }); await assert.rejects(guest.api.preview(guest.input, guest.businessId), error(403)); assert.equal(guest.calls.length, 0);
  for (const status of [200, 429, 503]) { const h = setup(), pending = h.api.preview(h.input, h.businessId); h.client.replaceApiSession(session()); h.reply(0, status === 200 ? h.page() : {}, status); await assert.rejects(pending, value => value.name === 'SessionChangedError'); assert.equal(h.calls.length, 1); }
  const h = setup(), current = h.client.getApiSession(); h.client.replaceApiSession({ ...current, scopes: [{ ...current.scopes[0], expiresAt: new Date(h.now + 1000).toISOString() }] }); const pending = h.api.preview(h.input, h.businessId); h.advance(1000); h.reply(0, h.page()); await assert.rejects(pending, error(403));
});
test('captured abort fences dispatch and late success/errors even when transport ignores Signal', async () => {
  for (const status of [200, 429, 503]) { const h = setup(), controller = new AbortController(); if (status === 200) { controller.abort(); await assert.rejects(h.api.preview(h.input, h.businessId, undefined, { signal: controller.signal }), error(0)); assert.equal(h.calls.length, 0); }
    const next = new AbortController(), pending = h.api.preview(h.input, h.businessId, undefined, { signal: next.signal }); next.abort(); h.reply(0, status === 200 ? h.page() : {}, status, { 'Retry-After': '60' }); await assert.rejects(pending, error(0)); assert.equal(h.calls.length, 1);
  }
});
test('current404/429/network/parser errors remain errors and central401 retries only captured Customer/recipe once', async () => {
  for (const status of [404, 429, 503]) { const h = setup(), pending = h.api.preview(h.input, h.businessId); h.reply(0, { message: 'TEST ONLY failure' }, status, { 'Retry-After': '2' }); await assert.rejects(pending, value => value.status === status && value.retryAfterMs === 2000); assert.equal(h.calls.length, 1); }
  const h = setup(), pending = h.api.preview(h.input, h.businessId); h.calls[0].reject(Error('PRIVATE network')); await assert.rejects(pending, error(0));
  const broken = setup(), malformed = broken.api.preview(broken.input, broken.businessId); broken.reply(0, {}); await assert.rejects(malformed, error(502));
  const refreshed = setup(); let refreshes = 0; refreshed.client.setApiRefreshHandler(async current => { refreshes++; return { ...current, accessToken: 'TEST ONLY NEW ACCESS' }; }); const work = refreshed.api.preview(refreshed.input, refreshed.businessId); refreshed.reply(0, {}, 401); await settle();
  assert.equal(refreshes, 1); assert.equal(refreshed.calls.length, 2); assert.equal(refreshed.calls[0].init.body, refreshed.calls[1].init.body); assert.equal(refreshed.calls[1].init.headers.get('Authorization'), 'Bearer TEST ONLY NEW ACCESS'); refreshed.reply(1, refreshed.page()); await work;
});
test('one recurring response cannot change Combo recipe or current price snapshot between occurrences despite internally valid per-row totals/assignments', () => {
  const h = setup(), input = { ...h.input, selections: [{ comboId: h.comboId, quantity: 1 }] }, canonical = h.contract.recurringPreviewInput(input);
  for (const change of [row => { const replacement = randomUUID(); row.items.forEach(item => { item.serviceId = replacement; }); }, row => { row.items.forEach(item => { item.priceFinalSnapshot = '74.00'; item.discountSnapshot = '26.00'; }); row.totalEstimatedAmount = '148.00'; row.totalDiscountAmount = '52.00'; }]) {
    const body = plain(h.page(input)); change(body.occurrences[1]); assert.notDeepEqual(body.occurrences[0].items, body.occurrences[1].items); assert.throws(() => h.contract.recurringPreview(body, canonical, h.businessId), error(502));
  }
});
