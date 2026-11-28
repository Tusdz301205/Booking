const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { randomUUID } = require('node:crypto');
const { setup } = require('./booking-checkout-harness.cjs');
const root = path.resolve(__dirname, '../..'), base = 'http://127.0.0.1:3000/api/v1';
let completed = false, release = () => {}, cleanup = async () => {};
process.once('beforeExit', () => { if (!completed) { process.stderr.write('Incomplete P06-T079 live acceptance\n'); process.exitCode = 1; } });
(async () => {
  const env = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/web-browser-fixture.json'), 'utf8')); assert.ok(env.scope.includes('mvp48_api_preview_20261016a'));
  const fixture = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/public-browser-fixture.json'), 'utf8')), requests = [], results = [], created = [], accounts = [], commandBodies = new Map();
  let holdNext = false, held, arrived, heldReceipt;
  const transport = async (url, init) => {
    assert.ok(url.startsWith(base + '/')); assert.equal(init.credentials, 'omit'); assert.equal(init.headers.has('Cookie'), false);
    const parsed = new URL(url), route = parsed.pathname.replace('/api/v1', ''), method = init.method ?? 'GET', hold = holdNext && route === '/bookings' && method === 'POST';
    if (hold) holdNext = false;
    if (route === '/bookings' && method === 'POST') {
      const key = init.headers.get('Idempotency-Key'); assert.ok(key?.startsWith('mobile-booking-'));
      if (commandBodies.has(key)) assert.equal(init.body, commandBodies.get(key)); else commandBodies.set(key, init.body);
    }
    const response = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(15000) }), body = await response.text();
    const item = { path: route, query: parsed.search, method, status: response.status, bearer: init.headers.has('Authorization'), actualBufferedCommittedBody: hold, droppedAfterRelease: false };
    requests.push(item);
    if (route === '/bookings' && method === 'POST' && response.status === 201) {
      const actual = JSON.parse(body); if (!created.some(value => value.receipt.id === actual.id)) created.push({ receipt: actual, owner: h.client.getApiSession() });
      if (hold) { heldReceipt = actual; arrived(); await held; item.droppedAfterRelease = true; throw Error('TEST ONLY dropped held actual committed response'); }
    }
    return new Response(body, { status: response.status, headers: response.headers });
  };
  const h = setup({ guest: true, realClock: true, base, transport }), { store, client, auth } = h;
  const pass = scenario => { results.push({ scenario, status: 'PASS' }); process.stdout.write('PASS ' + scenario + '\n'); }, tick = () => new Promise(resolve => setTimeout(resolve, 5));
  const account = async tag => {
    const email = 'test-only-checkout-' + tag + '-' + randomUUID() + '@example.invalid', password = 'TEST ONLY ' + randomUUID();
    await auth.register('TEST ONLY Checkout ' + tag, email, password); const session = await auth.loadContext(await auth.login(email, password)); client.replaceApiSession(session); accounts.push({ email, password, session }); return session;
  };
  cleanup = async () => {
    release(); store.stop();
    for (const item of created) {
      client.replaceApiSession(item.owner); const detail = await client.apiRequest('/bookings/' + item.receipt.id, { method: 'GET' }, 'customer.booking');
      if (['PENDING', 'CONFIRMED'].includes(detail.status)) await client.apiRequest('/bookings/' + detail.id + '/cancel', { method: 'POST', body: JSON.stringify({ expectedVersion: detail.version, reason: 'TEST ONLY checkout fixture cleanup' }) }, 'customer.booking');
    }
    for (const item of accounts) { client.replaceApiSession(item.session); await auth.logout(item.session); client.clearApiSession(); }
  };
  store.start(); const guest = store.bind(); await guest.confirm({}); assert.equal(requests.length, 0); assert.equal(h.keys, 0);
  const a = await account('A'), selections = [{ comboId: fixture.combo.id, quantity: 1, staffId: fixture.staff[0].id }, { serviceId: fixture.services[0].id, variantId: fixture.variants[0].id, quantity: 1, staffId: fixture.staff[0].id }];
  let slots;
  for (let day = 15; day < 19 && !slots; day++) {
    const date = new Date(Date.now() + day * 86400000 + 7 * 3600000).toISOString().slice(0, 10);
    const response = await client.publicRequest('/bookings/available-slots', { method: 'POST', body: JSON.stringify({ branchId: fixture.branchId, date, selections }) }); if (response.slots.length > 1) slots = response.slots;
  }
  assert.ok(slots?.length > 1); const input = { branchId: fixture.branchId, selections, startAt: slots[0].start, contact: { name: 'TEST ONLY Checkout Customer', phone: '0000000000' } };
  const firstActions = store.bind(); let nested, reentered = false;
  const off = store.subscribe(() => { if (store.getSnapshot().phase === 'SUBMITTING' && !reentered) { reentered = true; nested = firstActions.confirm(input); } });
  let count = requests.length; const first = firstActions.confirm(input); assert.equal(nested, first); assert.equal(firstActions.retry(), first); await first; off();
  const booked = store.getSnapshot().receipt; assert.equal(store.getSnapshot().phase, 'CREATED'); assert.ok(booked?.id); assert.equal(requests.length, count + 1); assert.equal(h.keys, 1);
  const purchased = await client.apiRequest('/bookings/' + booked.id, { method: 'GET' }, 'customer.booking'); assert.equal(purchased.items.length, 3); assert.ok(purchased.items.some(item => item.comboNameSnapshot === fixture.combo.name)); assert.ok(purchased.items.some(item => item.variantNameSnapshot === fixture.variants[0].name));
  pass('Actual checkout confirmation and observer reentry share one promise/key/createPOST; verified receipt and actual three purchased Combo/Variant units establish CREATED');

  count = requests.length; await firstActions.confirm({ ...input, startAt: slots[1].start }); await firstActions.retry(); assert.equal(requests.length, count); assert.equal(h.keys, 1); assert.equal(store.getSnapshot().receipt, booked);
  pass('CREATED receipt remains settled through repeated confirmation/retry and unrelated downstream failure; no list/catalogue/navigation side effect or second command is automatic');

  assert.equal(firstActions.reset(), true); holdNext = true; held = new Promise(resolve => { release = resolve; }); const gotBody = new Promise(resolve => { arrived = resolve; });
  const second = firstActions.confirm({ ...input, startAt: slots[1].start }); await gotBody; assert.ok(heldReceipt?.id); assert.equal(created.length, 2); assert.equal(store.getSnapshot().phase, 'SUBMITTING');
  store.stop(); await second; assert.equal(store.getSnapshot().phase, 'SUSPENDED'); assert.equal(store.getSnapshot().locked, true); assert.equal(store.getSnapshot().input, undefined);
  count = requests.length; store.start(); assert.equal(store.getSnapshot().phase, 'UNKNOWN'); assert.equal(store.bind().reset(), false); await store.bind().confirm(input); await firstActions.retry(); assert.equal(requests.length, count); assert.equal(h.keys, 2);
  release(); await tick(); assert.equal(store.getSnapshot().phase, 'UNKNOWN'); assert.equal(requests.length, count);
  pass('Real committed201 body is genuinely buffered then dropped after controller stop; logical completion masks data immediately and restart keeps UNKNOWN/newcommand-reset lock without automatic I/O');

  const oldOwner = store.bind(), b = await account('B'); count = requests.length; const hidden = store.getSnapshot(); assert.equal(hidden.phase, 'SUSPENDED'); assert.equal(hidden.input, undefined); assert.equal(hidden.receipt, undefined); assert.equal(hidden.error, null);
  await oldOwner.retry(); await store.bind().confirm(input); await store.bind().retry(); assert.equal(store.bind().reset(), false); assert.equal(requests.length, count);
  pass('Changing to real Customer B hides A command/receipt/error and blocks old or new callbacks from replacing or sending the unresolved A command');

  const other = setup({ guest: true, realClock: true, base, transport }); other.client.replaceApiSession(b); other.store.start(); await other.store.bind().confirm(input);
  assert.equal(other.store.getSnapshot().phase, 'REJECTED'); assert.equal(other.store.getSnapshot().error.status, 409); assert.equal(other.store.getSnapshot().locked, false); assert.equal(other.store.bind().reset(), true); other.store.stop(); assert.equal(created.length, 2);
  pass('Separate B checkout with its own immutable command receives actual Staff capacity409 as REJECTED and permits explicit reset; no Booking created for the conflict');

  const renewed = await auth.loadContext(await auth.login(accounts[0].email, accounts[0].password)); client.replaceApiSession(renewed); accounts.push({ session: renewed });
  assert.equal(store.getSnapshot().phase, 'UNKNOWN'); const current = store.bind(); count = requests.length; const recovery = current.retry(); assert.equal(current.retry(), recovery); await recovery;
  const recovered = store.getSnapshot().receipt; assert.equal(store.getSnapshot().phase, 'CREATED'); assert.equal(recovered.id, heldReceipt.id); assert.equal(requests.length, count + 1); assert.equal(h.keys, 2);
  const mine = await client.apiRequest('/bookings/mine?tab=upcoming&page=1&limit=20', { method: 'GET' }, 'customer.booking'); assert.equal(mine.total, 2); assert.deepEqual(new Set(mine.items.map(value => value.id)), new Set([booked.id, recovered.id]));
  pass('Fresh actual A login and explicit new binding replay original key/body once, recover the committed ID and prove exactly two own bookings without duplicate creation');

  count = requests.length; store.stop(); store.start(); assert.equal(store.getSnapshot().phase, 'CREATED'); await current.retry(); await store.bind().retry(); assert.equal(requests.length, count);
  for (const item of created) { const detail = await client.apiRequest('/bookings/' + item.receipt.id, { method: 'GET' }, 'customer.booking'); await client.apiRequest('/bookings/' + detail.id + '/cancel', { method: 'POST', body: JSON.stringify({ expectedVersion: detail.version, reason: 'TEST ONLY checkout cleanup' }) }, 'customer.booking'); }
  const remaining = await client.apiRequest('/bookings/mine?tab=upcoming&page=1&limit=20', { method: 'GET' }, 'customer.booking'); assert.equal(remaining.total, 0); store.stop();
  for (const item of accounts) { client.replaceApiSession(item.session); await auth.logout(item.session); client.clearApiSession(); } cleanup = async () => {};
  pass('Settled receipt survives store stop/start without another POST; both synthetic bookings cancel through Customer API and all three sessions log out, leaving actual upcoming zero');
  const evidence = { task: 'P06-T079', status: 'PASS', createdAt: new Date().toISOString(), scope: 'Actual checkout command store/078API over dedicated NEW HTTP/PostgreSQL, observer singleflight, stopped held committed response, real account replacement/recovery and conflict',
    observed: { createdBookings: created.length, unitsPerBooking: purchased.items.length, createPosts: requests.filter(value => value.path === '/bookings' && value.method === 'POST').length, actualBufferedCommittedBodies: requests.filter(value => value.actualBufferedCommittedBody).length, uniqueWireCommandKeys: commandBodies.size, finalUpcomingTotal: remaining.total }, results, requests,
    limits: ['Pure store lifetime/controlled observer and transport delivery, not mounted originalBooking/Native/Root/process-restart recovery. Headless native UUID port uses controlled Node CSPRNG; ExpoWeb proof recorded under078.',
      'Body was actually committed201 then buffered/dropped; stop timing controlled. Deadline/clock/grant-expiry/429/reentry permutations additionally offline; no forced server rate limit or native device lifecycle claim.',
      'OriginalBooking edit controls/navigation/success UI must consume locked/receipt/session-bound actions; store contract alone is not full UI acceptance.',
      'Two synthetic Booking aggregates and Auth accounts/sessions created, both bookings cancelled and three sessions logged out through API. No deletion/Backend/schema/migration/OLD/Web/catalog/violation/policy/native/push/PR changes.'] };
  fs.writeFileSync(path.join(root, '.local/mvp48/mobile-booking-checkout-http-result.json'), JSON.stringify(evidence, null, 2) + '\n'); completed = true;
  process.stdout.write(JSON.stringify({ task: evidence.task, status: evidence.status, scenarios: results.length, requests: requests.length, observed: evidence.observed }) + '\n');
})().catch(async error => { release(); try { await cleanup(); } catch (failure) { process.stderr.write('Synthetic cleanup failed: ' + failure.message + '\n'); } completed = true; process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
