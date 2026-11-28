const { randomUUID } = require('node:crypto'), { load } = require('./source-harness.cjs'), { setup } = require('./price-preview-fixture.cjs');
exports.setup = ({ handle } = {}) => {
  const f = setup(), staffId = randomUUID(), calls = [], input = { ...f.input, date: '2026-10-19' }, proof = f.quote();
  const slot = (start = '2026-10-19T01:15:00.000Z', quote = proof, choose = () => staffId) => {
    let cursor = Date.parse(start);
    const assignments = quote.items.map((unit, index) => { const id = choose(unit, index), begin = new Date(cursor).toISOString(); cursor += unit.durationSnapshot * 60000; return { selectionOrder: unit.selectionOrder, unitOrdinal: unit.unitOrdinal, staffId: id, staffName: 'TEST ONLY Staff ' + id.slice(0, 8), start: begin, end: new Date(cursor).toISOString() }; });
    const one = assignments.every(row => row.staffId === assignments[0].staffId);
    return { start, end: new Date(cursor).toISOString(), staffId: one ? assignments[0].staffId : null, staffName: one ? assignments[0].staffName : null, assignments };
  };
  const page = (quote = proof, starts = ['2026-10-19T01:15:00.000Z', '2026-10-19T02:15:00.000Z'], choose) => ({ slots: starts.map(start => slot(start, quote, choose)), date: input.date, timezone: 'Asia/Ho_Chi_Minh', serverNow: proof.serverNow, durationMinutes: quote.durationMinutes, slotStepMinutes: 30 });
  let body = page(), status = 200, headers = {}, failed = false;
  const api = load('src/api/bookingAvailability.ts', { mocks: { '../config/api': { API_BASE_URL: 'https://mobile-test.invalid/api/v1' } }, globals: { Error, fetch: async (url, init) => { calls.push({ url, init }); if (handle) { const response = await handle(url, init); if (response !== undefined) return response; } if (failed) throw Error('TEST ONLY transport'); return new Response(JSON.stringify(body), { status, headers }); } } }).bookingAvailabilityApi;
  return { ...f, api, calls, staffId, input, proof, slot, page, respond(value, code = 200, extra = {}) { body = value; status = code; headers = extra; }, fail() { failed = true; } };
};
