const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { randomUUID } = require('node:crypto');
const { setup } = require('./booking-create-harness.cjs');
const root = path.resolve(__dirname, '../..'), base = 'http://127.0.0.1:3000/api/v1';
let completed = false, cleanup = async () => {};
process.once('beforeExit', () => { if (!completed) { process.stderr.write('Incomplete P06-T078 live acceptance\n'); process.exitCode = 1; } });
(async () => {
  const env = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/web-browser-fixture.json'), 'utf8')); assert.ok(env.scope.includes('mvp48_api_preview_20261016a'));
  const fixture = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/public-browser-fixture.json'), 'utf8')), requests = [], results = [], created = [], accounts = [];
  let dropNextCreate = false, lostReceipt, currentCommand = null;
  const transport = async (url, init) => {
    assert.ok(url.startsWith(base + '/')); assert.equal(init.credentials, 'omit'); assert.equal(init.headers.has('Cookie'), false);
    const parsed = new URL(url), route = parsed.pathname.replace('/api/v1', ''), method = init.method ?? 'GET';
    const response = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(15000) }), body = await response.text();
    const row = { path: route, query: parsed.search, method, status: response.status, bearer: init.headers.has('Authorization'), droppedAfterActualCommit: false };
    if (route === '/bookings' && method === 'POST') {
      assert.equal(init.headers.get('Idempotency-Key'), currentCommand.key); assert.equal(init.body, JSON.stringify(currentCommand.input));
      row.command = created.length === 0 ? 'first' : currentCommand.input.startAt === created[0].attempt.input.startAt ? 'first-slot' : 'second-slot';
      if (response.status === 201) {
        const actual = JSON.parse(body); if (!created.some(value => value.receipt.id === actual.id)) created.push({ receipt: actual, attempt: currentCommand, owner: h.client.getApiSession() });
        if (dropNextCreate) { dropNextCreate = false; lostReceipt = actual; row.droppedAfterActualCommit = true; requests.push(row); throw Error('TEST ONLY dropped actual committed receipt'); }
      }
    }
    requests.push(row); return new Response(body, { status: response.status, headers: response.headers });
  };
  // Actual API/contract, controlled native UUID port uses Node CSPRNG in this
  // headless runner. Installed Expo WebCrypto execution is separately tested.
  const h = setup({ guest: true, base, transport }), { api, client, auth } = h;
  const pass = scenario => { results.push({ scenario, status: 'PASS' }); process.stdout.write('PASS ' + scenario + '\n'); };
  const account = async tag => {
    const email = 'test-only-create-' + tag + '-' + randomUUID() + '@example.invalid', password = 'TEST ONLY ' + randomUUID();
    await auth.register('TEST ONLY Create ' + tag, email, password); const session = await auth.loadContext(await auth.login(email, password)); client.replaceApiSession(session);
    accounts.push({ email, password, session }); return session;
  };
  const submit = attempt => { currentCommand = attempt; return api.submit(attempt); };
  cleanup = async () => {
    for (const item of created) {
      client.replaceApiSession(item.owner);
      const detail = await client.apiRequest('/bookings/' + item.receipt.id, { method: 'GET' }, 'customer.booking');
      if (detail.status === 'PENDING' || detail.status === 'CONFIRMED') await client.apiRequest('/bookings/' + detail.id + '/cancel', { method: 'POST', body: JSON.stringify({ expectedVersion: detail.version, reason: 'TEST ONLY create adapter fixture cleanup' }) }, 'customer.booking');
    }
    for (const item of accounts) { client.replaceApiSession(item.session); await auth.logout(item.session); client.clearApiSession(); }
  };
  const a = await account('A'), selections = [
    { serviceId: fixture.services[0].id, quantity: 1, staffId: fixture.staff[0].id },
    { serviceId: fixture.services[0].id, variantId: fixture.variants[0].id, quantity: 2, staffId: fixture.staff[0].id },
    { comboId: fixture.combo.id, quantity: 1, staffId: fixture.staff[0].id },
  ];
  let slots;
  for (let day = 14; day < 18 && !slots; day++) {
    const date = new Date(Date.now() + day * 86400000 + 7 * 3600000).toISOString().slice(0, 10);
    const response = await client.publicRequest('/bookings/available-slots', { method: 'POST', body: JSON.stringify({ branchId: fixture.branchId, date, selections }) });
    if (response.slots.length > 1) slots = response.slots;
  }
  assert.ok(slots?.length > 1, 'Two actual free slots required');
  const input = { branchId: fixture.branchId, startAt: slots[0].start, selections, contact: { name: ' TEST ONLY Create customer ', phone: '0000000000' }, note: ' TEST ONLY immutable attempt ' };
  const first = api.prepare(input); input.note = 'MUTATED caller note'; input.selections[1].quantity = 1;
  let count = requests.length; const booked = await submit(first); assert.equal(requests.length, count + 1); assert.equal(created.length, 1); assert.equal(booked.resultVersion, 1); assert.equal('status' in booked, false);
  const detail = await client.apiRequest('/bookings/' + booked.id, { method: 'GET' }, 'customer.booking');
  assert.equal(detail.items.length, 5); assert.equal(detail.note, 'TEST ONLY immutable attempt'); assert.equal(detail.status, 'PENDING');
  assert.equal(detail.items.filter(item => item.variantId === fixture.variants[0].id).length, 2); assert.equal(detail.items.filter(item => item.comboId === fixture.combo.id).length, 2);
  assert.ok(detail.items.every(item => item.serviceNameSnapshot === fixture.services[0].name));
  pass('Actual create captures mixed Service/Variant quantity2/Combo input and contact; caller mutations cannot change the five purchased units, note, receipt or server-owned PENDING state');

  count = requests.length; assert.deepEqual(JSON.parse(JSON.stringify(await submit(first))), JSON.parse(JSON.stringify(booked))); assert.equal(requests.length, count + 1); assert.equal(created.length, 1);
  pass('Actual successful command replays same receipt in one POST with byte-identical body and Idempotency-Key, without new catalogue/price/slot reads');

  const b = await account('B'); count = requests.length; await assert.rejects(submit(first), error => error.status === 401 && error.outcome === 'NOT_SENT'); assert.equal(requests.length, count);
  const conflict = api.prepare(first.input); await assert.rejects(submit(conflict), error => error.status === 409 && error.outcome === 'REJECTED'); assert.equal(created.length, 1);
  pass('Different actual Customer cannot dispatch A attempt; its own fresh command for the occupied requested Staff interval receives actual409 and creates no second receipt');

  client.replaceApiSession(a); const second = api.prepare({ ...first.input, startAt: slots[1].start }); dropNextCreate = true; count = requests.length;
  await assert.rejects(submit(second), error => error.status === 0 && error.outcome === 'UNKNOWN'); assert.equal(requests.length, count + 1); assert.ok(lostReceipt?.id); assert.equal(created.length, 2);
  const committed = await client.apiRequest('/bookings/' + lostReceipt.id, { method: 'GET' }, 'customer.booking'); assert.equal(committed.id, lostReceipt.id); assert.equal(committed.items.length, 5); assert.equal(committed.status, 'PENDING');
  pass('Real server committed the second Booking and returned201 before the controlled port dropped its buffered response; Mobile reports UNKNOWN while actual purchased detail proves commit');

  client.replaceApiSession(b); count = requests.length; await assert.rejects(submit(second), error => error.outcome === 'UNKNOWN'); assert.equal(requests.length, count);
  const renewed = await auth.loadContext(await auth.login(accounts[0].email, accounts[0].password)); client.replaceApiSession(renewed); accounts.push({ session: renewed });
  count = requests.length; const recovered = await submit(second); assert.equal(recovered.id, lostReceipt.id); assert.equal(requests.length, count + 1); assert.equal(created.length, 2);
  const mine = await client.apiRequest('/bookings/mine?tab=upcoming&page=1&limit=20', { method: 'GET' }, 'customer.booking'); assert.equal(mine.total, 2); assert.deepEqual(new Set(mine.items.map(item => item.id)), new Set([booked.id, recovered.id]));
  pass('Unknown attempt remains bound to Customer A across account replacement; fresh real A login retries the same key/body and returns the committed ID, own bounded list proves exactly two bookings');

  // Cancel changes the aggregate version/status, while the command receipt
  // remains the original resultVersion. Replay must not manufacture a new one.
  for (const item of created) {
    const own = await client.apiRequest('/bookings/' + item.receipt.id, { method: 'GET' }, 'customer.booking');
    await client.apiRequest('/bookings/' + own.id + '/cancel', { method: 'POST', body: JSON.stringify({ expectedVersion: own.version, reason: 'TEST ONLY create adapter cleanup' }) }, 'customer.booking');
  }
  const cancelled = await client.apiRequest('/bookings/' + booked.id, { method: 'GET' }, 'customer.booking'); assert.equal(cancelled.status, 'CANCELLED'); assert.ok(cancelled.version > detail.version);
  count = requests.length; assert.deepEqual(JSON.parse(JSON.stringify(await submit(first))), JSON.parse(JSON.stringify(booked))); assert.equal(requests.length, count + 1);
  const remaining = await client.apiRequest('/bookings/mine?tab=upcoming&page=1&limit=20', { method: 'GET' }, 'customer.booking'); assert.equal(remaining.total, 0);
  pass('Both synthetic bookings cancel through actual Customer policy; replay after real aggregate status/version change still returns original receipt and creates no new active booking');

  for (const item of accounts) { client.replaceApiSession(item.session); await auth.logout(item.session); client.clearApiSession(); }
  cleanup = async () => {}; const finalCount = requests.length; assert.throws(() => api.prepare(first.input), error => error.outcome === 'NOT_SENT'); assert.equal(requests.length, finalCount);
  pass('All three test-created Customer sessions log out through Auth API; Guest cannot prepare another create and no automatic new command runs');
  const evidence = { task: 'P06-T078', status: 'PASS', createdAt: new Date().toISOString(), scope: 'Actual Mobile immutableBookingCreate API/contract over dedicated NEW preview HTTP/PostgreSQL with two synthetic Customers, mixed purchased units, one genuinely committed dropped response and Customer cancel cleanup',
    observed: { createdBookings: created.length, unitsPerBooking: detail.items.length, createPosts: requests.filter(item => item.path === '/bookings' && item.method === 'POST').length, droppedCommittedResponses: requests.filter(item => item.droppedAfterActualCommit).length, finalUpcomingTotal: remaining.total, preparedKeys: h.keys }, results, requests,
    limits: ['Headless native UUID port is controlled Node CSPRNG; installed Expo Web randomUUID with real WebCrypto independently executed offline, no native device CSPRNG/build acceptance.',
      'Real postcommit response is buffered and dropped by controlled transport; no uncontrolled network fault injected. Same-key replay/actual IDs/purchased units/self-list prove no duplicate in these cases, not every possible crash/race.',
      'Actual post-cancel aggregate version/status change demonstrates receipt replay before mutable validation; no live catalogue or policy mutation claimed.',
      'Prepare/submit API and module lifetime only; originalBooking screen/controller/unknown edit-lock/navigation/process-restart persistence/Root/native/fullHUIT remain pending.',
      'Synthetic Auth accounts/sessions and two Booking aggregates created; bookings cancelled and all three sessions logged out through authorized APIs. No deletion/violation/restriction/catalog/Backend/schema/migration/OLD/Web/native/push/PR changes.'] };
  fs.writeFileSync(path.join(root, '.local/mvp48/mobile-booking-create-http-result.json'), JSON.stringify(evidence, null, 2) + '\n'); completed = true;
  process.stdout.write(JSON.stringify({ task: evidence.task, status: evidence.status, scenarios: results.length, requests: requests.length, observed: evidence.observed }) + '\n');
})().catch(async error => { try { await cleanup(); } catch (failure) { process.stderr.write('Synthetic cleanup failed: ' + failure.message + '\n'); } completed = true; process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
