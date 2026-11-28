const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { randomUUID } = require('node:crypto');
const { setup } = require('./booking-calendar-fixture.cjs');
const root = path.resolve(__dirname, '../..'), base = 'http://127.0.0.1:3000/api/v1'; let complete = false, cleanup = async () => {}, release = () => {};
process.once('beforeExit', () => { if (!complete) { process.stderr.write('Incomplete P06-T098 calendar summary live acceptance\n'); process.exitCode = 1; } });
(async () => {
  const env = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/web-browser-fixture.json'), 'utf8')); assert.ok(env.scope.includes('mvp48_api_preview_20261016a'));
  const f = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/public-browser-fixture.json'), 'utf8')), requests = [], results = [], plans = [], bookings = [], sessions = [], cancelled = new Set();
  let s, holdNext = false, held, arrived;
  s = setup({ guest: true, commands: true, realClock: true, base, transport: async (url, init) => {
    assert.ok(url.startsWith(base + '/')); const parsed = new URL(url), route = parsed.pathname.replace('/api/v1', ''), method = init.method ?? 'GET', owner = s.client.getApiSession(), buffered = holdNext && route === '/bookings/mine/calendar-summary'; if (buffered) holdNext = false;
    assert.equal(init.credentials, 'omit'); assert.equal(init.headers.has('Cookie'), false); const response = await fetch(url, init), body = await response.text(); requests.push({ path: route, query: parsed.search, method, status: response.status, bearer: init.headers.has('Authorization'), actualBufferedSummaryBodyHeld: buffered });
    if (route === '/recurring' && method === 'POST' && response.status === 201) { const receipt = JSON.parse(body); plans.push({ id: receipt.id, owner }); bookings.push(...receipt.occurrences.map(row => ({ id: row.bookingId, owner }))); }
    if (route.endsWith('/cancel') && method === 'POST' && response.status === 200) { const row = JSON.parse(body); if (row.status === 'CANCELLED') cancelled.add(row.id); }
    if (buffered) { arrived(); await held; } return new Response(body, { status: response.status, headers: response.headers });
  } });
  const own = owner => { if (s.client.getApiSession() !== owner) s.client.replaceApiSession(owner); }, request = (route, method = 'GET', body) => s.client.apiRequest(route, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, 'customer.booking');
  cleanup = async () => {
    release(); const failures = [];
    for (const plan of plans) { try { own(plan.owner); await request('/recurring/' + plan.id, 'DELETE', {}); } catch (error) { failures.push(error); } }
    for (const booking of bookings) { if (cancelled.has(booking.id)) continue; try { own(booking.owner); const row = await request('/bookings/' + booking.id); if (!row || row.id !== booking.id || !Number.isSafeInteger(row.version) || row.version < 0 || row.version > 2147483647) throw Error('Invalid cleanup Booking identity/version'); if (['PENDING', 'CONFIRMED'].includes(row.status)) await request('/bookings/' + row.id + '/cancel', 'POST', { expectedVersion: row.version, reason: 'TEST ONLY calendar summary cleanup' }); else if (row.status !== 'CANCELLED') throw Error('Unexpected cleanup Booking state'); } catch (error) { failures.push(error); } }
    for (const tokens of sessions) { try { await s.auth.logout(tokens); } catch (error) { failures.push(error); } }
    s.client.clearApiSession(); if (failures.length) throw new AggregateError(failures, 'Calendar summary cleanup failed');
  };
  async function fixtureAuth(work) {
    try { return await work(); }
    catch (error) {
      if (error.status !== 429 || !Number.isFinite(error.retryAfterMs) || error.retryAfterMs < 1 || error.retryAfterMs > 60000) throw error;
      process.stdout.write('Respect actual fixture-auth429 RetryAfter ' + error.retryAfterMs + 'ms; one explicit retry of definitively rejected fixture request\n');
      for (let left = error.retryAfterMs + 25; left > 0; left -= Math.min(left, 30000)) await new Promise(resolve => setTimeout(resolve, Math.min(left, 30000)));
      return work();
    }
  }
  async function account() { const email = 'test-cal-' + randomUUID() + '@example.invalid', password = 'TEST ONLY ' + randomUUID(); await fixtureAuth(() => s.auth.register('TEST ONLY Calendar Customer', email, password)); const credentials = await fixtureAuth(() => s.auth.login(email, password)); sessions.push(credentials.tokens); const session = await s.auth.loadContext(credentials); own(session); return { email, password, session }; }
  const pass = scenario => { results.push({ scenario, status: 'PASS' }); process.stdout.write('PASS ' + scenario + '\n'); }, a = await account(), b = await account(); own(a.session);
  const day = new Date(Date.now() + 15 * 86400000 + 7 * 3600000).toISOString().slice(0, 10), end = new Date(Date.parse(day + 'T00:00:00Z') + 14 * 86400000).toISOString().slice(0, 10), query = { from: day + 'T00:00:00+07:00', to: end + 'T00:00:00+07:00' };
  const read = extra => s.api.get({ ...query, ...extra });
  const zero = await read(); assert.equal(zero.totalBookings, 0); assert.ok(Array.isArray(zero.days)); assert.equal(zero.days.length, 0);
  const plan = await s.create.submit(s.create.prepare({ branchId: f.branchId, selections: [{ comboId: f.combo.id, quantity: 1 }], staffMode: 'SAME_STAFF', staffId: f.staff[0].id, frequency: 'WEEKLY', startDate: day, preferredTime: '11:35', occurrenceCount: 2, contact: { name: 'TEST ONLY Calendar Contact', phone: '0000000000' } }));
  const details = []; for (const row of plan.occurrences) { const detail = await s.history.detail(row.bookingId); assert.equal(detail.totalEstimatedAmount, '150.00'); assert.equal(detail.items.length, 2); details.push(detail); }
  const result = await read(); assert.equal(Object.isFrozen(result), true); assert.equal(Object.isFrozen(result.days), true); assert.ok(result.days.every(row => Object.isFrozen(row) && Object.isFrozen(row.byStatus))); assert.equal(result.totalBookings, 2); assert.equal(result.days.length, 2); assert.equal(result.timezone, 'Asia/Ho_Chi_Minh'); assert.equal(result.from, new Date(query.from).toISOString()); assert.equal(result.to, new Date(query.to).toISOString()); assert.equal(result.branchId, null);
  assert.deepEqual(Object.keys(result).sort(), ['from', 'to', 'branchId', 'timezone', 'totalBookings', 'days', 'metric'].sort());
  for (const [index, group] of result.days.entries()) { assert.equal(group.date, new Date(Date.parse(details[index].startAt) + 7 * 3600000).toISOString().slice(0, 10)); assert.equal(group.totalBookings, 1); assert.equal(group.byStatus.PENDING, 1); assert.equal(Object.keys(group.byStatus).length, 8); assert.equal(Object.values(group.byStatus).reduce((sum, count) => sum + count, 0), 1); assert.deepEqual(Object.keys(group).sort(), ['date', 'totalBookings', 'byStatus'].sort()); }
  pass('Current Mobile calendar adapter summary starts empty then reports2realComboBookings/4units as2Bookings across2HCMCdays with exacteight-status counts and canonicalminimalfilterecho, no purchased/private IDs');
  assert.equal((await read({ branchId: f.branchId })).totalBookings, 2); assert.equal((await read({ branchId: randomUUID() })).totalBookings, 0); const nextDay = new Date(Date.parse(day + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10); assert.equal((await read({ to: nextDay + 'T00:00:00+07:00' })).totalBookings, 1);
  own(b.session); assert.equal((await read()).totalBookings, 0); own(a.session); await assert.rejects(read({ customerId: b.session.user.id }), error => error.status === 400); await assert.rejects(read({ from: day + 'T00:00:00Z' }), error => error.status === 400);
  const firstCancel = await request('/bookings/' + details[0].id + '/cancel', 'POST', { expectedVersion: details[0].version, reason: 'TEST ONLY calendar summary terminal count' }); assert.equal(firstCancel.status, 'CANCELLED'); const changed = await read(); assert.equal(changed.days[0].byStatus.CANCELLED, 1); assert.equal(changed.days[1].byStatus.PENDING, 1); assert.equal(result.days[0].byStatus.PENDING, 1);
  pass('Actual Branch/range/secondCustomer filters isolate counts; forgedCustomer/nonmidnight queries400, one explicit cancel changesonlyitsdaytoCANCELLED while originalsummarysnapshot remainsunchanged');
  holdNext = true; held = new Promise(resolve => { release = resolve; }); const got = new Promise(resolve => { arrived = resolve; }), pending = read(); await got; s.client.clearApiSession(); const credentials = await s.auth.login(a.email, a.password); sessions.push(credentials.tokens); const renewed = await s.auth.loadContext(credentials); own(renewed); release(); await assert.rejects(pending, error => error.status === 401); assert.equal((await read()).totalBookings, 2);
  pass('Genuinely held actual summary200 cannot cross currentCustomer reauthentication in the authenticated transport; freshsameCustomerGET recovers2counts without bookingmutation or Mobileadapterclaim');
  await request('/recurring/' + plan.id, 'DELETE', { expectedStatus: 'ACTIVE' }); const remaining = await s.history.detail(details[1].id); assert.equal(remaining.status, 'PENDING'); await request('/bookings/' + remaining.id + '/cancel', 'POST', { expectedVersion: remaining.version, reason: 'TEST ONLY calendar summary final cleanup' });
  const terminal = await read(), upcoming = await s.history.list(); assert.equal(terminal.totalBookings, 2);
  assert.ok(Array.isArray(terminal.days)); assert.equal(terminal.days.length, 2);
  const expectedTerminalDates = Array.from(details, row => new Date(Date.parse(row.startAt) + 7 * 3600000).toISOString().slice(0, 10)).sort();
  assert.deepEqual(Array.from(terminal.days, group => group.date), expectedTerminalDates);
  const expectedTerminalCounts = { PENDING: 0, CONFIRMED: 0, CHECKED_IN: 0, COMPLETED: 0, CANCELLED: 1, NO_SHOW: 0, REJECTED: 0, EXPIRED: 0 };
  for (const group of terminal.days) { assert.equal(group.totalBookings, 1); assert.deepEqual(JSON.parse(JSON.stringify(group.byStatus)), expectedTerminalCounts); }
  assert.equal(terminal.days.reduce((sum, group) => sum + group.totalBookings, 0), terminal.totalBookings);
  assert.equal(upcoming.total, 0); assert.equal(cancelled.size, 2); for (const tokens of sessions) await s.auth.logout(tokens); s.client.clearApiSession(); cleanup = async () => {};
  pass('Both2ComboBookings/plan CANCELLED, summaryretains2terminaldays/upcoming0, all3Customer sessionslogout with account-purchase-auditretained and no catalogue/policy edits');
  const evidence = { task: 'P06-T098', status: 'PASS', createdAt: new Date().toISOString(), scope: 'Current Mobile own-calendar summary adapter over real NEW authenticated HTTP/PostgreSQL; source UI and Native hosts not mounted', observed: { createdPlans: 1, createdBookings: 2, purchasedUnits: 4, estimatedAmountPerBooking: '150.00', distinctOccupiedDays: 2, actualBufferedSummaryBodies: 1, finalOwnTotal: 2, finalOwnUpcomingTotal: 0, sessionsLoggedOut: sessions.length }, results, requests, limits: ['Mobile adapter only; current resource/original calendar UI/dayagenda/Root/native/fullHUIT pending.', 'Over100same-day/all8states/midnightyear/toexclusive/retiredtenant/readonly cases separately proven in actualreplayPG suite; live2purchases are currentruntimeacceptance, not fullsuite.', 'TwoTESTONLYCustomers/oneplan/twoComboBookings4units created; planandBookingsCANCELLED/all3sessionslogout/account-purchase-auditretained. No previewcatalogue/policy/SQLfixture mutation.', 'No schema/OLD/Web/FE/native/newdeps/push/PR changes; fixtureNodecrypto notnativeevidence.'] };
  fs.writeFileSync(path.join(root, '.local/mvp48/mobile-booking-calendar-http-result.json'), JSON.stringify(evidence, null, 2) + '\n'); complete = true; process.stdout.write(JSON.stringify({ task: evidence.task, scenarios: results.length, requests: requests.length, observed: evidence.observed }) + '\n');
})().catch(async error => { release(); try { await cleanup(); } catch (failure) { process.stderr.write('Synthetic cleanup failure: ' + failure.message + '\n'); } complete = true; process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
