// npm injects the private .env into this process; never pass the service token on the command line.
const fs = require('node:fs'), path = require('node:path'), { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const python = path.join(root, 'ml/.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
if (!fs.existsSync(python)) { console.error('AI Python environment missing. Run npm run ai:install first.'); process.exitCode = 1; }
else if (!process.env.ABSA_SERVICE_TOKEN || process.env.ABSA_SERVICE_TOKEN.length < 24) { console.error('Set ABSA_SERVICE_TOKEN (at least 24 characters) in .env first.'); process.exitCode = 1; }
else {
  const child = spawn(python, ['-B', '-u', '-m', 'glowme_ml.service.absa_service'], {
    cwd: path.join(root, 'ml'), env: { ...process.env, PYTHONUTF8: '1', OMP_NUM_THREADS: process.env.OMP_NUM_THREADS || '2', MKL_NUM_THREADS: process.env.MKL_NUM_THREADS || '2' },
    windowsHide: true, stdio: 'inherit',
  });
  child.once('error', error => { console.error('AI service could not start (' + error.code + ').'); process.exitCode = 1; });
  child.once('close', (code, signal) => { process.exitCode = signal === 'SIGINT' ? 0 : code ?? 1; });
  process.on('SIGINT', () => child.kill('SIGINT'));
  process.on('SIGTERM', () => child.kill('SIGTERM'));
}
