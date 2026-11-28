import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PrismaClient } from '../../src/generated/prisma/client.ts';
import { PrismaPg } from '@prisma/adapter-pg';
import { loadFixture } from '../../prisma/seed/fixture.ts';
import { restoreSnapshot, seedConnection } from '../../prisma/seed/load.ts';
import { fingerprint, tableRows } from '../../prisma/seed/verify.ts';

const connection = (value: string) => seedConnection({ DATABASE_URL: value }, false);
const client = (value: string) => new PrismaClient({ adapter: new PrismaPg({ connectionString: connection(value), max: 1 }) });

test('PostgreSQL: full restore, cyclic FKs, AI, exact rerun and conflict refusal', { skip: !process.env.SEED_TEST_URL, timeout: 180_000 }, async () => {
  const prisma = client(process.env.SEED_TEST_URL!);
  const fixture = loadFixture();
  try {
    const first = await restoreSnapshot(prisma, fixture);
    assert.equal(first.inserted, 37919);
    assert.equal(first.foreignKeys, 171);
    const again = await restoreSnapshot(prisma, fixture);
    assert.equal(again.inserted, 0);
    assert.equal(again.existing, 37919);
    const role = await prisma.$queryRaw<{ role: string }[]>`SELECT current_setting('session_replication_role') AS role`;
    assert.equal(role[0].role, 'origin');
    const user = fixture.tables.find(t => t.table === 'users')!.rows[0];
    await prisma.user.update({ where: { id: user.id as string }, data: { fullName: String(user.fullName) + ' changed' } });
    await assert.rejects(restoreSnapshot(prisma, fixture), /content mismatch: public.users/);
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: user.id as string } })).fullName, String(user.fullName) + ' changed');
    // Ordinary updates change updatedAt. Restore the exact pre-test values
    // in UTC, including on servers whose default timezone is Asia/Saigon.
    await prisma.$transaction(async tx => {
      await tx.$executeRawUnsafe("SET LOCAL timezone = 'UTC'");
      await tx.$executeRawUnsafe('SET LOCAL session_replication_role = replica');
      await tx.user.update({ where: { id: user.id as string }, data: { fullName: user.fullName as string, updatedAt: new Date(user.updatedAt as string) } });
    });
    assert.equal((await restoreSnapshot(prisma, fixture)).inserted, 0);
  } finally { await prisma.$disconnect(); }
});

test('PostgreSQL: manual FK validation catches skipped trigger violations and rolls back all tables', { skip: !process.env.SEED_TEST_ROLLBACK_URL, timeout: 180_000 }, async () => {
  const prisma = client(process.env.SEED_TEST_ROLLBACK_URL!);
  const fixture = loadFixture();
  fixture.tables.find(t => t.table === 'users')!.rows[0].avatarMediaId = '00000000-0000-4000-8000-000000000000';
  try {
    const before = await prisma.$transaction(async tx => Promise.all(fixture.tables.map(async table => fingerprint(await tableRows(tx, table), table))));
    await assert.rejects(restoreSnapshot(prisma, fixture), /Foreign key verification failed/);
    const after = await prisma.$transaction(async tx => Promise.all(fixture.tables.map(async table => fingerprint(await tableRows(tx, table), table))));
    assert.deepEqual(after, before);
    const role = await prisma.$queryRaw<{ role: string }[]>`SELECT current_setting('session_replication_role') AS role`;
    assert.equal(role[0].role, 'origin');
  } finally { await prisma.$disconnect(); }
});
