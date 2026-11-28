const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { load } = require('./source-harness.cjs'), { all } = require('./history-screen-harness.cjs');
function setup() {
  let now = Date.parse('2026-10-18T16:59:00Z'); class Clock extends Date { static now() { return now; } }
  const m = load('src/components/AppointmentCalendar.tsx', { mocks: { react: { useMemo: factory => factory() }, 'react-native': { Pressable: 'Pressable', Text: 'Text', View: 'View', StyleSheet: { create: value => value } }, '../ui': { AppButton: 'AppButton', IconButton: 'IconButton' } }, globals: { Date: Clock } });
  const changes = [], selections = [], props = { visibleMonth: m.calendarDate(2026, 2, 1), selectedDateKey: '2026-03-01', marks: {}, onChangeMonth: date => changes.push(m.dateKey(date)), onSelectDate: key => selections.push(key) };
  return { ...m, props, changes, selections, render: extra => m.default({ ...props, ...extra }), advance: ms => { now += ms; } };
}
test('original calendar complete StyleSheet is unchanged; exact42 Monday-first grid includes adjacent-month dates and selects HCMC civil keys', () => {
  const original = require('./style-snapshot.cjs').source("src/components/AppointmentCalendar.tsx"), current = fs.readFileSync(require('../workspace.cjs').mobilePath("src/components/AppointmentCalendar.tsx"), 'utf8');
  const styles = source => source.slice(source.indexOf('const styles = StyleSheet.create(')).replace(/\r\n/g, '\n'); assert.equal(styles(current), styles(original));
  const h = setup(), cells = all(h.render(), node => node.type === 'Pressable'); assert.equal(cells.length, 42); cells[0].props.onPress(); cells.at(-1).props.onPress(); assert.deepEqual(h.selections, ['2026-02-23', '2026-04-05']); assert.equal(cells.filter(node => node.props.accessibilityState.selected).length, 1);
});
test('unavailable marks are explicitly unknown rather than empty; valid marks preserve original three dots and only a successful omitted date says no bookings', () => {
  const h = setup(), marks = { '2026-03-01': { hasUpcoming: true, hasCompleted: true, hasCancelled: true } };
  let cells = all(h.render({ marks }), node => node.type === 'Pressable'); assert.ok(cells.every(node => node.props.accessibilityLabel.includes('chưa tải dữ liệu lịch'))); assert.equal(cells.some(node => node.props.accessibilityLabel.includes('không có lịch')), false);
  cells = all(h.render({ marks, marksKnown: true }), node => node.type === 'Pressable'); const selected = cells.find(node => node.props.accessibilityState.selected); assert.ok(selected.props.accessibilityLabel.includes('có lịch sắp tới, có lịch sử lịch hẹn, có lịch đã hủy')); assert.ok(cells[0].props.accessibilityLabel.includes('không có lịch'));
  const unknown = all(h.render({ marks, marksKnown: false }), node => node.type === 'Pressable'); assert.equal(unknown.some(node => node.props.accessibilityLabel.includes('có lịch sắp tới')), false);
});
test('month arrows and Today retain civil year/month boundaries and compute a fresh HCMC day at click time; years1..99 do not silently become1900s', () => {
  const h = setup(); assert.equal(h.dateKey(h.calendarDate(99, 0, 1)), '0099-01-01'); assert.equal(h.dateKey(h.calendarDate(2024, 1, 29)), '2024-02-29');
  const tree = h.render({ visibleMonth: h.calendarDate(2026, 0, 1) }); all(tree, node => node.type === 'IconButton' && node.props.label === 'Tháng trước')[0].props.onPress(); all(tree, node => node.type === 'IconButton' && node.props.label === 'Tháng sau')[0].props.onPress(); assert.deepEqual(h.changes, ['2025-12-01', '2026-02-01']);
  const today = all(tree, node => node.type === 'AppButton' && node.props.label === 'Hôm nay')[0]; h.advance(120000); today.props.onPress(); assert.equal(h.changes.at(-1), '2026-10-01'); assert.equal(h.selections.at(-1), '2026-10-19');
});
