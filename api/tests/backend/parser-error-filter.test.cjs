const { test } = require('node:test'), assert = require('node:assert/strict');
async function filter(exception) {
  const { ApiErrorFilter } = await import('../../dist/common/api-error.filter.js');
  const result = {};
  const response = { getHeader: () => undefined, setHeader: (name, value) => { result[name] = value; }, status: status => ({ json: body => Object.assign(result, { status, body }) }) };
  new ApiErrorFilter().catch(exception, { switchToHttp: () => ({ getResponse: () => response }) });
  assert.match(result.body.requestId, /^[a-f0-9-]{36}$/);
  assert.equal(JSON.stringify(result).includes('PRIVATE-TEST-MARKER'), false);
  return result;
}
test('body-parser decoder errors keep safe BAD_REQUEST responses', async () => {
  for (const code of ['Z_DATA_ERROR', 'Z_BUF_ERROR']) {
    const result = await filter(Object.assign(Error('PRIVATE-TEST-MARKER'), { status: 400, statusCode: 400, code }));
    assert.equal(result.status, 400); assert.equal(result.body.code, 'BAD_REQUEST');
  }
});
test('internal and database errors cannot choose their public HTTP status', async () => {
  for (const exception of [Object.assign(Error('PRIVATE-TEST-MARKER'), { status: 400, code: '23505' }), Object.assign(Error('PRIVATE-TEST-MARKER'), { code: 'Z_DATA_ERROR' }), { status: 400, code: 'Z_DATA_ERROR', message: 'PRIVATE-TEST-MARKER' }]) {
    const result = await filter(exception); assert.equal(result.status, 500); assert.equal(result.body.code, 'INTERNAL_ERROR');
  }
});
