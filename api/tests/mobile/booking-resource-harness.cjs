const { harness } = require('./public-resource-harness.cjs'), { detail } = require('./booking-history-fixture.cjs'), { plan } = require('./recurring-management-fixture.cjs');
const { session } = require('./booking-create-harness.cjs'), { randomUUID } = require('node:crypto');
exports.setup = ({ guest = false, commands = false, ...options } = {}) => {
  const booking = detail(), recurring = plan(), listeners = new Set(), historical = [];
  const app = { currentState: 'active', isAvailable: true, addEventListener: (_kind, listener) => { listeners.add(listener); historical.push(listener); return { remove: () => listeners.delete(listener) }; } };
  const h = harness({ entry: 'src/hooks/useBookingResource.ts', also: ['src/api/client.ts', 'src/api/auth.ts', 'src/api/bookingHistory.ts', 'src/api/recurringManagement.ts', ...(commands ? ['src/api/recurringCreate.ts'] : [])], mocks: { 'react-native': { AppState: app }, 'expo-crypto': { randomUUID } }, ...options });
  const client = h.modules['src/api/client.ts']; if (!guest) client.replaceApiSession(session());
  const props = { input: { kind: 'booking', id: booking.id }, enabled: true, proof: undefined }, render = () => h.render(props.input, props.enabled, props.proof), frame = () => { const value = render(); h.flush(); return value; };
  function body() {
    const input = props.input, query = input?.query ?? {}, page = query.page ?? 1, limit = query.limit ?? 20, total = (page - 1) * limit + 1;
    const b = { ...booking, id: input?.id ?? booking.id, ...(query.status ? { status: query.status } : {}) }, p = { ...recurring, id: input?.id ?? recurring.id, ...(query.status ? { status: query.status } : {}) };
    switch (input?.kind) {
      case 'booking': return b;
      case 'bookings': return { items: [b], total, page, limit, tab: query.tab ?? 'upcoming' };
      case 'history': return { items: [{ id: randomUUID(), fromStatus: null, toStatus: 'PENDING', reason: null, occurredAt: booking.createdAt }], total, page, limit };
      case 'plans': return { items: [p], total, page, limit };
      case 'plan': return p;
      default: throw Error('No current Booking fixture');
    }
  }
  return { booking, recurring, h, app, listeners, historical, props, client, auth: h.modules['src/api/auth.ts'].authApi,
    bookingApi: h.modules['src/api/bookingHistory.ts'].bookingHistoryApi, plansApi: h.modules['src/api/recurringManagement.ts'].recurringManagementApi, create: h.modules['src/api/recurringCreate.ts']?.recurringCreateApi,
    render, frame, body, emit(state) { app.currentState = state; for (const listener of [...listeners]) listener(state); } };
};
