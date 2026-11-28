const { randomUUID } = require('node:crypto'), { setup } = require('./catalog-detail-fixture.cjs');
exports.setup = (options = {}) => {
  const fault = { route: null, status: 404, headers: {} }, collections = {};
  const f = setup({ entry: options.entry, mocks: options.mocks ?? {}, also: ['src/context/detailPages.ts'], handle: async (route, init, rows, url) => {
    if (options.handle) { const response = await options.handle(route, init, rows, url, collections); if (response !== undefined) return response; }
    if (route === fault.route) { fault.route = null; return new Response(JSON.stringify({ message: 'TEST ONLY Combo detail error' }), { status: fault.status, headers: fault.headers }); }
    const match = [rows.combo, rows.peerCombo].find(row => row && route === '/combos/' + row.id);
    if (match) return new Response(JSON.stringify(match));
    const items = route === '/combos' ? collections.combos : route.startsWith('/media/gallery/public/combo/') ? collections.gallery : null;
    if (items) { const q = new URL(url).searchParams, page = Number(q.get('page')), limit = Number(q.get('limit')); return new Response(JSON.stringify({ items: items.slice((page - 1) * limit, page * limit), total: items.length, page, limit })); }
  } });
  f.rows.combo = { id: randomUUID(), branchId: f.rows.branch.id, name: 'TEST ONLY current Combo', description: null, price: '0', active: true, updatedAt: f.rows.service.updatedAt,
    members: [{ serviceId: f.rows.service.id, variantId: randomUUID(), quantity: 2, sortOrder: 0, service: { name: f.rows.service.name, price: '999999999999.99', durationMinutes: 10 }, variant: { name: 'TEST ONLY current variant', price: '9.25', durationMinutes: 5 } }], totalUnits: 2, durationMinutes: 10 };
  f.rows.peerCombo = { ...f.rows.combo, id: randomUUID(), name: 'TEST ONLY peer Combo', price: '999999999999.99' };
  collections.combos = [f.rows.combo, ...Array.from({ length: 20 }, (_, n) => ({ ...f.rows.combo, id: randomUUID(), name: 'TEST ONLY other Combo ' + n }))];
  collections.gallery = Array.from({ length: 21 }, (_, n) => { const mediaId = randomUUID(); return { id: randomUUID(), mediaId, contentUrl: '/api/v1/media/public/' + mediaId, sortOrder: n, active: true, imageType: 'PROMOTIONAL', mimeType: 'image/png', sizeBytes: 70 }; });
  return { ...f, fault, collections, context: f.h.modules['src/context/detailPages.ts'] };
};
exports.paint = async (h, ...args) => { let state = h.render(...args); h.flush(); for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve)); state = h.render(...args); h.flush(); return state; };
