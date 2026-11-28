const test = require('node:test'), assert = require('node:assert/strict');
const { setup } = require('./price-preview-hook-harness.cjs');
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); await new Promise(resolve => setImmediate(resolve)); };
const changes = {
  selection: s => { s.input = { branchId: s.f.branchId, selections: [{ comboId: s.f.comboId, quantity: 1 }] }; },
  proof: s => { s.proof = {}; },
  disabled: s => { s.enabled = false; },
  invalid: s => { s.input = { ...s.input, selections: [] }; },
  absent: s => { s.input = undefined; },
};

for (const [kind, change] of Object.entries(changes)) {
  test(`${kind} render before passive cleanup revokes queued old price POST`, async t => {
    const s = setup(); t.after(s.h.dispose); s.frame(); change(s); s.render();
    await settle(); assert.equal(s.h.calls.length, 0);
    s.h.flush(); await settle();
    assert.equal(s.h.calls.length, ['selection', 'proof'].includes(kind) ? 1 : 0);
    if (s.h.calls.length) assert.deepEqual(JSON.parse(s.h.calls[0].init.body), s.input);
  });

  test(`${kind} render before passive cleanup fences captured price reload`, async t => {
    const s = setup(); t.after(s.h.dispose); s.frame(); await settle(); s.h.reply(0, s.f.quote()); await settle();
    const old = s.frame(); assert.equal(old.phase, 'READY'); change(s); assert.equal(s.render().data, undefined);
    const replay = old.reload(); await settle(); assert.equal(s.h.calls.length, 1); await replay;
    s.h.flush();
  });

  test(`${kind} render before passive cleanup discards old429 without poisoning the next current price`, async t => {
    const s = setup(); t.after(s.h.dispose); const original = s.input; s.frame(); await settle(); change(s); s.render();
    s.h.reply(0, { message: 'TEST ONLY obsolete wait' }, 429, { 'Retry-After': '60' }); await settle();
    s.h.flush(); await settle();
    if (!['selection', 'proof'].includes(kind)) { s.input = original; s.enabled = true; s.frame(); await settle(); }
    assert.equal(s.h.calls.length, 2);
    s.h.reply(1, kind === 'selection' ? s.f.quote(s.f.component({ final: '75.00', quantity: 2 })) : s.f.quote());
    await settle(); assert.equal(s.frame().phase, 'READY'); assert.equal(s.frame().error, null);
    assert.equal(s.frame().data.totalEstimatedAmount, kind === 'selection' ? '150.00' : '90.00');
  });
}
