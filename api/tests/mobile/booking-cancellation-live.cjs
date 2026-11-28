const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { randomUUID } = require('node:crypto');
const { setup } = require('./booking-cancellation-fixture.cjs');
const root = path.resolve(__dirname, '../..'), base = 'http://127.0.0.1:3000/api/v1'; let complete = false, cleanup = async () => {}, release = () => {};
process.once('beforeExit', () => { if (!complete) { process.stderr.write('Incomplete P06-T088 Booking cancellation live acceptance\n'); process.exitCode = 1; } });
(async () => {
  const env = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/web-browser-fixture.json'), 'utf8')); assert.ok(env.scope.includes('mvp48_api_preview_20261016a'));
  const f = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/public-browser-fixture.json'), 'utf8')), requests = [], results = [], bookings = [], sessions = [];
  let h, held, arrived, holdPath, dropNext = false;
  h = setup({ guest: true, commands: true, realClock: true, base, transport: async (url, init) => {
    assert.ok(url.startsWith(base + '/')); const parsed = new URL(url), route = parsed.pathname.replace('/api/v1', ''), method = init.method ?? 'GET', owner = h.client.getApiSession();
    const cancellation = route.endsWith('/cancel') && method === 'POST', buffered = cancellation && route === holdPath; if (buffered) holdPath = undefined;
    assert.equal(init.credentials, 'omit'); assert.equal(init.headers.has('Cookie'), false);
    if (cancellation) { assert.equal(init.headers.has('Idempotency-Key'), false); assert.deepEqual(Object.keys(JSON.parse(init.body)).sort(), ['expectedVersion', 'reason']); }
    const response = await fetch(url, init), body = await response.text(), observation = { path: route, query: parsed.search, method, status: response.status, bearer: init.headers.has('Authorization'), actualBufferedBodyHeld: buffered, actualCommittedCancellationBodyDropped: false }; requests.push(observation);
    if (route === '/bookings' && method === 'POST' && response.status === 201) bookings.push({ id: JSON.parse(body).id, owner });
    if (cancellation && response.status === 200 && dropNext) { dropNext = false; observation.actualCommittedCancellationBodyDropped = true; throw Error('TEST ONLY lost actual committed cancellation200'); }
    if (buffered) { arrived(); await held; } return new Response(body, { status: response.status, headers: response.headers });
  } });
  const pass = scenario => { results.push({ scenario, status: 'PASS' }); process.stdout.write('PASS ' + scenario + '\n'); };
  const own = owner => { if (h.client.getApiSession() !== owner) h.client.replaceApiSession(owner); };
  const request = (route, method = 'GET', body) => h.client.apiRequest(route, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, 'customer.booking');
  const account = async tag => {
    const email = 'test-cancel-' + tag + '-' + randomUUID() + '@example.invalid', password = 'TEST ONLY ' + randomUUID(); await h.auth.register('TEST ONLY Cancellation ' + tag, email, password);
    const credentials = await h.auth.login(email, password); sessions.push(credentials.tokens); const session = await h.auth.loadContext(credentials); own(session); return { email, password, session };
  };
  cleanup = async () => {
    release(); const failures = [];
    for (const booking of bookings) { try { own(booking.owner); const row = await request('/bookings/' + booking.id); if (['PENDING', 'CONFIRMED'].includes(row.status)) await request('/bookings/' + booking.id + '/cancel', 'POST', { expectedVersion: row.version, reason: 'TEST ONLY cancellation fixture cleanup' }); } catch (error) { failures.push(error); } }
    for (const tokens of sessions) { try { await h.auth.logout(tokens); } catch (error) { failures.push(error); } }
    h.client.clearApiSession(); if (failures.length) throw new AggregateError(failures, 'Booking cancellation cleanup failed');
  };
  await assert.rejects(h.api.cancel(randomUUID(), { expectedVersion: 0, reason: 'TEST ONLY Guest' }), error => error.outcome === 'NOT_SENT' && error.status === 403); assert.equal(requests.length, 0);
  const a = await account('A'), day = new Date(Date.now() + 15 * 86400000 + 7 * 3600000).toISOString().slice(0, 10), selections = [{ serviceId: f.services[0].id, quantity: 1, staffId: f.staff[0].id }];
  const slots = await request('/bookings/available-slots', 'POST', { branchId: f.branchId, date: day, selections }); assert.ok(slots.slots.length > 5);
  let slotIndex = 2;
  const create = async () => {
    const receipt = await h.create.submit(h.create.prepare({ branchId: f.branchId, selections, startAt: slots.slots[slotIndex++].start, contact: { name: 'TEST ONLY Cancellation Contact', phone: '0000000000' } }));
    const row = await h.history.detail(receipt.id); assert.equal(row.totalEstimatedAmount, '90.00'); return row;
  };
  const first = await create(), b = await account('B'); await assert.rejects(h.api.cancel(first.id, { expectedVersion: first.version, reason: 'TEST ONLY forbidden foreign cancellation' }), error => error.outcome === 'REJECTED' && error.status === 403);
  own(a.session); const unchanged = await h.history.detail(first.id); assert.equal(unchanged.status, first.status); assert.equal(unchanged.version, first.version); assert.equal(unchanged.historyCount, first.historyCount);
  await assert.rejects(h.api.cancel(first.id, { expectedVersion: first.version + 1, reason: 'TEST ONLY stale version' }), error => error.outcome === 'REJECTED' && error.status === 409);
  const input = { expectedVersion: first.version, reason: ' TEST ONLY hu\u0309y li\u0323ch ' }, before = requests.length, cancelled = await h.api.cancel(first.id, input); assert.equal(requests.length, before + 1); assert.equal(cancelled.status, 'CANCELLED'); assert.equal(cancelled.version, first.version + 1);
  const after = await h.history.detail(first.id), history = await h.history.history(first.id); assert.equal(after.historyCount, first.historyCount + 1); assert.equal(history.items[0].reason, input.reason.normalize('NFC').trim()); assert.equal(history.items[0].fromStatus, first.status); assert.equal(history.items[0].toStatus, 'CANCELLED'); assert.equal(after.totalEstimatedAmount, first.totalEstimatedAmount); assert.equal(JSON.stringify(after.items), JSON.stringify(first.items));
  await assert.rejects(h.api.cancel(first.id, input), error => error.outcome === 'REJECTED' && error.status === 409); assert.equal((await h.history.detail(first.id)).historyCount, after.historyCount);
  pass('Actual foreign Customer403 leaves Booking/version/history unchanged; wrong version409, current cancellation200 exactly increments version/history and preserves purchased units90, canonical reason recorded; duplicate409 adds no history');
  const second = await create(); dropNext = true; const sentBefore = requests.length;
  await assert.rejects(h.api.cancel(second.id, { expectedVersion: second.version, reason: 'TEST ONLY lost committed cancellation' }), error => error.outcome === 'UNKNOWN' && error.status === 0); assert.equal(requests.length, sentBefore + 1);
  const recovered = await h.history.detail(second.id); assert.equal(recovered.status, 'CANCELLED'); assert.equal(recovered.version, second.version + 1); assert.equal(recovered.historyCount, second.historyCount + 1);
  await assert.rejects(h.api.cancel(second.id, { expectedVersion: second.version, reason: 'TEST ONLY old-version repeat negative probe' }), error => error.outcome === 'REJECTED' && error.status === 409); assert.equal((await h.history.detail(second.id)).historyCount, recovered.historyCount);
  pass('Actual committed cancellation200 body is lost; adapter returns UNKNOWN with no automatic retry/read/newversion; explicit own detail proves CANCELLED and old-version repeat409 leaves exactly one cancellation event');
  const arm = route => { holdPath = route; held = new Promise(resolve => { release = resolve; }); return new Promise(resolve => { arrived = resolve; }); };
  const third = await create(), controller = new AbortController(); let ready = arm('/bookings/' + third.id + '/cancel'), pending = h.api.cancel(third.id, { expectedVersion: third.version, reason: 'TEST ONLY abort after actual commit' }, undefined, { signal: controller.signal });
  await ready; controller.abort(); release(); await assert.rejects(pending, error => error.outcome === 'UNKNOWN' && error.status === 0);
  const aborted = await h.history.detail(third.id); assert.equal(aborted.status, 'CANCELLED'); assert.equal(aborted.version, third.version + 1); assert.equal(aborted.historyCount, third.historyCount + 1);
  pass('A genuinely held committed cancellation200 cannot become success after abort; UNKNOWN is reconciled by explicit current own read to CANCELLED/exact version-history increment');
  const fourth = await create(); ready = arm('/bookings/' + fourth.id + '/cancel'); pending = h.api.cancel(fourth.id, { expectedVersion: fourth.version, reason: 'TEST ONLY session change after actual commit' }); await ready;
  h.client.clearApiSession(); const credentials = await h.auth.login(a.email, a.password); sessions.push(credentials.tokens); const renewed = await h.auth.loadContext(credentials); own(renewed); release(); await assert.rejects(pending, error => error.outcome === 'UNKNOWN' && error.status === 401);
  const renewedRead = await h.history.detail(fourth.id); assert.equal(renewedRead.status, 'CANCELLED'); assert.equal(renewedRead.version, fourth.version + 1); assert.equal(renewedRead.historyCount, fourth.historyCount + 1);
  pass('A second genuinely held committed cancellation200 cannot cross real same-Customer reauthentication; UNKNOWN preserves uncertainty and fresh authorized read verifies original Booking CANCELLED without cancellation replay');
  const upcoming = await h.history.list(), all = await h.history.list({ tab: 'all' }); assert.equal(upcoming.total, 0); assert.equal(all.total, 4); assert.ok(all.items.every(item => item.status === 'CANCELLED'));
  own(b.session); assert.equal((await h.history.list({ tab: 'all' })).total, 0); for (const tokens of sessions) await h.auth.logout(tokens); h.client.clearApiSession(); cleanup = async () => {};
  pass('All4 TEST ONLY Bookings cancelled exactly once, A upcoming0/all4CANCELLED and B history0; all3 actual sessions logout with purchased/audit records retained');
  const evidence = { task: 'P06-T088', status: 'PASS', createdAt: new Date().toISOString(), scope: 'Actual current Customer versioned Booking cancellation API over dedicated NEW authenticated HTTP/PostgreSQL', observed: { createdBookings: bookings.length, estimatedAmountPerBooking: '90.00', actualCommittedCancellationBodiesDropped: requests.filter(row => row.actualCommittedCancellationBodyDropped).length, actualBufferedBodies: requests.filter(row => row.actualBufferedBodyHeld).length, cancellationPosts: requests.filter(row => row.path.endsWith('/cancel') && row.method === 'POST').length, committedCancellations: requests.filter(row => row.path.endsWith('/cancel') && row.status === 200).length, finalOwnUpcomingTotal: upcoming.total, finalOwnHistoryTotal: all.total, sessionsLoggedOut: sessions.length }, results, requests,
    limits: ['Versioned cancellation adapter only. Caller must reconcile UNKNOWN by fresh owned read and explicit review; original history/detail/cancel UI and resource coordination remain required under008.', 'Actual positive current future cancellation, current-version conflict, foreign denial and committed delivery uncertainty tested; cutoff/expired hold/terminal/race policy boundaries remain prior Backend P3 evidence, current error projection tested offline.', 'Two new TEST ONLY Customers/four Bookings created. All4 Bookings CANCELLED, all3 sessions logged out; account/purchase/audit history retained. No plan/catalogue/schedule/Promotion/violation/policy writes.', 'Central authenticated client may retry the same body after definitive401 token renewal, covered offline. No adapter mutation retry, generated key/version bump, new cancellation after ambiguous delivery or fabricated local success.', 'No Backend/schema/migration/OLD/Web/UI/native/push/PR changes. Existing create fixture crypto uses Node CSPRNG; no device execution claimed.'] };
  fs.writeFileSync(path.join(root, '.local/mvp48/mobile-booking-cancellation-http-result.json'), JSON.stringify(evidence, null, 2) + '\n'); complete = true; process.stdout.write(JSON.stringify({ task: evidence.task, scenarios: results.length, requests: requests.length, observed: evidence.observed }) + '\n');
})().catch(async error => { release(); try { await cleanup(); } catch (failure) { process.stderr.write('Synthetic cleanup failure: ' + failure.message + '\n'); } complete = true; process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
