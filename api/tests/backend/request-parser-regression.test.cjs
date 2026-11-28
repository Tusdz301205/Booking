const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

test('Patched request parsers survive malformed input in an isolated HTTP child', { timeout: 25000 }, async t => {
  const child = spawnSync(process.execPath, [path.join(__dirname, 'fixtures/request-parser-probe.cjs')], { encoding: 'utf8', timeout: 22000 });
  assert.equal(child.status, 0, (child.stdout || '') + '\n' + (child.stderr || ''));
  const row = child.stdout.split(/\r?\n/).find(line => line.startsWith('STAGE2_RESULT:'));
  assert.ok(row, 'Child must complete every scenario and close its server');
  const cases = JSON.parse(row.slice('STAGE2_RESULT:'.length));
  assert.equal(cases.length, 9);
  for (const name of cases) await t.test(name, () => {});
});
