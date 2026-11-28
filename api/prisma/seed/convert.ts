import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { aiTable, schemaTables } from './schema.ts';
import { copyValue, decodeCopy } from './converters.ts';
import { normalizedText, seedRoot, sha256, tableKey, verifyFixtureKeys } from './fixture.ts';
import type { FixtureTable, Manifest } from './fixture.ts';
import { initializeCategoryCovers } from './category-covers.ts';

export function parseSnapshot(sql: string, schema: string) {
  const specs = [...schemaTables(schema), aiTable];
  const sections = [...sql.replaceAll('\r\n', '\n').matchAll(/^COPY (\w+)\.(\w+) \(([^\n]+)\) FROM stdin;\n([\s\S]*?)^\\\.$/gm)];
  const seen = new Set<string>();
  const tables: FixtureTable[] = [];
  let migrationRows = 0;
  let legacyCategoryCovers = false;
  for (const section of sections) {
    const key = `${section[1]}.${section[2]}`;
    if (seen.has(key)) throw new Error(`Duplicate COPY section ${key}`);
    seen.add(key);
    const lines = section[4] ? section[4].replace(/\n$/, '').split('\n') : [];
    if (key === 'public._prisma_migrations') { migrationRows = lines.length; continue; }
    const spec = specs.find(table => tableKey(table) === key);
    if (!spec) throw new Error(`Unknown COPY table ${key}`);
    const columns = section[3].split(',').map(column => column.trim().replaceAll('"', ''));
    const legacyCover = key === 'public.service_categories' && !columns.includes('cover_media_id') && spec.fields.some(field => field.name === 'coverMediaId' && field.nullable);
    if (legacyCover) legacyCategoryCovers = true;
    if (columns.length !== spec.fields.length - (legacyCover ? 1 : 0) || new Set(columns).size !== columns.length
      || columns.some(column => !spec.fields.some(field => field.column === column))) throw new Error(`COPY columns do not match schema: ${key}`);
    const rows = lines.map(line => {
      const cells = line.split('\t');
      if (cells.length !== columns.length) throw new Error(`Invalid COPY row in ${key}`);
      return Object.fromEntries(spec.fields.map(field => [field.name, legacyCover && field.name === 'coverMediaId' ? null : copyValue(decodeCopy(cells[columns.indexOf(field.column)]), field)]));
    });
    tables.push({ ...spec, rows });
  }
  // Waitlist was introduced after the historical transfer. Its two new tables
  // start empty; every original snapshot table is still strictly required.
  for (const spec of specs) if (['WaitlistEntry', 'WaitlistOffer'].includes(spec.model ?? '') && !seen.has(tableKey(spec))) tables.push({ ...spec, rows: [] });
  if (tables.length !== specs.length || !seen.has('public._prisma_migrations')) throw new Error('SQL does not contain the complete expected snapshot');
  if (legacyCategoryCovers) initializeCategoryCovers(tables);
  const fieldNames = (table: string, columns: string) => columns.split(',').map(column => {
    const field = tables.find(spec => tableKey(spec) === table)?.fields.find(field => field.column === column.trim().replaceAll('"', ''));
    if (!field) throw new Error(`Unknown constraint column in ${table}`);
    return field.name;
  });
  const foreignKeys = [...sql.matchAll(/ALTER TABLE ONLY (\w+\.\w+)\s+ADD CONSTRAINT (\S+) FOREIGN KEY \(([^)]+)\) REFERENCES (\w+\.\w+)\(([^)]+)\)/g)]
    .map(m => ({ name: m[2], from: m[1], fields: fieldNames(m[1], m[3]), to: m[4], references: fieldNames(m[4], m[5]) }));
  if (!foreignKeys.some(key => key.name === 'service_categories_cover_media_id_fkey')) foreignKeys.push({
    name: 'service_categories_cover_media_id_fkey', from: 'public.service_categories', fields: ['coverMediaId'], to: 'public.media_files', references: ['id'],
  });
  const uniqueKeys = [...sql.matchAll(/ALTER TABLE ONLY (\w+\.\w+)\s+ADD CONSTRAINT \S+ (?:PRIMARY KEY|UNIQUE) \(([^)]+)\)/g)]
    .filter(m => m[1] !== 'public._prisma_migrations').map(m => ({ table: m[1], fields: fieldNames(m[1], m[2]) }));
  for (const m of sql.matchAll(/CREATE UNIQUE INDEX \S+ ON (\w+\.\w+) USING \w+ \(([^)]+)\);/g)) {
    if (m[1] !== 'public._prisma_migrations') uniqueKeys.push({ table: m[1], fields: fieldNames(m[1], m[2]) });
  }
  return { tables: tables.sort((a, b) => tableKey(a).localeCompare(tableKey(b))), migrationRows, foreignKeys, uniqueKeys };
}

export function convertSnapshot(sourcePath: string, output = seedRoot) {
  const bytes = readFileSync(sourcePath);
  const schema = normalizedText(new URL('../schema.prisma', seedRoot));
  const snapshot = parseSnapshot(bytes.toString('utf8').replace(/^\uFEFF/, ''), schema);
  const manifest: Manifest = { version: 1, profile: 'full-snapshot',
    source: { file: basename(sourcePath), sha256: sha256(bytes), rows: snapshot.tables.reduce((n, t) => n + t.rows.length, snapshot.migrationRows), tables: snapshot.tables.length + 1 },
    schemaSha256: sha256(schema), totalRows: snapshot.tables.reduce((n, t) => n + t.rows.length, 0),
    storage: { bucket: 'salon-booking', prefix: 'glowme/demo-media-v1',
      media: snapshot.tables.find(t => t.table === 'media_files')!.rows.length,
      attachments: snapshot.tables.find(t => t.table === 'chat_attachments')!.rows.length },
    excluded: [{ table: 'public._prisma_migrations', rows: snapshot.migrationRows, reason: 'Owned by Prisma migrate; never seed migration history.' }],
    tables: snapshot.tables.map(table => {
      const content = JSON.stringify(table.rows, null, 2) + '\n';
      return { schema: table.schema, table: table.table, model: table.model, file: `data/${tableKey(table)}.json`, rows: table.rows.length, sha256: sha256(content) };
    }), foreignKeys: snapshot.foreignKeys, uniqueKeys: snapshot.uniqueKeys };
  verifyFixtureKeys({ manifest, tables: snapshot.tables });
  mkdirSync(new URL('data/', output), { recursive: true });
  for (const table of snapshot.tables) writeFileSync(new URL(`data/${tableKey(table)}.json`, output), JSON.stringify(table.rows, null, 2) + '\n');
  writeFileSync(new URL('manifest.json', output), JSON.stringify(manifest, null, 2) + '\n');
  return manifest;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 3) throw new Error('Usage: node --experimental-strip-types prisma/seed/convert.ts path/to/glowme.sql');
  const manifest = convertSnapshot(resolve(process.argv[2]));
  console.log(`Converted ${manifest.tables.length} tables / ${manifest.totalRows} rows into ${fileURLToPath(seedRoot)}`);
}
