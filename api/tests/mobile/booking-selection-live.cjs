const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { randomUUID } = require('node:crypto');
const { harness } = require('./public-resource-harness.cjs');
const root = path.resolve(__dirname, '../..'), base = 'http://127.0.0.1:3000/api/v1';
let completed = false, release = () => {}, teardown = () => {}, fixtureCleanup = async () => {};
process.once('beforeExit', () => { if (!completed) { process.stderr.write('Incomplete P06-T080 live acceptance\n'); process.exitCode = 1; } });
(async () => {
  const env = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/web-browser-fixture.json'), 'utf8')); assert.ok(env.scope.includes('mvp48_api_preview_20261016a'));
  const fixture = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/public-browser-fixture.json'), 'utf8')), requests = [], fixtureRequests = [], results = [], observed = {}, listeners = new Set();
  let heldPath = null, arrived, held;
  const app = { currentState: 'active', isAvailable: true, addEventListener: (_kind, listener) => { listeners.add(listener); return { remove: () => listeners.delete(listener) }; } }, emit = state => { app.currentState = state; for (const listener of [...listeners]) listener(state); };
  const h = harness({ entry: 'src/hooks/useBookingSelection.ts', also: ['src/api/bookingSelection.ts'], base, clock: false, mocks: { 'react-native': { AppState: app } }, transport: async (url, init) => {
    const parsed = new URL(url), route = parsed.pathname.replace('/api/v1', ''); assert.ok(url.startsWith(base + '/')); assert.equal(init.method ?? 'GET', 'GET'); assert.equal(init.credentials, 'omit'); assert.ok(init.signal instanceof AbortSignal);
    for (const key of ['Authorization', 'Cookie', 'Proxy-Authorization', 'Idempotency-Key']) assert.equal(init.headers.has(key), false);
    const hold = heldPath === route; if (hold) heldPath = null;
    const response = await fetch(url, init), body = await response.text(); requests.push({ path: route, query: parsed.search, status: response.status, method: 'GET', bearer: false, actualBufferedBodyHeld: hold });
    if (hold) { arrived(); await held; } return new Response(body, { status: response.status, headers: response.headers });
  } }); teardown = h.dispose;
  const api = h.modules['src/api/bookingSelection.ts'].bookingSelectionApi, options = () => ({ signal: new AbortController().signal });
  const firstPage = await h.catalog.services({ branchId: fixture.branchId, page: 1, limit: 20 }, options()), secondPage = await h.catalog.services({ branchId: fixture.branchId, page: 2, limit: 20 }, options());
  assert.ok(firstPage.total > 20); assert.ok(secondPage.items.length > 0); assert.equal(firstPage.total, firstPage.items.length + secondPage.items.length);
  const all = [...firstPage.items, ...secondPage.items], selected = [secondPage.items[0], firstPage.items[0]], initial = { branchId: fixture.branchId, serviceIds: selected.map(item => item.id), initialStaffId: fixture.staff[0].id };
  assert.equal(firstPage.items.some(item => item.id === selected[0].id), false); observed.actualCatalogTotal = firstPage.total; observed.offPageSelectedId = selected[0].id;
  let input = initial, enabled = true;
  const render = () => h.render(input, enabled), pause = () => new Promise(resolve => setTimeout(resolve, 5)), pass = scenario => { results.push({ scenario, status: 'PASS' }); process.stdout.write('PASS ' + scenario + '\n'); };
  const arm = route => { heldPath = route; held = new Promise(resolve => { release = resolve; }); return new Promise(resolve => { arrived = resolve; }); };
  async function until(predicate) { const end = Date.now() + 20000; while (Date.now() < end) { const view = render(); h.flush(); if (predicate(view)) return view; await pause(); } throw Error('Actual booking selection condition timed out'); }
  async function healthy(before, reads, kind) { const view = await until(value => value.phase === 'READY'); assert.equal(requests.length, before + reads); assert.equal(view.data.kind, kind); assert.equal(view.isCurrent(view.data), true); return view; }
  let count = requests.length; render(); h.flush(); h.restart(); let view = await healthy(count, 5, 'services');
  assert.deepEqual(Array.from(view.data.services, item => item.id), initial.serviceIds); assert.deepEqual(Array.from(view.data.services, item => item.price), selected.map(item => item.price)); assert.equal(view.data.requestedStaff.id, fixture.staff[0].id); assert.equal(view.data.branch.businessId, view.data.business.id); assert.equal(view.data.branch.timezone, 'Asia/Ho_Chi_Minh');
  const first = view; input = { initialStaffId: initial.initialStaffId, serviceIds: [...initial.serviceIds], branchId: initial.branchId }; assert.equal(render().data, first.data); h.flush(); await pause(); assert.equal(requests.length, count + 5); assert.equal(Object.isFrozen(view.data.services), true);
  pass('Actual Service selection includes a proven off-page public Service and preserves requested order/exact prices/publicsameBranchStaff in five reads through Strict/equal-inline rendering');

  count = requests.length; const explicitAll = await api.resolve({ branchId: fixture.branchId, serviceIds: all.map(item => item.id).reverse() }, options());
  assert.equal(requests.length, count + all.length + 2); assert.deepEqual(Array.from(explicitAll.services, item => item.id), all.map(item => item.id).reverse()); assert.equal(explicitAll.requestedStaff, null); assert.ok(requests.slice(count).every(item => item.query === '')); observed.explicitSelectedIds = all.length;
  pass('Explicitly selecting the actual complete small fixture set uses exactly N+2 current detail reads without first-page absence inference, pagination inside the resolver or Staff qualification/price/slot queries');

  count = requests.length; input = { branchId: fixture.branchId, comboId: fixture.combo.id }; assert.equal(render().data, undefined); assert.equal(first.isCurrent(first.data), false); await first.reload(); h.flush(); view = await healthy(count, 3, 'combo');
  assert.equal(view.data.combo.id, fixture.combo.id); assert.equal(view.data.combo.name, fixture.combo.name); assert.equal(view.data.combo.members.reduce((sum, member) => sum + member.quantity, 0), view.data.combo.totalUnits); assert.ok(view.data.combo.members.length > 0); assert.equal('serviceIds' in view.data.intent, false); observed.comboUnits = view.data.combo.totalUnits;
  pass('Actual exclusive Combo selection reads Branch/Business/current Combo only and preserves its real member recipe/quantities, while previous Service receipt authority is revoked before effects');

  // The existing preview has no second public Branch. Build one isolated
  // TEST ONLY Branch through current Owner/document/Admin approval APIs; all
  // privileged fixture traffic is separate from the anonymous resolver proof.
  const fixtureCall = async (method, route, body, token) => {
    const headers = new Headers(); if (token) headers.set('Authorization', 'Bearer ' + token);
    if (body !== undefined && !(body instanceof FormData)) headers.set('Content-Type', 'application/json');
    const response = await fetch(base + route, { method, credentials: 'omit', headers, ...(body === undefined ? {} : { body: body instanceof FormData ? body : JSON.stringify(body) }), signal: AbortSignal.timeout(20000) });
    const text = await response.text(); fixtureRequests.push({ path: route, method, status: response.status, bearer: Boolean(token) });
    assert.ok(response.ok, 'Fixture API failed ' + method + ' ' + route + ' status ' + response.status); return text ? JSON.parse(text) : undefined;
  };
  const owner = await fixtureCall('POST', '/auth/login', { email: env.owner.email, password: env.password, workspace: 'SALON', refreshTokenTransport: 'BODY' });
  const admin = await fixtureCall('POST', '/auth/login', { email: env.admin.email, password: env.password, workspace: 'PLATFORM', refreshTokenTransport: 'BODY' });
  let createdBranch, closed = false;
  fixtureCleanup = async () => {
    if (closed) return;
    if (createdBranch) await fixtureCall('DELETE', '/branches/' + createdBranch.id, undefined, owner.accessToken);
    for (const session of [owner, admin]) await fixtureCall('POST', '/auth/logout', { refreshToken: session.refreshToken, refreshTokenTransport: 'BODY' }, session.accessToken);
    closed = true;
  };
  const documents = await fixtureCall('GET', '/business/' + fixture.businessId + '/documents?page=1&limit=20', undefined, owner.accessToken);
  let mediaId = documents.items[0]?.mediaId;
  if (!mediaId) {
    const form = new FormData(); form.append('purpose', 'LEGAL_DOCUMENT'); form.append('businessId', fixture.businessId);
    form.append('file', new Blob(['%PDF-1.7\nTEST ONLY selection fixture structural evidence\n%%EOF\n'], { type: 'application/pdf' }), 'TEST ONLY selection.pdf');
    mediaId = (await fixtureCall('POST', '/media/upload', form, owner.accessToken)).id; observed.syntheticLegalMediaCreated = true;
  } else observed.syntheticLegalMediaCreated = false;
  createdBranch = await fixtureCall('POST', '/branches/business/' + fixture.businessId, { name: 'TEST ONLY selection scope ' + randomUUID(), address: 'TEST ONLY synthetic cross-Branch fixture', districtId: view.data.branch.district.id }, owner.accessToken);
  await fixtureCall('POST', '/branches/' + createdBranch.id + '/documents', { mediaId, documentType: 'TEST_ONLY_SELECTION' }, owner.accessToken);
  const submitted = await fixtureCall('POST', '/branches/' + createdBranch.id + '/submit', {}, owner.accessToken);
  await fixtureCall('POST', '/admin/approvals/branches/' + createdBranch.id + '/review', { decision: 'APPROVE', expectedUpdatedAt: submitted.updatedAt, note: 'TEST ONLY synthetic Mobile selection fixture' }, admin.accessToken);
  const foreignBranchId = createdBranch.id;
  count = requests.length;
  await assert.rejects(api.resolve({ branchId: foreignBranchId, serviceIds: [fixture.services[0].id] }, options()), error => error.status === 409);
  await assert.rejects(api.resolve({ branchId: fixture.privateBranch.id, serviceIds: [fixture.services[0].id] }, options()), error => error.status === 404);
  await assert.rejects(api.resolve({ branchId: fixture.branchId, serviceIds: [fixture.privateService.id] }, options()), error => error.status === 404);
  await assert.rejects(api.resolve({ branchId: fixture.branchId, serviceIds: [fixture.services[0].id], initialStaffId: fixture.privateStaff.id }, options()), error => error.status === 404);
  assert.equal(requests.length, count + 11); observed.scopeNegativeReads = 11;
  pass('Actual different approved public Branch with a foreign selected Service fails409; crafted cached private Branch/Service/Staff scopes stay404 with no partial or default selection');

  const old = view, seen = arm('/branches/' + fixture.branchId), pending = view.reload(); assert.equal(view.reload(), pending); await seen; count = requests.length;
  input = initial; assert.equal(render().data, undefined); assert.equal(old.isCurrent(old.data), false); release(); await pending; await pause(); assert.equal(requests.length, count);
  h.flush(); view = await healthy(count, 5, 'services'); assert.equal(old.isCurrent(old.data), false);
  pass('Genuinely buffered old successful Branch body released after new intent render but before passive cleanup starts zero old Business/Service/Staff followups; new composition alone proceeds');

  const seenNative = arm('/branches/' + fixture.branchId), oldWork = view.reload(); await seenNative; const heldCall = h.calls.at(-1); emit('background'); emit('active'); assert.equal(heldCall.init.signal.aborted, true); assert.equal(view.isCurrent(view.data), false); count = requests.length;
  input = { branchId: fixture.branchId, comboId: fixture.combo.id }; render(); h.flush(); view = await healthy(count, 3, 'combo'); const currentReceipt = view.data; release(); await oldWork; await pause(); assert.equal(requests.length, count + 3); assert.equal(render().data, currentReceipt); h.flush();
  pass('Controlled Native pause/resume synchronously aborts a genuinely held old Branch response; only the fresh Combo chain publishes and no old linked metadata or receipt revives');

  count = requests.length; enabled = false; assert.equal(render().phase, 'SUSPENDED'); h.flush(); input = { branchId: fixture.branchId, serviceIds: [] }; enabled = true; assert.equal(render().error.status, 400); h.flush(); await pause(); assert.equal(requests.length, count);
  input = { branchId: fixture.branchId, comboId: fixture.combo.id }; view = await healthy(count, 3, 'combo');
  const seenUnmount = arm('/branches/' + fixture.branchId), lastWork = view.reload(); await seenUnmount; const captured = view.reload; count = requests.length; teardown(); release(); await lastWork; await captured(); await pause(); assert.equal(requests.length, count); assert.equal(listeners.size, 0); assert.equal(h.late, 0); assert.equal(view.isCurrent(view.data), false);
  pass('Disabled/invalid intent performs no lookup, valid recovery revalidates, and unmount during a real held Branch body removes Native listeners and prevents all child reads/late state/captured actions');

  await fixtureCleanup(); observed.syntheticBranchArchived = true;
  const evidence = { task: 'P06-T080', status: 'PASS', createdAt: new Date().toISOString(), scope: 'Actual selection API/hook/current catalog DTOs over dedicated NEW anonymous HTTP/PostgreSQL; real off-page IDs, isolated second Branch created/approved through APIs then archived, genuinely buffered server responses', observed, results, requests, fixtureRequests,
    limits: ['Initial two catalog pages are bounded fixture setup to prove off-page membership, not resolver pagination. Resolver reads only explicitly selected IDs; actual N captured above, max100 offline.',
      'Every public endpoint has its own snapshot; this composition is not an atomic catalog transaction, price quote, Staff qualification, reservation or availability proof. Future slot/create APIs revalidate.',
      'Actual Combo fixture has its current recipe; positive memberVariant shape/order edges additionally offline. Native events/render scheduling/body delivery controlled; no mounted originalBooking/Root/native device acceptance.',
      'Private-ID input intentionally crafted as cachedscope to test404; no claim those IDs came from public discovery. Scope409 uses real current public resources.',
      'Privileged setup only created one TEST ONLY Branch, attached existing Business legal media (or uploaded structural test evidence if none), submitted and approved it; cleanup soft-archives that Branch and logs out both sessions, preserving audit/document history. No existing Branch/catalog/Booking/policy data mutated.',
      'Selection bootstrap only; preserved Booking UI/contact/options/variants/quote-policy-slots-checkout wiring still required. No Backend/schema/OLD/Web/newdeps/native/push/PR changes.'] };
  fs.writeFileSync(path.join(root, '.local/mvp48/mobile-booking-selection-http-result.json'), JSON.stringify(evidence, null, 2) + '\n'); completed = true;
  process.stdout.write(JSON.stringify({ task: evidence.task, status: evidence.status, scenarios: results.length, requests: requests.length, observed }) + '\n');
})().catch(async error => { release(); teardown(); try { await fixtureCleanup(); } catch (failure) { process.stderr.write('Fixture cleanup failed: ' + failure.message + '\n'); } completed = true; process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
