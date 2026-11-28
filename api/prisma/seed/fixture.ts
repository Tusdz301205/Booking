import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { aiTable, schemaTables } from './schema.ts';
import type { TableSpec } from './schema.ts';
import { copyValue, stableJson } from './converters.ts';
import type { SeedRow } from './converters.ts';

export interface ForeignKey {
  name: string;
  from: string;
  fields: string[];
  to: string;
  references: string[];
}
export interface Manifest {
  version: number;
  profile: string;
  source: { file: string; sha256: string; rows: number; tables: number };
  schemaSha256: string;
  totalRows: number;
  storage: { bucket: string; prefix: string; media: number; attachments: number };
  excluded: { table: string; rows: number; reason: string }[];
  tables: { schema: string; table: string; model: string | null; file: string; rows: number; sha256: string }[];
  foreignKeys: ForeignKey[];
  uniqueKeys: { table: string; fields: string[] }[];
}
export interface FixtureTable extends TableSpec { rows: SeedRow[] }
export interface Fixture { manifest: Manifest; tables: FixtureTable[] }
export const seedRoot = new URL('./', import.meta.url);
export const normalizedText = (path: URL) => readFileSync(path, 'utf8').replace(/^\uFEFF/, '').replaceAll('\r\n', '\n');
export const sha256 = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
export const tableKey = (table: Pick<TableSpec, 'schema' | 'table'>) => `${table.schema}.${table.table}`;

export function loadFixture(root = seedRoot): Fixture {
  const manifest: Manifest = JSON.parse(normalizedText(new URL('manifest.json', root)));
  if (manifest.version !== 1 || manifest.profile !== 'full-snapshot') throw new Error('Unsupported seed manifest');
  const schema = normalizedText(new URL('../schema.prisma', seedRoot));
  if (sha256(schema) !== manifest.schemaSha256) throw new Error('Schema changed: regenerate the seed fixture from SQL');
  const specs = [...schemaTables(schema), aiTable];
  if (manifest.tables.length !== specs.length || new Set(manifest.tables.map(tableKey)).size !== specs.length) throw new Error('Seed table manifest does not match schema');
  const tables = manifest.tables.map(entry => {
    const spec = specs.find(spec => tableKey(spec) === tableKey(entry) && spec.model === entry.model);
    if (!spec || !/^data\/[a-z_]+\.[a-z_]+\.json$/.test(entry.file)) throw new Error('Unknown table or invalid fixture path');
    const text = normalizedText(new URL(entry.file, root));
    if (sha256(text) !== entry.sha256) throw new Error(`Fixture checksum mismatch: ${tableKey(entry)}`);
    const rows: SeedRow[] = JSON.parse(text);
    if (!Array.isArray(rows) || rows.length !== entry.rows) throw new Error(`Fixture count mismatch: ${tableKey(entry)}`);
    for (const row of rows) {
      if (!row || typeof row !== 'object' || Array.isArray(row) || Object.keys(row).length !== spec.fields.length
        || spec.fields.some(f => !Object.hasOwn(row, f.name))) throw new Error(`Fixture columns mismatch: ${tableKey(entry)}`);
      for (const field of spec.fields) {
        const value = row[field.name];
        if (value === null) { if (!field.nullable) throw new Error(`Required field missing: ${spec.model}.${field.name}`); continue; }
        if (field.type === 'Boolean') { if (typeof value !== 'boolean') throw new Error('Invalid fixture Boolean'); }
        else if (['Int', 'Float'].includes(field.type)) {
          if (typeof value !== 'number') throw new Error('Invalid fixture number');
          copyValue(String(value), field);
        } else {
          if (typeof value !== 'string') throw new Error(`Invalid fixture field ${field.name}`);
          copyValue(value, field);
        }
      }
    }
    return { ...spec, rows };
  });
  if (tables.reduce((sum, table) => sum + table.rows.length, 0) !== manifest.totalRows
    || manifest.totalRows + manifest.excluded.reduce((sum, entry) => sum + entry.rows, 0) !== manifest.source.rows) throw new Error('Seed total row count mismatch');
  const fixture = { manifest, tables };
  verifyFixtureKeys(fixture);
  return fixture;
}

export function verifyFixtureKeys(fixture: Fixture) {
  const tables = new Map(fixture.tables.map(table => [tableKey(table), table]));
  const key = (row: SeedRow, fields: string[]) => stableJson(fields.map(field => row[field]));
  for (const constraint of fixture.manifest.uniqueKeys) {
    const table = tables.get(constraint.table);
    if (!table || constraint.fields.some(f => !table.fields.some(field => field.name === f))) throw new Error('Unknown unique key in manifest');
    const keys = new Set<string>();
    for (const row of table.rows) {
      if (constraint.fields.some(field => row[field] === null)) continue;
      const value = key(row, constraint.fields);
      if (keys.has(value)) throw new Error(`Duplicate key in fixture: ${constraint.table}`);
      keys.add(value);
    }
  }
  for (const relation of fixture.manifest.foreignKeys) {
    const source = tables.get(relation.from), target = tables.get(relation.to);
    if (!source || !target || relation.fields.length !== relation.references.length
      || relation.fields.some(f => !source.fields.some(field => field.name === f))
      || relation.references.some(f => !target.fields.some(field => field.name === f))) throw new Error('Unknown foreign key in manifest');
    const targets = new Set(target.rows.map(row => key(row, relation.references)));
    for (const row of source.rows) {
      if (relation.fields.some(field => row[field] === null)) continue;
      if (!targets.has(key(row, relation.fields))) throw new Error(`Unresolved fixture foreign key: ${relation.name}`);
    }
  }
}
