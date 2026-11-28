const { setup: detailSetup, all, settle } = require('./booking-detail-screen-harness.cjs'), { slots } = require('./reschedule-slots-fixture.cjs');
exports.setup = ({ withSlots = false, ...options } = {}) => {
  const s = detailSetup({ ...options, also: ['src/api/client.ts', 'src/api/auth.ts', 'src/api/bookingHistory.ts', 'src/api/branchBookingRules.ts', 'src/api/bookingCreate.ts', 'src/hooks/useBookingDetail.ts', 'src/hooks/useRescheduleSlots.ts', 'src/utils/rescheduleSlotsContract.ts'] });
  const useDetail = s.h.modules['src/hooks/useBookingDetail.ts'].useBookingDetail, contract = s.h.modules['src/utils/rescheduleSlotsContract.ts'];
  const props = { focused: true, enabled: true, consumers: 2, date: '2062-01-03' }; let flows, slotView;
  const render = () => { flows = s.h.renderWith(() => { const rows = Array.from({ length: props.consumers }, () => useDetail(s.row.id, props.focused, props.enabled)); if (withSlots) slotView = s.h.modules['src/hooks/useRescheduleSlots.ts'].useRescheduleSlots(rows[0].data ? { booking: rows[0].data, isCurrent: rows[0].detail.isCurrent } : undefined, props.date, props.enabled && props.focused); return rows; }); return flows; }, frame = () => { const view = render(); s.h.flush(); return view; };
  async function ready() { for (let turn = 0; turn < 12; turn++) { frame(); await settle(); const reads = s.h.calls.map((call, index) => ({ call, index })).filter(({ call }) => !call.responded && (call.init.method ?? 'GET') === 'GET'); if (!reads.length) return frame(); for (const { call, index } of reads) s.reply(index, new URL(call.url).pathname.endsWith('/reschedule-slots') ? slots(s.row, props.date) : undefined); await settle(); } throw Error('Command owned read loop'); }
  const receipt = flow => { const proof = contract.rescheduleSlotsProof(flow.data); return contract.ownRescheduleSlots(slots(flow.data), { date: '2062-01-03', expectedBookingVersion: flow.data.version }, proof); };
  const postIndices = () => s.h.calls.map((call, index) => ({ call, index })).filter(({ call }) => call.init.method === 'POST').map(({ index }) => index);
  return { ...s, props, render, frame, ready, receipt, postIndices, renderDetail: s.frame, get flows() { return flows; }, get slots() { return slotView; } };
};
exports.settle = settle; exports.all = all;
