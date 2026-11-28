const styles = require('./fixtures/current-style-snapshots.json');
exports.source = file => {
  if (!Object.hasOwn(styles, file)) throw Error('Missing committed style snapshot: ' + file);
  return styles[file];
};
exports.assertCurrent = file => {
  const fs=require('node:fs'),assert=require('node:assert/strict'),current=fs.readFileSync(require('../workspace.cjs').mobilePath(file),'utf8').replace(/\r\n/g,'\n');
  const index=current.indexOf('const styles = StyleSheet.create(');assert.ok(index>=0,'Missing stylesheet: '+file);
  assert.equal(current.slice(index).trimEnd(),exports.source(file).trimEnd(),file);
};
