import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
function fixture(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'beautybook-controls-'));
  fs.cpSync(path.join(root, 'docs'), path.join(tmp, 'docs'), { recursive: true });
  const stateFile = path.join(tmp, 'docs/beautybook-mvp48/SCHEMA_STATE.json');
  const state = JSON.parse(fs.readFileSync(stateFile));
  state.state = 'NOT_CREATED'; state.frozenSha256 = null;
  fs.writeFileSync(stateFile, JSON.stringify(state));
  // This isolated pre-runtime fixture must not inherit later PASS states whose
  // dependencies a test deliberately changes (e.g. T011 PASS while T009 starts).
  const boardFile = path.join(tmp, 'docs/beautybook-mvp48/TASK_BOARD.md');
  fs.writeFileSync(boardFile, fs.readFileSync(boardFile,'utf8').split('\n').map(line=>{
    if(!/^\| P\d{2}-T\d{3} \|/.test(line))return line;
    const f=line.split('|'),id=f[1].trim(),phase=Number(id.slice(1,3)),number=Number(id.slice(5));
    if(phase>1 || (phase===1 && number>=9))f[9]=' TODO ';
    return f.join('|');
  }).join('\n'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  return { tmp, dir: path.join(tmp, 'docs/beautybook-mvp48') };
}
function run(tmp) {
  const result = spawnSync(process.execPath, [path.join(root, 'tools/mvp48/verify-controls.mjs'), tmp], { encoding: 'utf8' });
  if (result.error) throw result.error;
  return { status: result.status, text: result.stdout + result.stderr };
}
function edit(dir, name, transform) { const p = path.join(dir, name); fs.writeFileSync(p, transform(fs.readFileSync(p, 'utf8'))); }
function greenFixtureGates(dir, maintenance = false) {
  edit(dir, 'TASK_BOARD.md', text => text.split('\n').map(line => {
    if (!/^\| P\d{2}-T\d{3} \|/.test(line)) return line;
    const fields = line.split('|'), id = fields[1].trim(), phase = Number(id.slice(1,3));
    if (phase <= (maintenance ? 6 : 1) || (maintenance && ['P07-T001','P07-T002','P07-T003'].includes(id))) fields[9] = ' PASS ';
    if (maintenance && id === 'P07-T004') fields[9] = ' IN_PROGRESS ';
    return fields.join('|');
  }).join('\n'));
}

test('valid real board/mapping/traceability passes without an initial schema', t => {
  const { tmp } = fixture(t); assert.equal(run(tmp).status, 0);
});
test('schema written before design gate is rejected', t => {
  const { tmp } = fixture(t), schema = path.join(tmp, 'prisma');
  fs.mkdirSync(schema, { recursive: true }); fs.writeFileSync(path.join(schema, 'schema.prisma'), 'model User {\n}\n');
  assert.match(run(tmp).text, /Schema exists before design/);
});
test('changed frozen schema fails despite retaining all 48 names', t => {
  const { tmp, dir } = fixture(t), state = JSON.parse(fs.readFileSync(path.join(dir, 'SCHEMA_STATE.json')));
  greenFixtureGates(dir);
  const baseline = JSON.parse(fs.readFileSync(path.join(dir, 'evidence/baseline.json')));
  // Synthetic fixture tests only the freeze control; it is never a claimed Prisma implementation.
  const schema = baseline.targetModels.map(name => `model ${name} {\n}\n`).join('\n');
  const target = path.join(tmp, state.path); fs.mkdirSync(path.dirname(target), { recursive: true });
  state.state = 'FROZEN'; state.frozenSha256 = createHash('sha256').update(schema).digest('hex');
  fs.writeFileSync(path.join(dir, 'SCHEMA_STATE.json'), JSON.stringify(state)); fs.writeFileSync(target, schema);
  assert.equal(run(tmp).status, 0);
  fs.appendFileSync(target, '// unauthorized field/schema edit\n');
  assert.match(run(tmp).text, /Frozen schema changed/);
});
test('maintenance without approved SCR is rejected', t => {
  const { tmp, dir } = fixture(t), state = JSON.parse(fs.readFileSync(path.join(dir, 'SCHEMA_STATE.json')));
  greenFixtureGates(dir, true);
  const names = JSON.parse(fs.readFileSync(path.join(dir, 'evidence/baseline.json'))).targetModels;
  const target = path.join(tmp, state.path); fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, names.map(n => `model ${n} {\n}\n`).join('\n'));
  state.state = 'MAINTENANCE'; state.maintenanceTask = 'P07-T004'; state.approvedScrIds = ['SCR-UNAPPROVED'];
  fs.writeFileSync(path.join(dir, 'SCHEMA_STATE.json'), JSON.stringify(state));
  assert.match(run(tmp).text, /SCR not approved/);
});
test('missing historical mapping row is rejected', t => {
  const { tmp, dir } = fixture(t); edit(dir, 'MODEL_MAPPING.md', s => s.replace(/^\| `BookingContact` .*\r?\n/m, ''));
  assert.match(run(tmp).text, /Source mapping must contain/);
});
test('missing HUIT requirement is rejected', t => {
  const { tmp, dir } = fixture(t); edit(dir, 'TRACEABILITY.md', s => s.replace(/^\| HUIT-W04 .*\r?\n/m, ''));
  assert.match(run(tmp).text, /HUIT coverage differs/);
});
test('unknown dependency is rejected', t => {
  const { tmp, dir } = fixture(t); edit(dir, 'TASK_BOARD.md', s => s.replace('P00-T003,P00-T005', 'P99-T999'));
  assert.match(run(tmp).text, /Unknown dependency P99-T999/);
});
test('cyclic task dependencies are rejected', t => {
  const { tmp, dir } = fixture(t); edit(dir, 'TASK_BOARD.md', s => s.replace('| — | Không | Roots', '| P00-T002 | Không | Roots'));
  assert.match(run(tmp).text, /Dependency cycle/);
});
test('phase cannot pass while its prerequisite gate is blocked', t => {
  const { tmp, dir } = fixture(t); edit(dir, 'TASK_BOARD.md', s => s.split('\n').map(line => {
    const fields = line.split('|');
    if (line.startsWith('| P01-T001 |')) fields[9] = ' PASS ';
    if (line.startsWith('| P00-T009 |')) fields[9] = ' BLOCKED ';
    return fields.join('|');
  }).join('\n'));
  assert.match(run(tmp).text, /PASS task has unmet dependency: P01-T001/);
});
test('schema plan omitting a required model is rejected', t => {
  const { tmp, dir } = fixture(t); edit(dir, 'PRISMA_SCHEMA_PLAN.md', s => s.replace(/^\| 26 \| BookingContact .*\n/m, ''));
  assert.match(run(tmp).text, /Schema plan must cover exact 48/);
});
test('setting a matching frozen hash cannot bypass initial design gates', t => {
  const { tmp, dir } = fixture(t), state = JSON.parse(fs.readFileSync(path.join(dir, 'SCHEMA_STATE.json')));
  const names = JSON.parse(fs.readFileSync(path.join(dir, 'evidence/baseline.json'))).targetModels;
  const schema = names.map(n => `model ${n} {\n}\n`).join('\n');
  const target = path.join(tmp, state.path); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, schema);
  state.state = 'FROZEN'; state.frozenSha256 = createHash('sha256').update(schema).digest('hex');
  fs.writeFileSync(path.join(dir, 'SCHEMA_STATE.json'), JSON.stringify(state));
  assert.match(run(tmp).text, /Initial schema requires P[01]/);
});
test('maintenance task must exist on the task board', t => {
  const { tmp, dir } = fixture(t), state = JSON.parse(fs.readFileSync(path.join(dir, 'SCHEMA_STATE.json')));
  greenFixtureGates(dir);
  const names = JSON.parse(fs.readFileSync(path.join(dir, 'evidence/baseline.json'))).targetModels;
  const target = path.join(tmp, state.path); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, names.map(n => `model ${n} {\n}\n`).join('\n'));
  state.state = 'MAINTENANCE'; state.maintenanceTask = 'P99-T999'; state.approvedScrIds = ['SCR-APPROVED'];
  fs.writeFileSync(path.join(dir, 'SCHEMA_STATE.json'), JSON.stringify(state));
  assert.match(run(tmp).text, /real schema maintenance task/);
});
test('invented mapping destination is rejected', t => {
  const { tmp, dir } = fixture(t); edit(dir, 'MODEL_MAPPING.md', s => s.replace('| KEEP/ADAPT | User |', '| KEEP/ADAPT | DefinitelyNotATarget |'));
  assert.match(run(tmp).text, /Invalid mapping destination/);
});
test('traceability cannot point to a nonexistent task', t => {
  const { tmp, dir } = fixture(t); edit(dir, 'TRACEABILITY.md', s => s.replace(/^\| HUIT-A03 .*$/m, line => {
    const fields = line.split('|'); fields[6] = ' P99-T999 '; return fields.join('|');
  }));
  assert.match(run(tmp).text, /Unknown traceability task/);
});
test('reviewed runtime can be verified before the freeze gate', t => {
  const { tmp, dir } = fixture(t), state = JSON.parse(fs.readFileSync(path.join(dir, 'SCHEMA_STATE.json')));
  const names = JSON.parse(fs.readFileSync(path.join(dir, 'evidence/baseline.json'))).targetModels;
  const schema = names.map(n => `model ${n} {\n}\n`).join('\n');
  const target = path.join(tmp, state.path); fs.mkdirSync(path.dirname(target), {recursive:true}); fs.writeFileSync(target,schema);
  state.state='INITIAL_VALIDATION';state.initialSha256=createHash('sha256').update(schema).digest('hex');
  fs.writeFileSync(path.join(dir,'SCHEMA_STATE.json'),JSON.stringify(state));
  edit(dir,'TASK_BOARD.md',s=>s.split('\n').map(line=>{if(!line.startsWith('| P01-T009 |'))return line;const f=line.split('|');f[9]=' IN_PROGRESS ';return f.join('|');}).join('\n'));
  assert.equal(run(tmp).status,0);
  fs.appendFileSync(target,'// changed after reviewed initial hash\n');
  assert.match(run(tmp).text,/Initial schema differs/);
});
test('freeze cannot omit the split database acceptance gate', t => {
  const {tmp,dir}=fixture(t),state=JSON.parse(fs.readFileSync(path.join(dir,'SCHEMA_STATE.json')));
  greenFixtureGates(dir);
  edit(dir,'TASK_BOARD.md',s=>s.split('\n').map(line=>{const f=line.split('|');if(line.startsWith('| P01-T015 |'))f[9]=' TODO ';if(line.startsWith('| P01-T010 |')){f[9]=' IN_PROGRESS ';f[6]=' P01-T009 ';}return f.join('|');}).join('\n'));
  const names=JSON.parse(fs.readFileSync(path.join(dir,'evidence/baseline.json'))).targetModels;
  const schema=names.map(n=>`model ${n} {\n}\n`).join('\n'),target=path.join(tmp,state.path);
  fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,schema);
  state.state='FROZEN';state.frozenSha256=createHash('sha256').update(schema).digest('hex');
  fs.writeFileSync(path.join(dir,'SCHEMA_STATE.json'),JSON.stringify(state));
  assert.match(run(tmp).text,/P1 database verification gates PASS/);
});
