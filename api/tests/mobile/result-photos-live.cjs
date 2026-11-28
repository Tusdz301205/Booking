const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { randomUUID } = require('node:crypto');
const { harness } = require('./public-resource-harness.cjs'), { png } = require('../backend/media-fixture.cjs');
const root = path.resolve(__dirname, '../..'), base = 'http://127.0.0.1:3000/api/v1', dir = path.join(root, '.local/mvp48');
let complete = false, cleanup = async () => {};
process.once('beforeExit', () => { if (!complete) { process.stderr.write('Incomplete P06-T120 result photo HTTP acceptance\n'); process.exitCode = 1; } });
(async () => {
  const env = JSON.parse(fs.readFileSync(path.join(dir, 'web-browser-fixture.json'), 'utf8')), f = JSON.parse(fs.readFileSync(path.join(dir, 'public-browser-fixture.json'), 'utf8'));
  assert.ok(env.scope.includes('mvp48_api_preview_20261016a')); assert.equal(f.branchId, env.branchId); assert.equal(f.businessId, env.businessId);
  const requests = [], results = [], listeners = new Set(), auditPath = path.join(dir, 'result-photos-fixtures-120.json');
  const audit = fs.existsSync(auditPath) ? JSON.parse(fs.readFileSync(auditPath, 'utf8')) : { sessionIds: [], mediaIds: [], photoIds: [] };
  const remember = (key, id) => { audit[key] = [...new Set([...audit[key], id])]; fs.writeFileSync(auditPath, JSON.stringify(audit, null, 2) + '\n'); };
  let ownerTokens, created, hold, parentLive = true, disposed = false;
  const app = { currentState: 'active', isAvailable: true, addEventListener: (_kind, fn) => { listeners.add(fn); return { remove: () => listeners.delete(fn) }; } };
  const h = harness({ clock: false, base, entry: 'src/hooks/useResultPhotos.ts', also: ['src/hooks/useResultPhotos.ts', 'src/api/catalogDetail.ts', 'src/api/media.ts', 'src/utils/publicMedia.ts'], mocks: { 'react-native': { AppState: app } }, transport: async (url, init) => {
    assert.ok(url.startsWith(base + '/')); assert.equal(init.method ?? 'GET', 'GET'); assert.equal(init.credentials, 'omit');
    for (const header of ['Authorization', 'Cookie', 'Idempotency-Key']) assert.equal(init.headers.has(header), false);
    const response = await fetch(url, init), body = await response.text(), route = new URL(url).pathname.replace('/api/v1', '');
    requests.push({ path: route, method: 'GET', status: response.status, purpose: 'anonymous-mobile', bearer: false });
    if (response.ok && route.startsWith('/media/result-photos/public/')) {
      // Check the server response before Mobile's defensive projection can
      // remove accidentally exposed subject/proof fields.
      const raw = JSON.parse(body); assert.deepEqual(Object.keys(raw).sort(), ['items', 'total', 'page', 'limit'].sort()); assert.ok(Array.isArray(raw.items));
      for (const item of raw.items) {
        assert.deepEqual(Object.keys(item).sort(), ['id', 'serviceId', 'mediaId', 'sortOrder', 'publishedAt', 'imageType', 'contentUrl'].sort());
        assert.equal(item.serviceId, route.slice('/media/result-photos/public/'.length)); assert.equal(item.imageType, 'RESULT'); assert.equal(item.contentUrl, '/api/v1/media/public/' + item.mediaId);
      }
    }
    const gate = hold && route.startsWith('/media/result-photos/public/') ? hold : null;
    if (gate) { hold = null; gate.ready({ status: response.status, photoPresent: JSON.parse(body).items.some(item => item.id === created.id) }); await gate.release; }
    return new Response(body, { status: response.status, headers: response.headers });
  } });
  const api = h.modules['src/api/media.ts'].mediaApi;
  async function ownerRequest(route, method = 'GET', body, expected) {
    const response = await fetch(base + route, { method, credentials: 'omit', headers: { ...(ownerTokens ? { Authorization: 'Bearer ' + ownerTokens.accessToken } : {}), ...(body === undefined || body instanceof FormData ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: body instanceof FormData ? body : JSON.stringify(body) }) });
    requests.push({ path: route, method, status: response.status, purpose: 'owner-test-fixture', bearer: Boolean(ownerTokens) });
    if (expected !== undefined) { assert.equal(response.status, expected); return undefined; }
    if (!response.ok) throw Error('TEST ONLY Owner fixture ' + route + ' returned ' + response.status);
    return response.json();
  }
  async function publicBytes(id, expected) {
    const response = await fetch(base + '/media/public/' + id, { credentials: 'omit' });
    requests.push({ path: '/media/public/' + id, method: 'GET', status: response.status, purpose: 'anonymous-bytes', bearer: false });
    assert.equal(response.status, expected); assert.match(response.headers.get('cache-control'), /no-store/);
    if (expected === 200) { assert.equal(response.headers.get('content-type'), 'image/png'); assert.deepEqual(Buffer.from(await response.arrayBuffer()), png()); }
    else await response.arrayBuffer();
  }
  cleanup = async () => {
    const failures = [];
    if (created) try { const current = await ownerRequest('/media/result-photos/' + created.id); if (!current.revokedAt) await ownerRequest('/media/result-photos/' + current.id + '/withdraw', 'POST', { expectedUpdatedAt: current.updatedAt }); } catch (error) { failures.push(error); }
    if (!disposed) { h.dispose(); disposed = true; }
    if (ownerTokens) try { await ownerRequest('/auth/logout', 'POST', { refreshToken: ownerTokens.refreshToken, refreshTokenTransport: 'BODY' }); ownerTokens = undefined; } catch (error) { failures.push(error); }
    if (failures.length) throw new AggregateError(failures, 'TEST ONLY result fixture cleanup failed');
  };
  const pass = scenario => { results.push({ scenario, status: 'PASS' }); process.stdout.write('PASS ' + scenario + '\n'); };
  ownerTokens = await ownerRequest('/auth/login', 'POST', { email: env.owner.email, password: env.password, workspace: 'SALON', refreshTokenTransport: 'BODY' }); remember('sessionIds', ownerTokens.sessionId);
  const context = await ownerRequest('/auth/context?workspace=SALON'); assert.equal(context.user.id, env.owner.id); assert.ok(context.scopes.some(s => s.role === 'BUSINESS_OWNER' && s.businessId === env.businessId));
  async function upload(purpose) {
    const form = new FormData(); for (const [key, value] of Object.entries({ purpose, businessId: env.businessId, branchId: env.branchId })) form.append(key, value);
    form.append('file', new Blob([png()], { type: 'image/png' }), 'TEST ONLY synthetic acceptance pixel.png');
    const media = await ownerRequest('/media/upload', 'POST', form); remember('mediaIds', media.id); assert.equal(media.purpose, purpose); assert.equal(media.visibility, 'PRIVATE'); return media;
  }
  const media = await upload('RESULT'), proof = await upload('CONSENT_PROOF'), serviceId = f.services[0].id;
  created = await ownerRequest('/media/result-photos', 'POST', { serviceId, mediaId: media.id, proofMediaId: proof.id, consentSubjectReference: 'TEST ONLY synthetic pixel acceptance subject ' + randomUUID() }); remember('photoIds', created.id);
  assert.equal(created.visibility, 'PRIVATE'); await publicBytes(media.id, 404); await publicBytes(proof.id, 404);
  assert.equal((await api.resultPhotos(serviceId)).items.some(item => item.id === created.id), false);
  await ownerRequest('/media/result-photos/publish', 'POST', { mediaId: media.id, photos: [{ id: created.id, expectedUpdatedAt: created.updatedAt }] }, 409);
  pass('Actual Owner uploads explicitly synthetic TEST ONLY RESULT plus PRIVATE proof; linked private result is absent from anonymous metadata/bytes and publication without consent is rejected');
  const consent = await ownerRequest('/media/result-photos/' + created.id + '/consent', 'PATCH', { capturedAt: new Date(Date.now() - 1000).toISOString(), source: 'TEST ONLY synthetic acceptance fixture; no real customer or beauty photo', version: 'TEST ONLY P06-T120' });
  assert.equal(consent.visibility, 'PRIVATE'); await publicBytes(media.id, 404);
  await ownerRequest('/media/result-photos/publish', 'POST', { mediaId: media.id, photos: [{ id: created.id, expectedUpdatedAt: consent.updatedAt }] });
  const primary = await h.modules['src/api/catalogDetail.ts'].catalogDetailApi.service(serviceId);
  let source = { primary, isCurrent: value => parentLive && value === source.primary };
  const frame = () => { const view = h.renderWith(h.modules['src/hooks/useResultPhotos.ts'].useResultPhotos, source, true); h.flush(); return view; };
  const until = async predicate => { const end = Date.now() + 12000; for (;;) { const view = frame(); if (predicate(view)) return view; if (Date.now() > end) throw Error('Actual result hook readiness ' + view.phase + '/' + view.error?.status); await new Promise(resolve => setTimeout(resolve, 15)); } };
  let view = await until(v => v.phase === 'READY'), photo = view.items.find(item => item.id === created.id);
  assert.ok(photo); assert.equal(view.isCurrent(photo), true); assert.equal(photo.imageType, 'RESULT'); assert.equal(photo.serviceId, serviceId); assert.equal(photo.mediaId, media.id);
  assert.deepEqual(Object.keys(photo).sort(), ['id', 'serviceId', 'mediaId', 'sortOrder', 'publishedAt', 'imageType', 'contentUrl'].sort());
  assert.equal(h.modules['src/utils/publicMedia.ts'].publicMediaUri(photo.mediaId, photo.contentUrl), base.replace('/api/v1', '') + photo.contentUrl);
  await publicBytes(media.id, 200); await publicBytes(proof.id, 404);
  assert.equal((await api.gallery('service', serviceId)).items.some(item => item.mediaId === media.id), false);
  pass('After real consent and publication, current Service hook exposes only RESULT public allowlist; exact synthetic PNG bytes are public/no-store, proof stays private and promotional gallery excludes RESULT');
  async function held(change, restore, unmount = false, photoPresent = true) {
    let ready, release, timer; const observed = new Promise(resolve => { ready = resolve; }), gate = new Promise(resolve => { release = resolve; }); hold = { ready, release: gate };
    const prior = view, oldPhoto = prior.items.find(item => item.id === created.id), reload = prior.reload();
    try {
      const response = await Promise.race([observed, reload.then(() => { throw Error('Result read settled before hold'); }), new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Actual result response not observed')), 30000); })]);
      assert.equal(response.status, 200); assert.equal(response.photoPresent, photoPresent); if (photoPresent) assert.ok(oldPhoto);
      change(); if (oldPhoto) assert.equal(prior.isCurrent(oldPhoto), false); release(); await reload;
      if (!unmount) { const hidden = frame(); assert.equal(hidden.items.length, 0); restore(); view = await until(v => v.phase === 'READY'); const fresh = view.items.find(item => item.id === created.id); assert.ok(fresh); assert.equal(view.isCurrent(fresh), true); assert.equal(view.isCurrent(oldPhoto), false); }
    } finally { clearTimeout(timer); release(); await reload; hold = null; }
  }
  await held(() => { parentLive = false; }, () => { parentLive = true; });
  const emit = state => { app.currentState = state; for (const listener of [...listeners]) listener(state); };
  await held(() => emit('background'), () => emit('active'));
  const stale = photo, oldView = view, pending = view.reload(); assert.equal(oldView.isCurrent(stale), false); await pending; view = await until(v => v.phase === 'READY'); assert.equal(view.isCurrent(stale), false);
  photo = view.items.find(item => item.id === created.id); assert.ok(photo);
  const published = await ownerRequest('/media/result-photos/' + created.id); await ownerRequest('/media/result-photos/' + created.id + '/withdraw', 'POST', { expectedUpdatedAt: published.updatedAt });
  await publicBytes(media.id, 404); await publicBytes(proof.id, 404); await view.reload(); view = await until(v => v.phase === 'READY');
  assert.equal(view.items.some(item => item.id === created.id), false); assert.equal(oldView.isCurrent(photo), false); assert.equal(view.isCurrent(photo), false);
  assert.equal((await api.resultPhotos(serviceId)).items.some(item => item.id === created.id), false);
  const withdrawn = await ownerRequest('/media/result-photos/' + created.id); assert.equal(withdrawn.visibility, 'PRIVATE'); assert.ok(withdrawn.revokedAt);
  pass('Real Owner withdrawal immediately rejects the former public byte URL and fresh Mobile metadata; previous hook photo identities are revoked, private consent proof never becomes public');
  await held(() => { h.dispose(); disposed = true; }, () => {}, true, false);
  const count = requests.length; await view.reload(); await view.loadMore(); assert.equal(requests.length, count); assert.equal(listeners.size, 0); assert.equal(h.late, 0);
  await cleanup(); cleanup = async () => {};
  pass('Two held actual200 bodies containing published photo cannot revive URLs after parent proof loss or Native background; post-withdrawal empty200 discarded on unmount, fresh foreground rereads, listeners0 and Owner logout/private history retained');
  const evidence = { task: 'P06-T120', status: 'PASS', createdAt: new Date().toISOString(), scope: 'Current anonymous Service result-photo adapter/resource through actual HTTP/PostgreSQL', results, requests, observed: { uploads: 2, resultPhotos: 1, consentCaptured: 1, publications: 1, withdrawals: 1, positiveExactPngBytes: 1, deniedWithoutConsent: 1, heldActual200Discarded: 3, heldPositivePublished200: 2, heldEmptyAfterWithdrawal200: 1, ownerSessionsLoggedOut: 1, finalListeners: listeners.size, lateUpdates: h.late }, limits: ['Explicit synthetic single-pixel TEST ONLY fixture, not a real customer, consent record or beauty outcome; retained private/revoked in isolated development DB.', 'Controlled React/Native hook host over actual API, no rendered result-photo component, original ServiceDetail integration, emulator/device or Root/HUIT/P6/P7/P8 acceptance.', 'Withdrawal enforced by server on every byte read; hook clears previous URLs after reload/proof/foreground. No realtime push or deletion of already downloaded images is claimed.', 'Stale429, deadline, pagination and failure/cooldown cases are offline tests; actual held responses are200: two positive published bodies at parent/Native invalidation and one empty after withdrawal at unmount. No Backend/Web/OLD/schema/dependency edits.'] };
  fs.writeFileSync(path.join(dir, 'result-photos-http-result.json'), JSON.stringify(evidence, null, 2) + '\n'); complete = true;
  process.stdout.write(JSON.stringify({ task: evidence.task, scenarios: results.length, requests: requests.length, observed: evidence.observed }) + '\n');
})().catch(async error => { try { await cleanup(); } catch (failure) { process.stderr.write(failure.message + '\n'); } complete = true; process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
