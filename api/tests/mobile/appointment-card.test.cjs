const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { randomUUID } = require('node:crypto');
const { load } = require('./source-harness.cjs'), { detail } = require('./booking-history-fixture.cjs');
const root = path.resolve(__dirname, '../..'), plain = value => JSON.parse(JSON.stringify(value));
function setup() {
  const h = load('src/components/AppointmentCard.tsx', { also: ['src/mappers/appointments.ts', 'src/utils/bookingHistoryContract.ts'], mocks: { 'react-native': { Pressable: 'Pressable', Text: 'Text', View: 'View', StyleSheet: { create: value => value } }, '@expo/vector-icons': { Ionicons: 'Ionicons' }, '../ui': { AppButton: 'AppButton', StatusPill: 'StatusPill' } } });
  return { card: h.entry.default, map: h.modules['src/mappers/appointments.ts'].mapPurchasedAppointment, past: h.modules['src/mappers/appointments.ts'].isPastPending, contract: h.modules['src/utils/bookingHistoryContract.ts'] };
}
function all(node, match) { if (!node || typeof node !== 'object') return []; if (Array.isArray(node)) return node.flatMap(item => all(item, match)); return [...(match(node) ? [node] : []), ...all(node.props?.children, match)]; }
function frozen(value) { if (value && typeof value === 'object') { assert.equal(Object.isFrozen(value), true); Object.values(value).forEach(frozen); } }

