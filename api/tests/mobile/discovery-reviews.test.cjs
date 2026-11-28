const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { createHash } = require('node:crypto');
const { setup } = require('./public-reviews-fixture.cjs');
const settle = () => new Promise(resolve => setImmediate(resolve));
async function paint(h, props) { let tree = h.render(props); h.flush(); for (let i = 0; i < 5; i++) await settle(); tree = h.render(props); h.flush(); return tree; }
test('original Review widget keeps shared exact discoveryStyles and source attribution, without legacy APIs/private/write controls', () => {
  const root = require('./source-harness.cjs').mobileRoot, source = fs.readFileSync(path.join(root, 'src/components/DiscoveryReviews.tsx'), 'utf8'), origin = JSON.parse(fs.readFileSync(path.join(__dirname, 'discovery-reviews-original.json'), 'utf8'));
  assert.match(origin.originSha256, /^[a-f0-9]{64}$/); const baseline=require('node:child_process').execFileSync('git',['-c','safe.directory='+root,'show','HEAD:src/components/discoveryStyles.ts'],{cwd:root,encoding:'utf8'});assert.equal(fs.readFileSync(path.join(root,'src/components/discoveryStyles.ts'),'utf8').replace(/\r\n/g,'\n'),baseline.replace(/\r\n/g,'\n'));
  assert.ok(source.includes("discoveryStyles as styles")); for (const field of ['StyleSheet.create', 'bookingId', 'visibility', '../api/reviews', 'byService(', 'byStaff(', 'onReport', 'onReply']) assert.equal(source.includes(field), false, field);
});
test('widget shows actual separate booking/unit counts, all purchased names and Staff attribution with original cards/HCMC dates', async t => {
  const f = setup(); t.after(f.h.dispose); f.state.count = 2; const props = { kind: 'service', id: f.ids.service }, tree = await paint(f.h, props), text = f.text(tree), scores = f.all(tree, 'RatingPill');
  for (const expected of ['Đánh giá', 'Điểm đánh giá lịch hẹn', 'Điểm lượt dịch vụ được chấm', 'TEST ONLY purchased A', 'TEST ONLY purchased Variant', 'TEST ONLY purchased Combo', 'TEST ONLY actual Staff', 'TEST ONLY Booking comment', 'TEST ONLY Unit comment', '19/10/2026']) assert.ok(text.includes(expected), expected);
  assert.equal(scores[0].props.count, 2); assert.equal(scores[1].props.count, 3); assert.equal(scores.length, 7); assert.equal(f.find(tree, 'AppButton'), undefined); assert.equal(f.requests.length, 1);
});
test('explicit next/previous window makes one bounded page request per committed cursor; double tap does not walk extra pages', async t => {
  const f = setup(); t.after(f.h.dispose); const props = { kind: 'business', id: f.ids.business }; let tree = await paint(f.h, props);
  assert.ok(f.text(tree).includes('Đánh giá toàn salon')); assert.ok(f.text(tree).includes('1–20 / 21')); const next = f.find(tree, 'AppButton', p => p.label === 'Đánh giá sau'); next.props.onPress(); next.props.onPress();
  tree = await paint(f.h, props); assert.equal(f.requests.length, 2); assert.equal(f.requests[1].q.get('page'), '2'); assert.ok(f.text(tree).includes('21–21 / 21')); assert.equal(f.find(tree, 'AppButton', p => p.label === 'Đánh giá sau').props.disabled, true);
  next.props.onPress(); tree = await paint(f.h, props); assert.equal(f.requests.length, 2); f.find(tree, 'AppButton', p => p.label === 'Đánh giá trước').props.onPress(); await paint(f.h, props); assert.equal(f.requests.at(-1).q.get('page'), '1');
});
test('new target/rating resets page1 on the first request, consumes only real target/query and invalidates captured paging callbacks', async t => {
  const f = setup(); t.after(f.h.dispose); const props = { kind: 'service', id: f.ids.service }; let tree = await paint(f.h, props); f.find(tree, 'AppButton', p => p.label === 'Đánh giá sau').props.onPress(); tree = await paint(f.h, props);
  const old = f.find(tree, 'AppButton', p => p.label === 'Đánh giá trước'), changed = { kind: 'service', id: f.ids.other, rating: 4 }; tree = f.h.render(changed); assert.equal(f.find(tree, 'LoadingState').props.message, 'Đang tải đánh giá…'); assert.equal(f.text(tree).includes('purchased A'), false); f.h.flush(); tree = await paint(f.h, changed);
  assert.equal(f.requests.at(-1).id, f.ids.other); assert.equal(f.requests.at(-1).q.get('page'), '1'); assert.equal(f.requests.at(-1).q.get('rating'), '4'); assert.ok(f.text(tree).includes('purchased B')); const before = f.requests.length; old.props.onPress(); await paint(f.h, changed); assert.equal(f.requests.length, before);
});
test('true zero has no fake stars, while a changed positive total with an empty past-last page offers return to first', async t => {
  const f = setup(); t.after(f.h.dispose); const props = { kind: 'service', id: f.ids.service }; let tree = await paint(f.h, props); f.find(tree, 'AppButton', p => p.label === 'Đánh giá sau').props.onPress(); f.state.count = 19; tree = await paint(f.h, props);
  const recovery = f.find(tree, 'EmptyState', p => p.title === 'Trang này không còn đánh giá'); assert.ok(recovery); assert.equal(f.text(tree).includes('Chưa có đánh giá.'), false); recovery.props.onAction(); tree = await paint(f.h, props); assert.ok(f.text(tree).includes('purchased A'));
  f.state.count = 0; tree = await paint(f.h, { ...props, id: f.ids.other }); assert.ok(f.text(tree).includes('Chưa có đánh giá.')); assert.equal(f.all(tree, 'RatingPill').length, 0);
});
test('404/429 errors never display false zero, actual retry follows current page and honors cooldown without automatic reads', async t => {
  for (const status of [404, 429]) {
    const f = setup(); t.after(f.h.dispose); f.fault.status = status; f.fault.headers = { 'Retry-After': '2' }; const props = { kind: 'service', id: f.ids.service }; let tree = await paint(f.h, props);
    const error = f.find(tree, 'EmptyState', p => p.title === 'Chưa tải được đánh giá'); assert.ok(error); assert.ok(error.props.message.includes('2 giây')); assert.equal(f.text(tree).includes('Chưa có đánh giá.'), false); await error.props.onAction(); assert.equal(f.requests.length, 1);
    f.h.advance(2000); await settle(); assert.equal(f.requests.length, 1); await error.props.onAction(); tree = await paint(f.h, props); assert.ok(f.text(tree).includes('purchased A')); assert.equal(f.requests.length, 2);
  }
});
test('disabled and unmounted widget masks data and cannot revive old cursor/retry actions, including Strict replay', async t => {
  const f = setup(); t.after(f.h.dispose); const props = { kind: 'service', id: f.ids.service }; f.h.render(props); f.h.flush(); f.h.restart(); let tree = await paint(f.h, props); assert.equal(f.requests.length, 1);
  const old = f.find(tree, 'AppButton', p => p.label === 'Đánh giá sau'); assert.equal(f.h.render({ ...props, enabled: false }), null); f.h.flush(); tree = await paint(f.h, props); const before = f.requests.length; old.props.onPress(); tree = await paint(f.h, props); assert.equal(f.requests.length, before);
  const current = f.find(tree, 'AppButton', p => p.label === 'Đánh giá sau'); f.h.dispose(); current.props.onPress(); assert.equal(f.requests.length, before); assert.equal(f.h.late, 0); assert.equal(f.h.timers.size, 0);
});
