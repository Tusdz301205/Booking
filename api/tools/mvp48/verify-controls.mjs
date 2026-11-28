import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const root = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dir = path.join(root, 'docs/beautybook-mvp48');
const read = name => fs.readFileSync(path.join(dir, name), 'utf8');
const check = (condition, message) => { if (!condition) throw new Error(message); };
for (const name of ['EXECUTION_LEDGER.md', 'DECISION_LOG.md', 'SCHEMA_CHANGE_REQUESTS.md', 'PRISMA_SCHEMA_PLAN.md']) check(fs.existsSync(path.join(dir, name)), `Required record missing: ${name}`);
const contract = fs.readFileSync(path.join(root, 'docs/Implementation_Contract.md'));
check(contract.equals(fs.readFileSync(path.join(dir, 'IMPLEMENTATION_CONTRACT.md'))), 'Contract mirror differs');
const targets = [...contract.toString().matchAll(/^\| \d+ \| `(\w+)` \| [A-J] \|/gm)].map(x => x[1]);
check(targets.length === 48 && new Set(targets).size === 48, 'Contract must name exactly 48 models');
const board = read('TASK_BOARD.md');
const rows = board.split('\n').filter(line => /^\| P\d{2}-T\d{3} \|/.test(line));
const tasks = new Map();
for (const row of rows) {
  const fields = row.split('|').slice(1, -1).map(x => x.trim());
  check(fields.length === 9, `Task must have nine columns: ${row}`);
  const [id, name, objective, reqs, files, deps, prisma, acceptance, status] = fields;
  check(!tasks.has(id), `Duplicate task ${id}`);
  check([name, objective, reqs, files, deps, prisma, acceptance].every(Boolean), `Missing task fields ${id}`);
  check(/^(TODO|IN_PROGRESS|PASS|BLOCKED)$/.test(status), `Invalid status ${id}`);
  check(/REQ-|TECH-/.test(reqs), `Task lacks contract requirement ${id}`);
  tasks.set(id, { name, prisma, deps: deps === '—' ? [] : deps.split(',').map(x => x.trim()), status });
}
check(rows.length > 0, 'Empty task board');
for (let phase = 0; phase <= 8; phase++) check([...tasks.keys()].some(id => id.startsWith(`P${String(phase).padStart(2, '0')}-`)), `Missing phase ${phase}`);
const visiting = new Set(), done = new Set();
function visit(id) {
  check(tasks.has(id), `Unknown dependency ${id}`);
  check(!visiting.has(id), `Dependency cycle ${id}`);
  if (done.has(id)) return;
  visiting.add(id);
  for (const dep of tasks.get(id).deps) visit(dep);
  visiting.delete(id); done.add(id);
}
for (const id of tasks.keys()) visit(id);
for (const [id, task] of tasks) {
  for (const dep of task.deps) check(Number(dep.slice(1, 3)) <= Number(id.slice(1, 3)), `Dependency on a later phase: ${id}`);
  if (task.status === 'PASS') for (const dep of task.deps) check(tasks.get(dep).status === 'PASS', `PASS task has unmet dependency: ${id} -> ${dep}`);
}
check([...tasks.values()].filter(task => task.status === 'IN_PROGRESS').length <= 1, 'Only one task may be IN_PROGRESS');
const mapping = read('MODEL_MAPPING.md');
const source = JSON.parse(read('evidence/source-models.json'));
const mapped = [...mapping.matchAll(/^\| `(\w+)` \|/gm)].map(x => x[1]);
check(mapped.length === source.referenceModels.length && new Set(mapped).size === mapped.length, 'Source mapping must contain each historical model exactly once');
check(source.referenceModels.every(m => mapped.includes(m.name)), 'Unmapped historical model');
for (const row of mapping.split('\n').filter(line => /^\| `\w+` \|/.test(line))) {
  const fields = row.split('|').slice(1, -1).map(x => x.trim());
  check(fields.length === 7, 'Malformed model mapping row');
  check(['KEEP/ADAPT', 'REMODEL', 'RETIRE_ACTIVE'].includes(fields[2]), 'Invalid model disposition');
  check(fields[2] === 'RETIRE_ACTIVE' ? fields[3] === '—' : targets.includes(fields[3]), `Invalid mapping destination: ${fields[3]}`);
}
const designed = [...read('PRISMA_SCHEMA_PLAN.md').matchAll(/^\| \d+ \| (\w+) \|/gm)].map(x => x[1]);
check(designed.length === 48 && new Set(designed).size === 48 && targets.every(n => designed.includes(n)), 'Schema plan must cover exact 48 target names');
const trace = read('TRACEABILITY.md');
const huit = [...contract.toString().matchAll(/^\| (HUIT-[A-Z]\d+) \|/gm)].map(x => x[1]);
const traced = [...trace.matchAll(/^\| (HUIT-[A-Z]\d+) \|/gm)].map(x => x[1]);
check(traced.length === huit.length && new Set(traced).size === huit.length && huit.every(id => traced.includes(id)), 'HUIT coverage differs');
for (const row of trace.split('\n').filter(line => /^\| HUIT-/.test(line))) {
  const ids = row.split('|')[6].trim().split(',');
  for (const id of ids) check(tasks.has(id.trim()), `Unknown traceability task ${id}`);
}
const state = JSON.parse(read('SCHEMA_STATE.json'));
check(['NOT_CREATED', 'INITIAL_VALIDATION', 'FROZEN', 'MAINTENANCE'].includes(state.state), 'Invalid schema control state');
check(state.path === 'prisma/schema.prisma', 'Unexpected controlled schema path');
const schemaPath = path.join(root, state.path);
if (state.state === 'NOT_CREATED') check(!fs.existsSync(schemaPath), 'Schema exists before design/freeze gate');
else {
  check(tasks.get('P00-T009')?.status === 'PASS', 'Initial schema requires P0 gate PASS');
  for (let n = 1; n <= 8; n++) check(tasks.get(`P01-T${String(n).padStart(3, '0')}`)?.status === 'PASS', 'Initial schema requires P1 design/verification gates PASS');
  check(state.freezeTask === 'P01-T010', 'Unexpected freeze task');
  check(fs.existsSync(schemaPath), 'Controlled schema missing');
  const bytes = fs.readFileSync(schemaPath);
  const names = [...bytes.toString().matchAll(/^model (\w+) \{/gm)].map(x => x[1]);
  check(names.length === 48 && targets.every(n => names.includes(n)), 'Schema model names differ from exact 48');
  if (state.state === 'INITIAL_VALIDATION') {
    check(['IN_PROGRESS', 'PASS', 'BLOCKED'].includes(tasks.get('P01-T009')?.status), 'Initial migration task must be started');
    check(['TODO', 'BLOCKED'].includes(tasks.get(state.freezeTask)?.status), 'Unverified schema cannot be frozen');
    check(state.frozenSha256 === null, 'Initial validation must not claim a frozen hash');
    check(createHash('sha256').update(bytes).digest('hex') === state.initialSha256, 'Initial schema differs from reviewed runtime hash');
  } else {
    for (const id of ['P01-T009','P01-T011','P01-T012','P01-T013','P01-T014','P01-T016','P01-T017','P01-T018','P01-T015']) check(tasks.get(id)?.status === 'PASS', 'Initial schema requires P1 database verification gates PASS');
    check(['IN_PROGRESS', 'PASS'].includes(tasks.get(state.freezeTask)?.status), 'Freeze task must be active or PASS');
    if (state.state === 'FROZEN') check(createHash('sha256').update(bytes).digest('hex') === state.frozenSha256, 'Frozen schema changed; SCR maintenance required');
  else {
    check(tasks.get(state.freezeTask).status === 'PASS', 'Maintenance requires completed initial freeze');
    const maintenance = tasks.get(state.maintenanceTask);
    check(maintenance && /schema.*maintenance|maintenance.*schema/i.test(maintenance.name) && maintenance.prisma.startsWith('Có'), 'Maintenance must reference a real schema maintenance task');
    check(maintenance.status === 'IN_PROGRESS' && maintenance.deps.every(dep => tasks.get(dep).status === 'PASS'), 'Maintenance task must be active with satisfied dependencies');
    check(state.approvedScrIds.length > 0, 'Approved SCR missing');
    const blocks = read('SCHEMA_CHANGE_REQUESTS.md').replaceAll('\r\n', '\n').split(/^SCR ID: /m);
    for (const id of state.approvedScrIds) {
      check(/^SCR-[A-Z0-9-]+$/.test(id), 'Invalid SCR ID');
      const block = blocks.find(b => b.startsWith(`${id}\n`));
      check(block && /^Status: APPROVED$/m.test(block), `SCR not approved: ${id}`);
      check(block.split('\n').includes(`Maintenance task ID: ${state.maintenanceTask}`), `SCR maintenance task differs: ${id}`);
    }
  }
  }
}
console.log(`PASS: ${tasks.size} tasks, 9 phases, ${mapped.length} historical mappings, ${traced.length} HUIT requirements, 48 target names, schema ${state.state}.`);
