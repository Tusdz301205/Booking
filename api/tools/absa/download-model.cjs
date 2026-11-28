// Hydrate only the pinned model into the working tree; never update the original Git index.
const fs = require('node:fs'), path = require('node:path'), { spawn } = require('node:child_process'), { createHash } = require('node:crypto');
const root = path.resolve(__dirname, '../..');
const target = path.join(root, 'ml/glowme_ml/release/phobert-beauty-v2/best_model.pt');
const expected = '6146252c727eb76b966621f3496c422ba2590f782923386e300cf4dbb2f6b7cc';
const digest = file => new Promise((resolve, reject) => { const hash = createHash('sha256'), stream = fs.createReadStream(file); stream.on('data', chunk => hash.update(chunk)); stream.on('error', reject); stream.on('end', () => resolve(hash.digest('hex'))); });
(async () => {
  if (fs.existsSync(target) && await digest(target) === expected) { console.log('Pinned AI model is ready.'); return; }
  const partial = target + '.download', storage = path.join(root, '.local/ai-lfs');
  const pointer = `version https://git-lfs.github.com/spec/v1\noid sha256:${expected}\nsize 537745752\n`;
  const output = fs.createWriteStream(partial), env = { ...process.env }; delete env.GIT_LFS_SKIP_SMUDGE;
  const child = spawn('git', ['-c', `lfs.storage=${storage}`, 'lfs', 'smudge', '--', path.relative(root, target).replaceAll('\\', '/')], { cwd: root, env, windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] });
  child.stdout.pipe(output); child.stdin.end(pointer);
  const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); });
  await new Promise((resolve, reject) => { if (output.writableFinished) resolve(); else { output.once('finish', resolve); output.once('error', reject); } });
  if (code !== 0 || await digest(partial) !== expected) { fs.unlinkSync(partial); throw new Error('Model download failed or SHA-256 did not match; install Git LFS and retry.'); }
  fs.renameSync(partial, target); console.log('Pinned AI model downloaded and SHA-256 verified.');
})().catch(error => { console.error(error.message); process.exitCode = 1; });
