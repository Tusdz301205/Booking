const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { randomUUID } = require('node:crypto');
const { setup } = require('./booking-change-fixture.cjs');
const root = path.resolve(__dirname, '../..'), base = 'http://127.0.0.1:3000/api/v1'; let complete = false, cleanup = async () => {}, release = () => {};
process.once('beforeExit', () => { if (!complete) { process.stderr.write('Incomplete P06-T095 change-request live acceptance\n'); process.exitCode = 1; } });
(async () => {
  const env = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/web-browser-fixture.json'), 'utf8')); assert.ok(env.scope.includes('mvp48_api_preview_20261016a'));
  const f = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/public-browser-fixture.json'), 'utf8')), requests = [], results = [], bookings = [], sessions = [], cancelled = new Set(), createdRequests = new Set(), commandKeys = new Map();
  let h, dropNext = false, holdNext = false, held, arrived;
  h = setup({ guest: true, commands: true, realClock: true, base, transport: async (url, init) => {
    assert.ok(url.startsWith(base + '/')); const parsed = new URL(url), route = parsed.pathname.replace('/api/v1', ''), method = init.method ?? 'GET', owner = h.client.getApiSession(), change = route.endsWith('/change-requests') && method === 'POST', buffered = change && holdNext; if (buffered) holdNext = false;
    assert.equal(init.credentials, 'omit'); assert.equal(init.headers.has('Cookie'), false);
    let command = null; if (change) { const key = init.headers.get('Idempotency-Key'); assert.match(key, /^mobile-change-[0-9a-f-]{36}$/); if (!commandKeys.has(key)) commandKeys.set(key, commandKeys.size + 1); command = commandKeys.get(key); }
    const response = await fetch(url, init), body = await response.text(), observation = { path: route, query: parsed.search, method, status: response.status, bearer: init.headers.has('Authorization'), command, actualCommittedBodyDropped: false, actualBufferedBodyHeld: buffered }; requests.push(observation);
    if (route === '/bookings' && method === 'POST' && response.status === 201) bookings.push({ id: JSON.parse(body).id, owner });
    if (change && response.status === 201) createdRequests.add(JSON.parse(body).id);
    if (route.endsWith('/cancel') && method === 'POST' && response.status === 200) { const row = JSON.parse(body); if (row.status === 'CANCELLED') cancelled.add(row.id); }
    if (change && response.status === 201 && dropNext) { dropNext = false; observation.actualCommittedBodyDropped = true; throw Error('TEST ONLY lost real committed request201'); }
    if (buffered) { arrived(); await held; } return new Response(body, { status: response.status, headers: response.headers });
  } });
  const pass = scenario => { results.push({ scenario, status: 'PASS' }); process.stdout.write('PASS ' + scenario + '\n'); }, plain = value => JSON.parse(JSON.stringify(value));
  const own = owner => { if (h.client.getApiSession() !== owner) return h.client.replaceApiSession(owner); return owner; };
  cleanup = async () => {
    release(); const failures = [];
    for (const booking of bookings) {
      if (cancelled.has(booking.id)) continue;
      try {
        own(booking.owner);
        // Cleanup needs only current cancellation identity/version. Malformed
        // purchased display fields must not prevent cancelling owned fixtures.
        const row = await h.client.apiRequest('/bookings/' + booking.id, { method: 'GET' }, 'customer.booking');
        if (!row || row.id !== booking.id || !Number.isSafeInteger(row.version) || row.version < 0 || row.version > 2147483647) throw Error('Invalid minimal cleanup Booking identity/version');
        if (['PENDING', 'CONFIRMED'].includes(row.status)) await h.cancel.cancel(row.id, { expectedVersion: row.version, reason: 'TEST ONLY change-request acceptance cleanup' });
        else if (row.status !== 'CANCELLED') throw Error('Unexpected cleanup Booking state');
      } catch (error) { failures.push(error); }
    }
    for (const tokens of sessions) { try { await h.auth.logout(tokens); } catch (error) { failures.push(error); } }
    h.client.clearApiSession(); if (failures.length) throw new AggregateError(failures, 'Change-request fixture cleanup failed');
  };
  async function login(email, password) { const credentials = await h.auth.login(email, password); sessions.push(credentials.tokens); const session = await h.auth.loadContext(credentials); own(session); return session; }
  async function account() { const email = 'test-change-' + randomUUID() + '@example.invalid', password = 'TEST ONLY ' + randomUUID(); await h.auth.register('TEST ONLY Change Customer', email, password); return { email, password, session: await login(email, password) }; }
  const a = await account(), b = await account(); let owner = own(a.session);
  const day = new Date(Date.now() + 15 * 86400000 + 7 * 3600000).toISOString().slice(0, 10), startAt = day + 'T11:20:00+07:00';
  async function create() { const receipt = await h.create.submit(h.create.prepare({ branchId: f.branchId, selections: [{ serviceId: f.services[0].id, quantity: 1 }], startAt, contact: { name: 'TEST ONLY Request Contact', phone: '0000000000' } })); const row = await h.history.detail(receipt.id); assert.equal(row.totalEstimatedAmount, '90.00'); return row; }
  const snapshot = row => plain({ id: row.id, status: row.status, version: row.version, startAt: row.startAt, endAt: row.endAt, totalEstimatedAmount: row.totalEstimatedAmount, items: row.items, contact: row.contact, historyCount: row.historyCount });
  async function cancel(row) { const result = await h.cancel.cancel(row.id, { expectedVersion: row.version, reason: 'TEST ONLY finish request acceptance fixture' }); assert.equal(result.status, 'CANCELLED'); const current = await h.history.detail(row.id); assert.equal(current.status, 'CANCELLED'); assert.equal(current.changeRequestCount, 1); assert.equal(current.recentChangeRequests[0].status, 'EXPIRED'); return current; }

  const first = await create(), proposal = new Date(Date.parse(first.startAt) + 86400000).toISOString(), command = h.api.prepare(first.id, { requestType: 'RESCHEDULE', expectedBookingVersion: first.version, reason: 'TEST ONLY proposed move awaiting review', proposedStartAt: proposal });
  dropNext = true; await assert.rejects(h.api.submit(command), error => error.outcome === 'UNKNOWN' && error.status === 0); const afterLost = await h.history.detail(first.id); assert.deepEqual(snapshot(afterLost), snapshot(first)); assert.equal(afterLost.changeRequestCount, 1); assert.equal(afterLost.recentChangeRequests[0].status, 'PENDING'); assert.equal(afterLost.recentChangeRequests[0].proposedStartAt, proposal); assert.equal(afterLost.recentChangeRequests[0].proposedStaffId, null);
  h.client.clearApiSession(); owner = await login(a.email, a.password); const recovered = await h.api.submit(command); assert.equal(recovered.id, afterLost.recentChangeRequests[0].id); assert.equal(recovered.bookingId, first.id); const replay = await h.api.submit(command); assert.deepEqual(plain(replay), plain(recovered));
  await assert.rejects(h.api.submit(h.api.prepare(first.id, { ...command.input, reason: 'TEST ONLY distinct second request' })), error => error.outcome === 'REJECTED' && error.status === 409); const unchanged = await h.history.detail(first.id); assert.deepEqual(snapshot(unchanged), snapshot(first)); assert.equal(unchanged.changeRequestCount, 1);
  await cancel(unchanged); assert.deepEqual(plain(await h.api.submit(command)), plain(recovered)); assert.equal((await h.history.detail(first.id)).changeRequestCount, 1);
  pass('Real RESCHEDULE request201 is committed but response lost; UNKNOWN replays exact key/body after same-Customer login to one request. Booking ID/status/version/times/items/prices/contact/history unchanged, second key409, terminal Booking replay returns original receipt without new request');

  const arm = () => { holdNext = true; held = new Promise(resolve => { release = resolve; }); return new Promise(resolve => { arrived = resolve; }); };
  const second = await create(), secondCommand = h.api.prepare(second.id, { requestType: 'CANCEL', expectedBookingVersion: second.version, reason: 'TEST ONLY request cancellation awaiting review' }), abort = new AbortController(); let ready = arm(), pending = h.api.submit(secondCommand, { signal: abort.signal }); await ready; abort.abort(); release(); await assert.rejects(pending, error => error.outcome === 'UNKNOWN' && error.status === 0);
  const secondReceipt = await h.api.submit(secondCommand), secondRead = await h.history.detail(second.id); assert.deepEqual(snapshot(secondRead), snapshot(second)); assert.equal(secondRead.changeRequestCount, 1); assert.equal(secondRead.recentChangeRequests[0].id, secondReceipt.id); assert.equal(secondRead.recentChangeRequests[0].requestType, 'CANCEL'); assert.equal(secondRead.recentChangeRequests[0].status, 'PENDING'); assert.equal(secondRead.recentChangeRequests[0].proposedStartAt, null); await cancel(secondRead);
  pass('Genuinely held committed CANCEL request201 followed by abort remains UNKNOWN; explicit same-command replay resolves one PENDING request while original Booking remains active and unchanged until separate explicit cancellation expires the request');

  const third = await create(), thirdCommand = h.api.prepare(third.id, { requestType: 'CANCEL', expectedBookingVersion: third.version, reason: 'TEST ONLY changed session after commit' }); ready = arm(); pending = h.api.submit(thirdCommand); await ready;
  h.client.clearApiSession(); owner = await login(a.email, a.password); release(); await assert.rejects(pending, error => error.outcome === 'UNKNOWN' && error.status === 401);
  own(b.session); const beforeForeign = requests.length; await assert.rejects(h.api.submit(thirdCommand), error => error.outcome === 'UNKNOWN' && error.status === 401); assert.equal(requests.length, beforeForeign);
  await assert.rejects(h.api.submit(h.api.prepare(third.id, { requestType: 'CANCEL', expectedBookingVersion: third.version, reason: 'TEST ONLY forbidden other Customer' })), error => error.outcome === 'REJECTED' && error.status === 403); await assert.rejects(h.history.detail(third.id), error => error.status === 404); assert.equal((await h.history.list({ tab: 'all' })).total, 0);
  owner = own(owner); const thirdReceipt = await h.api.submit(thirdCommand), thirdRead = await h.history.detail(third.id); assert.equal(thirdRead.changeRequestCount, 1); assert.equal(thirdRead.recentChangeRequests[0].id, thirdReceipt.id); assert.deepEqual(snapshot(thirdRead), snapshot(third)); await cancel(thirdRead);
  pass('Second genuine held201 cannot cross real same-Customer reauthentication; different Customer cannot replay retained command before I/O and fresh forged-own command gets403/private detail404. Original owner replay recovers one request without moving or cancelling Booking');

  const all = await h.history.list({ tab: 'all' }), upcoming = await h.history.list(); assert.equal(all.total, 3); assert.ok(all.items.every(row => row.status === 'CANCELLED' && row.changeRequestCount === 1)); assert.equal(upcoming.total, 0); assert.equal(createdRequests.size, 3); assert.equal(cancelled.size, 3);
  for (const tokens of sessions) await h.auth.logout(tokens); h.client.clearApiSession(); cleanup = async () => {};
  pass('All3 TESTONLY Bookings explicitly cancelled and each of3 created requests EXPIRED by real cancellation; upcoming0/history3, other Customer0, all4 sessions logout and purchase/request/audit retained. No catalogue/policy edits or local approval');
  const evidence = { task: 'P06-T095', status: 'PASS', createdAt: new Date().toISOString(), scope: 'Current Customer immutable CANCEL/RESCHEDULE request adapter over actual NEW HTTP/PostgreSQL; no approval/UI/native claim', observed: { createdBookings: bookings.length, createdRequests: createdRequests.size, confirmedCancelledBookings: cancelled.size, finalOwnUpcomingTotal: upcoming.total, finalOwnHistoryTotal: all.total, actualCommittedBodiesDropped: requests.filter(row => row.actualCommittedBodyDropped).length, actualBufferedBodies: requests.filter(row => row.actualBufferedBodyHeld).length, changeRequestPosts: requests.filter(row => row.command !== null).length, distinctCommandKeys: commandKeys.size, sessionsLoggedOut: sessions.length }, results, requests,
    limits: ['Adapter creation receipt only; current request reads use existing own Booking detail. Full request history/list/detail and screen/checkout coordination remain required under009/008.', 'Real future CANCEL and RESCHEDULE proposals, current one-pending409, otherCustomer403404, exact command replay before mutable checks, drop/abort/reauth tested. Actual near-cutoff/grant/race boundaries remain prior P3/offline evidence, no fixture policy changes.', 'Two TESTONLY Customers/3purchasedBookings/3requests; allBookingsCANCELLED, allrequestsEXPIRED, all4sessionslogout. Account/purchase/request/audit history retained.', 'No Backend/schema/OLD/Web/FE/native/push/PR/newdeps changes; fixture Node CSPRNG is not device evidence.'] };
  fs.writeFileSync(path.join(root, '.local/mvp48/mobile-booking-change-http-result.json'), JSON.stringify(evidence, null, 2) + '\n'); complete = true; process.stdout.write(JSON.stringify({ task: evidence.task, scenarios: results.length, requests: requests.length, observed: evidence.observed }) + '\n');
})().catch(async error => { release(); try { await cleanup(); } catch (failure) { process.stderr.write('Synthetic cleanup failure: ' + failure.message + '\n'); } complete = true; process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
