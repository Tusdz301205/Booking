// Owner → Đánh giá (PhoBERT Beauty v2): response contracts, metric definitions, filters, periods and rendered states.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {load, webRequire} = require('./presentation-harness.cjs');
const {webPath} = require('../workspace.cjs');
const absa = import(require('node:url').pathToFileURL(webPath('src/utils/reviewAbsa.js')).href);
const ASPECTS = ['SERVICE_QUALITY', 'STAFF_ATTITUDE', 'WAIT_TIME', 'PRICE'];
const scope = {businessId: randomUUID(), branchId: randomUUID()};

function summary() {
  const counts = {SERVICE_QUALITY: [4, 3, 2, 1], STAFF_ATTITUDE: [8, 1, 0, 1], WAIT_TIME: [10, 0, 0, 0], PRICE: [6, 1, 3, 0]};
  return {scope: {...scope}, store: {ready: true}, filters: {}, model: {id: 'phobert-beauty-v2'},
    totals: {reviews: 14, withText: 12, noText: 2, analyzed: 10, processing: 1, failed: 1, notAnalyzed: 0, ratingAverage: 4.25},
    sentimentReviews: {withPositive: 4, withNegative: 4, noAspect: 2, denominator: 10},
    aspects: ASPECTS.map(aspect => { const [NM, POS, NEG, NEU] = counts[aspect], mentioned = POS + NEG + NEU;
      return {aspect, counts: {NOT_MENTIONED: NM, POS, NEG, NEU}, mentioned, positiveShare: mentioned ? POS / mentioned : null, negativeShare: mentioned ? NEG / mentioned : null, neutralShare: mentioned ? NEU / mentioned : null}; })};
}
const review = (status, labels = null, extra = {}) => ({id: randomUUID(), rating: 4, comment: 'Màu đẹp nhưng chờ lâu <b>x</b>', createdAt: '2026-10-29T03:00:00Z', visibility: 'PUBLIC', bookingId: randomUUID(),
  customerName: 'Lan', photos: [], itemRatings: [{rating: 5, comment: null, staff: {id: 's', name: 'Chị Vy'}, service: {serviceNameSnapshot: 'Nhuộm', variantNameSnapshot: null}}],
  absa: {status, labels, probabilities: labels ? Object.fromEntries(ASPECTS.map(a => [a, {NOT_MENTIONED: 0.1, POS: 0.7, NEG: 0.1, NEU: 0.1}])) : null, analyzedAt: null, attempts: 1, errorCode: null, stale: false}, ...extra});
const count = (html, pattern) => (html.match(pattern) || []).length;

test('summary contract: consistent totals and aspect counts accepted; cross-branch or inconsistent data rejected', async () => {
  const {validateAbsaSummary} = await absa, s = summary();
  assert.equal(validateAbsaSummary(s, scope), s);
  const bad = {
    'other branch': d => { d.scope.branchId = randomUUID(); },
    'statuses do not add up to reviews with text': d => { d.totals.processing = 5; },
    'aspect counts do not add up to analysed reviews': d => { d.aspects[0].counts.POS += 1; },
    'aspects reordered': d => { d.aspects.reverse(); },
    'denominator differs from analysed': d => { d.sentimentReviews.denominator = 14; },
    'mentioned includes NOT_MENTIONED': d => { d.aspects[1].mentioned = 10; },
  };
  for (const [name, mutate] of Object.entries(bad)) { const d = summary(); mutate(d); assert.throws(() => validateAbsaSummary(d, scope), /không hợp lệ/, name); }
});

test('list contract: labels only for analysed reviews, closed status set', async () => {
  const {validateAbsaReviews} = await absa;
  const labels = {SERVICE_QUALITY: 'POS', STAFF_ATTITUDE: 'NOT_MENTIONED', WAIT_TIME: 'NEG', PRICE: 'NOT_MENTIONED'};
  assert.ok(validateAbsaReviews({items: [review('ANALYZED', labels), review('PROCESSING')], total: 2, page: 1, limit: 10}));
  for (const items of [[review('ANALYZED')], [review('PROCESSING', labels)], [review('MIXED')], [review('ANALYZED', {...labels, PRICE: 'MIXED'})]])
    assert.throws(() => validateAbsaReviews({items, total: 1, page: 1, limit: 10}));
});

test('metric definitions: NOT_MENTIONED is never negative and is excluded from the share denominator', async () => {
  const {segments, percent, mentionedAspects} = await absa;
  const parts = segments({NOT_MENTIONED: 100, POS: 1, NEU: 1, NEG: 2});
  assert.deepEqual(parts.map(p => [p.label, p.width]), [['POS', 25], ['NEU', 25], ['NEG', 50]]);
  assert.equal(percent(null), '—'); assert.equal(percent(0.5), '50%');
  assert.deepEqual(mentionedAspects({SERVICE_QUALITY: 'POS', STAFF_ATTITUDE: 'NOT_MENTIONED', WAIT_TIME: 'NEG', PRICE: 'NOT_MENTIONED'}).map(m => m.aspect), ['SERVICE_QUALITY', 'WAIT_TIME']);
});

