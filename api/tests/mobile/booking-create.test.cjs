const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { createRequire } = require('node:module'), { webcrypto, randomUUID } = require('node:crypto');
const { setup, session, input, receipt } = require('./booking-create-harness.cjs');
const plain = value => JSON.parse(JSON.stringify(value)), tick = () => new Promise(resolve => setImmediate(resolve));
const rejection = (status, outcome) => error => error.name === 'BookingCreateError' && error.status === status && error.outcome === outcome;
test('prepare captures currentCustomer, one securekey and deeply frozen canonical orderedService-Variant-Combo contact/note/ack without I/O', () => {
  const h = setup(), body = input(); body.selections.push({ serviceId: randomUUID(), variantId: randomUUID(), quantity: 2, staffId: randomUUID() }, { comboId: randomUUID(), quantity: 2 });
  body.contact.email = ' TEST@EXAMPLE.INVALID '; body.contact.address = ' TEST ONLY address '; body.contact.name = ' A\u0301nh '; body.note = ' note '; body.violationAcknowledged = false;
  const attempt = h.api.prepare(body); assert.equal(h.keys, 1); assert.equal(h.calls.length, 0); assert.match(attempt.key, /^mobile-booking-[\da-f-]{36}$/); assert.equal(attempt.ownerUserId, h.client.getApiSession().user.id);
  assert.equal(attempt.input.startAt, '2062-01-02T02:00:00.000Z'); assert.equal(attempt.input.contact.name, 'Ánh'); assert.equal(attempt.input.contact.phone, '+84901234567'); assert.equal(attempt.input.contact.email, 'test@example.invalid'); assert.equal(attempt.input.note, 'note');
  assert.equal(attempt.input.selections[1].variantId, body.selections[1].variantId); assert.equal(attempt.input.selections[2].comboId, body.selections[2].comboId); assert.equal(attempt.input.violationAcknowledged, false);
  for (const value of [attempt, attempt.input, attempt.input.contact, attempt.input.selections, ...attempt.input.selections]) assert.equal(Object.isFrozen(value), true);
  body.selections[0].quantity = 99; body.contact.phone = '00000000'; assert.equal(attempt.input.selections[0].quantity, 1); assert.equal(attempt.input.contact.phone, '+84901234567');
});
test('invalid legacy fields/resources/contact/ack/time do not mint keys or send commands; optionalack omission remains distinct', () => {
  const h = setup(), valid = input(), bad = [null, [], {}, { ...valid, serviceIds: [randomUUID()] }, { ...valid, voucherCode: 'OLD' }, { ...valid, totalEstimatedAmount: '0' }, { ...valid, contact: { ...valid.contact, private: true } },
    { ...valid, contact: { ...valid.contact, name: 'x' } }, { ...valid, contact: { ...valid.contact, phone: '123' } }, { ...valid, contact: { ...valid.contact, email: 'bad' } }, { ...valid, note: 'x'.repeat(1001) }];
  for (const value of [null, 'true', 1]) bad.push({ ...valid, violationAcknowledged: value });
  for (const startAt of ['2062-02-30T09:00:00+07:00', '2062-01-01', '2062-01-02T09:00:00', '2062-01-02T24:00:00Z', '2062-01-02T09:60:00Z', '2062-01-02T09:00:60Z', '2062-01-02T09:00:00+25:00']) bad.push({ ...valid, startAt });
  for (const selections of [[], [{ serviceId: randomUUID(), comboId: randomUUID(), quantity: 1 }], [{ comboId: randomUUID(), variantId: randomUUID(), quantity: 1 }], [{ serviceId: 'bad', quantity: 1 }], [{ serviceId: randomUUID(), quantity: 101 }]]) bad.push({ ...valid, selections });
  for (const body of bad) assert.throws(() => h.api.prepare(body), rejection(400, 'NOT_SENT'));
  assert.equal(h.keys, 0); assert.equal(h.calls.length, 0); const attempt = h.api.prepare(valid); assert.equal('violationAcknowledged' in attempt.input, false); assert.equal(attempt.input.note, null); assert.equal(attempt.input.contact.email, null);
});
test('secureUUID unavailable or invalid fails closed with no Math.random fallback; Guest cannot prepare', () => {
  // A random earlier group can also start with4; replacing the first '-4'
  // could leave the actual version nibble unchanged and generate a valid v4.
  for (const crypto of [() => { throw Error('PRIVATE crypto unavailable'); }, () => 'bad', () => '00000000-4000-1000-8000-000000000001']) {
    const h = setup({ crypto }); assert.throws(() => h.api.prepare(input()), rejection(0, 'NOT_SENT')); assert.equal(h.calls.length, 0); assert.equal(h.keys, 1);
  }
  const h = setup({ guest: true }); assert.throws(() => h.api.prepare(input()), rejection(403, 'NOT_SENT')); assert.equal(h.keys, 0);
});
test('actual installedExpoWeb randomUUID delegates to real WebCrypto, producing1024uniquev4 keys and throws when platformcrypto unavailable', () => {
  const req = createRequire(path.join(require('./source-harness.cjs').mobileRoot, 'package.json')), ts = req('typescript'), cache = new Map();
  const context = vm.createContext({ crypto: webcrypto, Error, Uint8Array });
  function module(file) {
    if (cache.has(file)) return cache.get(file).exports;
    const value = { exports: {} }; cache.set(file, value);
    const built = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
    vm.runInContext('(function(require,module,exports){' + built.outputText + '\n})', context)((name) => name === 'expo-modules-core' ? { CodedError: Error } : module(path.resolve(path.dirname(file), name + '.ts')), value, value.exports); return value.exports;
  }
  const crypto = module(path.join(require('./source-harness.cjs').mobileRoot, 'node_modules/expo-crypto/src/ExpoCrypto.web.ts')).default, values = Array.from({ length: 1024 }, () => crypto.randomUUID());
  assert.equal(new Set(values).size, 1024); assert.ok(values.every(value => /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/.test(value))); context.crypto = {}; assert.throws(() => crypto.randomUUID());
});
test('submit uses only registered immutableattempt with Customerbearer/body+key; minimalactualreceipt does not invent Booking status or price', async () => {
  const h = setup(), attempt = h.api.prepare(input());
  for (const forged of [undefined, null, {}, { ...attempt }, { ...attempt, key: 'test-forged-key-0000' }]) await assert.rejects(h.api.submit(forged), rejection(400, 'NOT_SENT'));
  assert.equal(h.calls.length, 0); const pending = h.api.submit(attempt), request = h.calls[0], response = receipt();
  assert.equal(request.init.method, 'POST'); assert.equal(new URL(request.url).pathname, '/api/v1/bookings'); assert.equal(request.init.headers.get('Idempotency-Key'), attempt.key); assert.equal(request.init.headers.get('Authorization'), 'Bearer TEST ONLY ACCESS'); assert.equal(request.init.credentials, 'omit'); assert.equal(request.init.headers.has('Cookie'), false); assert.deepEqual(JSON.parse(request.init.body), plain(attempt.input));
  h.reply(0, { ...response, contact: 'PRIVATE', status: 'COMPLETED', totalEstimatedAmount: '0' }); const result = await pending; assert.deepEqual(plain(result), response); assert.equal(Object.isFrozen(result), true); assert.equal(h.keys, 1);
});
test('dropped response keeps UNKNOWN and same attempt retries byteidentical body/key without current-price/policy/slot guards or new key', async () => {
  const h = setup(), proof = 'b'.repeat(64), attempt = h.api.prepare({ ...input(), bookingQuote: proof }); assert.equal(attempt.input.bookingQuote, proof); let pending = h.api.submit(attempt); assert.equal(JSON.parse(h.calls[0].init.body).bookingQuote, proof); h.calls[0].reject(Error('PRIVATE lost after commit')); await assert.rejects(pending, rejection(0, 'UNKNOWN'));
  pending = h.api.submit(attempt); assert.equal(h.calls[1].init.body, h.calls[0].init.body); assert.equal(h.calls[1].init.headers.get('Idempotency-Key'), h.calls[0].init.headers.get('Idempotency-Key')); const result = receipt(); h.reply(1, result); assert.deepEqual(plain(await pending), result); assert.equal(h.keys, 1); assert.equal(h.calls.length, 2);
});
test('same Customer reauthentication can replay original key; a different Customer or Guest cannot send the retained attempt', async () => {
  const h = setup(), original = h.client.getApiSession(), attempt = h.api.prepare(input()); h.client.replaceApiSession(session());
  await assert.rejects(h.api.submit(attempt), rejection(401, 'NOT_SENT')); assert.equal(h.calls.length, 0);
  h.client.clearApiSession(); await assert.rejects(h.api.submit(attempt), rejection(403, 'NOT_SENT'));
  h.client.replaceApiSession({ ...session(), user: original.user }); const pending = h.api.submit(attempt); h.reply(0, receipt()); await pending; assert.equal(h.keys, 1);
});
test('changed identity across heldsuccess or held4xx is UNKNOWN and cannot expose another Customer receipt/error details', async () => {
  for (const status of [201, 403, 409, 429, 503]) {
    const h = setup(), attempt = h.api.prepare(input()), pending = h.api.submit(attempt); h.client.replaceApiSession(session()); h.reply(0, status === 201 ? receipt() : { message: 'PRIVATE stale error' }, status);
    await assert.rejects(pending, error => rejection(401, 'UNKNOWN')(error) && !error.message.includes('PRIVATE')); assert.equal(h.calls.length, 1);
    await assert.rejects(h.api.submit(attempt), rejection(401, 'UNKNOWN')); assert.equal(h.calls.length, 1);
  }
});
test('pre-dispatch abort isNOT_SENT, post-dispatch abort isUNKNOWN, Signal capturedonce and no automaticnew command', async () => {
  const h = setup(), attempt = h.api.prepare(input()), already = new AbortController(); already.abort(); await assert.rejects(h.api.submit(attempt, { signal: already.signal }), rejection(0, 'NOT_SENT')); assert.equal(h.calls.length, 0);
  const controller = new AbortController(), replacement = new AbortController(), options = { signal: controller.signal }, pending = h.api.submit(attempt, options); options.signal = replacement.signal; replacement.abort(); controller.abort(); h.reply(0, receipt()); await assert.rejects(pending, rejection(0, 'UNKNOWN')); assert.equal(h.calls[0].init.signal, controller.signal);
  await assert.rejects(h.api.submit(attempt, { signal: already.signal }), rejection(0, 'UNKNOWN')); assert.equal(h.calls.length, 1);
});
test('validHTTP4xx rejects only currentknown attempt; onceUNKNOWN later4xx preservesUNKNOWN until validreceipt, carryingRetryAfter', async () => {
  for (const status of [400, 403, 404, 409, 422, 429]) {
    const h = setup(), attempt = h.api.prepare(input()); let pending = h.api.submit(attempt); h.reply(0, { message: 'TEST ONLY rejected' }, status, { 'Retry-After': '2' }); await assert.rejects(pending, error => rejection(status, 'REJECTED')(error) && error.retryAfterMs === 2000);
    pending = h.api.submit(attempt); h.calls[1].reject(Error('TEST ONLY lost')); await assert.rejects(pending, rejection(0, 'UNKNOWN'));
    pending = h.api.submit(attempt); h.reply(2, {}, status); await assert.rejects(pending, rejection(status, 'UNKNOWN')); assert.equal(h.keys, 1);
    pending = h.api.submit(attempt); h.reply(3, receipt()); await pending;
  }
});
test('server5xx and malformed2xx receipts areUNKNOWN with no synthetic receipt, retry or key replacement', async () => {
  for (const [status, value] of [[503, { message: 'PRIVATE' }], [201, {}], [201, { ...receipt(), bookingCode: 'OLD-123' }], [201, { ...receipt(), resultVersion: -1 }], [201, { ...receipt(), resultVersion: 0 }], [201, { ...receipt(), id: 'bad' }]]) {
    const h = setup(), attempt = h.api.prepare(input()), pending = h.api.submit(attempt); h.reply(0, value, status); await assert.rejects(pending, rejection(status === 201 ? 502 : 503, 'UNKNOWN')); assert.equal(h.calls.length, 1); assert.equal(h.keys, 1);
  }
});
test('central401 renewal replays same immutablebody+key once for sameCustomer, never re-prepares a new command', async () => {
  const h = setup(), attempt = h.api.prepare(input()); let refreshes = 0; h.client.setApiRefreshHandler(async current => { refreshes++; return { ...current, accessToken: 'TEST ONLY RENEWED' }; });
  const pending = h.api.submit(attempt); h.reply(0, {}, 401); await tick(); assert.equal(refreshes, 1); assert.equal(h.calls.length, 2); assert.equal(h.calls[1].init.body, h.calls[0].init.body); assert.equal(h.calls[1].init.headers.get('Idempotency-Key'), attempt.key); assert.equal(h.calls[1].init.headers.get('Authorization'), 'Bearer TEST ONLY RENEWED'); h.reply(1, receipt()); await pending; assert.equal(h.keys, 1);
});
test('local Customer grant expiry after actualdispatch isUNKNOWN even if post-success guard reports403; it cannot prove server rejection', async () => {
  let now = Date.now(); const h = setup({ now: () => now }), original = h.client.getApiSession();
  h.client.replaceApiSession({ ...original, scopes: [{ role: 'CUSTOMER', businessId: null, branchId: null, expiresAt: new Date(now + 1000).toISOString() }] });
  const attempt = h.api.prepare(input()), pending = h.api.submit(attempt); assert.equal(h.calls.length, 1); now += 1000;
  h.reply(0, receipt()); await assert.rejects(pending, rejection(403, 'UNKNOWN'));
  await assert.rejects(h.api.submit(attempt), rejection(403, 'UNKNOWN')); assert.equal(h.calls.length, 1);
});
