import { createHash } from 'node:crypto';
import type { Prisma } from '../../src/generated/prisma/client.ts';
import { canonicalValue, stableJson } from './converters.ts';
import type { SeedRow } from './converters.ts';
import { tableKey } from './fixture.ts';
import type { Fixture } from './fixture.ts';
import type { TableSpec } from './schema.ts';

export const identifier = (name: string) => '"' + name.replaceAll('"', '""') + '"';
export const qualified = (table: Pick<TableSpec, 'schema' | 'table'>) => `${identifier(table.schema)}.${identifier(table.table)}`;

export function fingerprint(rows: SeedRow[], table: TableSpec): string {
  const values = rows.map(row => stableJson(table.fields.map(field => canonicalValue(row[field.name], field)))).sort();
  const hash = createHash('sha256');
  for (const row of values) hash.update(row).update('\n');
  return hash.digest('hex');
}

export async function tableRows(tx: Prisma.TransactionClient, table: TableSpec): Promise<SeedRow[]> {
  // Cast precision-sensitive and JSON columns to text before they reach JS.
  // In particular, preserve the difference between SQL NULL and JSON null.
  const fields = table.fields.map(field => `${identifier(field.column)}${['DateTime', 'Decimal', 'BigInt', 'Json'].includes(field.type) ? '::text' : ''} AS ${identifier(field.name)}`);
  return tx.$queryRawUnsafe<SeedRow[]>(`SELECT ${fields.join(', ')} FROM ${qualified(table)}`);
}

export async function verifyForeignKeys(tx: Prisma.TransactionClient) {
  type Relation = { name: string; sourceSchema: string; sourceTable: string; targetSchema: string; targetTable: string; fields: string[]; references: string[]; match: string };
  const relations = await tx.$queryRaw<Relation[]>`
    SELECT c.conname AS name, ns.nspname AS "sourceSchema", src.relname AS "sourceTable",
      nt.nspname AS "targetSchema", dst.relname AS "targetTable", c.confmatchtype::text AS match,
      ARRAY(SELECT a.attname::text FROM unnest(c.conkey) WITH ORDINALITY k(attnum,n)
        JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.attnum ORDER BY k.n) AS fields,
      ARRAY(SELECT a.attname::text FROM unnest(c.confkey) WITH ORDINALITY k(attnum,n)
        JOIN pg_attribute a ON a.attrelid=c.confrelid AND a.attnum=k.attnum ORDER BY k.n) AS references
    FROM pg_constraint c JOIN pg_class src ON src.oid=c.conrelid JOIN pg_namespace ns ON ns.oid=src.relnamespace
      JOIN pg_class dst ON dst.oid=c.confrelid JOIN pg_namespace nt ON nt.oid=dst.relnamespace
    WHERE c.contype='f' AND ns.nspname IN ('public','glowme_ml')`;
  for (const relation of relations) {
    const nonnull = relation.fields.map(f => `s.${identifier(f)} IS NOT NULL`).join(' AND ');
    const join = relation.fields.map((f, i) => `s.${identifier(f)} = t.${identifier(relation.references[i])}`).join(' AND ');
    const partial = relation.match === 'f' ? ` OR ((${relation.fields.map(f => `s.${identifier(f)} IS NULL`).join(' OR ')}) AND (${relation.fields.map(f => `s.${identifier(f)} IS NOT NULL`).join(' OR ')}))` : '';
    const source = qualified({ schema: relation.sourceSchema, table: relation.sourceTable });
    const target = qualified({ schema: relation.targetSchema, table: relation.targetTable });
    const rows = await tx.$queryRawUnsafe<{ invalid: boolean }[]>(`SELECT EXISTS(SELECT 1 FROM ${source} s WHERE ((${nonnull}) AND NOT EXISTS(SELECT 1 FROM ${target} t WHERE ${join}))${partial}) AS invalid`);
    if (rows[0].invalid) throw new Error(`Foreign key verification failed: ${relation.name}`);
  }
  return relations.length;
}

export async function verifyBusinessRules(tx: Prisma.TransactionClient) {
  const checks = [
    ['booking totals', `SELECT 1 FROM public.bookings b LEFT JOIN public.booking_services s ON s.booking_id=b.id GROUP BY b.id HAVING b.total_original_amount<>COALESCE(SUM(s.price_original_snapshot),0) OR b.total_discount_amount<>COALESCE(SUM(s.discount_snapshot),0) OR b.total_estimated_amount<>COALESCE(SUM(s.price_final_snapshot),0)`],
    ['service/staff branch', `SELECT 1 FROM public.booking_services x JOIN public.bookings b ON b.id=x.booking_id LEFT JOIN public.services s ON s.id=x.service_id LEFT JOIN public.staff_profiles p ON p.id=x.staff_id WHERE s.branch_id<>b.branch_id OR p.branch_id<>b.branch_id`],
    ['review ownership/status', `SELECT 1 FROM public.reviews r JOIN public.bookings b ON b.id=r.booking_id WHERE r.customer_id<>b.customer_id OR b.status<>'COMPLETED'`],
    ['wallet latest snapshot', `SELECT 1 FROM public.wallets w JOIN LATERAL (SELECT t.* FROM public.wallet_transfers t WHERE t.wallet_id=w.id AND t.wallet_version IS NOT NULL ORDER BY t.wallet_version DESC LIMIT 1) t ON true WHERE w.version<>t.wallet_version OR w.available_vnd<>t.available_after_vnd OR w.held_vnd<>t.held_after_vnd`],
  ];
  for (const [name, query] of checks) {
    const rows = await tx.$queryRawUnsafe<{ invalid: boolean }[]>(`SELECT EXISTS(${query}) AS invalid`);
    if (rows[0].invalid) throw new Error(`Business verification failed: ${name}`);
  }
  return checks.length;
}

export async function verifyDatabase(tx: Prisma.TransactionClient, fixture: Fixture) {
  const counts: Record<string, number> = {};
  for (const table of fixture.tables) {
    const actual = await tableRows(tx, table);
    if (actual.length !== table.rows.length) throw new Error(`Database count mismatch: ${tableKey(table)}; refusing to merge or overwrite data`);
    if (fingerprint(actual, table) !== fingerprint(table.rows, table)) throw new Error(`Database content mismatch: ${tableKey(table)}; refusing to overwrite data`);
    counts[tableKey(table)] = actual.length;
  }
  const foreignKeys = await verifyForeignKeys(tx);
  const businessChecks = await verifyBusinessRules(tx);
  return { status: 'VERIFIED', profile: fixture.manifest.profile, tables: fixture.tables.length,
    rows: fixture.manifest.totalRows, foreignKeys, businessChecks, counts };
}
