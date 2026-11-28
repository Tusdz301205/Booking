import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const old = path.resolve(process.argv[2] ?? '../../beauty-booking-api-main');
if (old === root) throw new Error('OLD_ROOT must differ from NEW_ROOT');
const out = path.join(root, 'docs/beautybook-mvp48/evidence');
fs.mkdirSync(out, { recursive: true });
const git = (...args) => execFileSync('git', args, { cwd: old, encoding: 'utf8' }).trim();
const hash = value => createHash('sha256').update(value).digest('hex');
const schemaPath = 'prisma/schema.prisma';
const reference = '644c50ad1d4a64ee1f5d16910c541449cf17604f';
const current = fs.readFileSync(path.join(old, schemaPath), 'utf8');
const historical = git('show', `${reference}:${schemaPath}`);
const parse = source => [...source.matchAll(/^model (\w+) \{\r?\n([\s\S]*?)^\}/gm)].map(match => ({
  name: match[1], line: source.slice(0, match.index).split('\n').length,
  table: match[2].match(/@@map\("([^"]+)"\)/)?.[1] ?? match[1],
  fields: match[2].split(/\r?\n/).map(x => x.trim()).filter(x => x && !x.startsWith('//')),
}));
const models = parse(current), referenceModels = parse(historical);
const targets = [...fs.readFileSync(path.join(root, 'docs/Implementation_Contract.md'), 'utf8').matchAll(/^\| \d+ \| `(\w+)` \| [A-J] \|/gm)].map(x => x[1]);
if (targets.length !== 48 || new Set(targets).size !== 48) throw new Error('Contract target list is not exactly 48');
const migrationDir = path.join(old, 'prisma/migrations');
const migrations = fs.readdirSync(migrationDir).sort().flatMap(name => {
  const sqlPath = path.join(migrationDir, name, 'migration.sql');
  if (!fs.existsSync(sqlPath)) return [];
  const sql = fs.readFileSync(sqlPath, 'utf8');
  return [{ name, sha256: hash(sql), sqlFeatures: sql.split(/\r?\n/).map((text, index) => ({ line: index + 1, text: text.trim() })).filter(x => /EXCLUDE|advisory|DROP TABLE|CREATE (UNIQUE )?INDEX/i.test(x.text)) }];
});
const packages = Object.fromEntries(['.', '../web', '../mobile'].map(p => {
  const data = JSON.parse(fs.readFileSync(path.join(old, p, 'package.json'), 'utf8'));
  return [p, { name: data.name, scripts: data.scripts, dependencies: data.dependencies, devDependencies: data.devDependencies }];
}));
const sourceFiles = git('ls-files', 'src', 'test', '../web/src', '../mobile/src', '../mobile/tests').split('\n').filter(p => /\.(ts|tsx|js|jsx|cjs|mjs)$/.test(p));
const names = referenceModels.map(m => m.name);
const references = Object.fromEntries(names.map(n => [n, []]));
const controllers = [];
for (const relative of sourceFiles) {
  if (!fs.existsSync(path.join(old, relative))) continue;
  const source = fs.readFileSync(path.join(old, relative), 'utf8');
  for (const name of names) {
    const delegate = name[0].toLowerCase() + name.slice(1);
    if (new RegExp(`\\b(?:${name}|${delegate})\\b`).test(source)) references[name].push(relative);
  }
  if (relative.endsWith('.controller.ts')) controllers.push({ path: relative, decorators: source.split(/\r?\n/).map((text, index) => ({ line: index + 1, text: text.trim() })).filter(x => /@(Controller|Get|Post|Put|Patch|Delete|Roles|RequirePermissions?)\b/.test(x.text)) });
}
const baseline = {
  capturedAt: new Date().toISOString(), newRoot: root, oldRoot: old,
  reference, currentCommit: git('rev-parse', 'HEAD'), branch: git('branch', '--show-current'), status: git('status', '--porcelain'),
  schemaPath, schemaSha256: hash(current), referenceModelCount: referenceModels.length, currentModelCount: models.length,
  removedSinceReference: referenceModels.map(x => x.name).filter(n => !models.some(x => x.name === n)),
  addedSinceReference: models.map(x => x.name).filter(n => !referenceModels.some(x => x.name === n)),
  targetModels: targets, migrations, packages, controllers,
  database: { introspected: false, rowCounts: 'NOT RUN', migrationReplay: 'NOT RUN', backupRestore: 'NOT RUN' },
};
for (const [name, data] of Object.entries({ 'baseline.json': baseline, 'source-models.json': { referenceModels, currentModels: models, sourceReferences: references } })) fs.writeFileSync(path.join(out, name), JSON.stringify(data, null, 2) + '\n');
console.log(JSON.stringify({ currentCommit: baseline.currentCommit, referenceModels: referenceModels.length, currentModels: models.length, targets: targets.length, migrations: migrations.length, controllers: controllers.length, removedSinceReference: baseline.removedSinceReference }));
