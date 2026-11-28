import { pathToFileURL } from 'node:url';
import { PrismaClient } from '../src/generated/prisma/client.ts';
import { PrismaPg } from '@prisma/adapter-pg';
import { loadFixture } from './seed/fixture.ts';
import { restoreSnapshot, seedConnection } from './seed/load.ts';
import { verifyDatabase } from './seed/verify.ts';

export async function main(args = process.argv.slice(2)) {
  if (args.some(arg => !['--check', '--verify'].includes(arg)) || args.length > 1) {
    throw new Error('Usage: prisma db seed [-- --check | -- --verify]');
  }
  const fixture = loadFixture();
  if (args[0] === '--check') {
    console.log(JSON.stringify({ status: 'VALID', profile: fixture.manifest.profile,
      tables: fixture.tables.length, rows: fixture.manifest.totalRows,
      sourceSha256: fixture.manifest.source.sha256, storage: fixture.manifest.storage }, null, 2));
    return;
  }
  const connectionString = seedConnection(process.env, args[0] !== '--verify');
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  try {
    const result = args[0] === '--verify'
      ? await prisma.$transaction(tx => verifyDatabase(tx, fixture), { timeout: 180_000, isolationLevel: 'RepeatableRead' })
      : await restoreSnapshot(prisma, fixture);
    console.log(JSON.stringify(result, null, 2));
  } finally { await prisma.$disconnect(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    // Do not print SQL parameters, snapshot rows, or connection credentials.
    console.error('Seed failed:', error instanceof Error ? error.message.replace(/postgres(?:ql)?:\/\/[^\s]+/gi, '[DATABASE_URL]') : 'Unknown error');
    process.exitCode = 1;
  });
}
