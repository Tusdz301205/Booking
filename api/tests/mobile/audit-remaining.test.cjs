const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { harness } = require('./public-resource-harness.cjs');
const { setup, all, text } = require('./booking-ui-harness.cjs');
const { session } = require('./profile-fixture.cjs');
const settle = async () => { for (let i = 0; i < 15; i++) await Promise.resolve(); await new Promise(resolve => setImmediate(resolve)); };
const wallet = () => ({ internalTest: false, topUpAvailable: true, topUpLimits: {minimum: '1000', maximum: '500000'}, wallet: { scope: 'LIVE_LAB', availableVnd: '500000', heldVnd: '0' }, history: [], topUps: [], total: 0 });

test('API deadline bounds stalled headers, JSON bodies and private image bodies, aborting transport', async t => {
  for (const mode of ['headers', 'json', 'blob']) {
    const h = harness({ entry: 'src/api/client.ts', also: ['src/api/client.ts'], transport: async () => {
      if (mode === 'headers') return new Promise(() => {});
      return { ok: true, text: () => new Promise(() => {}), blob: () => new Promise(() => {}) };
    } });
    t.after(h.dispose);
    const api = h.modules['src/api/client.ts'];
    if (mode === 'blob') api.replaceApiSession(session());
    const pending = mode === 'blob' ? api.apiRequest('/image', {}, 'account.self', 'blob') : api.publicRequest('/catalog');
    const rejected = assert.rejects(pending, error => error.status === 408);
    await settle(); h.advance(15000); await rejected;
    assert.equal(h.calls.length, 1);
    assert.equal(h.calls[0].init.signal.aborted, true);
    assert.equal(h.timers.size, 0);
  }
});

test('caller cancellation settles an uncooperative transport and clears its deadline', async t => {
  const h = harness({ entry: 'src/api/client.ts', also: ['src/api/client.ts', 'src/utils/requestDeadline.ts'], transport: () => new Promise(() => {}) });
  t.after(h.dispose);
  const controller = new AbortController(), api = h.modules['src/api/client.ts'];
  const pending = h.modules['src/utils/requestDeadline.ts'].withRequestDeadline(signal => api.publicRequest('/catalog', { signal }), controller.signal);
  const rejected = assert.rejects(pending, error => error.status === 0);
  controller.abort(); await rejected;
  assert.equal(h.calls[0].init.signal.aborted, true);
  assert.equal(h.timers.size, 0);
});

test('catalog feeds settle hung aggregate loaders, allow retry and fence obsolete pages', async t => {
  const h = harness({ entry: 'src/utils/catalogFeed.ts', also: ['src/utils/catalogFeed.ts'] });
  t.after(h.dispose);
  const pending = [], feed = h.modules['src/utils/catalogFeed.ts'].createCatalogFeed({
    initial: {}, normalize: () => ({ limit: 1 }), load: (query, lifetime) => new Promise(resolve => pending.push({ query, lifetime, resolve })),
  });
  t.after(feed.dispose);
  const first = feed.initialize(); await settle(); h.advance(15000); await first;
  assert.equal(feed.getSnapshot().error.status, 408);
  assert.equal(pending[0].lifetime.signal.aborted, true);
  const retry = feed.reload(); await settle();
  pending[0].resolve({ items: [{ id: 'OLD' }], total: 1, page: 1, limit: 1 });
  pending[1].resolve({ items: [{ id: 'CURRENT' }], total: 1, page: 1, limit: 1 });
  await retry;
  assert.equal(feed.getSnapshot().items[0].id, 'CURRENT');
});

test('wallet polling does not overlap slow reads and publishes the completed current response', async t => {
  const reads = [], h = setup({ mode: 'wallet', handle: route => route === '/wallet' ? new Promise(resolve => reads.push(resolve)) : undefined });
  t.after(h.dispose);
  await h.paint(); h.advance(7000); await h.paint(); h.advance(7000); await h.paint();
  assert.equal(reads.length, 1);
  reads[0](new Response(JSON.stringify(wallet())));
  assert.match(text(await h.paint()), /500\.000/);
  h.advance(7000); await h.paint(); assert.equal(reads.length, 2);
  h.emit('background'); await h.paint();
  assert.equal(h.calls.at(-1).init.signal.aborted, true);
  assert.doesNotMatch(text(h.render()), /500\.000/);
});