test('private summary projects all purchased names/Staff but omits unit prices/contact/durations and unknown private metadata', () => {
  const h = setup(), row = detail(), result = h.contract.purchasedBookingSummary(row); frozen(result); assert.equal(result.items.length, 4); assert.equal(result.items[0].variantNameSnapshot, row.items[0].variantNameSnapshot); assert.equal(result.items[2].comboNameSnapshot, row.items[2].comboNameSnapshot); assert.equal(result.items[0].staff.name, row.items[0].staff.name);
  assert.equal('contact' in result, false); assert.equal('priceFinalSnapshot' in result.items[0], false); assert.equal('startAt' in result.items[0], false); assert.equal(JSON.stringify(result).includes('STRIP_PRIVATE_METADATA'), false); assert.equal(Object.keys(result.items[0].staff).sort().join(','), 'id,name');
});
test('summary rejects missing/truncated/over100/duplicate/reordered units, orphaned purchased names and mismatched or unavailable Staff data', () => {
  const h = setup(); for (const mutate of [r => { delete r.items; }, r => { r.items.pop(); }, r => { r.items = []; }, r => { r.serviceUnitCount = 101; }, r => { r.items[1].id = r.items[0].id; }, r => { r.items.reverse(); }, r => { r.items[0].variantNameSnapshot = null; }, r => { r.items[2].comboNameSnapshot = null; }, r => { r.items[0].staff = null; }, r => { r.items[0].staff.id = randomUUID(); }, r => { r.items[0].staff.name = ''; }, r => { r.items[0].staffId = 'bad'; }]) { const row = detail(); mutate(row); assert.throws(() => h.contract.purchasedBookingSummary(row), error => error.status === 502); }
});
test('mapper retains ordered expanded purchased Variant/Combo names, actual Branch/Staff metadata and exact Decimal without prices or contact fallback', () => {
  const h = setup(), row = detail(); row.branch.available = false; const result = h.map(row); frozen(result);
  assert.equal(result.comboTitle, row.items.map(item => [item.comboNameSnapshot, item.serviceNameSnapshot, item.variantNameSnapshot].filter(value => value !== null).join(' · ')).join(', ')); assert.equal(result.price, '330.00'); assert.equal(result.staffName, row.items[0].staff.name); assert.equal(result.shopName, row.branch.name); assert.equal(result.address, row.branch.address); assert.equal(result.branchAvailable, false); assert.equal(result.id, row.id); assert.equal(result.branchId, row.branch.id); assert.equal(result.date, '02/01/2062'); assert.equal(result.time, '09:00'); assert.equal(result.status, 'PENDING'); assert.equal('contact' in result, false);
});
test('HCMC calendar rolls day/month/year independent of device timezone and retains server status after scheduled time', () => {
  const h = setup(), row = detail(); row.startAt = '2061-12-31T17:05:00.000Z'; row.endAt = '2061-12-31T17:25:00.000Z'; row.status = 'CHECKED_IN'; const result = h.map(row); assert.equal(result.date, '01/01/2062'); assert.equal(result.time, '00:05'); assert.equal(result.status, 'CHECKED_IN'); assert.equal(h.past(result, Date.parse('2065-01-01T00:00:00Z')), false);
  row.status = 'CONFIRMED'; const pending = h.map(row); assert.equal(h.past(pending, Date.parse(row.startAt) - 1), false); assert.equal(h.past(pending, Date.parse(row.startAt)), true); assert.equal(pending.status, 'CONFIRMED');
});
test('Staff labels deduplicate by actual ID, not display text, while different Staff resource IDs may share a name', () => {
  const h = setup(), row = detail(), nextId = randomUUID(); for (const item of row.items.slice(2)) { item.staffId = nextId; item.staff = { id: nextId, name: row.items[0].staff.name }; }
  assert.equal(h.map(row).staffName, row.items[0].staff.name + ', ' + row.items[0].staff.name);
});
test('100 display units and zero/maximum Decimal prices stay explicit, bounded and exact through original card formatter', () => {
  const h = setup(), row = detail(); row.serviceUnitCount = 100; row.items = Array.from({ length: 100 }, (_, unitOrdinal) => ({ ...row.items[0], id: randomUUID(), selectionOrder: 0, unitOrdinal }));
  for (const [price, label] of [['0.00', '0 đ'], ['999999999999.99', '999.999.999.999,99 đ']]) { row.totalEstimatedAmount = price; const result = h.map(row), tree = h.card({ item: result, onPress() {} }); assert.equal(result.price, price); assert.equal(h.contract.purchasedBookingSummary(row).items.length, 100); assert.ok(all(tree, node => node.type === 'Text').some(node => node.props.children === label)); }
});
test('original card complete styles, row/control layout and accessibility are retained, press/rebook call supplied handlers only', () => {
  const h = setup(), row = detail(), item = h.map(row); let press = 0, rebook = 0; const tree = h.card({ item, onPress: () => press++, onRebook: () => rebook++ }), button = all(tree, node => node.type === 'Pressable')[0], repeat = all(tree, node => node.type === 'AppButton')[0];
  assert.equal(button.props.accessibilityRole, 'button'); assert.ok(button.props.accessibilityLabel.includes(item.shopName)); assert.ok(button.props.accessibilityLabel.includes(item.comboTitle)); assert.ok(button.props.accessibilityLabel.includes('Chờ cơ sở xác nhận')); assert.ok(button.props.accessibilityLabel.endsWith('Xem chi tiết')); button.props.onPress(); repeat.props.onPress(); assert.equal(press, 1); assert.equal(rebook, 1); assert.equal(repeat.props.label, 'Đặt lại'); assert.equal(all(tree, node => node.type === 'Image').length, 0); assert.equal(all(h.card({ item, onPress() {} }), node => node.type === 'AppButton').length, 0);
  const styles = source => {const normalized=source.replace(/\r\n/g,'\n');return normalized.slice(normalized.indexOf('const styles = StyleSheet.create(')).trim();};
  assert.equal(styles(fs.readFileSync(require('../workspace.cjs').mobilePath("src/components/AppointmentCard.tsx"), 'utf8')), styles(require('./style-snapshot.cjs').source("src/components/AppointmentCard.tsx")));
});
test('all aggregate states preserve distinct status label, past CHECKED_IN never shows completed and pending overdue warning does not mutate status', () => {
  const h = setup(), labels = { PENDING: 'Chờ cơ sở xác nhận', CONFIRMED: 'Đã xác nhận', CHECKED_IN: 'Khách đã đến', COMPLETED: 'Hoàn thành', CANCELLED: 'Đã hủy', NO_SHOW: 'Không đến', REJECTED: 'Cơ sở từ chối', EXPIRED: 'Hết hạn xác nhận' };
  for (const [status, label] of Object.entries(labels)) { const row = detail(); row.status = status; const item = h.map(row), tree = h.card({ item, onPress() {} }); assert.equal(all(tree, node => node.type === 'StatusPill')[0].props.label, label); assert.equal(item.status, status); }
  for (const status of ['PENDING', 'CONFIRMED', 'CHECKED_IN']) { const row = detail(); row.status = status; row.startAt = '2020-01-01T00:00:00.000Z'; row.endAt = '2020-01-01T00:20:00.000Z'; const item = h.map(row), pill = all(h.card({ item, onPress() {} }), node => node.type === 'StatusPill')[0]; assert.equal(pill.props.label, status === 'CHECKED_IN' ? 'Khách đã đến' : 'Quá giờ hẹn · chờ cập nhật'); assert.equal(item.status, status); }
});
test('unproven price/status/date/Branch/names never become zero, completed, generic service or unassigned placeholder', () => {
  const h = setup(); for (const mutate of [r => { r.totalEstimatedAmount = null; }, r => { r.totalEstimatedAmount = 0; }, r => { r.status = 'IN_PROGRESS'; }, r => { r.startAt = 'bad'; }, r => { r.branch.name = ''; }, r => { r.items[0].serviceNameSnapshot = ''; }, r => { r.items[0].staff.name = ''; }]) { const row = detail(); mutate(row); assert.throws(() => h.map(row), error => error.status === 502); }
});
