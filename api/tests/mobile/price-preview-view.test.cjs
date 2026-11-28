const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { setup, settle } = require('./price-preview-view-harness.cjs');
async function start(t) { const s = setup(); t.after(s.h.dispose); s.frame(); await settle(); return s; }
async function ready(s, body = s.f.quote()) { s.h.reply(s.h.calls.length - 1, body); await settle(); const tree = s.frame(); assert.equal(s.find(tree, 'LoadingState'), undefined); assert.equal(s.find(tree, 'Notice'), undefined); return tree; }

test('real presenter shows exact original/discount/final, real applied program and HCMC as-of timestamp including fractional seconds', async t => {
  const s = await start(t), tree = await ready(s, s.f.quote(undefined, { serverNow: '2026-10-18T18:45:06.123Z' })), text = s.text(tree);
  for (const value of ['Giá dự kiến cho lựa chọn', 'Tổng giá mua lẻ: 100 đ', 'Giảm so với mua lẻ: 10 đ', 'Dự kiến: 90 đ', '5 phút', 'Khuyến mãi trong giá dự kiến: TEST ONLY offer', '19/10/2026 01:45:06.123 (TP.HCM)', 'kiểm tra lại khi đặt lịch']) assert.ok(text.includes(value), value);
  assert.equal(s.all(tree, 'AppButton').length, 1); assert.equal(s.find(tree, 'AppButton').props.label, 'Cập nhật giá dự kiến'); assert.equal(text.includes('combo'), false);
});

test('Combo saving stays a discount from retail, with no invented135.00 or applied Promotion when server chose listed150.00', async t => {
  const s = setup(); t.after(s.h.dispose); s.props.input = { branchId: s.f.branchId, selections: [{ comboId: s.f.comboId, quantity: 1 }] }; s.frame(); await settle();
  const tree = await ready(s, s.f.quote(s.f.component({ quantity: 2, final: '75.00' }))), text = s.text(tree);
  for (const value of ['Tổng giá mua lẻ: 200 đ', 'Giảm so với mua lẻ: 50 đ', 'Dự kiến: 150 đ', 'bao gồm phần tiết kiệm của combo']) assert.ok(text.includes(value));
  assert.equal(text.includes('135'), false); assert.equal(text.includes('Khuyến mãi trong giá dự kiến:'), false);
});

test('zero and maximum cent values are explicit successful prices and never pass through floating point', async t => {
  for (const value of ['0.00', '999999999999.99']) { const s = await start(t), row = s.f.noPromotion(s.f.line({ priceOriginalSnapshot: value, discountSnapshot: '0.00', priceFinalSnapshot: value })), tree = await ready(s, s.f.quote([row])), text = s.text(tree); assert.ok(text.includes('Dự kiến: ' + (value === '0.00' ? '0 đ' : '999.999.999.999,99 đ'))); assert.ok(text.includes('Giảm so với mua lẻ: 0 đ')); }
});

test('undefined selection/source or disabled presenter stays absent, while invalid defined input is a400 error without a quote', async t => {
  const s = setup(); t.after(s.h.dispose); const valid = s.props.input; s.props.input = undefined; assert.equal(s.frame(), null); s.props.input = valid; s.props.proof = undefined; assert.equal(s.frame(), null); s.props.proof = {}; s.props.enabled = false; assert.equal(s.frame(), null); await settle(); assert.equal(s.h.calls.length, 0);
  s.props.enabled = true; s.props.input = { ...valid, selections: [{ serviceId: s.f.serviceId, quantity: 0 }] }; const tree = s.frame(); assert.equal(s.find(tree, 'Notice').props.title, 'Chưa xác định được giá dự kiến'); assert.equal(s.text(tree).includes('Dự kiến: 0'), false); await s.find(tree, 'Notice').props.onAction(); await settle(); assert.equal(s.h.calls.length, 0);
});

test('held old quote is hidden immediately after a new source proof; failures remain unknown and cannot reuse old totals', async t => {
  const s = await start(t); const first = await ready(s), old = s.find(first, 'AppButton'); s.props.proof = {}; let tree = s.render(); assert.equal(s.text(tree).includes('Dự kiến: 90'), false); assert.ok(s.find(tree, 'LoadingState')); s.h.flush(); await settle(); await old.props.onPress(); assert.equal(s.h.calls.length, 2);
  s.h.reply(1, { message: 'TEST ONLY private' }, 404); await settle(); tree = s.frame(); assert.equal(s.find(tree, 'Notice').props.title, 'Chưa xác định được giá dự kiến'); assert.equal(s.all(tree, 'AppButton').length, 0); assert.equal(s.text(tree).includes('Dự kiến: 90'), false); assert.equal(s.text(tree).includes('Dự kiến: 0'), false);
});

test('429 presenter keeps explicit wait information and only a permitted manual retry can recover the quote', async t => {
  const s = await start(t); s.h.reply(0, { message: 'TEST ONLY wait' }, 429, { 'Retry-After': '2' }); await settle(); let tree = s.frame(), action = s.find(tree, 'Notice'); assert.ok(action.props.message.includes('2 giây')); await action.props.onAction(); assert.equal(s.h.calls.length, 1); s.h.advance(2000); await settle(); assert.equal(s.h.calls.length, 1); const pending = action.props.onAction(); await settle(); s.h.reply(1, s.f.quote()); await pending; tree = s.frame(); assert.ok(s.text(tree).includes('Dự kiến: 90 đ'));
});

test('rendered refresh actions are revoked synchronously on Native cycle and cannot survive unmount', async t => {
  const s = await start(t); let tree = await ready(s); const old = s.find(tree, 'AppButton'); s.emit('background'); s.emit('active'); await old.props.onPress(); assert.equal(s.h.calls.length, 1); tree = s.frame(); assert.equal(s.text(tree).includes('Dự kiến: 90'), false); await settle(); tree = await ready(s); const current = s.find(tree, 'AppButton'); s.h.dispose(); await current.props.onPress(); await old.props.onPress(); assert.equal(s.h.calls.length, 2); assert.equal(s.h.late, 0); assert.equal(s.listeners.size, 0);
});

test('presenter uses retained shared styles and real resource without client quote arithmetic or fabricated expiry', () => {
  const source = fs.readFileSync(require('../workspace.cjs').mobilePath("src/components/PricePreview.tsx"), 'utf8'); assert.ok(source.includes('usePricePreview(input, proof, enabled)')); assert.ok(source.includes('discoveryStyles as styles')); for (const token of ['StyleSheet.create', 'Number(', 'parseFloat(', 'expiresAt', 'setInterval', 'Idempotency-Key', 'navigation.']) assert.equal(source.includes(token), false, token);
});
