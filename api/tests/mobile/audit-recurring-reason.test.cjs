const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setup, all, settle } = require('./recurring-plan-detail-screen-harness.cjs');
const { setup: apiSetup, plan } = require('./recurring-management-fixture.cjs');
const { load } = require('./source-harness.cjs');

// Execute the current Mobile screen, hook, contract and adapter. Native hosts
// and HTTP responses are controlled; no .env, database, emulator or server.
const find = (tree, type, label) => all(tree, node => node.type === type && node.props.label === label)[0];
const writes = s => s.h.calls.map((call, index) => ({ call, index })).filter(({ call }) => call.init.method !== 'GET');
async function selected(t) {
  const s = setup(); t.after(s.h.dispose); await s.ready();
  find(s.frame(), 'AppButton', 'Hủy lần hẹn').props.onPress();
  return s;
}

test('LOGIC-013: the real recurring reason field forwards maxLength1000 through TextField to native TextInput', async t => {
  const s = await selected(t), field = find(s.frame(), 'TextField', 'Lý do hủy lần hẹn');
  assert.equal(field.props.maxLength, 1000);
  const TextField = load('src/ui/TextField.tsx', { mocks: {
    react: { forwardRef: render => props => render(props, null), useState: initial => [initial, () => {}] },
    'react-native': { TextInput: 'TextInput', View: 'View', Text: 'Text', Pressable: 'Pressable', StyleSheet: { create: value => value } },
    '@expo/vector-icons': { Ionicons: 'Ionicons' },
  } }).default;
  const native = all(TextField(field.props), node => node.type === 'TextInput')[0];
  assert.equal(native.props.maxLength, 1000);
  assert.equal(native.props.multiline, true);
  assert.equal(native.props.onChangeText, field.props.onChangeText);
  assert.equal(native.props.accessibilityLabel, 'Lý do hủy lần hẹn');
});

test('LOGIC-013: a1000-character Vietnamese reason reaches only the selected occurrence with its current version', async t => {
  const s = await selected(t), reason = 'á'.repeat(1000), target = { ...s.row.occurrences[0] };
  const rest = JSON.stringify(s.row.occurrences.slice(1)), status = s.row.status;
  find(s.frame(), 'TextField', 'Lý do hủy lần hẹn').props.onChangeText(reason);
  find(s.frame(), 'AppButton', 'Xác nhận hủy lần hẹn').props.onPress();
  const send = s.alerts.at(-1)[2][1].onPress; send(); send(); await settle();
  assert.equal(writes(s).length, 1);
  const { call, index } = writes(s)[0];
  assert.equal(call.init.method, 'DELETE');
  assert.equal(new URL(call.url).pathname, `/api/v1/recurring/${s.row.id}/occurrences/${target.bookingId}`);
  assert.deepEqual(JSON.parse(call.init.body), { expectedVersion: target.version, reason });
  s.reply(index); await settle(); await s.ready();
  assert.equal(s.row.occurrences[0].status, 'CANCELLED');
  assert.equal(s.row.occurrences[0].version, target.version + 1);
  assert.equal(s.row.status, status);
  assert.equal(JSON.stringify(s.row.occurrences.slice(1)), rest);
  assert.equal(writes(s).length, 1);
});

test('LOGIC-013: bypassing the native limit with1001 characters or blank text never dispatches a cancellation', async t => {
  const s = await selected(t), original = JSON.stringify(s.row);
  find(s.frame(), 'TextField', 'Lý do hủy lần hẹn').props.onChangeText('x'.repeat(1001));
  find(s.frame(), 'AppButton', 'Xác nhận hủy lần hẹn').props.onPress();
  s.alerts.at(-1)[2][1].onPress(); await settle();
  assert.equal(writes(s).length, 0);
  assert.equal(s.alerts.at(-1)[0], 'Không thể hủy lần hẹn');
  find(s.frame(), 'TextField', 'Lý do hủy lần hẹn').props.onChangeText(' \n\t ');
  const button = find(s.frame(), 'AppButton', 'Xác nhận hủy lần hẹn'), alerts = s.alerts.length;
  assert.equal(button.props.disabled, true); button.props.onPress(); await settle();
  assert.equal(s.alerts.length, alerts);
  assert.equal(writes(s).length, 0);
  assert.equal(JSON.stringify(s.row), original);
});

test('LOGIC-013: normalized Mobile boundaries agree with the DTO actually bound to the Backend occurrence route', async () => {
  require('reflect-metadata');
  const { ValidationPipe } = require('@nestjs/common');
  const { RecurringModule } = await import('../../dist/recurring/recurring.controller.js');
  const [controller] = Reflect.getMetadata('controllers', RecurringModule);
  const dto = Reflect.getMetadata('design:paramtypes', controller.prototype, 'cancelOccurrence')[3];
  const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true });
  const validate = reason => pipe.transform({ expectedVersion: 1, reason }, { type: 'body', metatype: dto });
  const h = apiSetup(), row = plan(), target = row.occurrences[0];
  for (const reason of ['a'.repeat(1000), 'á'.repeat(1000), ' \n' + 'a\u0301'.repeat(1000) + '\t ']) {
    const pending = h.api.cancelOccurrence(row.id, target.bookingId, { expectedVersion: 1, reason });
    const index = h.calls.length - 1, body = JSON.parse(h.calls[index].init.body);
    assert.equal(body.reason, reason.normalize('NFC').trim());
    assert.equal((await validate(body.reason)).reason, body.reason);
    h.reply(index, { id: target.bookingId, status: 'CANCELLED', version: 2 });
    assert.equal((await pending).id, target.bookingId);
  }
  const sent = h.calls.length;
  for (const reason of ['a'.repeat(1001), 'á'.repeat(1001), '   ']) {
    await assert.rejects(h.api.cancelOccurrence(row.id, target.bookingId, { expectedVersion: 1, reason }), error => error.outcome === 'NOT_SENT' && error.status === 400);
  }
  assert.equal(h.calls.length, sent);
  for (const reason of ['a'.repeat(1001), 'á'.repeat(1001)]) await assert.rejects(validate(reason), error => error.getStatus() === 400);
  // Backend's optional transition reason remains optional; this fix does not
  // change other callers, policies, status transitions or API DTO contracts.
  assert.equal((await pipe.transform({ expectedVersion: 1 }, { type: 'body', metatype: dto })).reason, undefined);
});
