const {test} = require('node:test');
const assert = require('node:assert/strict');
const {find, label} = require('./presentation-harness.cjs');
const {harness} = require('./payments-harness.cjs');

const wallet = () => ({simulation: false, internalTest: false, wallet: {scope: 'LIVE_LAB', availableVnd: '150000', heldVnd: '0'}, history: [], topUps: [], total: 0, page: 1, limit: 20, topUpAvailable: false, liveLabEligible: false, topUpLimits: null});
const deposit = (version = 0) => ({role: 'BUSINESS_OWNER', canRecordStore: true, deposit: {fundingSource: 'SIMULATED_WALLET', walletScope: 'DEMO', status: 'APPLIED', version, amountVnd: '30', remainingVnd: '70', storeReceivedAt: null, refunds: []}});

for (const kind of ['wallet', 'deposit']) {
  test(`${kind}: ten poll ticks coalesce behind one slow read and its response is published`, async t => {
    const h = await harness(kind); t.after(() => h.dispose()); h.render(); await h.flush();
    for (let i = 0; i < 10; i++) h.tick();
    h.events.get('focus')?.();
    assert.equal(h.reads.length, 1);
    assert.equal(h.reads[0].options.signal.aborted, false);
    await h.reply(0, kind === 'wallet' ? wallet() : deposit());
    const tree = h.render();
    if (kind === 'wallet') assert.equal(tree.data.wallet.availableVnd, '150000');
    else assert.ok(find(tree, node => node.type === 'dl'));
    h.tick(); assert.equal(h.reads.length, 2);
  });

  test(`${kind}: hidden polling pauses; focus/visibility resume only one read`, async t => {
    const h = await harness(kind); t.after(() => h.dispose()); h.render(); await h.flush();
    await h.reply(0, kind === 'wallet' ? wallet() : deposit());
    h.doc.visibilityState = 'hidden'; h.tick(); h.events.get('focus')?.();
    assert.equal(h.reads.length, 1);
    h.doc.visibilityState = 'visible'; h.events.get('visibilitychange')?.(); h.tick();
    assert.equal(h.reads.length, 2);
  });

  test(`${kind}: unmount aborts the read and ignores a transport that still resolves`, async () => {
    const h = await harness(kind); h.render(); await h.flush(); h.dispose();
    assert.equal(h.reads[0].options.signal.aborted, true);
    const before = h.updates;
    await h.reply(0, kind === 'wallet' ? wallet() : deposit());
    assert.equal(h.updates, before); assert.equal(h.events.size, 0);
  });

  test(`${kind}: a rendered new scope fences the old read before effect cleanup`, async t => {
    const h = await harness(kind); t.after(() => h.dispose()); h.render(); await h.flush();
    const oldFocus = h.events.get('focus'); h.switchScope(); h.render(); const before = h.updates;
    oldFocus?.();
    await h.reply(0, kind === 'wallet' ? wallet() : deposit());
    assert.equal(h.updates, before); assert.equal(h.reads.length, 1);
    await h.flush(); assert.equal(h.reads.length, 2);
    await h.reply(1, kind === 'wallet' ? {...wallet(), wallet: {...wallet().wallet, availableVnd: '250000'}} : deposit(1));
    if (kind === 'wallet') assert.equal(h.render().data.wallet.availableVnd, '250000');
    else assert.ok(find(h.render(), node => node.type === 'dl'));
    h.switchAccount(); h.render(); await h.flush(); assert.equal(h.reads.length, 3);
  });

  test(`${kind}: changing scope aborts a pending read and leaves the new read independent`, async t => {
    const h = await harness(kind); t.after(() => h.dispose()); h.render(); await h.flush();
    h.switchScope(); h.render(); await h.flush();
    assert.equal(h.reads[0].options.signal.aborted, true); assert.equal(h.reads[1].options.signal.aborted, false);
    const before = h.updates;
    await h.reply(0, kind === 'wallet' ? wallet() : deposit());
    assert.equal(h.updates, before); h.tick(); assert.equal(h.reads.length, 2);
  });

  test(`${kind}: a mutation cancels its stale read and polling waits until the mutation finishes`, async t => {
    const h = await harness(kind); t.after(() => h.dispose()); h.render(); await h.flush();
    await h.reply(0, kind === 'wallet' ? wallet() : deposit());
    let tree = h.render();
    if (kind === 'deposit') {find(tree, node => node.type === 'input').props.onChange({target: {value: 'TEST reference'}}); tree = h.render();}
    h.tick(); assert.equal(h.reads.length, 2);
    const action = kind === 'wallet' ? tree.act('/wallet/topups', {amountVnd: '100000'}, {idempotent: true}) : find(tree, node => node.type === 'button' && label(node)?.startsWith('Ghi nhận đã thu')).props.onClick();
    assert.equal(h.posts.length, 1); assert.equal(h.reads[1].options.signal.aborted, true);
    const before = h.updates;
    await h.reply(1, kind === 'wallet' ? wallet() : deposit(9));
    assert.equal(h.updates, before); assert.equal(h.changed, 0);
    h.tick(); h.events.get('focus')?.(); assert.equal(h.reads.length, 2);
    h.posts[0].resolve(kind === 'wallet' ? {internalTest: false, simulation: false, topUp: {id: 'TEST invoice', code: 'WLTESTONLY', provider: 'SEPAY_LIVE', amountVnd: '100000', status: 'PENDING', expiresAt: '2035-01-01T00:00:00Z', qrUrl: null}} : {success: true}); await action; h.render(); await h.flush();
    assert.equal(h.reads.length, 3);
  });
}
