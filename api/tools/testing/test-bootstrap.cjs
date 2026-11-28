const assert = require('node:assert/strict');
// Every test process starts without application/cloud credentials. Native/cloud E2E are separate opt-in jobs.
process.loadEnvFile = () => { throw Error('Tests must not load application .env; use the guarded runner'); };
require('@aws-sdk/client-s3').S3Client.prototype.send = async () => { throw Error('Real cloud storage is forbidden in regression tests'); };
const pg = require('pg'), connect = pg.Client.prototype.connect;
pg.Client.prototype.connect = function (...args) {
  const allowed = process.env.TEST_DB_CONFIRM;
  assert.ok(allowed && /^beautybook_logic010_test_[a-z0-9_]+$/.test(allowed), 'DB tests require an isolated manifest');
  assert.equal(this.connectionParameters.database, allowed, 'Connection outside isolated test database');
  return connect.apply(this, args);
};
const fetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'External HTTP forbidden; use a local provider fixture');
  return fetch(input, init);
};
