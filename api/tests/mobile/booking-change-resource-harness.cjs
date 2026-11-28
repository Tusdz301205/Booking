const { setup: base } = require('./booking-resource-harness.cjs'), { request, page, serverNow } = require('./booking-change-reads-fixture.cjs');
exports.setup = options => {
  const s = base({ ...options, also: ['src/api/client.ts', 'src/api/auth.ts', 'src/api/bookingHistory.ts', 'src/api/recurringManagement.ts', 'src/api/bookingCreate.ts', 'src/api/bookingChange.ts', 'src/api/bookingChangeReads.ts'] }), row = request(); s.props.input = { kind: 'requests' };
  const body = () => {
    const input = s.props.input, query = input?.query ?? {};
    if (input?.kind === 'request') return { ...row, serverNow };
    if (input?.kind === 'requests' || input?.kind === 'requestHistory') {
      const body = page([row], query); if ((query.page ?? 1) > 1) body.total = ((query.page ?? 1) - 1) * (query.limit ?? 20) + 1; return body;
    }
    return s.body();
  };
  return { ...s, row, body, createBooking: s.h.modules['src/api/bookingCreate.ts'].bookingCreateApi, change: s.h.modules['src/api/bookingChange.ts'].bookingChangeApi, reads: s.h.modules['src/api/bookingChangeReads.ts'].bookingChangeReadsApi };
};
exports.settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); await new Promise(resolve => setImmediate(resolve)); };
