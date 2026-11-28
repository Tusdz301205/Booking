const test = require('node:test'), assert = require('node:assert/strict');
const { setup: service } = require('./service-detail-harness.cjs'), { setup: combo, paint: comboPaint } = require('./combo-screen-harness.cjs'), { setup: venue, paint: venuePaint } = require('./venue-detail-harness.cjs');
const plain = value => JSON.parse(JSON.stringify(value));
function child(tree, name) { let found; function walk(node) { if (!node || typeof node !== 'object') return; if (Array.isArray(node)) return node.forEach(walk); if (typeof node.type === 'function' && node.type.name === name) found ??= node; walk(node.props?.children); } walk(tree); return found; }
async function paint(f) { let tree; for (let n = 0; n < 4; n++) { tree = f.h.render(); f.h.flush(); for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve)); } tree = f.h.render(); f.h.flush(); return tree; }

test('original Service passes its actual base selection/current primary proof to price and candidate widgets with fenced real-ID navigation', async t => {
  const f = await service(); t.after(f.dispose); let tree = await paint(f), price = child(tree, 'PricePreview'), promotion = child(tree, 'BranchPromotions'); assert.ok(f.text(tree).includes('Giá niêm yết dịch vụ cơ bản'));
  assert.deepEqual(plain(price.props.input), { branchId: f.rows.branch.id, selections: [{ serviceId: f.rows.service.id, quantity: 1 }] }); assert.equal(price.props.proof, promotion.props.primary); assert.equal(price.props.enabled, true);
  promotion.props.onService(f.rows.service.id); assert.deepEqual(plain(f.pushes.at(-1)), ['ServiceDetail', { serviceId: f.rows.service.id }]); const count = f.pushes.length; f.setFocused(false); tree = f.h.render(); f.h.flush(); promotion.props.onService(f.rows.service.id); assert.equal(f.pushes.length, count); assert.equal(child(tree, 'PricePreview'), undefined); assert.equal(child(tree, 'BranchPromotions'), undefined);
});

test('original Combo passes pure Combo selection without flattened member pricing and retains candidate target callbacks/primary proof', async t => {
  const f = combo(); t.after(f.h.dispose); const tree = await comboPaint(f), price = child(tree, 'PricePreview'), promotion = child(tree, 'BranchPromotions'); assert.ok(f.text(tree).includes('Giá niêm yết gói'));
  assert.deepEqual(plain(price.props.input), { branchId: f.rows.branch.id, selections: [{ comboId: f.rows.combo.id, quantity: 1 }] }); assert.equal(price.props.proof, promotion.props.primary); promotion.props.onCombo(f.rows.peerCombo.id); assert.deepEqual(plain(f.pushes.at(-1)), ['ComboDetail', { comboId: f.rows.peerCombo.id }]); promotion.props.onService(f.rows.service.id); assert.deepEqual(plain(f.pushes.at(-1)), ['ServiceDetail', { serviceId: f.rows.service.id }]);
  const count = f.pushes.length; f.h.dispose(); promotion.props.onCombo(f.rows.peerCombo.id); assert.equal(f.pushes.length, count);
});

test('Venue sends only currently verified selected Service IDs in their actual order; empty/unresolved selection has no quote input', async t => {
  const f = await venue(); t.after(f.dispose); let tree = await venuePaint(f); assert.equal(child(tree, 'PricePreview').props.input, undefined);
  const boxes = () => f.all(tree, 'Pressable', props => props.accessibilityRole === 'checkbox'); boxes()[1].props.onPress(); tree = await venuePaint(f); boxes().find(node => node.props.accessibilityLabel.startsWith(f.collections.services[0].name + ',')).props.onPress(); tree = await venuePaint(f); let price = child(tree, 'PricePreview');
  assert.deepEqual(plain(price.props.input), { branchId: f.rows.branch.id, selections: [{ serviceId: f.collections.services[1].id, quantity: 1 }, { serviceId: f.collections.services[0].id, quantity: 1 }] }); assert.ok(Object.isFrozen(price.props.proof)); const proof = price.props.proof;
  f.props.route.params.serviceId = f.collections.services[20].id; tree = await venuePaint(f); assert.equal(child(tree, 'PricePreview').props.input, undefined); await f.find(tree, 'AppButton', p => p.label === 'Xem thêm dịch vụ').props.onPress(); tree = await venuePaint(f); price = child(tree, 'PricePreview'); assert.notEqual(price.props.proof, proof); assert.deepEqual(plain(price.props.input.selections), [{ serviceId: f.collections.services[20].id, quantity: 1 }]);
});

test('Venue Offers retains Combo rail and real Branch candidate widget; changing tabs revokes old target callbacks', async t => {
  const f = await venue(); t.after(f.dispose); let tree = await venuePaint(f); f.find(tree, 'Segmented').props.onChange('offers'); tree = await venuePaint(f); const promotion = child(tree, 'BranchPromotions'); assert.equal(promotion.props.primary.kind, 'branch'); assert.equal(promotion.props.primary.branch.id, f.rows.branch.id); assert.ok(f.all(tree, 'ComboCard').length > 0); assert.equal(child(tree, 'PricePreview'), undefined);
  promotion.props.onCombo(f.data.combos[0].id); assert.deepEqual(plain(f.pushes.at(-1)), ['ComboDetail', { comboId: f.data.combos[0].id }]); const count = f.pushes.length; f.find(tree, 'Segmented').props.onChange('services'); tree = await venuePaint(f); promotion.props.onCombo(f.data.combos[0].id); assert.equal(f.pushes.length, count); assert.equal(child(tree, 'BranchPromotions'), undefined);
});

test('known changed Venue Service page withdraws the old listed total and supplies no quote until the source is refreshed', async t => {
  const f = await venue(); t.after(f.dispose); f.props.route.params.serviceId = f.collections.services[0].id; let tree = await venuePaint(f); assert.ok(child(tree, 'PricePreview').props.input); assert.ok(f.text(tree).includes('Giá niêm yết 0 đ'));
  f.collections.services.pop(); await f.find(tree, 'AppButton', p => p.label === 'Xem thêm dịch vụ').props.onPress(); tree = await venuePaint(f); assert.ok(f.find(tree, 'Notice', p => p.title === 'Chưa tải được trang tiếp')); assert.equal(child(tree, 'PricePreview').props.input, undefined); assert.equal(f.text(tree).includes('Giá niêm yết 0 đ'), false); assert.ok(f.text(tree).includes('Giá niêm yết cần được cập nhật'));
});