test('attention aspect: highest complaint share among aspects with enough mentions, only when it stands out', async () => {
  const {attentionAspect} = await absa;
  const row = (aspect, POS, NEG, NEU) => ({aspect, counts: {NOT_MENTIONED: 0, POS, NEG, NEU}, mentioned: POS + NEG + NEU});
  assert.equal(attentionAspect([row('SERVICE_QUALITY', 14, 3, 3), row('STAFF_ATTITUDE', 4, 1, 0), row('WAIT_TIME', 5, 3, 1), row('PRICE', 8, 2, 0)]), 'WAIT_TIME');
  assert.equal(attentionAspect([row('PRICE', 1, 3, 0)]), null);                                    // 4 mentions: too few to compare
  assert.equal(attentionAspect([row('SERVICE_QUALITY', 19, 1, 0)]), null);                         // 5% complaints does not stand out
  assert.equal(attentionAspect([row('SERVICE_QUALITY', 6, 2, 2), row('PRICE', 3, 1, 1)]), 'SERVICE_QUALITY');  // equal 20% share: more complaints wins
});

test('period presets are Vietnam calendar days and round-trip; other ranges are custom', async () => {
  const {periodRange, periodOf, todayInVietnam, shiftDate} = await absa;
  const now = new Date('2026-11-02T18:30:00Z');                 // 01:30 on 03/11 in Vietnam
  assert.equal(todayInVietnam(now), '2026-11-03');
  assert.deepEqual(periodRange('7d', now), {from: '2026-10-28', to: '2026-11-03'});
  assert.deepEqual(periodRange('30d', now), {from: '2026-10-05', to: '2026-11-03'});
  assert.deepEqual(periodRange('all', now), {from: '', to: ''});
  assert.equal(periodOf(periodRange('90d', now), now), '90d');
  assert.equal(periodOf({from: '', to: ''}, now), 'all');
  assert.equal(periodOf({from: '2026-10-01', to: '2026-10-31'}, now), 'custom');
  assert.equal(shiftDate('2026-03-01', -1), '2026-02-28');
});

test('filters accept only the API vocabulary', async () => {
  const {sanitizeFilters} = await load(webPath('src/components/reviews/ReviewList.jsx'), {state: {}});
  const plain = value => JSON.parse(JSON.stringify(value));             // the component runs in a separate VM realm
  assert.deepEqual(plain(sanitizeFilters({aspect: 'AMBIENCE', sentiment: 'MIXED', status: 'X', rating: 9, from: '2026-1-1', page: -1})),
    {from: '', to: '', rating: '', visibility: '', aspect: '', sentiment: '', status: '', page: 1});
  assert.deepEqual(plain(sanitizeFilters({aspect: 'WAIT_TIME', sentiment: 'NEG', status: 'ANALYZED', rating: 2, from: '2026-10-01', to: '2026-10-31', page: 3})),
    {from: '2026-10-01', to: '2026-10-31', rating: 2, visibility: '', aspect: 'WAIT_TIME', sentiment: 'NEG', status: 'ANALYZED', page: 3});
});

test('overview: four aspects with mention-based shares, toggle filters, one attention flag and a short AI note', async () => {
  const mod = await load(webPath('src/components/reviews/absa/AbsaOverview.jsx'), {state: {}});
  const React = webRequire('react'), {renderToStaticMarkup} = webRequire('react-dom/server'), s = summary();
  const html = renderToStaticMarkup(React.createElement(mod.default, {summary: s, activeAspect: 'PRICE', activeSentiment: 'NEG', onShow: () => {}}));
  assert.equal(count(html, /class="bb-absa__aspect( is-active)?"/g), 4);
  assert.match(html, /Được nhắc trong <strong>6<\/strong>\/10 đánh giá/);                  // SERVICE_QUALITY mentioned 6 of 10
  assert.match(html, /Tiêu cực<\/dt><dd>3<span>75%<\/span>/);                               // PRICE share over mentions (3/4), not over 10
  assert.match(html, /Chưa có đánh giá nào nhắc tới\./);                                    // WAIT_TIME: no mentions
  assert.match(html, /Tỷ lệ tính trên số đánh giá có nhắc tới/);
  assert.match(html, /AI dự đoán, chưa được con người xác nhận/);
  assert.match(html, /bb-absa__aspect is-active/);
  assert.equal(count(html, /aria-pressed="true"/g), 1);                                     // only PRICE › Phàn nàn is active
  assert.match(html, /Chất lượng dịch vụ<\/h3><span class="bb-absa__flag">Cần chú ý/);     // 2/6 = 33% complaints, 6 mentions
  assert.equal(count(html, /Cần chú ý/g), 1);                                                // PRICE has 75% but only 4 mentions
  assert.match(html, /disabled=""/);                                                         // STAFF_ATTITUDE has no complaints to show
  assert.doesNotMatch(html, /Tay nghề|không được tính là tiêu cực/);                        // removed explanatory copy
});

