import { readdirSync } from 'node:fs';
import { Prisma } from '../../src/generated/prisma/client.ts';
import type { PrismaClient } from '../../src/generated/prisma/client.ts';
import type { Fixture, FixtureTable } from './fixture.ts';
import { seedRoot, tableKey } from './fixture.ts';
import { prismaRow } from './converters.ts';
import { identifier, qualified, verifyDatabase } from './verify.ts';
import { isMigrationBootstrap } from './bootstrap.ts';

const dedicated = (name: string) => /^(?:glowme|mvp48)_seed_[a-z0-9_]+$/.test(name);
// PostgreSQL inet::text includes the full host prefix (/32 or /128).
export const allowedDatabase = (name: string, host: string) => dedicated(name)
  || (name === 'glowbook_db' && ['localhost', '127.0.0.1', '127.0.0.1/32', '::1', '[::1]', '::1/128'].includes(host));
export function seedConnection(env: NodeJS.ProcessEnv, write: boolean) {
  if (env.NODE_ENV === 'production') throw new Error('Seed is forbidden in production');
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  let url: URL;
  try { url = new URL(env.DATABASE_URL); } catch { throw new Error('Invalid DATABASE_URL'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !allowedDatabase(decodeURIComponent(url.pathname.slice(1)), url.hostname)) throw new Error('Use a dedicated database named glowme_seed_... or mvp48_seed_..., or glowbook_db on localhost');
  if (write && (env.SEED_ALLOW_DEVELOPMENT !== 'yes' || env.SEED_RESTORE_HISTORY !== 'yes')) throw new Error('Historical seed requires SEED_ALLOW_DEVELOPMENT=yes and SEED_RESTORE_HISTORY=yes');
  return url.href;
}

async function insertTable(tx: Prisma.TransactionClient, table: FixtureTable) {
  const batchSize = Math.min(400, Math.floor(20_000 / table.fields.length));
  for (let i = 0; i < table.rows.length; i += batchSize) {
    const rows = table.rows.slice(i, i + batchSize);
    if (table.model) {
      const name = table.model[0].toLowerCase() + table.model.slice(1);
      const delegate = (tx as unknown as Record<string, { createMany(args: { data: Record<string, unknown>[] }): Promise<unknown> }>)[name];
      if (!delegate) throw new Error(`Regenerate Prisma Client: missing ${table.model}`);
      await delegate.createMany({ data: rows.map(row => prismaRow(row, table)) });
    } else {
      // Bound parameters let PostgreSQL apply the AI table's native types.
      // JSON remains text here: the string 'null' is distinct from SQL NULL.
      const columns = table.fields.map(f => identifier(f.column)).join(',');
      const params = rows.flatMap(row => table.fields.map(f => row[f.name]));
      const values = rows.map((_, row) => '(' + table.fields.map((_, col) => `$${row * table.fields.length + col + 1}`).join(',') + ')').join(',');
      await tx.$executeRawUnsafe(`INSERT INTO ${qualified(table)} (${columns}) VALUES ${values}`, ...params);
    }
  }
}

export async function restoreSnapshot(prisma: PrismaClient, fixture: Fixture) {
  return prisma.$transaction(async tx => {
    const current = await tx.$queryRaw<{ name: string; host: string }[]>`SELECT current_database() AS name, COALESCE(inet_server_addr()::text, 'localhost') AS host`;
    if (!allowedDatabase(current[0].name, current[0].host)) throw new Error('Refusing to seed a non-dedicated database; glowbook_db is allowed only on localhost');
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(4820261021::bigint)`;
    await tx.$executeRawUnsafe("SET LOCAL timezone = 'UTC'");
    await tx.$executeRawUnsafe("SET LOCAL lock_timeout = '10s'");
    const applied = await tx.$queryRaw<{ migration_name: string }[]>`SELECT migration_name FROM public._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
    const migrations = readdirSync(new URL('../migrations/', seedRoot), { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name);
    if (migrations.some(name => !applied.some(row => row.migration_name === name))) throw new Error('Run prisma migrate deploy before seeding; migrations are missing');
    // Prevent a competing seed/application writer between the empty check and verification.
    await tx.$executeRawUnsafe(`LOCK TABLE ${fixture.tables.map(qualified).sort().join(', ')} IN ACCESS EXCLUSIVE MODE`);
    let existing = 0;
    const counts: Record<string, number> = {};
    for (const table of fixture.tables) {
      const count = await tx.$queryRawUnsafe<{ count: bigint }[]>(`SELECT COUNT(*) AS count FROM ${qualified(table)}`);
      counts[tableKey(table)] = Number(count[0].count);
      existing += counts[tableKey(table)];
    }
    const bootstrap = existing > 0 && await isMigrationBootstrap(tx, fixture, counts);
    if (existing && !bootstrap) return { ...await verifyDatabase(tx, fixture), inserted: 0, existing, bootstrapReplaced: 0 };

    // Restore immutable historical rows, cycles, and terminal states atomically.
    // Requires a privileged development connection. Never changes trigger DDL.
    // CHECK/UNIQUE/exclusion constraints remain active; every FK is checked below.
    await tx.$executeRawUnsafe('SET LOCAL session_replication_role = replica');
    if (bootstrap) {
      await tx.ward.deleteMany();
      await tx.province.deleteMany();
    }
    for (const table of fixture.tables) {
      try { await insertTable(tx, table); }
      catch (error) {
        const code = error instanceof Prisma.PrismaClientKnownRequestError ? error.code : 'CLIENT_ERROR';
        throw new Error(`Failed to seed ${tableKey(table)} (${code}); transaction rolled back`);
      }
    }
    await tx.$executeRawUnsafe('SET LOCAL session_replication_role = origin');
    const verified = await verifyDatabase(tx, fixture);
    return { ...verified, inserted: fixture.manifest.totalRows, existing: 0, bootstrapReplaced: bootstrap ? existing : 0 };
  }, { timeout: 180_000, maxWait: 10_000, isolationLevel: 'Serializable' });
}
