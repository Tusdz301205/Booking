const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { randomUUID } = require('node:crypto');
const { setup } = require('./reschedule-slots-fixture.cjs');
const root = path.resolve(__dirname, '../..'), base = 'http://127.0.0.1:3000/api/v1'; let complete = false, cleanup = async () => {};
process.once('beforeExit', () => { if (!complete) { process.stderr.write('Incomplete P06-T107 Mobile reschedule adapter HTTP acceptance\n'); process.exitCode = 1; } });
(async () => {
  const env = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/web-browser-fixture.json'), 'utf8')), f = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/public-browser-fixture.json'), 'utf8'));
  assert.ok(env.scope.includes('mvp48_api_preview_20261016a')); assert.equal(f.branchId, env.branchId);
  const requests = [], results = [], books = [], sessions = [], cancelled = new Set(); let h, held;
  h = setup({ guest: true, realClock: true, base, transport: async (url, init) => {
    assert.ok(url.startsWith(base + '/')); assert.equal(init.credentials, 'omit'); assert.equal(init.headers.has('Cookie'), false);
    const parsed = new URL(url), route = parsed.pathname.replace('/api/v1', ''), method = init.method ?? 'GET', owner = h.client.getApiSession();
    const response = await fetch(url, init), body = await response.text(), raw = JSON.parse(body); requests.push({ path: route, query: parsed.search, method, status: response.status, bearer: init.headers.has('Authorization'), cacheControl: response.headers.get('Cache-Control'), vary: response.headers.get('Vary') });
    if (response.status >= 500) process.stderr.write(JSON.stringify({ path: route, status: response.status, code: raw.code, error: raw.error }) + '\n');
    if (route === '/bookings' && method === 'POST' && response.status === 201) books.push({ id: raw.id, owner });
    if (route.endsWith('/cancel') && response.status === 200 && raw.status === 'CANCELLED') cancelled.add(raw.id);
    if (route.endsWith('/reschedule-slots') && response.status === 200 && held) { const gate = held; held = undefined; gate.received(); await gate.releasePromise; }
    return new Response(body, { status: response.status, headers: response.headers });
  } });
  const own = owner => h.client.replaceApiSession(owner), request = (route, method = 'GET', body) => h.client.apiRequest(route, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, 'customer.booking');
  cleanup = async () => { const failures = [];
    for (const row of books) { if (cancelled.has(row.id)) continue; try { own(row.owner); const current = await h.booking.detail(row.id); assert.equal(current.id, row.id); assert.ok(Number.isSafeInteger(current.version)); if (['PENDING', 'CONFIRMED'].includes(current.status)) await request('/bookings/' + row.id + '/cancel', 'POST', { expectedVersion: current.version, reason: 'TEST ONLY Mobile reschedule adapter cleanup' }); else assert.equal(current.status, 'CANCELLED'); } catch (error) { failures.push(error); } }
    for (const tokens of sessions) { try { await h.auth.logout(tokens); } catch (error) { failures.push(error); } }
    h.client.clearApiSession(); if (failures.length) throw new AggregateError(failures, 'Mobile reschedule fixture cleanup failed');
  };
  const pass = scenario => { results.push({ scenario, status: 'PASS' }); process.stdout.write('PASS ' + scenario + '\n'); };
  async function account(tag) { const email = 'test-reslots-mobile-' + tag + '-' + randomUUID() + '@example.invalid', password = 'TEST ONLY ' + randomUUID(); await h.auth.register('TEST ONLY Mobile Reschedule ' + tag, email, password); const receipt = await h.auth.login(email, password); sessions.push(receipt.tokens); const owner = await h.auth.loadContext(receipt); own(owner); return owner; }
  function freeze(value) { if (value && typeof value === 'object') { assert.equal(Object.isFrozen(value), true); Object.values(value).forEach(freeze); } }
  function hold() { let received, release; const ready = new Promise(resolve => { received = resolve; }), releasePromise = new Promise(resolve => { release = resolve; }); held = { received, releasePromise }; return { ready, release }; }
  const a = await account('A'), day = new Date(Date.now() + 10 * 86400000 + 7 * 3600000).toISOString().slice(0, 10);
  const created = await h.create.submit(h.create.prepare({ branchId: f.branchId, selections: [{ comboId: f.combo.id, quantity: 1, staffId: f.staff[0].id }], startAt: day + 'T16:25:00+07:00', contact: { name: 'TEST ONLY Mobile Slot Contact', phone: '0000000000' } }));
  assert.equal(books.length, 1); assert.equal(created.id, books[0].id); const original = await h.booking.detail(created.id), before = JSON.stringify(original); assert.equal(original.totalEstimatedAmount, '150.00'); assert.equal(original.items.length, 2);
  const slots = await h.api.list(original, day); freeze(slots); assert.equal(slots.bookingId, original.id); assert.equal(slots.bookingVersion, original.version); assert.equal(slots.durationMinutes, 10); assert.ok(slots.slots.length > 0 && slots.slots.length <= 48); assert.ok(slots.slots.some(row => row.start === new Date(day + 'T16:30:00+07:00').toISOString()));
  for (const slot of slots.slots) { assert.deepEqual(JSON.parse(JSON.stringify(slot.assignments.map(row => [row.selectionOrder, row.unitOrdinal, row.staffId]))), JSON.parse(JSON.stringify(original.items.map(row => [row.selectionOrder, row.unitOrdinal, row.staffId])))); assert.equal(Date.parse(slot.end) - Date.parse(slot.start), 10 * 60000); }
  assert.equal(JSON.stringify(slots).includes(original.contact.phone), false); assert.equal('totalEstimatedAmount' in slots, false); const headers = requests.find(row => row.path.endsWith('/reschedule-slots') && row.status === 200); assert.equal(headers.cacheControl, 'private, no-store'); assert.equal(headers.vary, 'Authorization'); assert.equal(JSON.stringify(await h.booking.detail(original.id)), before);
  pass('Actual Mobile adapter reads strict immutable purchasedCombo150/2units10minutes/currentStaff/date-version and valid own-overlap16:30 proposal withprivateheaders, no contact/prices/Booking changes');
  await account('B'); await assert.rejects(h.api.list(original, day), error => error.status === 404); own(a); await assert.rejects(h.api.list({ ...original, version: original.version + 1 }, day), error => error.status === 409); const prior = requests.length; await assert.rejects(h.api.list(original, '2026-02-30'), error => error.status === 400); assert.equal(requests.length, prior);
  pass('Actual adapter keepsforeignCustomer404/stalepurchasedversion409 explicit and invaliddate400 local withoutdispatch, no fakeempty slots');
  for (const race of ['reauth', 'abort']) {
    const gate = hold(), controller = new AbortController(); let timer;
    // Observe rejection immediately: a failed HTTP request never reaches the
    // body gate, but must still reach failure cleanup instead of hanging.
    const settled = h.api.list(original, day, h.client.captureApiSession(), { signal: controller.signal }).then(value => ({ value }), error => ({ error }));
    try {
      const ready = await Promise.race([gate.ready.then(() => true), settled.then(() => false), new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Held actual HTTP body timed out')), 30000); })]);
      assert.equal(ready, true, 'Actual successful HTTP response must reach held body');
      if (race === 'reauth') own(a); else controller.abort(); gate.release();
      const result = await settled; assert.equal(result.error?.status, race === 'reauth' ? 401 : 0); assert.equal('value' in result, false);
    } finally { clearTimeout(timer); controller.abort(); gate.release(); await settled; }
    const fresh = await h.api.list(original, day); assert.equal(fresh.bookingId, original.id);
  }
  pass('Two heldactualHTTP200 bodies are revoked aftersameCustomerrepublish orcapturedSignalabort; independentfreshread recovers and neverpublishesoldprivate slots');
  assert.equal(JSON.stringify(await h.booking.detail(original.id)), before); await request('/bookings/' + original.id + '/cancel', 'POST', { expectedVersion: original.version, reason: 'TEST ONLY Mobile reschedule adapter completion' }); const terminal = await h.booking.detail(original.id); assert.equal(terminal.status, 'CANCELLED'); await assert.rejects(h.api.list(terminal, day), error => error.status === 409); const all = await h.booking.list({ tab: 'all' }), upcoming = await h.booking.list(); assert.equal(all.total, 1); assert.equal(upcoming.total, 0); assert.equal(cancelled.size, 1); for (const tokens of sessions) await h.auth.logout(tokens); h.client.clearApiSession(); cleanup = async () => {};
  pass('Availability readsnevercreatechangeRequest ormoveBooking; separateversionedcancel leavesoneCANCELLEDBooking/noUpcoming/twoactualsessionslogout andterminalread409');
  const evidence = { task: 'P06-T107', status: 'PASS', createdAt: new Date().toISOString(), scope: 'Three-file Mobile purchased reschedule slots adapter over actual authenticated HTTP/PostgreSQL; no hook/screen/Root/native acceptance', observed: { createdCustomers: 2, createdBookings: books.length, purchasedUnits: 2, estimatedAmount: '150.00', purchasedDurationMinutes: 10, returnedSlots: slots.slots.length, heldActual200Bodies: 2, bookingsCancelled: cancelled.size, sessionsLoggedOut: sessions.length, finalUpcomingTotal: 0 }, results, requests, limits: ['MixedStaff/Variant-Combo/changedcatalogue recipe/correlation/lease-expiry/obsolete429/invalidtimeline tests separately in focusedMobile and106PG suites; this actual fixture isonepurchasedCombo150/samecurrentStaff.', 'No slotsselection UI/controller/expiryresource/changeRequestsubmit/nativeclaim. Advisory snapshot; existingtransactionalcommands revalidate.', 'TwoTESTaccounts retained; oneBookingCANCELLED/twosessionsrevoked/purchases-auditretained; no catalogue/SQLfixture/schema/newdeps/OLD/Web/native/pushPR changes.'] };
  fs.writeFileSync(path.join(root, '.local/mvp48/reschedule-slots-mobile-http-result.json'), JSON.stringify(evidence, null, 2) + '\n'); complete = true; process.stdout.write(JSON.stringify({ task: evidence.task, scenarios: results.length, requests: requests.length, observed: evidence.observed }) + '\n');
})().catch(async error => { try { await cleanup(); } catch (failure) { process.stderr.write('Synthetic cleanup failure: ' + failure.message + '\n'); } complete = true; process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
