const { randomUUID } = require('node:crypto');
const { setup } = require('./detail-pages-fixture.cjs');
exports.setup = async (options = {}) => {
  const data = { hours: { configured: false, days: [] } }, fault = { route: null, page: 1, status: 503, headers: {} };
  const f = await setup({ kind: 'branch', entry: options.entry ?? 'src/hooks/useVenueExtras.ts', mocks: options.mocks ?? {}, handle: async (route, init, rows, url) => {
    data.categories ??= Array.from({ length: 21 }, (_, n) => ({ id: randomUUID(), businessId: rows.business.id, name: 'TEST ONLY category ' + n, slug: 'test-only-' + n }));
    data.combos ??= Array.from({ length: 21 }, (_, n) => ({ id: randomUUID(), branchId: rows.branch.id, name: 'TEST ONLY Combo ' + n, description: null, price: '0.01', active: true, updatedAt: rows.service.updatedAt,
      members: [{ serviceId: rows.service.id, variantId: null, quantity: 2, sortOrder: 0, service: { name: rows.service.name, price: '999999999999.99', durationMinutes: 5 }, variant: null }], totalUnits: 2, durationMinutes: 10 }));
    if (options.handle) { const result = await options.handle(route, init, rows, url, data); if (result !== undefined) return result; }
    const q = new URL(url).searchParams;
    if (route === fault.route && Number(q.get('page') ?? 1) === fault.page) { fault.route = null; return new Response(JSON.stringify({ message: 'TEST ONLY extras error' }), { status: fault.status, headers: fault.headers }); }
    if (route.endsWith('/working-hours')) return new Response(JSON.stringify(data.hours));
    const items = route === '/services/categories' ? data.categories : route === '/combos' ? data.combos : null;
    if (items) { const page = Number(q.get('page')), limit = Number(q.get('limit')); return new Response(JSON.stringify({ items: items.slice((page - 1) * limit, page * limit), total: items.length, page, limit })); }
  } });
  return { ...f, data, extraFault: fault };
};
exports.settle = () => new Promise(resolve => setImmediate(resolve));
exports.paint = async (h, proof, enabled = true) => {
  let value = h.render(proof, enabled); h.flush();
  for (let n = 0; n < 3; n++) { for (let i = 0; i < 4; i++) await exports.settle(); value = h.render(proof, enabled); h.flush(); }
  return value;
};
