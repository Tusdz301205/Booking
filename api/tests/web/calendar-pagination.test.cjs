const {test} = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {load, web, find} = require('./presentation-harness.cjs');
const {catalogHarness} = require('./catalog-harness.cjs');
const model = () => load(path.join(web, 'src/components/appointments/dayCalendarModel.js'));
const page = (number, total = 101) => ({page: number, limit: 100, total, items: Array.from({length: Math.min(100, Math.max(0, total - (number - 1) * 100))}, (_, index) => ({id: 'booking-' + ((number - 1) * 100 + index)}))});

test('Overlapping calendar pages reject instead of silently lowering the booking count', async () => {
  const {loadCalendarBookings} = await model();
  await assert.rejects(loadCalendarBookings(async query => query.page === 1 ? page(1) : {...page(2), items: [{id: 'booking-99'}]}, {}), error => error.code === 'CALENDAR_CHANGED');
});

test('Calendar rejects changing totals, mismatched pages/limits, missing rows and invalid IDs', async t => {
  const cases = [
    ['total increased', data => {data.total++;}],
    ['total decreased', data => {data.total--;}],
    ['wrong page echoed', data => {data.page = 1;}],
    ['wrong limit echoed', data => {data.limit = 20;}],
    ['missing last row', data => {data.items = [];}],
    ['extra last row', data => {data.items.push({id: 'extra'});}],
    ['empty ID', data => {data.items[0].id = '';}],
    ['null row', data => {data.items[0] = null;}],
  ];
  for (const [name, change] of cases) await t.test(name, async () => {
    const {loadCalendarBookings} = await model();
    await assert.rejects(loadCalendarBookings(async query => {const data = page(query.page); if (query.page === 2) change(data); return data;}, {}), error => error.code === 'CALENDAR_CHANGED');
  });
});

test('Calendar validates the first page before launching any follow-up requests', async t => {
  const cases = [null, {...page(1), total: -1}, {...page(1), total: 1.5}, {...page(1), total: '101'}, {...page(1), limit: 0}, {...page(1), page: 2}, {...page(1), items: []}, {...page(1), items: null}, {...page(1), items: page(1).items.map(() => ({id: 'duplicate'}))}];
  for (const [index, data] of cases.entries()) await t.test('invalid first page ' + index, async () => {
    let calls = 0; const {loadCalendarBookings} = await model();
    await assert.rejects(loadCalendarBookings(async () => {calls++; if (calls > 1) throw Error('Unexpected follow-up for invalid first page'); return data;}, {}), error => error.code === 'CALENDAR_CHANGED');
    assert.equal(calls, 1);
  });
});

test('Calendar pages must retain the same branch/range metadata', async () => {
  const {loadCalendarBookings} = await model();
  for (const key of ['branchId', 'from', 'to']) await assert.rejects(loadCalendarBookings(async query => ({...page(query.page), branchId: 'TEST branch', from: 'TEST from', to: 'TEST to', ...(query.page === 2 ? {[key]: 'different'} : {})}), {}), error => error.code === 'CALENDAR_CHANGED');
});

test('Complete calendar pages retain every ID, bounded batches and the original query', async () => {
  const {loadCalendarBookings} = await model(), requests = [], inputs = [], query = {from: 'from', to: 'to', staffId: 'staff', status: 'CONFIRMED', page: 20, limit: 1};
  let active = 0, maximum = 0;
  const result = await loadCalendarBookings(async args => {
    requests.push(args); active++; maximum = Math.max(maximum, active);
    await new Promise(resolve => setImmediate(resolve)); active--;
    const data = page(args.page, 850); inputs.push(data); return data;
  }, query);
  assert.equal(result.items.length, 850); assert.equal(result.total, 850); assert.equal(result.limit, 850);
  assert.equal(new Set(result.items.map(item => item.id)).size, 850); assert.equal(requests.length, 9); assert.ok(maximum <= 4);
  assert.ok(requests.every(item => item.staffId === 'staff' && item.status === 'CONFIRMED' && item.limit === 100));
  assert.equal(query.limit, 1); assert.equal(inputs[0].items.length, 100); assert.equal(inputs[0].total, 850);
});

test('Empty ranges and later-page HTTP failures remain explicit without partial success', async () => {
  const {loadCalendarBookings} = await model(), failure = Error('TEST page failed');
  const empty = await loadCalendarBookings(async () => page(1, 0), {}); assert.equal(empty.total, 0); assert.equal(empty.items.length, 0);
  await assert.rejects(loadCalendarBookings(async query => {if (query.page > 1) throw failure; return page(1);}, {}), error => error === failure);
});

test('Inconsistent calendar data renders reloadable error; retry only publishes a complete calendar', async () => {
  const h = await catalogHarness('src/components/appointments/BookingCalendar.jsx'); h.state.permissionMode = 'booking.read';
  const props = {branchId: h.branchId, onOpenBooking() {}};
  try {
    h.render(props); h.flush(); await h.reply(0, {id: h.branchId, businessId: h.businessId});
    await h.reply(1, page(1)); assert.equal(h.calls[2].args[1].page, 2);
    await h.reply(2, {...page(2), items: [{id: 'booking-99'}]});
    let tree = h.render(props), error = find(tree, node => node.type?.name === 'ErrorState');
    assert.ok(error); assert.match(error.props.message, /tải lại lịch/i); assert.equal(find(tree, node => node.props?.bookings), null);
    error.props.onRetry(); h.render(props); h.flush(); await h.reply(3, {id: h.branchId, businessId: h.businessId});
    await h.reply(4, page(1)); await h.reply(5, page(2)); tree = h.render(props);
    assert.equal(find(tree, node => node.type?.name === 'ErrorState'), null);
    assert.equal(find(tree, node => node.props?.bookings).props.bookings.length, 101);
  } finally {h.dispose();}
});
