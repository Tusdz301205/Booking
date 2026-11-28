const fs = require('node:fs'), path = require('node:path');

// Source tests need no hand-maintained allowlist. Do not traverse symlinks,
// dependencies or generated directories outside the intended source tree.
exports.sourceTests = directory => {
  const files = [];
  function visit(current) {
    for (const entry of fs.readdirSync(current, {withFileTypes: true}).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isSymbolicLink()) continue;
      const target = path.join(current, entry.name);
      if (entry.isDirectory() && !['node_modules', 'dist', 'generated', '.git', '.local'].includes(entry.name)) visit(target);
      else if (entry.isFile() && /\.test\.(?:js|cjs|mjs)$/.test(entry.name)) files.push(target);
    }
  }
  visit(directory);
  return files;
};
