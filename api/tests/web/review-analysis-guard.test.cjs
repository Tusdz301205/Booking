const {test} = require('node:test'), assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {catalogHarness} = require('./catalog-harness.cjs');
const tick = () => new Promise(resolve => setImmediate(resolve));

// Exercise the actual shared guardian without modifying its existing tests.
test('pending analysis cannot populate a changed filter, branch, tenant, session or revoked permission', async () => {
  const changes = [
    (h, p) => { h.render({...p, resourceKey: 'rating=5'}); h.flush(); },
    (h, p) => { h.render({...p, branchId: randomUUID()}); h.flush(); },
    h => { h.state.tenantId = randomUUID(); },
    h => { h.state.user = {...h.state.user, sessionId: randomUUID()}; h.state.generation++; },
    h => { h.state.permission = false; },
    h => { h.dispose(); },
  ];
  for (const change of changes) {
    const h = await catalogHarness('src/hooks/useOwnerResource.js', 'useOwnerResource');
    h.state.permissionMode = 'branch.manage';
    const props = {permission: 'branch.manage', branchId: h.branchId, requiredBranch: true, resourceKey: 'rating=1'};
    h.render(props); h.flush();
    await h.reply(0, {id: h.branchId, businessId: h.businessId});
    assert.equal(h.calls[1].method, 'read');
    change(h, props);
    await h.reply(1, {privateAnalysisMarker: true});
    assert.ok(!h.values.some(value => value?.value?.privateAnalysisMarker));
    h.dispose();
  }
});

test('branch ownership mismatch prevents the analysis read; retry reloads after a read failure', async () => {
  const h = await catalogHarness('src/hooks/useOwnerResource.js', 'useOwnerResource');
  h.state.permissionMode = 'branch.manage';
  const props = {permission: 'branch.manage', branchId: h.branchId, requiredBranch: true, resourceKey: 'analysis'};
  h.render(props); h.flush(); await h.reply(0, {id: h.branchId, businessId: randomUUID()});
  assert.equal(h.calls.length, 1); assert.ok(h.render(props).error);
  const retry = h.render(props).reload();
  await h.reply(1, {id: h.branchId, businessId: h.businessId});
  h.calls[2].reject(Error('analysis offline')); await retry;
  assert.equal(h.render(props).error, 'analysis offline');
  const retryAgain = h.render(props).reload();
  await h.reply(3, {id: h.branchId, businessId: h.businessId});
  await h.reply(4, {analyzedReviews: 0}); await retryAgain; await tick();
  assert.equal(h.render(props).ready, true); h.dispose();
});
