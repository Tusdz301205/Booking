// Local development supervisor. Secrets stay in the environment, never argv.
const fs = require('node:fs'), path = require('node:path'), net = require('node:net');
const { spawn } = require('node:child_process');
const { health } = require('./status.cjs');
const root = path.resolve(__dirname, '../..');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

function configuration(env, directory = root) {
  if (!env.ABSA_SERVICE_TOKEN || env.ABSA_SERVICE_TOKEN.length < 24) throw Error('Set ABSA_SERVICE_TOKEN in .env first.');
  if (env.ABSA_WORKER_ENABLED !== 'true') throw Error('Set ABSA_WORKER_ENABLED=true in .env first.');
  let url;
  try { url = new URL(env.ABSA_SERVICE_URL); } catch { throw Error('Set ABSA_SERVICE_URL=http://127.0.0.1:8765 in .env.'); }
  const aiPort = Number(env.ABSA_SERVICE_PORT || 8765), apiPort = Number(env.PORT || 3000);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.username || url.password || url.search || url.hash
    || !['', '/'].includes(url.pathname) || (env.ABSA_SERVICE_HOST || '127.0.0.1') !== '127.0.0.1'
    || Number(url.port || 80) !== aiPort || !Number.isInteger(aiPort) || aiPort < 1 || aiPort > 65535
    || !Number.isInteger(apiPort) || apiPort < 1 || apiPort > 65535 || apiPort === aiPort) {
    throw Error('Combined startup requires distinct API/AI ports and matching loopback ABSA_SERVICE_URL/HOST/PORT.');
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(directory, 'ml/glowme_ml/release/phobert-beauty-v2/manifest.json'), 'utf8'));
  const expected = { id: manifest.model, checkpointSha256: manifest.checkpoint_sha256, taxonomyVersion: manifest.taxonomy_version, preprocessingVersion: manifest.preprocessing_version };
  if (!Object.values(expected).every(v => typeof v === 'string' && v.length)) throw Error('AI release manifest is invalid.');
  return { root: directory, aiPort, apiPort, expected,
    python: path.join(directory, 'ml/.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'),
    cli: require.resolve('@nestjs/cli/bin/nest.js'), env };
}

function portBusy(port) {
  return new Promise(resolve => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    const finish = busy => { socket.destroy(); resolve(busy); };
    socket.once('connect', () => finish(true)); socket.once('error', () => finish(false)); socket.setTimeout(1000, () => finish(true));
  });
}

async function stopTree(child) {
  if (!child?.pid) return;
  if (process.platform === 'win32') {
    if (child.exitCode !== null || child.signalCode !== null) return;
    await new Promise((resolve, reject) => {
      const killer = spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32/taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      killer.once('error', reject); killer.once('close', code => {
        if (code === 0 || child.exitCode !== null || child.signalCode !== null) resolve();
        else reject(Error('Could not stop an owned development process tree.'));
      });
    });
  } else {
    const signal = value => { try { process.kill(-child.pid, value); } catch (error) { if (error.code !== 'ESRCH') throw error; } };
    const closed = new Promise(resolve => { if (child.exitCode !== null || child.signalCode !== null) resolve(); else child.once('close', resolve); });
    signal('SIGTERM'); let timer;
    try { await Promise.race([closed, new Promise(resolve => { timer = setTimeout(resolve, 5000); })]); } finally { clearTimeout(timer); signal('SIGKILL'); }
  }
}

async function runTogether(options = {}) {
  const env = options.env || process.env, config = options.config || configuration(env);
  const spawnChild = options.spawn || spawn, probe = options.health || health, busy = options.portBusy || portBusy;
  const pause = options.delay || delay, now = options.now || Date.now, signals = options.signals || process;
  const kill = options.stopTree || stopTree, log = options.log || console.log, error = options.error || console.error;
  const children = [], timeout = options.timeoutMs ?? 180000;
  let stopping = false, finish, stoppingWork;
  const closed = new Promise(resolve => { finish = resolve; });
  const stop = code => {
    if (stopping) return stoppingWork;
    stopping = true;
    stoppingWork = (async () => {
      const results = await Promise.allSettled(children.map(child => kill(child)));
      if (results.some(r => r.status === 'rejected')) { error('Could not fully stop the owned development processes.'); code = 1; }
      finish(code);
    })();
    return stoppingWork;
  };
  const interrupt = () => { void stop(0); };
  signals.on('SIGINT', interrupt); signals.on('SIGTERM', interrupt);
  const launch = (label, command, args, cwd, childEnv) => {
    // Keep Windows children attached and forward their output explicitly,
    // avoiding reliance on terminal handles from a detached hidden console.
    // POSIX still needs a process group for stopTree's group termination.
    const child = spawnChild(command, args, { cwd, env: childEnv, detached: process.platform !== 'win32', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    children.push(child);
    // Drain both streams and forward without logging argv, environment or
    // credentials. Wait for close so the final error is not lost during exit.
    child.stdout?.pipe(process.stdout, { end: false });
    child.stderr?.pipe(process.stderr, { end: false });
    child.once('error', failure => { if (!stopping) { error(label + ' could not start (' + (failure.code || 'SPAWN_FAILED') + ').'); void stop(1); } });
    child.once('close', (code, signal) => { if (!stopping) { error(label + ' stopped (exit code: ' + (code ?? 'none') + ', signal: ' + (signal || 'none') + '); shutting down this development session.'); void stop(1); } });
  };
  try {
    if (await busy(config.apiPort)) throw Error('API port is already in use. Stop the previous backend terminal before running this command.');
    let state = await probe(config.expected, { env });
    if (state.status === 'ready') log('Using the compatible AI service already running; it will be left running on exit.');
    else {
      if (state.status !== 'unreachable') throw Error('AI health is not compatible. Check npm run ai:check before retrying.');
      if (await busy(config.aiPort)) throw Error('AI port is occupied but not ready. Check the existing AI terminal before retrying.');
      if (!fs.existsSync(config.python)) throw Error('AI Python environment missing. Run npm run ai:install first.');
      if (!stopping) launch('AI', config.python, ['-B', '-u', '-m', 'glowme_ml.service.absa_service'], path.join(config.root, 'ml'), {
        ...env, PYTHONUTF8: '1', OMP_NUM_THREADS: env.OMP_NUM_THREADS || '2', MKL_NUM_THREADS: env.MKL_NUM_THREADS || '2',
      });
      log('Waiting for the local AI model (up to 180 seconds)...');
      const deadline = now() + timeout;
      while (!stopping) {
        state = await probe(config.expected, { env });
        if (state.status === 'ready') break;
        if (state.status !== 'unreachable') throw Error('AI service started with incompatible health or credentials.');
        if (now() >= deadline) throw Error('AI startup timed out. Check the Python output above.');
        await pause(500);
      }
    }
    if (!stopping) {
      log('AI ready. Starting the backend watcher. Press Ctrl+C to stop this session.');
      launch('Backend', process.execPath, [config.cli, 'start', '--watch', '--preserveWatchOutput', '--env-file', '.env', '--no-shell'], config.root, { ...env });
    }
  } catch (failure) { error(failure.message); await stop(1); }
  try { return await closed; }
  finally { signals.removeListener('SIGINT', interrupt); signals.removeListener('SIGTERM', interrupt); }
}

module.exports = { configuration, portBusy, runTogether, stopTree };
if (require.main === module) runTogether().then(code => { process.exitCode = code; }).catch(() => {
  console.error('Combined startup failed. Check the local AI configuration and installation.'); process.exitCode = 1;
});
