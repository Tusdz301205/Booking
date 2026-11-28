const {test} = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const {sourceTests} = require('../../tools/testing/discover-tests.cjs');
test('Source test discovery includes nested JS modules and ignores helpers, compiled output and dependencies', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'glowme-discovery-'));
  try {
    for (const file of ['utils/a.test.js', 'components/calendar/b.test.js', 'nested/c.test.cjs', 'nested/d.test.mjs', 'nested/helper.cjs', 'nested/browser.cjs', 'node_modules/a.test.js', 'generated/a.test.js', 'dist/a.test.js', '.local/a.test.js']) {
      const target = path.join(root, file); fs.mkdirSync(path.dirname(target), {recursive: true}); fs.writeFileSync(target, '');
    }
    assert.deepEqual(sourceTests(root).map(file => path.relative(root, file).replaceAll('\\', '/')).sort(), ['components/calendar/b.test.js', 'nested/c.test.cjs', 'nested/d.test.mjs', 'utils/a.test.js']);
  } finally {
    const target = path.resolve(root), temporaryRoot = path.resolve(os.tmpdir());
    assert.ok(target.startsWith(temporaryRoot + path.sep) && path.basename(target).startsWith('glowme-discovery-'));
    fs.rmSync(target, {recursive: true, force: true});
  }
});
test('Web source calendar regressions are part of the standard discovery set exactly once', () => {
  const {webPath} = require('../workspace.cjs'), files = sourceTests(webPath('src'));
  for (const name of ['dayCalendarModel.test.js', 'authScope.test.js', 'sessionGeneration.test.js']) assert.equal(files.filter(file => path.basename(file) === name).length, 1, name);
});
