const { randomUUID } = require('node:crypto'), { setup } = require('./catalog-detail-fixture.cjs');
exports.setup = async ({ kind = 'service', handle, entry = 'src/hooks/useDetailPages.ts', mocks = {}, also = [] } = {}) => {
  let collections; const fault = { route: null, page: 1, status: 503, headers: {} }, feeds = new Set();
  const f = setup({ entry, mocks, also: ['src/context/detailPages.ts', ...also], handle: async (route, init, rows, url) => {
    const q = new URL(url).searchParams;
    collections ??= {
      variants: Array.from({ length: 21 }, (_, n) => ({ id: randomUUID(), serviceId: rows.service.id, code: 'TEST_' + String(n).padStart(3, '0'), name: 'TEST ONLY Variant ' + n, price: n ? '100' : '0', durationMinutes: 5, active: true, deletedAt: null, updatedAt: rows.service.updatedAt })),
      staff: Array.from({ length: 21 }, (_, n) => ({ ...rows.staff, id: randomUUID(), name: 'TEST ONLY Staff ' + n })),
      services: Array.from({ length: 21 }, (_, n) => ({ ...rows.service, id: n ? randomUUID() : rows.service.id, name: 'TEST ONLY Service ' + n })),
      gallery: Array.from({ length: 21 }, (_, n) => { const mediaId = randomUUID(); return { id: randomUUID(), mediaId, sortOrder: n, active: true, imageType: 'PROMOTIONAL', mimeType: 'image/png', sizeBytes: 70, contentUrl: '/api/v1/media/public/' + mediaId }; }),
    };
    if (handle) { const result = await handle(route, init, rows, url, collections); if (result !== undefined) return result; }
    if (route === fault.route && Number(q.get('page')) === fault.page) { fault.route = null; return new Response(JSON.stringify({ message: 'TEST ONLY optional error' }), { status: fault.status, headers: fault.headers }); }
    let items;
    if (route === '/services/' + rows.service.id + '/variants') items = collections.variants;
    if (route === '/staff') items = collections.staff;
    if (route === '/services') items = collections.services;
    if (route === '/staff/' + rows.staff.id + '/services') items = collections.services.map(service => ({ staffId: rows.staff.id, serviceId: service.id, active: true, service }));
    if (route.startsWith('/media/gallery/public/')) items = collections.gallery;
    if (items) { const page = Number(q.get('page')), limit = Number(q.get('limit')); return new Response(JSON.stringify({ items: items.slice((page - 1) * limit, page * limit), total: items.length, page, limit })); }
  } });
  const primary = await f.api[kind](f.rows[kind].id);
  const context = f.h.modules['src/context/detailPages.ts'];
  return { ...f, primary, collections, primaryFault: f.fault, fault, context, baseline: f.h.calls.length,
    create(slot, proof = primary, cooldown) { const feed = context.createDetailPages(slot, proof, cooldown); feeds.add(feed); return feed; },
    dispose() { for (const feed of feeds) feed.dispose(); f.h.dispose(); },
  };
};
