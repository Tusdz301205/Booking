const test = require('node:test'), assert = require('node:assert/strict');
const { setup, paint } = require('./branch-promotions-harness.cjs');
const settle = async () => { for (let n = 0; n < 12; n++) await Promise.resolve(); await new Promise(resolve => setImmediate(resolve)); };
const link = (f, tree) => f.find(tree, 'AppButton', p => p.label?.startsWith('Dịch vụ: '));

test('candidate Native background before queued dispatch prevents the GET before React cleanup and resumes once', async t => {
  const f = setup(); t.after(f.h.dispose); f.render(); f.h.flush(); f.emit('background'); await settle(); assert.equal(f.h.calls.length, 0);
  let tree = await paint(f); assert.equal(tree, null); f.emit('active'); tree = await paint(f); assert.equal(f.h.calls.length, 1); assert.ok(f.text(tree).includes(f.state.rows[0].name));
});

test('candidate pending signal aborts synchronously and late429 before React commit cannot poison foreground cooldown', async t => {
  let release, arrived, once = true;
  const held = new Promise(resolve => { release = resolve; }), seen = new Promise(resolve => { arrived = resolve; });
  const f = setup({ handle: async () => { if (once) { once = false; arrived(); await held; return new Response(JSON.stringify({ message: 'TEST ONLY obsolete429' }), { status: 429, headers: { 'Retry-After': '60' } }); } } });
  t.after(() => { release(); f.h.dispose(); }); f.render(); f.h.flush(); await seen; f.emit('background'); f.emit('active');
  const aborted = f.h.calls[0].init.signal.aborted; release(); await settle(); const tree = await paint(f); assert.equal(f.h.calls.length, 2); assert.equal(aborted, true); assert.equal(f.find(tree, 'EmptyState'), undefined); assert.ok(f.text(tree).includes(f.state.rows[0].name));
});

test('candidate held success after Native event never restores obsolete targets and old Native handlers cannot act after unmount', async t => {
  let release, arrived, once = true;
  const held = new Promise(resolve => { release = resolve; }), seen = new Promise(resolve => { arrived = resolve; });
  const f = setup({ handle: async (_url, _init, body) => { if (once) { once = false; arrived(); await held; return new Response(JSON.stringify(body)); } } });
  t.after(() => { release(); f.h.dispose(); });
  f.state.rows = [f.fixture.candidate({ targetMode: 'SELECTED', serviceTargets: [{ id: f.fixture.service.id, name: 'TEST ONLY old target' }], comboTargets: [] })];
  f.render(); f.h.flush(); await seen; f.emit('background'); const signal = f.h.calls[0].init.signal; release(); await settle(); assert.equal(signal.aborted, true); assert.equal(f.render(), null); f.h.flush();
  f.state.rows = [f.fixture.candidate({ targetMode: 'SELECTED', serviceTargets: [{ id: f.fixture.service.id, name: 'TEST ONLY new target' }], comboTargets: [] })];
  f.emit('active'); const tree = await paint(f); assert.equal(f.h.calls.length, 2); assert.equal(f.text(tree).includes('TEST ONLY old target'), false); assert.ok(link(f, tree).props.label.includes('TEST ONLY new target'));
  const old = link(f, tree), native = f.subscriptions.at(-1); f.h.dispose(); old.props.onPress(); native('active'); await settle(); assert.equal(f.h.calls.length, 2); assert.equal(f.services.length, 0); assert.equal(f.listeners.size, 0); assert.equal(f.h.late, 0); assert.equal(f.h.timers.size, 0);
});
