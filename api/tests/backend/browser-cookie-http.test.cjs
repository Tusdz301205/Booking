const {test} = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), ts = require('typescript');
require('reflect-metadata');
const {Module, ValidationPipe, Logger} = require('@nestjs/common'), {NestFactory} = require('@nestjs/core'), {ThrottlerModule} = require('@nestjs/throttler');
Logger.overrideLogger(false);

function sources(env) {
  const cache = new Map(), tokens = Object.fromEntries(['AuthService', 'PasswordService', 'GoogleService', 'RecoveryService', 'TokenService', 'MailService', 'RegistrationService'].map(name => [name, class {}]));
  function load(relative) {
    const filename = path.resolve(__dirname, '../../src', relative);
    if (cache.has(filename)) return cache.get(filename).exports;
    const module = {exports: {}}; cache.set(filename, module);
    const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, experimentalDecorators: true, emitDecoratorMetadata: true}}).outputText;
    const localRequire = id => {
      for (const name of Object.keys(tokens)) if (id.endsWith('/' + name.replace(/[A-Z]/g, (letter, index) => (index ? '-' : '') + letter.toLowerCase()).replace('-service', '.service') + '.js')) return {[name]: tokens[name]};
      if (id.startsWith('.')) return load(path.relative(path.resolve(__dirname, '../../src'), path.resolve(path.dirname(filename), id.replace(/\.js$/, '.ts'))));
      return require(id);
    };
    vm.runInThisContext('(function(require,module,exports,process){' + code + '\n})', {filename})(localRequire, module, module.exports, {env});
    return module.exports;
  }
  return {load, tokens};
}

async function setup(extra = {}) {
  const env = {NODE_ENV: 'test', WEB_ALLOWED_ORIGINS: 'https://trusted.example,http://localhost:5173', ...extra};
  const {load, tokens} = sources(env), policy = load('common/browser-origin.ts');
  const {AuthController} = load('auth/auth.controller.ts'), {BrowserCookieGuard} = load('auth/browser-cookie.guard.ts');
  const calls = {login: 0, refresh: 0, logout: 0, google: 0};
  const result = () => ({accessToken: 'TEST_ACCESS', refreshToken: 'TEST_REFRESH', sessionId: '00000000-0000-4000-8000-000000000001', workspace: 'CUSTOMER'});
  const auth = {login: async () => {calls.login++; return result();}, refresh: async () => {calls.refresh++; return result();}, logout: async () => {calls.logout++; return {clearCookie: true};}, loginWithGoogle: async () => {calls.google++; return result();}};
  const values = {AuthService: auth, PasswordService: {}, GoogleService: {verify: async () => ({subject: 'TEST_SUBJECT'}), clientId: () => undefined}, RecoveryService: {}, RegistrationService: {}};
  class FixtureModule {}
  Module({imports: [ThrottlerModule.forRoot([{ttl: 60000, limit: 1000}])], controllers: [AuthController], providers: [BrowserCookieGuard, ...Object.entries(values).map(([name, useValue]) => ({provide: tokens[name], useValue}))]})(FixtureModule);
  const app = await NestFactory.create(FixtureModule, {logger: false});
  app.setGlobalPrefix('api/v1'); policy.configureBrowserCors(app, env);
  app.useGlobalPipes(new ValidationPipe({transform: true, whitelist: true, forbidNonWhitelisted: true}));
  const {ApiErrorFilter} = load('common/api-error.filter.ts'); app.useGlobalFilters(new ApiErrorFilter());
  await app.listen(0, '127.0.0.1');
  return {app, base: await app.getUrl(), calls, policy};
}
const bodies = {
  login: {email: 'test@example.invalid', password: 'TEST password'},
  refresh: {refreshToken: 'TEST_REFRESH'}, logout: {refreshToken: 'TEST_REFRESH'},
  google: {credential: 'T'.repeat(100)},
};

test('Untrusted cross-origin forms and JSON cannot create, rotate or clear browser cookies', async () => {
  const h = await setup();
  try {
    for (const route of Object.keys(bodies)) for (const type of ['application/x-www-form-urlencoded', 'text/plain', 'application/json']) {
      const response = await fetch(h.base + '/api/v1/auth/' + route, {method: 'POST', headers: {origin: 'https://attacker.invalid', 'content-type': type}, body: type === 'application/x-www-form-urlencoded' ? new URLSearchParams(bodies[route]) : JSON.stringify(bodies[route])});
      assert.equal(response.status, type === 'application/json' ? 403 : 415, route + ' ' + type);
      assert.equal(response.headers.get('set-cookie'), null);
    }
    assert.deepEqual(h.calls, {login: 0, refresh: 0, logout: 0, google: 0});
  } finally {await h.app.close();}
});