test('deposit polling is singleflight and aborts its active read on background', async t => {
  const h = setup({ mode: 'deposit', handle: route => /^\/payments\//.test(route) ? new Promise(() => {}) : undefined });
  h.props.bookingId = randomUUID();
  t.after(h.dispose);
  await h.paint(); h.advance(7000); await h.paint(); h.advance(7000); await h.paint();
  assert.equal(h.calls.length, 1);
  h.emit('background'); await h.paint();
  assert.equal(h.calls[0].init.signal.aborted, true);
});

test('top-up timeout unlocks recovery while retaining exactly the original key and body', async t => {
  const posts = [], h = setup({ mode: 'wallet', handle: (route, init) => {
    if (route === '/wallet') return new Response(JSON.stringify(wallet()));
    if (route === '/wallet/topups') { posts.push(init); return posts.length === 1 ? new Promise(() => {}) : new Response('{}'); }
  } });
  t.after(h.dispose);
  let tree = await h.paint();
  all(tree, 'AppButton', p => p.label === 'Tạo mã QR nạp tiền')[0].props.onPress();
  await h.paint(); h.advance(15000); tree = await h.paint();
  const retry = all(tree, 'AppButton', p => p.label === 'Kiểm tra lại yêu cầu nạp')[0];
  assert.equal(retry.props.disabled, false);
  retry.props.onPress(); await h.paint();
  assert.equal(posts.length, 2);
  assert.equal(posts[0].body, posts[1].body);
  assert.equal(posts[0].headers.get('Idempotency-Key'), posts[1].headers.get('Idempotency-Key'));
});

test('malformed wallet history, transfers, limits and top-ups become retryable errors instead of render crashes', async t => {
  const bad = [
    { ...wallet(), history: null },
    { ...wallet(), topUps: [{ id: 'TEST', amountVnd: 'invalid' }] },
    { ...wallet(), topUpLimits: { minimum: 'broken', maximum: '1', total: '2' } },
    { ...wallet(), total: 1, history: [{ id: 'TEST', kind: 'REFUND', amountVnd: 'invalid', createdAt: '2026-11-02T00:00:00Z' }] },
    { ...wallet(), total: 1, history: [{ id: 'TEST', kind: 'HOLD', amountVnd: '1', createdAt: '2026-11-02T00:00:00Z', availableAfterVnd: '2' }] },
  ];
  for (const data of bad) {
    const h = setup({ mode: 'wallet', handle: () => new Response(JSON.stringify(data)) }); t.after(h.dispose);
    const tree = await h.paint();
    assert.match(text(tree), /Dữ liệu ví chưa hợp lệ/);
    assert.equal(all(tree, 'AppButton', p => p.label === 'Tạo mã QR nạp tiền').length, 0);
  }
});

test('venue search pages beyond 100 branches and searches the branch name using server pagination', async t => {
  const { harness } = require('./search-screen-harness.cjs');
  const business = { id: randomUUID(), name: 'TEST Beauty', slug: 'test', description: null, contactEmail: null, contactPhone: null };
  const district = { id: randomUUID(), name: 'TEST District', code: 'TEST' };
  const branches = Array.from({ length: 101 }, (_, i) => ({ id: randomUUID(), businessId: business.id, business,
    name: i === 100 ? 'TEST Riverside' : 'TEST Branch ' + i, address: 'TEST Address', timezone: 'Asia/Ho_Chi_Minh', district }));
  const h = harness({ transport: async url => {
    const u = new URL(url), q = u.searchParams, page = Number(q.get('page')), limit = Number(q.get('limit'));
    const rows = u.pathname.endsWith('/branches') ? branches.filter(b => !q.get('search') || b.name.includes(q.get('search'))) : [];
    return new Response(JSON.stringify({ items: rows.slice((page - 1) * limit, page * limit), total: rows.length, page, limit }));
  } }); t.after(h.dispose);
  const paint = async () => { let tree; for (let n = 0; n < 6; n++) { tree = h.render(); h.flush(); await settle(); } return tree; };
  let tree = await paint(); h.find(tree, 'Segmented').props.onChange('venues'); tree = await paint();
  for (let i = 0; i < 5; i++) { h.find(tree, 'FlatList').props.ListFooterComponent.props.onPress(); tree = await paint(); }
  assert.equal(h.find(tree, 'FlatList').props.data.length, 101);
  assert.equal(h.find(tree, 'FlatList').props.ListFooterComponent, null);
  h.find(tree, 'TextInput', p => p.accessibilityLabel === 'Tìm dịch vụ hoặc cơ sở').props.onChangeText('Riverside'); tree = await paint();
  assert.equal(h.find(tree, 'FlatList').props.data[0].branch.name, 'TEST Riverside');
  assert.equal(h.calls.some(call => /\/branches\/business\//.test(call.url)), false);
});

test('same-name category choices and selected chip include their distinct businesses', async t => {
  const { harness } = require('./search-screen-harness.cjs');
  const categories = ['TEST Salon A', 'TEST Salon B'].map(businessName => ({ id: randomUUID(), businessId: randomUUID(), name: 'Nail', slug: 'nail', businessName }));
  const h = harness({ transport: async url => {
    const u = new URL(url), q = u.searchParams, items = u.pathname.endsWith('/services/categories') ? categories : [];
    return new Response(JSON.stringify({ items, total: items.length, page: Number(q.get('page')), limit: Number(q.get('limit')) }));
  } }); t.after(h.dispose);
  let tree;
  for (let n = 0; n < 6; n++) { tree = h.render(); h.flush(); await settle(); }
  const a = h.find(tree, 'Chip', p => p.label === 'Nail · TEST Salon A'), b = h.find(tree, 'Chip', p => p.label === 'Nail · TEST Salon B');
  assert.ok(a && b); b.props.onPress(); tree = h.render(); h.flush();
  assert.ok(h.find(tree, 'Chip', p => p.label === 'Nail · TEST Salon B' && p.selected));
});
