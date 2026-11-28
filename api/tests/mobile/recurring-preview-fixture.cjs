const { load } = require('./source-harness.cjs'), { setup: pricing } = require('./price-preview-fixture.cjs'), { randomUUID } = require('node:crypto');
const { session } = require('./booking-create-harness.cjs');
exports.setup = ({ guest = false, transport, realClock = false, base = 'https://mobile-test.invalid/api/v1' } = {}) => {
  const f = pricing(), businessId = randomUUID(), staffId = randomUUID(), calls = []; let now = Date.parse('2062-01-01T00:00:00.000Z');
  class Clock extends Date { static now() { return now; } }
  const h = load('src/api/recurringPreview.ts', { also: ['src/api/client.ts', 'src/api/auth.ts', 'src/utils/recurringPreviewContract.ts', 'src/utils/recurringCalendar.ts'], mocks: { '../config/api': { API_BASE_URL: base } }, globals: { Error, ...(!realClock ? { Date: Clock } : {}),
    fetch: (url, init) => { calls.push({ url, init }); return transport ? transport(url, init) : new Promise((resolve, reject) => Object.assign(calls.at(-1), { resolve, reject })); } } });
  const client = h.modules['src/api/client.ts'], contract = h.modules['src/utils/recurringPreviewContract.ts'], calendar = h.modules['src/utils/recurringCalendar.ts'].recurringCalendar;
  if (!guest) client.replaceApiSession(session());
  const input = { branchId: f.branchId, selections: [{ serviceId: f.serviceId, quantity: 1 }], staffMode: 'ANY_AVAILABLE', frequency: 'MONTHLY', startDate: '2062-01-31', preferredTime: '09:00', occurrenceCount: 3 };
  const policy = (score = 0, restriction = null) => ({ businessId, windowDays: 90, lateCancellations: score % 2, noShows: Math.floor(score / 2), score, warningLevel: score >= 3 ? 'WARNING_LEVEL_2' : score === 2 ? 'WARNING_LEVEL_1' : 'NORMAL', acknowledgmentRequired: score === 3 && !restriction?.active, selfBookingAllowed: !restriction?.active, restriction });
  function page(value = input) {
    const canonical = contract.recurringPreviewInput(value), starts = calendar({ frequency: canonical.frequency, startDate: canonical.startDate, preferredTime: canonical.preferredTime, occurrenceCount: canonical.occurrenceCount, ...(canonical.endDate === undefined ? {} : { endDate: canonical.endDate }) }).starts;
    let order = 0; const items = [];
    for (const selection of canonical.selections) {
      if (selection.comboId) for (let n = 0; n < selection.quantity; n++) items.push(...f.component({ order: order++, quantity: 2, combo: selection.comboId, final: '75.00' }));
      else { for (let n = 0; n < selection.quantity; n++) items.push(f.line({ selectionOrder: order, unitOrdinal: n, serviceId: selection.serviceId, variantId: selection.variantId ?? null, variantNameSnapshot: selection.variantId ? 'TEST ONLY variant' : null })); order++; }
    }
    const quote = f.quote(items, { serverNow: new Date(realClock ? Date.now() : now).toISOString() }), occurrences = starts.map((startAt, ordinal) => {
      let cursor = Date.parse(startAt); const assignments = items.map(item => { const start = new Date(cursor).toISOString(); cursor += item.durationSnapshot * 60000; return { selectionOrder: item.selectionOrder, unitOrdinal: item.unitOrdinal, staffId: canonical.staffId ?? staffId, staffName: 'TEST ONLY Staff', start, end: new Date(cursor).toISOString() }; });
      const { serverNow: _serverNow, durationMinutes: _duration, ...prices } = quote; return { ordinal, startAt, endAt: new Date(cursor).toISOString(), available: true, reasonCode: null, ...prices, assignments };
    });
    return { branchId: f.branchId, timezone: 'Asia/Ho_Chi_Minh', frequency: canonical.frequency, staffMode: canonical.staffMode, occurrenceCount: canonical.occurrenceCount, serverNow: quote.serverNow, customerPolicy: policy(), blockingReasons: [], canCreate: true, occurrences, policy: 'ALL_OR_NOTHING', reservation: false };
  }
  return { ...f, businessId, staffId, calls, client, contract, calendar, input, policy, page, api: h.entry.recurringPreviewApi, auth: h.modules['src/api/auth.ts'].authApi,
    get now() { return now; }, advance(ms) { now += ms; }, reply(index, body, status = 200, headers = {}) { calls[index].resolve(new Response(JSON.stringify(body), { status, headers })); } };
};
