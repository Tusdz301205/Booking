const { randomUUID } = require('node:crypto'), { load } = require('./source-harness.cjs');
exports.setup = ({ kind = 'branch', handle, clock } = {}) => {
  const business = { id: randomUUID(), name: 'TEST ONLY salon', slug: 'test-only', description: null, contactEmail: null, contactPhone: null }, branch = { id: randomUUID(), businessId: business.id, name: 'TEST ONLY branch', address: 'TEST ONLY address', timezone: 'Asia/Ho_Chi_Minh', district: { id: randomUUID(), name: 'TEST ONLY district', code: 'TEST' } },
    service = { id: randomUUID(), branchId: branch.id, categoryId: randomUUID(), name: 'TEST ONLY Service', price: '0', durationMinutes: 5, description: null, status: 'ACTIVE', isBookable: true, updatedAt: '2026-10-18T00:00:00.000Z' },
    combo = { id: randomUUID(), branchId: branch.id, name: 'TEST ONLY Combo', description: null, price: '0', active: true, updatedAt: service.updatedAt, members: [{ serviceId: service.id, variantId: null, service: { name: service.name, price: service.price, durationMinutes: 5 }, variant: null, quantity: 2, sortOrder: 0 }], totalUnits: 2, durationMinutes: 10 };
  const primary = { kind, business, branch, ...(kind === 'service' ? { service } : kind === 'combo' ? { combo } : kind === 'staff' ? { staff: { id: randomUUID(), branchId: branch.id, name: 'TEST ONLY Staff', bio: null, isBookable: true } } : {}) }, calls = [];
  const serverNow = '2026-10-18T12:00:00.000Z';
  const candidate = (patch = {}) => ({ id: randomUUID(), businessId: business.id, branchId: branch.id, name: 'TEST ONLY actual candidate', type: 'PERCENT', value: '10.00', startsAt: '2026-10-18T00:00:00.000Z', endsAt: '2026-10-19T00:00:00.000Z', autoApply: true, targetMode: 'ALL', serviceTargets: [], comboTargets: [], ...patch });
  const page = (items = [candidate()], options = {}) => ({ items: [...items].sort((a, b) => b.startsAt.localeCompare(a.startsAt) || a.id.localeCompare(b.id)), total: items.length, page: 1, limit: 20, serverNow, pricing: 'CANDIDATES_ONLY', ...options });
  let body = page(), status = 200, headers = {}, fail = false;
  const loaded = load('src/api/promotions.ts', { mocks: { '../config/api': { API_BASE_URL: 'https://mobile-test.invalid/api/v1' } }, globals: { Error, ...(clock ? { Date: clock } : {}), fetch: async (url, init) => { calls.push({ url, init }); if (handle) { const response = await handle(url, init); if (response !== undefined) return response; } if (fail) throw Error('TEST ONLY private network secret'); return new Response(JSON.stringify(body), { status, headers }); } } });
  return { primary, business, branch, service, combo, calls, api: loaded.promotionsApi, candidate, page, serverNow,
    respond(value, code = 200, extra = {}) { body = value; status = code; headers = extra; }, fail() { fail = true; } };
};
