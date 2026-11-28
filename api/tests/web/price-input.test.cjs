const {test} = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {catalogHarness} = require('./catalog-harness.cjs');
const {find} = require('./presentation-harness.cjs');

const field = (tree, label) => find(tree, node => node.props?.label === label).props.children;
const submit = tree => find(tree, node => node.type === 'form').props.onSubmit({preventDefault() {}});
const rows = items => ({items, total: items.length, page: 1, limit: 20});

test('Deleting or inserting an integer digit in a formatted price preserves its place value', async () => {
  const h = await catalogHarness('src/components/catalog/ServiceEditor.jsx');
  const {formatPriceInput, parsePriceInput} = h.module;
  for (const price of ['1000', '150000', '1234567', '999999999999']) {
    const displayed = formatPriceInput(price);
    for (let index = 0; index < displayed.length; index++) {
      if (displayed[index] === '.') continue;
      const deleted = displayed.slice(0, index) + displayed.slice(index + 1);
      const expected = BigInt(deleted.replaceAll('.', '') || '0').toString();
      assert.equal(parsePriceInput(deleted), expected, `Delete digit ${index} in ${displayed}`);
      if (price.length < 12) {
        const inserted = displayed.slice(0, index) + '2' + displayed.slice(index);
        assert.equal(parsePriceInput(inserted), inserted.replaceAll('.', ''), `Insert digit ${index} in ${displayed}`);
      }
    }
  }
  assert.equal(parsePriceInput('150.00'), '15000');
  assert.equal(formatPriceInput(parsePriceInput('150.00')), '15.000');
});

test('Formatted prices round trip exact decimal strings and use commas for fractional input', async () => {
  const h = await catalogHarness('src/components/catalog/ServiceEditor.jsx');
  const {formatPriceInput, parsePriceInput} = h.module;
  for (const price of ['', '0', '0.50', '150000', '150000.00', '150000.50', '999999999999.99']) {
    assert.equal(parsePriceInput(formatPriceInput(price)), price);
  }
  assert.equal(parsePriceInput('150.000,5'), '150000.5');
  assert.equal(parsePriceInput('150.000,'), '150000.');
  assert.equal(parsePriceInput('150.000,50'.slice(0, -1)), '150000.5');
  assert.equal(parsePriceInput('00015.000'), '15000');
});

test('Service editor submits 15000 after Backspace in 150.000 and preserves fractional prices', async () => {
  const h = await catalogHarness('src/components/catalog/ServiceEditor.jsx');
  const category = {id: randomUUID(), businessId: h.businessId, name: 'TEST ONLY price', slug: 'test-price'};
  const saved = [], props = {busy: false, canEdit: () => true, onSave: body => saved.push(body), onClose() {}};
  let tree = await h.ready(rows([category]), props);
  for (const [label, value] of [['Tên dịch vụ', 'TEST ONLY service'], ['Thời lượng cơ sở (phút)', '30'], ['Giá cơ sở (VNĐ)', '150000']]) {
    field(tree, label).props.onChange({target: {value}});
  }
  find(tree, node => node.props?.['aria-label'] === `Chọn danh mục ${category.name}`).props.onClick();
  tree = h.render(props);
  assert.equal(field(tree, 'Giá cơ sở (VNĐ)').props.value, '150.000');
  field(tree, 'Giá cơ sở (VNĐ)').props.onChange({target: {value: '150.00'}});
  tree = h.render(props);
  assert.equal(field(tree, 'Giá cơ sở (VNĐ)').props.value, '15.000');
  submit(tree);
  assert.equal(saved[0].price, '15000');
  field(tree, 'Giá cơ sở (VNĐ)').props.onChange({target: {value: '999.999.999.999,99'}});
  submit(h.render(props));
  assert.equal(saved[1].price, '999999999999.99');
  h.dispose();
});

test('Combo editor submits 50000 after Backspace in 500.000 and preserves fractional prices', async () => {
  const h = await catalogHarness('src/components/catalog/ComboEditor.jsx');
  const service = {id: h.serviceId, branchId: h.branchId, name: 'TEST ONLY service', price: '500000', durationMinutes: 30};
  const combo = {name: 'TEST ONLY combo', description: '', price: '500000', active: true, members: [{serviceId: service.id, service, quantity: 1, sortOrder: 0}]};
  const saved = [], props = {branchId: h.branchId, combo, busy: false, canEdit: () => true, onSave: body => saved.push(body), onClose() {}};
  h.render(props); h.flush();
  await h.reply(0, {id: h.branchId, businessId: h.businessId});
  await h.reply(1, rows([service]));
  let tree = h.render(props);
  find(tree, node => node.props?.member?.serviceId === service.id).props.onMetadata(service, null, true);
  tree = h.render(props);
  assert.equal(field(tree, 'Giá combo').props.value, '500.000');
  field(tree, 'Giá combo').props.onChange({target: {value: '500.00'}});
  tree = h.render(props);
  assert.equal(field(tree, 'Giá combo').props.value, '50.000');
  submit(tree);
  assert.equal(saved[0].price, '50000');
  field(tree, 'Giá combo').props.onChange({target: {value: '49.999,99'}});
  submit(h.render(props));
  assert.equal(saved[1].price, '49999.99');
  h.dispose();
});
