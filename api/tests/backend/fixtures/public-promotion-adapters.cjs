const path = require('node:path'), vm = require('node:vm'), { createRequire } = require('node:module');
const root = path.resolve(__dirname, '../../..');
const web = path.resolve(process.env.GLOWME_WEB_ROOT || path.join(root, '../../Web/beauty-booking-web'));
const mobile = path.resolve(process.env.GLOWME_MOBILE_ROOT || path.join(root, '../../Mobile/beauty-booking-mobile'));
const webRequire = createRequire(path.join(web, 'package.json'));
exports.web = web;
exports.webRequire = webRequire;
exports.webAdapter = (base, transport = fetch) => {
  const compiled = webRequire('esbuild').buildSync({ entryPoints: [path.join(web, 'src/api/publicCatalogApi.js')], bundle: true, write: false, platform: 'node', format: 'cjs', define: { 'import.meta.env': JSON.stringify({ VITE_API_BASE: base }) } });
  const module = { exports: {} };
  vm.runInNewContext(compiled.outputFiles[0].text, { module, exports: module.exports, require: webRequire, URLSearchParams, AbortController, setTimeout, clearTimeout, fetch: transport });
  return module.exports.publicCatalogApi;
};
exports.mobileAdapter = async (base, transport = fetch) => {
  // Native transport is replaced; the actual Mobile adapter and response contracts run unchanged.
  const compiled = await webRequire('esbuild').build({ entryPoints: [path.join(mobile, 'src/api/promotions.ts')], bundle: true, write: false, platform: 'node', format: 'cjs', plugins: [{ name: 'test-public-transport', setup(build) {
    build.onResolve({ filter: /^\.\/client$/ }, args => args.importer.endsWith('promotions.ts') ? { path: 'test-public-transport', external: true } : undefined);
  } }] });
  const module = { exports: {} }, client = {
    withQuery: (route, input) => route + '?' + new URLSearchParams(Object.entries(input).filter(([, value]) => value !== undefined).map(([key, value]) => [key, String(value)])),
    publicRequest: async (route, options) => { const response = await transport(base + route, { method: 'GET', credentials: 'omit', signal: options?.signal }); if (!response.ok) throw Error('Public HTTP ' + response.status); return response.json(); },
  };
  vm.runInNewContext(compiled.outputFiles[0].text, { module, exports: module.exports, require: id => id === 'test-public-transport' ? client : webRequire(id), URLSearchParams });
  return module.exports.promotionsApi;
};
