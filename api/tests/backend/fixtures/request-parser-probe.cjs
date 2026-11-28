// Disposable HTTP process: malformed compression/multipart must never be sent
// to the user's running API. No database, cloud transport or .env is loaded.
const assert = require('node:assert/strict');
const http = require('node:http');
const { gzipSync } = require('node:zlib');
const { setTimeout: delay } = require('node:timers/promises');
const { Controller, Get, Post, Req, UseInterceptors, Module } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { FileInterceptor } = require('@nestjs/platform-express');

(async () => {
  const { ApiErrorFilter } = await import('../../../dist/common/api-error.filter.js');
  const { flatUploadFields } = await import('../../../dist/common/upload-limits.js');
  class Probe {
    health() { return { ok: true }; }
    json(req) { return { ok: true, value: req.body.value }; }
    upload(req) { return { ok: true, size: req.file?.size ?? 0, field: req.body.name ?? null }; }
    asyncUpload() { return { ok: true }; }
  }
  Controller('probe')(Probe);
  for (const [name, decorator] of [['health', Get('health')], ['json', Post('json')], ['upload', Post('upload')], ['asyncUpload', Post('async-upload')]]) {
    decorator(Probe.prototype, name, Object.getOwnPropertyDescriptor(Probe.prototype, name));
  }
  Req()(Probe.prototype, 'json', 0); Req()(Probe.prototype, 'upload', 0);
  UseInterceptors(FileInterceptor('file', { limits: { ...flatUploadFields, fileSize: 1024, files: 1, fields: 3, fieldSize: 512, parts: 5 } }))(Probe.prototype, 'upload', Object.getOwnPropertyDescriptor(Probe.prototype, 'upload'));
  UseInterceptors(FileInterceptor('file', { fileFilter: (_req, _file, cb) => setTimeout(() => cb(null, true), 40) }))(Probe.prototype, 'asyncUpload', Object.getOwnPropertyDescriptor(Probe.prototype, 'asyncUpload'));
  class TestModule {}
  Module({ controllers: [Probe] })(TestModule);
  const app = await NestFactory.create(TestModule, { logger: false });
  app.useGlobalFilters(new ApiErrorFilter());
  const cases = [];
  try {
    await app.listen(0, '127.0.0.1');
    const base = await app.getUrl();
    const alive = async () => assert.equal((await fetch(base + '/probe/health')).status, 200);
    const check = async (name, work) => { await work(); await alive(); cases.push(name); };
    const post = (route, body, headers) => fetch(base + '/probe/' + route, { method: 'POST', body, headers, signal: AbortSignal.timeout(3000) });
    const error = async (response, status) => {
      assert.equal(response.status, status);
      const text = await response.text(), body = JSON.parse(text);
      assert.match(body.requestId, /^[a-f0-9-]{36}$/); assert.ok(!text.includes('PRIVATE-TEST-MARKER'));
      assert.equal(body.code, status === 413 ? 'PAYLOAD_TOO_LARGE' : 'BAD_REQUEST');
    };
    await check('valid JSON and gzip preserve parsed data', async () => {
      for (const compressed of [false, true]) {
        const value = JSON.stringify({ value: 'TEST ONLY' });
        const r = await post('json', compressed ? gzipSync(value) : value, { 'content-type': 'application/json', ...(compressed ? { 'content-encoding': 'gzip' } : {}) });
        assert.equal(r.status, 201); assert.equal((await r.json()).value, 'TEST ONLY');
      }
    });
    await check('malformed and oversized JSON retain safe error contracts', async () => {
      await error(await post('json', '{"PRIVATE-TEST-MARKER":', { 'content-type': 'application/json' }), 400);
      await error(await post('json', JSON.stringify({ value: 'x'.repeat(110000) }), { 'content-type': 'application/json' }), 413);
    });
    await check('gzip trailing bytes cannot terminate the HTTP process', async () => {
      const payload = Buffer.concat([gzipSync('{"value":"TEST ONLY"}'), Buffer.from('PRIVATE-TEST-MARKER')]);
      const r = await post('json', payload, { 'content-type': 'application/json', 'content-encoding': 'gzip' });
      assert.ok([201, 400].includes(r.status), 'Unexpected compressed-body status: ' + r.status + ' ' + await r.clone().text()); await r.arrayBuffer(); await delay(100);
    });
    await check('invalid compressed stream rejects safely', async () => {
      await error(await post('json', Buffer.from('PRIVATE-TEST-MARKER'), { 'content-type': 'application/json', 'content-encoding': 'gzip' }), 400);
    });
    await check('valid multipart memory upload still works', async () => {
      const form = new FormData(); form.append('name', 'TEST ONLY'); form.append('file', new Blob(['small']), 'test.txt');
      const r = await post('upload', form); assert.equal(r.status, 201); assert.deepEqual(await r.json(), { ok: true, size: 5, field: 'TEST ONLY' });
    });
    await check('multipart size/file/field limits retain 413/400 errors', async () => {
      const oversized = new FormData(); oversized.append('file', new Blob([Buffer.alloc(1025)]), 'large.txt');
      await error(await post('upload', oversized), 413);
      const duplicate = new FormData(); duplicate.append('file', new Blob(['one']), 'one.txt'); duplicate.append('file', new Blob(['two']), 'two.txt');
      await error(await post('upload', duplicate), 400);
      const fields = new FormData(); for (let n = 0; n < 4; n++) fields.append('f' + n, 'TEST ONLY');
      await error(await post('upload', fields), 400);
    });
    await check('crafted field indices and excessive nesting reject without a crash', async () => {
      for (const field of ['data[2147483647]', 'data' + '[x]'.repeat(33)]) {
        const form = new FormData(); form.append(field, 'PRIVATE-TEST-MARKER');
        await error(await post('upload', form), 400);
      }
    });
    await check('truncated multipart rejects and server remains usable', async () => {
      const raw = '--stage2\r\nContent-Disposition: form-data; name="file"; filename="test.txt"\r\nContent-Type: text/plain\r\n\r\nTEST ONLY';
      await error(await post('upload', raw, { 'content-type': 'multipart/form-data; boundary=stage2' }), 400);
    });
    await check('aborted async-filter upload does not leave an uncaught stream error', async () => {
      await new Promise(resolve => {
        const req = http.request(base + '/probe/async-upload', { method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=stage2' } });
        req.on('error', () => {});
        req.write('--stage2\r\nContent-Disposition: form-data; name="file"; filename="test.txt"\r\nContent-Type: text/plain\r\n\r\nTEST ONLY');
        setTimeout(() => { req.destroy(); resolve(); }, 15);
      });
      await delay(150);
    });
    console.log('STAGE2_RESULT:' + JSON.stringify(cases));
  } finally { await app.close(); }
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
