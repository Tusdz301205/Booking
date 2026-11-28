import type { Prisma } from '../../src/generated/prisma/client.ts';
import type { Fixture } from './fixture.ts';
import { normalizedText, seedRoot } from './fixture.ts';
import { stableJson, canonicalValue } from './converters.ts';
import { tableRows } from './verify.ts';

export async function isMigrationBootstrap(tx: Prisma.TransactionClient, fixture: Fixture, counts: Record<string, number>) {
  if (Object.entries(counts).some(([name, count]) => count !== 0 && !['public.provinces', 'public.wards'].includes(name))) return false;
  if (counts['public.provinces'] !== 1 || counts['public.wards'] !== 168) return false;
  const migration = normalizedText(new URL('../migrations/202610230002_branch_registration/migration.sql', seedRoot));
  const pairs = [...migration.matchAll(/\('((?:[^']|'')*)',\s*'((?:[^']|'')*)'\)/g)].map(m => [m[1].replaceAll("''", "'"), m[2].replaceAll("''", "'")]);
  if (pairs.length !== 168) throw new Error('Migration bootstrap catalog changed; review the seed bootstrap handler');
  const provinceSpec = fixture.tables.find(t => t.table === 'provinces')!;
  const wardSpec = fixture.tables.find(t => t.table === 'wards')!;
  const [province] = await tableRows(tx, provinceSpec);
  const wards = await tableRows(tx, wardSpec);
  if (province.code !== 'HCM' || province.name !== 'Thành phố Hồ Chí Minh') return false;
  const catalog = (values: unknown[][]) => values.map(stableJson).sort().join('\n');
  if (catalog(wards.map(row => [row.code, row.name])) !== catalog(pairs)) return false;
  const timestampField = provinceSpec.fields.find(f => f.name === 'createdAt')!;
  const created = canonicalValue(province.createdAt, timestampField);
  const wardsCreated = canonicalValue(wards[0].createdAt, timestampField);
  // The INSERT statements can run at different timestamps. Each catalog is
  // internally created together and has not been edited after migration.
  return canonicalValue(province.updatedAt, timestampField) === created && wards.every(row =>
    row.provinceId === province.id && canonicalValue(row.createdAt, timestampField) === wardsCreated
    && canonicalValue(row.updatedAt, timestampField) === wardsCreated);
}
