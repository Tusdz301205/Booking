const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { randomUUID } = require('node:crypto');
const { setup } = require('./booking-history-fixture.cjs');
const root = path.resolve(__dirname, '../..'), base = 'http://127.0.0.1:3000/api/v1'; let complete = false, cleanup = async () => {}, release = () => {};
process.once('beforeExit', () => { if (!complete) { process.stderr.write('Incomplete P06-T087 private Booking reads live acceptance\n'); process.exitCode = 1; } });
(async () => {
  const env = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/web-browser-fixture.json'), 'utf8')); assert.ok(env.scope.includes('mvp48_api_preview_20261016a'));
  const f = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/public-browser-fixture.json'), 'utf8')), requests = [], results = [], plans = [], bookings = [], sessions = [];
  let h, holdPath, held, arrived;
  h = setup({ guest: true, commands: true, realClock: true, base, transport: async (url, init) => {
    assert.ok(url.startsWith(base + '/')); const parsed = new URL(url), route = parsed.pathname.replace('/api/v1', ''), method = init.method ?? 'GET', owner = h.client.getApiSession(), buffered = method === 'GET' && holdPath === route;
    if (buffered) holdPath = undefined;
    assert.equal(init.credentials, 'omit'); assert.equal(init.headers.has('Cookie'), false);
    const response = await fetch(url, init), body = await response.text(); requests.push({ path: route, query: parsed.search, method, status: response.status, bearer: init.headers.has('Authorization'), actualBufferedBodyHeld: buffered });
    // Capture committed identities independently of any DTO/acceptance assertion,
    // so failure cleanup still reaches every created fixture.
    if (method === 'POST' && response.status === 201 && route === '/bookings') bookings.push({ id: JSON.parse(body).id, owner });
    if (method === 'POST' && response.status === 201 && route === '/recurring') { const receipt = JSON.parse(body); plans.push({ id: receipt.id, owner }); for (const item of receipt.occurrences) bookings.push({ id: item.bookingId, owner }); }
    if (buffered) { arrived(); await held; } return new Response(body, { status: response.status, headers: response.headers });
  } });
  const pass = scenario => { results.push({ scenario, status: 'PASS' }); process.stdout.write('PASS ' + scenario + '\n'); };
  const own = owner => { if (h.client.getApiSession() !== owner) h.client.replaceApiSession(owner); };
  const request = (route, method = 'GET', body) => h.client.apiRequest(route, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, 'customer.booking');
  const account = async tag => {
    const email = 'test-history-' + tag + '-' + randomUUID() + '@example.invalid', password = 'TEST ONLY ' + randomUUID(); await h.auth.register('TEST ONLY Booking History ' + tag, email, password);
    const credentials = await h.auth.login(email, password); sessions.push(credentials.tokens); const session = await h.auth.loadContext(credentials); own(session); return { email, password, session };
  };
  const cleanupAll = async () => {
    release(); const failures = [];
    for (const plan of plans) { try { own(plan.owner); await request('/recurring/' + plan.id, 'DELETE', {}); } catch (error) { failures.push(error); } }
    for (const booking of bookings) { try { own(booking.owner); const row = await request('/bookings/' + booking.id); if (['PENDING', 'CONFIRMED'].includes(row.status)) await request('/bookings/' + booking.id + '/cancel', 'POST', { expectedVersion: row.version, reason: 'TEST ONLY private Booking history fixture cleanup' }); } catch (error) { failures.push(error); } }
    for (const tokens of sessions) { try { await h.auth.logout(tokens); } catch (error) { failures.push(error); } }
    h.client.clearApiSession(); if (failures.length) throw new AggregateError(failures, 'Private Booking history cleanup failed');
  };
  cleanup = cleanupAll;
  await assert.rejects(h.api.list(), error => error.status === 403); assert.equal(requests.length, 0);
  const a = await account('A'); assert.equal((await h.api.list({ tab: 'all' })).total, 0);
  const day = new Date(Date.now() + 15 * 86400000 + 7 * 3600000).toISOString().slice(0, 10), laterDay = new Date(Date.now() + 19 * 86400000 + 7 * 3600000).toISOString().slice(0, 10);
  const selections = [{ serviceId: f.services[0].id, variantId: f.variants[0].id, quantity: 2, staffId: f.staff[0].id }, { comboId: f.combo.id, quantity: 1, staffId: f.staff[0].id }];
  const slots = await request('/bookings/available-slots', 'POST', { branchId: f.branchId, date: day, selections }); assert.ok(slots.slots.length > 2);
  const single = await h.create.submit(h.create.prepare({ branchId: f.branchId, selections, startAt: slots.slots[2].start, contact: { name: 'TEST ONLY Private History Contact', phone: '0000000000' }, note: 'TEST ONLY purchased mixed history' }));
  const plan = await h.recurring.submit(h.recurring.prepare({ branchId: f.branchId, selections: [{ serviceId: f.services[0].id, quantity: 1 }], staffMode: 'SAME_STAFF', staffId: f.staff[0].id, frequency: 'WEEKLY', startDate: laterDay, preferredTime: '10:00', occurrenceCount: 2, contact: { name: 'TEST ONLY Recurring History Contact', phone: '0000000000' } }));
  const purchased = await h.api.detail(single.id); assert.equal(purchased.items.length, 4); assert.equal(purchased.totalEstimatedAmount, '312.44'); assert.equal(purchased.items.filter(item => item.variantId === f.variants[0].id).length, 2); assert.equal(purchased.items.filter(item => item.comboId === f.combo.id).length, 2); assert.equal(purchased.contact.phone, '0000000000');
  const generated = []; for (const occurrence of plan.occurrences) { const row = await h.api.detail(occurrence.bookingId); assert.equal(row.recurringPlanId, plan.id); assert.equal(row.occurrenceOrdinal, occurrence.ordinal); assert.equal(row.totalEstimatedAmount, '90.00'); generated.push(row); }
  pass('Actual new Customer begins empty; mixed Variant2+Combo2 purchased detail312.44/contact and both recurring purchased details90 retain exact plan ordinals, unit prices and server status');
  const page1 = await h.api.list({ tab: 'all', limit: 1 }), page2 = await h.api.list({ tab: 'all', limit: 1, page: 2 }), page3 = await h.api.list({ tab: 'all', limit: 1, page: 3 }), empty = await h.api.list({ tab: 'all', limit: 1, page: 4 });
  assert.equal(page1.total, 3); assert.equal(page2.total, 3); assert.equal(page3.total, 3); assert.equal(empty.items.length, 0); assert.equal(new Set([page1.items[0].id, page2.items[0].id, page3.items[0].id]).size, 3);
  const from = day + 'T00:00:00+07:00', to = new Date(Date.parse(day + 'T00:00:00+07:00') + 86400000).toISOString();
  const filtered = await h.api.list({ tab: 'all', branchId: f.branchId, status: purchased.status, from, to }); assert.equal(filtered.total, 1); assert.equal(filtered.items[0].id, single.id); assert.equal((await h.api.list({ tab: 'all', branchId: f.privateBranch.id })).total, 0);
  const history = await h.api.history(single.id, { limit: 1 }); assert.equal(history.total, purchased.historyCount); assert.equal(history.items.length, 1); assert.equal((await h.api.history(single.id, { page: 100, limit: 1 })).items.length, 0);
  pass('Actual server pages1/2/3 each return one distinct own Booking and page4 empty; canonical HCMC day/status/Branch intersection returns exact single, foreign Branch empty, status-history count and last-page bounds match');
  const b = await account('B'); assert.equal((await h.api.list({ tab: 'all' })).total, 0);
  await assert.rejects(h.api.detail(single.id), error => error.status === 404); await assert.rejects(h.api.history(single.id), error => error.status === 404); await assert.rejects(h.api.detail(randomUUID()), error => error.status === 404);
  own(a.session); const beforeInvalid = requests.length; await assert.rejects(h.api.list({ customerId: b.session.user.id }), error => error.status === 400); await assert.rejects(h.api.history(single.id, { limit: 101 }), error => error.status === 400); assert.equal(requests.length, beforeInvalid);
  pass('Real second Customer own history stays empty and cannot read A detail/history404; nonexistent404, forged Customer filter and oversized page reject before dispatch');
  const arm = route => { holdPath = route; held = new Promise(resolve => { release = resolve; }); return new Promise(resolve => { arrived = resolve; }); };
  let ready = arm('/bookings/' + single.id), controller = new AbortController(), pending = h.api.detail(single.id, undefined, { signal: controller.signal }); await ready; controller.abort(); release(); await assert.rejects(pending, error => error.status === 0);
  ready = arm('/bookings/mine'); pending = h.api.list({ tab: 'all' }); await ready; h.client.clearApiSession(); const credentials = await h.auth.login(a.email, a.password); sessions.push(credentials.tokens); const renewed = await h.auth.loadContext(credentials); own(renewed); release(); await assert.rejects(pending, error => error.name === 'SessionChangedError');
  assert.equal((await h.api.detail(single.id)).id, single.id);
  pass('Genuinely buffered actual private200 detail cannot publish after abort; buffered own-list200 cannot cross real same-Customer reauthentication, current fresh detail succeeds');
  const cancelledPlan = await request('/recurring/' + plan.id, 'DELETE', { expectedStatus: 'ACTIVE' }); assert.equal(cancelledPlan.generatedBookingsUnchanged, true);
  for (const original of generated) { const row = await h.api.detail(original.id); assert.equal(row.status, original.status); assert.equal(row.version, original.version); }
  await request('/bookings/' + single.id + '/cancel', 'POST', { expectedVersion: purchased.version, reason: 'TEST ONLY private history cancellation evidence' });
  const cancelled = await h.api.detail(single.id), cancelledHistory = await h.api.history(single.id); assert.equal(cancelled.status, 'CANCELLED'); assert.equal(cancelled.version, purchased.version + 1); assert.equal(cancelledHistory.total, history.total + 1); assert.equal(cancelledHistory.items[0].toStatus, 'CANCELLED'); assert.equal(cancelledHistory.items[0].fromStatus, purchased.status);
  assert.equal(cancelled.totalEstimatedAmount, purchased.totalEstimatedAmount); assert.equal(JSON.stringify(cancelled.items), JSON.stringify(purchased.items));
  const terminal = await h.api.list({ tab: 'cancelled' }); assert.equal(terminal.total, 1); assert.equal(terminal.items[0].id, single.id);
  pass('Actual plan cancellation leaves both generated Booking statuses/versions intact; explicit single cancellation increments version/status-history while all purchased prices and units remain identical, terminal tab returns exact cancelled Booking');
  for (const row of generated) await request('/bookings/' + row.id + '/cancel', 'POST', { expectedVersion: row.version, reason: 'TEST ONLY recurring history fixture cleanup' });
  const finalUpcoming = await h.api.list(), finalAll = await h.api.list({ tab: 'all' }); assert.equal(finalUpcoming.total, 0); assert.equal(finalAll.total, 3); assert.ok(finalAll.items.every(item => item.status === 'CANCELLED'));
  own(b.session); assert.equal((await h.api.list({ tab: 'all' })).total, 0); for (const token of sessions) await h.auth.logout(token); h.client.clearApiSession(); cleanup = async () => {};
  pass('All3 Booking fixtures explicitly cancelled, plan CANCELLED, A upcoming0/all3 preserved as CANCELLED and B history0; all3 actual sessions logout with account/audit history retained');
  const evidence = { task: 'P06-T087', status: 'PASS', createdAt: new Date().toISOString(), scope: 'Actual private purchased Booking list/detail/status-history API over dedicated NEW authenticated HTTP/PostgreSQL', observed: { createdPlans: plans.length, createdBookings: bookings.length, mixedPurchasedUnits: purchased.items.length, mixedEstimatedAmount: purchased.totalEstimatedAmount, recurringEstimatedAmount: generated[0].totalEstimatedAmount, actualBufferedBodies: requests.filter(row => row.actualBufferedBodyHeld).length, finalOwnUpcomingTotal: finalUpcoming.total, finalOwnHistoryTotal: finalAll.total, sessionsLoggedOut: sessions.length }, results, requests,
    limits: ['Private read adapters only; history/detail/cancellation/recurring-management original UI/resource and Root/native/fullHUIT acceptance remain required.', 'Real current server statuses, purchased DTOs, query pagination/scopes and buffered responses tested; offline negative tests cover malformed DTO, grant expiry, stale errors and exact Decimal boundaries.', 'Two TEST ONLY Customers, one single and one plan/two generated Bookings created. All3 Bookings and plan cancelled, all3 sessions logged out; account/purchase/audit history retained.', 'No catalogue/schedule/Promotion/violation/policy/Backend/schema/migration/OLD/Web/UI/native/push/PR changes.'] };
  fs.writeFileSync(path.join(root, '.local/mvp48/mobile-booking-history-http-result.json'), JSON.stringify(evidence, null, 2) + '\n'); complete = true; process.stdout.write(JSON.stringify({ task: evidence.task, scenarios: results.length, requests: requests.length, observed: evidence.observed }) + '\n');
})().catch(async error => { release(); try { await cleanup(); } catch (failure) { process.stderr.write('Synthetic cleanup failure: ' + failure.message + '\n'); } complete = true; process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