test('KPIs: owner metrics with honest denominators; AI tiles filter the list; AI unavailable shows no numbers', async () => {
  const mod = await load(webPath('src/components/reviews/absa/AbsaOverview.jsx'), {state: {}});
  const React = webRequire('react'), {renderToStaticMarkup} = webRequire('react-dom/server'), s = summary();
  const kpis = renderToStaticMarkup(React.createElement(mod.AbsaKpis, {summary: s, activeSentiment: 'NEG', onShow: () => {}}));
  assert.match(kpis, /12 có nhận xét · 2 chỉ chấm sao/);
  assert.match(kpis, /4,3<small>\/5<\/small>/);
  assert.match(kpis, /40% trong 10 đánh giá đã phân tích/);                                 // 4 of 10 analysed, not of 12 with text
  assert.equal(count(kpis, /class="bb-absa__kpi is-action"/g), 2);
  assert.equal(count(kpis, /aria-pressed="true"/g), 1);
  assert.doesNotMatch(kpis, /Đã phân tích bằng AI/);
  const readOnly = renderToStaticMarkup(React.createElement(mod.AbsaKpis, {summary: s}));
  assert.equal(count(readOnly, /<button/g), 0);
  const unavailable = renderToStaticMarkup(React.createElement(mod.AbsaKpis, {summary: {...s, store: {ready: false}}, onShow: () => {}}));
  assert.equal(count(unavailable, /Chưa có dữ liệu AI/g), 2); assert.equal(count(unavailable, /<button/g), 0);
  const notice = renderToStaticMarkup(React.createElement(mod.PipelineNotice, {summary: s, onShowStatus: () => {}}));
  assert.match(notice, /1 đánh giá đang chờ AI phân tích/); assert.match(notice, /1 đánh giá AI chưa phân tích được/);
  assert.equal(count(notice, />Xem<\/button>/g), 2);
  assert.equal(renderToStaticMarkup(React.createElement(mod.PipelineNotice, {summary: {...s, totals: {...s.totals, analyzed: 12, processing: 0, failed: 0}}})), '');
  assert.match(renderToStaticMarkup(React.createElement(mod.PipelineNotice, {summary: {...s, store: {ready: false}}})), /chưa khả dụng/);
});

test('review card: chips only for mentioned aspects, short states, escaped text, no probabilities or public badge', async () => {
  const mod = await load(webPath('src/components/reviews/absa/AbsaReviewCard.jsx'), {state: {}});
  const React = webRequire('react'), {renderToStaticMarkup} = webRequire('react-dom/server'), render = r => renderToStaticMarkup(React.createElement(mod.default, {review: r}));
  const labels = {SERVICE_QUALITY: 'POS', STAFF_ATTITUDE: 'NOT_MENTIONED', WAIT_TIME: 'NEG', PRICE: 'NOT_MENTIONED'};
  const html = render(review('ANALYZED', labels));
  assert.equal(count(html, /class="bb-absa__chip /g), 2);
  assert.match(html, /Chất lượng dịch vụ<\/span><strong>Tích cực/); assert.match(html, /Thời gian chờ<\/span><strong>Tiêu cực/);
  assert.doesNotMatch(html, /Thái độ nhân viên<\/span>/); assert.match(html, /&lt;b&gt;x&lt;\/b&gt;/);
  assert.match(html, /Lịch hẹn LH-[0-9A-F]{8}/);
  assert.doesNotMatch(html, /<table|Chi tiết AI|Công khai/);
  assert.match(render(review('ANALYZED', labels, {visibility: 'PRIVATE'})), /Riêng tư/);
  assert.match(render(review('ANALYZED', {SERVICE_QUALITY: 'NOT_MENTIONED', STAFF_ATTITUDE: 'NOT_MENTIONED', WAIT_TIME: 'NOT_MENTIONED', PRICE: 'NOT_MENTIONED'})), /Không nhắc tới khía cạnh nào/);
  const stale = review('ANALYZED', labels); stale.absa.stale = true;
  assert.match(render(stale), /Nội dung đã sửa sau lần phân tích/);
  for (const [status, text] of [['PROCESSING', 'Đang chờ AI phân tích'], ['FAILED', 'AI chưa phân tích được'], ['NOT_ANALYZED', 'Chưa phân tích']]) {
    const out = render(review(status));
    assert.match(out, new RegExp(text)); assert.doesNotMatch(out, /bb-absa__chip /);
  }
  const ratingOnly = render(review('NO_TEXT', null, {comment: null}));
  assert.match(ratingOnly, /Khách chỉ chấm sao, không để lại nhận xét/); assert.doesNotMatch(ratingOnly, /class="bb-absa__ai"/);
});
