const { randomUUID } = require('node:crypto'), { setup } = require('./catalog-detail-fixture.cjs');
exports.setup = (options = {}) => {
  const listeners = new Set(), historical = [];
  const app = { currentState: 'active', isAvailable: true, addEventListener: (_kind, listener) => { if (!app.isAvailable) throw Error('Unsupported Native subscription'); listeners.add(listener); historical.push(listener); return { remove: () => listeners.delete(listener) }; } };
  const f = setup({ ...options, entry: 'src/hooks/useBookingSelection.ts', also: ['src/api/bookingSelection.ts', 'src/utils/bookingSelectionContract.ts'], mocks: { 'react-native': { AppState: app } },
    handle: async (route, init, rows, url) => {
      if (options.handle) { const value = await options.handle(route, init, rows, url); if (value !== undefined) return value; }
      if (rows.combo && route === '/combos/' + rows.combo.id) return new Response(JSON.stringify(rows.combo));
    } });
  f.rows.combo = { id: randomUUID(), branchId: f.rows.branch.id, name: 'TEST ONLY Combo', description: null, price: '0', active: true, updatedAt: f.rows.service.updatedAt,
    members: [{ serviceId: f.rows.service.id, variantId: randomUUID(), quantity: 2, sortOrder: 0, service: { name: f.rows.service.name, price: '20', durationMinutes: 10 }, variant: { name: 'TEST ONLY Variant', price: '9.25', durationMinutes: 5 } }], totalUnits: 2, durationMinutes: 10 };
  const input = { branchId: f.rows.branch.id, serviceIds: [f.rows.service.id, f.rows.second.id], initialStaffId: f.rows.staff.id }, props = { input, enabled: true };
  const render = () => f.h.render(props.input, props.enabled), frame = () => { const view = render(); f.h.flush(); return view; };
  return { ...f, api: f.h.modules['src/api/bookingSelection.ts'].bookingSelectionApi, contract: f.h.modules['src/utils/bookingSelectionContract.ts'], input, props, app, listeners, historical, render, frame,
    emit(state) { app.currentState = state; for (const listener of [...listeners]) listener(state); } };
};
exports.settle = async () => { for (let n = 0; n < 8; n++) await Promise.resolve(); await new Promise(resolve => setImmediate(resolve)); };
exports.paint = async f => { f.frame(); for (let n = 0; n < 9; n++) await exports.settle(); return f.frame(); };