test('Same-origin and allowlisted JSON work while BODY transport stays available without Origin', async () => {
  const h = await setup();
  try {
    for (const origin of [h.base, 'https://trusted.example', 'http://localhost:5173']) {
      const response = await fetch(h.base + '/api/v1/auth/login', {method: 'POST', headers: {origin, 'content-type': 'application/json; charset=utf-8'}, body: JSON.stringify(bodies.login)});
      assert.equal(response.status, 200); assert.ok(response.headers.get('set-cookie')?.includes('bb_refresh='));
      assert.equal((await response.json()).refreshToken, undefined);
    }
    for (const route of ['login', 'refresh']) {
      const response = await fetch(h.base + '/api/v1/auth/' + route, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({...bodies[route], refreshTokenTransport: 'BODY'})});
      assert.equal(response.status, 200); assert.equal((await response.json()).refreshToken, 'TEST_REFRESH');
    }
    const refreshed = await fetch(h.base + '/api/v1/auth/refresh', {method: 'POST', headers: {'content-type': 'application/json', origin: 'https://trusted.example', cookie: 'bb_refresh=TEST_REFRESH'}, body: '{}'});
    assert.equal(refreshed.status, 200); assert.equal((await refreshed.json()).refreshToken, undefined);
  } finally {await h.app.close();}
});

test('Origin lookalikes, opaque origins, unexpected ports and cross-site metadata without Origin are denied', async () => {
  const h = await setup();
  try {
    for (const origin of ['null', 'https://trusted.example.attacker.invalid', 'http://trusted.example', 'https://trusted.example:444', 'https://trusted.example/path', 'https://trusted.example@attacker.invalid']) {
      const response = await fetch(h.base + '/api/v1/auth/login', {method: 'POST', headers: {origin, 'content-type': 'application/json'}, body: JSON.stringify({...bodies.login, refreshTokenTransport: 'BODY'})});
      assert.equal(response.status, 403); assert.equal(response.headers.get('set-cookie'), null);
    }
    const response = await fetch(h.base + '/api/v1/auth/login', {method: 'POST', headers: {'content-type': 'application/json', 'sec-fetch-site': 'cross-site'}, body: JSON.stringify(bodies.login)});
    assert.equal(response.status, 403); assert.equal(h.calls.login, 0);
  } finally {await h.app.close();}
});

test('CORS permits only configured exact origins with credentials and finance/auth preflight headers', async () => {
  const h = await setup();
  try {
    const response = await fetch(h.base + '/api/v1/auth/login', {method: 'OPTIONS', headers: {origin: 'https://trusted.example', 'access-control-request-method': 'POST', 'access-control-request-headers': 'Content-Type,Authorization,Idempotency-Key,X-Logout-Session-Id'}});
    assert.equal(response.status, 204); assert.equal(response.headers.get('access-control-allow-origin'), 'https://trusted.example');
    assert.equal(response.headers.get('access-control-allow-credentials'), 'true');
    for (const header of ['content-type', 'authorization', 'idempotency-key', 'x-logout-session-id']) assert.ok(response.headers.get('access-control-allow-headers').toLowerCase().includes(header));
    const denied = await fetch(h.base + '/api/v1/auth/login', {method: 'OPTIONS', headers: {origin: 'https://attacker.invalid', 'access-control-request-method': 'POST'}});
    assert.equal(denied.headers.get('access-control-allow-origin'), null);
    const actual = await fetch(h.base + '/api/v1/auth/login', {method: 'POST', headers: {origin: 'https://trusted.example', 'content-type': 'application/json'}, body: JSON.stringify(bodies.login)});
    assert.equal(actual.headers.get('access-control-allow-origin'), 'https://trusted.example'); assert.match(actual.headers.get('vary'), /Origin/);
  } finally {await h.app.close();}
});

test('Origin configuration rejects wildcard, paths, credentials and non-HTTP origins; production has no development defaults', () => {
  const {load} = sources({NODE_ENV: 'test'}), {browserOrigins, trustedBrowserOrigin} = load('common/browser-origin.ts');
  for (const input of ['*', 'https://*.example', 'https://example/path', 'https://user:password@example', 'null', 'file:///test', 'https://example?x=1', 'https://example#x']) assert.throws(() => browserOrigins({WEB_ALLOWED_ORIGINS: input}), /Invalid WEB_ALLOWED_ORIGINS/);
  assert.equal(browserOrigins({NODE_ENV: 'production'}).size, 0); assert.equal(browserOrigins({NODE_ENV: 'development'}).size, 2);
  assert.deepEqual([...browserOrigins({WEB_ALLOWED_ORIGINS: 'https://example/, https://example'})], ['https://example']);
  assert.equal(trustedBrowserOrigin('https://example', {protocol: 'http', headers: {host: 'example'}}, new Set()), false);
});
