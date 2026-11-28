const nativeFetch = globalThis.fetch, quotes = new Map(), commands = new Map();
const fingerprint = (u, body) => u.origin + '\0' + JSON.stringify({ branchId: body.branchId, selections: body.selections, ...(body.promotionCode === undefined ? {} : { promotionCode: body.promotionCode }) });
/** HTTP fixture for the current client protocol: preview then submit the exact
 * quote. No server internals or quote implementation are imported. An explicit
 * quote (including an invalid one) is never changed; retries retain their first
 * quote even after catalog edits. Raw global fetch remains available to test
 * missing/stale proofs and malformed requests. */
exports.currentClientFetch = async (input, options) => {
  const url = new URL(typeof input === 'string' ? input : input.url), method = options?.method?.toUpperCase() || 'GET';
  let body; try { if (typeof options?.body === 'string') body = JSON.parse(options.body); } catch { /* Let the real API reject malformed JSON. */ }
  const preview = method === 'POST' && url.pathname === '/api/v1/bookings/preview-price';
  const create = method === 'POST' && (['/api/v1/bookings', '/api/v1/recurring'].includes(url.pathname) || /^\/api\/v1\/waitlist\/offers\/[^/]+\/accept$/.test(url.pathname));
  if (create && body && !Object.hasOwn(body, 'bookingQuote')) {
    const headers = new Headers(options?.headers), key = headers.get('idempotency-key');
    if (key && /^[A-Za-z0-9][A-Za-z0-9._:-]{15,127}$/.test(key)) {
      const binding = url.href + '\0' + headers.get('authorization') + '\0' + key;
      let quote = commands.get(binding);
      if (!quote) {
        const waitlist = url.pathname.includes('/waitlist/');
        const recipe = body.branchId && Array.isArray(body.selections) ? { branchId: body.branchId, selections: body.selections, ...(body.promotionCode === undefined ? {} : { promotionCode: body.promotionCode }) } : null;
        const cache = recipe ? fingerprint(url, recipe) : null;
        if (cache) { quote = quotes.get(cache); quotes.delete(cache); }
        if (!quote && (recipe || waitlist)) {
          const response = await nativeFetch(url.origin + (waitlist ? url.pathname.replace(/\/accept$/, '/preview') : '/api/v1/bookings/preview-price'), waitlist ? { headers } : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(recipe) });
          if (response.ok) { try { quote = (await response.json()).bookingQuote; } catch { /* API assertion on original command supplies the error. */ } }
        }
        if (typeof quote === 'string' && /^[a-f0-9]{64}$/.test(quote)) commands.set(binding, quote);
      }
      if (quote) options = { ...options, body: JSON.stringify({ ...body, bookingQuote: quote }) };
    }
  }
  const response = await nativeFetch(input, options);
  if (preview && body && response.ok) { try { const quote = (await response.clone().json()).bookingQuote; if (typeof quote === 'string') quotes.set(fingerprint(url, body), quote); } catch { /* Keep original response intact. */ } }
  return response;
};
