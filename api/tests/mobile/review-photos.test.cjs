const { test } = require('node:test'), assert = require('node:assert/strict'), { randomUUID } = require('node:crypto');
const { harness } = require('./public-resource-harness.cjs');
const { load } = require('./source-harness.cjs');
const { all, settle } = require('./history-screen-harness.cjs');
const { booking, input, saved, setup: createSetup, session } = require('./own-review-create-fixture.cjs');
class NativeFormData { fields = []; append(name, file) { this.fields.push([name, file]); } }
const file = { uri: 'file:///test-only/review.jpg', mimeType: 'image/jpeg', size: 100, name: 'photo.jpg' };
const uploaded = () => ({ id: randomUUID(), mediaId: randomUUID(), mimeType: file.mimeType, sizeBytes: file.size });
const button = (tree, label) => all(tree, n => n.type === 'AppButton' && n.props.label === label)[0];
function picker({ launch } = {}) {
  const picked = [], attached = [], busy = [], row = booking();
  const h = harness({ entry: 'src/components/ReviewPhotoPicker.tsx', also: ['src/api/client.ts'], globals: { FormData: NativeFormData }, mocks: {
    'react-native': { Image: 'Image', Pressable: 'Pressable', ScrollView: 'ScrollView', Text: 'Text', View: 'View', StyleSheet: { create: x => x } },
    '@expo/vector-icons': { Ionicons: 'Ionicons' }, '../ui': { AppButton: 'AppButton' },
    'expo-image-picker': { launchImageLibraryAsync: async options => { picked.push(options); return launch ? launch() : { canceled: false, assets: [{ uri: file.uri, mimeType: file.mimeType, fileName: file.name, fileSize: file.size }] }; } },
  } });
  const client = h.modules['src/api/client.ts']; client.replaceApiSession(session());
  const props = { bookingId: row.id, visible: true, locked: false, value: [], canUpload: () => true, onBusy: value => busy.push(value), onChange: photos => { props.value = photos; attached.push(photos); } };
  const frame = () => { const tree = h.render(props); h.flush(); return tree; };
  return { h, client, props, picked, attached, busy, frame };
}
test('Native picker selects one image, singleflights rapid presses and posts multipart to the owned booking; receipt attaches once and removal is local', async t => {
  const s = picker(); t.after(s.h.dispose); const tree = s.frame(), pick = button(tree, 'Thêm ảnh'); pick.props.onPress(); pick.props.onPress(); await settle();
  assert.equal(s.picked.length, 1); assert.equal(s.picked[0].mediaTypes[0], 'images'); assert.equal(s.h.calls.length, 1);
  const call = s.h.calls[0]; assert.equal(new URL(call.url).pathname, `/api/v1/reviews/booking/${s.props.bookingId}/photos`); assert.equal(call.init.method, 'POST'); assert.equal(call.init.headers.get('Authorization'), 'Bearer TEST ONLY ACCESS'); assert.equal(call.init.headers.has('Content-Type'), false);
  assert.equal(call.init.body.fields.length, 1); assert.equal(call.init.body.fields[0][0], 'file'); assert.equal(call.init.body.fields[0][1].uri, file.uri);
  const result = uploaded(); s.h.reply(0, result, 201); await settle(); let ready = s.frame(); assert.equal(s.attached.length, 1); assert.equal(s.props.value[0].id, result.id); assert.equal(s.props.value[0].uri, file.uri); assert.equal(s.busy.at(-1), false);
  all(ready, n => n.props?.accessibilityLabel === 'Bỏ ảnh đánh giá 1')[0].props.onPress(); assert.equal(s.props.value.length, 0); assert.equal(s.h.calls.length, 1);
});
test('picker cancel, oversized file, five-photo cap and disabled eligibility cannot dispatch an upload', async t => {
  for (const scenario of ['cancel', 'oversize', 'full', 'ineligible']) {
    const s = picker({ launch: () => scenario === 'cancel' ? { canceled: true } : { canceled: false, assets: [{ uri: file.uri, mimeType: file.mimeType, fileSize: scenario === 'oversize' ? 8 * 1024 * 1024 + 1 : file.size }] } }); t.after(s.h.dispose);
    if (scenario === 'full') s.props.value = Array.from({ length: 5 }, () => ({ id: randomUUID() }));
    if (scenario === 'ineligible') s.props.canUpload = () => false;
    button(s.frame(), 'Thêm ảnh').props.onPress(); await settle(); assert.equal(s.h.calls.length, 0); assert.equal(s.attached.length, 0); assert.equal(s.busy.at(-1) ?? false, false);
  }
});
test('upload failure keeps retryable selected image, never attaches an invented id or retries automatically', async t => {
  const s = picker(); t.after(s.h.dispose); button(s.frame(), 'Thêm ảnh').props.onPress(); await settle(); s.h.reply(0, {}, 503); await settle(); let tree = s.frame();
  assert.equal(s.props.value.length, 0); assert.equal(s.h.calls.length, 1); button(tree, 'Tải lại ảnh đã chọn').props.onPress(); await settle(); assert.equal(s.h.calls.length, 2);
  const result = uploaded(); s.h.reply(1, result, 201); await settle(); tree = s.frame(); assert.equal(s.props.value[0].id, result.id); assert.equal(button(tree, 'Tải lại ảnh đã chọn'), undefined);
});
test('system picker assets without a size hint still upload and use the bounded server-confirmed size', async t => {
  const s=picker({launch:()=>({canceled:false,assets:[{uri:file.uri,mimeType:file.mimeType}]})});t.after(s.h.dispose);
  button(s.frame(),'Thêm ảnh').props.onPress();await settle();assert.equal(s.h.calls.length,1);const photo=uploaded();s.h.reply(0,photo,201);await settle();assert.equal(s.props.value[0].id,photo.id);
});
test('late picker/upload replies never attach across session loss, hide or unmount; no late state updates', async t => {
  for (const stop of ['session', 'hide', 'unmount']) {
    const s = picker(); t.after(s.h.dispose); button(s.frame(), 'Thêm ảnh').props.onPress(); await settle();
    if (stop === 'session') s.client.clearApiSession();
    if (stop === 'hide') { s.props.visible = false; s.frame(); }
    if (stop === 'unmount') s.h.dispose();
    s.h.reply(0, uploaded(), 201); await settle(); assert.equal(s.attached.length, 0); assert.equal(s.h.late, 0);
  }
  let release; const s = picker({ launch: () => new Promise(resolve => { release = resolve; }) }); t.after(s.h.dispose);
  button(s.frame(), 'Thêm ảnh').props.onPress(); await settle(); s.client.clearApiSession(); release({ canceled: false, assets: [{ uri: file.uri, mimeType: file.mimeType, fileSize: file.size }] }); await settle(); assert.equal(s.h.calls.length, 0);
});
test('logical upload timeout releases the UI even if transport ignores abort; late server receipt stays unattached', async t => {
  const s = picker(); t.after(s.h.dispose); button(s.frame(), 'Thêm ảnh').props.onPress(); await settle(); s.h.advance(30000); await settle();
  assert.equal(s.busy.at(-1), false); assert.ok(button(s.frame(), 'Tải lại ảnh đã chọn')); s.h.reply(0, uploaded(), 201); await settle(); assert.equal(s.attached.length, 0);
});
test('review photos are cloned, bounded, tied to exact POST receipt and carried intact through UNKNOWN replay', async () => {
  const h = createSetup(), row = booking(), value = input(row), ids = [randomUUID(), randomUUID()]; value.photoIds = [...ids];
  const attempt = h.api.prepare(row, value); value.photoIds[0] = randomUUID(); assert.deepEqual(Array.from(attempt.input.photoIds), ids); assert.equal(Object.isFrozen(attempt.input.photoIds), true);
  const pending = h.api.submit(attempt), result = saved(attempt, row); result.photos = ids.map(id => { const mediaId = randomUUID(); return { id, mediaId, contentUrl: `/api/v1/media/${mediaId}/content` }; });
  h.reply(0, result, 201); assert.equal((await pending).photos.length, 2); assert.deepEqual(JSON.parse(h.calls[0].init.body).photoIds, ids);
  const other = h.api.prepare(row, { ...input(row), photoIds: ids }); const sent = h.api.submit(other); const bad = saved(other, row); bad.photos = [...result.photos].reverse(); h.reply(1, bad, 201); await assert.rejects(sent, e => e.outcome === 'UNKNOWN');
  const retry = h.api.submit(other); assert.equal(h.calls[2].init.body, h.calls[1].init.body); h.reply(2, result, 201); assert.equal((await retry).photos[0].id, ids[0]);
  for (const photoIds of [null, [ids[0], ids[0]], Array.from({ length: 6 }, () => randomUUID()), ['bad'], 'bad']) assert.throws(() => h.api.prepare(row, { ...input(row), photoIds }), e => e.outcome === 'NOT_SENT');
});
test('review image URL validation rejects external destinations and wrong media identities before private image rendering', () => {
  const { reviewPhotoUri } = load('src/utils/reviewPhotoContent.ts', { mocks: { '../config/api': { API_BASE_URL: 'https://mobile-test.invalid/api/v1' } } }), id = randomUUID();
  assert.equal(reviewPhotoUri(id, `/api/v1/media/${id}/content`), `https://mobile-test.invalid/api/v1/media/${id}/content`);
  for (const url of ['https://evil.invalid/photo', `/api/v1/media/${randomUUID()}/content`, `/api/v1/media/public/${id}`]) assert.throws(() => reviewPhotoUri(id, url));
});
