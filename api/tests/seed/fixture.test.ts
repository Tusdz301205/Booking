import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Prisma } from '../../src/generated/prisma/client.ts';
import { canonicalValue, copyValue, decodeCopy, prismaRow } from '../../prisma/seed/converters.ts';
import { loadFixture, verifyFixtureKeys } from '../../prisma/seed/fixture.ts';
import { allowedDatabase, seedConnection } from '../../prisma/seed/load.ts';
import { fingerprint } from '../../prisma/seed/verify.ts';
import type { FieldSpec, TableSpec } from '../../prisma/seed/schema.ts';
import { initializeCategoryCovers } from '../../prisma/seed/category-covers.ts';

const field = (type: string, nullable = false): FieldSpec => ({ name: 'value', column: 'value', type, nullable });

test('COPY distinguishes NULL, literal backslashes, control characters and UTF-8 byte escapes', () => {
  assert.equal(decodeCopy('\\N'), null);
  assert.equal(decodeCopy('\\\\N'), '\\N');
  assert.equal(decodeCopy('xin\\tchào\\nViệt Nam\\r'), 'xin\tchào\nViệt Nam\r');
  assert.equal(decodeCopy('caf\\303\\251'), 'café');
  assert.equal(decodeCopy('caf\\xc3\\xa9'), 'café');
  assert.throws(() => decodeCopy('broken\\'), /Incomplete/);
});

test('conversion preserves precision, timezone offsets, SQL NULL and JSON null', () => {
  assert.equal(copyValue('9223372036854775807', field('BigInt')), '9223372036854775807');
  assert.equal(copyValue('999999999999.99', field('Decimal')), '999999999999.99');
  assert.equal(copyValue('2026-11-06 07:01:02.003+07', field('DateTime')), '2026-11-06T00:01:02.003Z');
  assert.equal(copyValue('2000-01-02', field('DateTime')), '2000-01-02T00:00:00.000Z');
  assert.throws(() => copyValue('9223372036854775808', field('BigInt')), /Invalid BigInt/);
  assert.throws(() => copyValue('NaN', field('Decimal')), /Invalid Decimal/);
  assert.throws(() => copyValue('true', field('Boolean')), /Invalid boolean/);
  const table: TableSpec = { model: 'Test', schema: 'public', table: 'test', fields: [field('Json', true)] };
  assert.equal(prismaRow({ value: null }, table).value, Prisma.DbNull);
  assert.equal(prismaRow({ value: 'null' }, table).value, Prisma.JsonNull);
  assert.notEqual(canonicalValue(null, field('Json', true)), canonicalValue('null', field('Json', true)));
});

test('fingerprints ignore row order, JSON key order and decimal formatting', () => {
  const table: TableSpec = { model: 'Test', schema: 'public', table: 'test', fields: [field('Decimal')] };
  assert.equal(fingerprint([{ value: '2.00' }, { value: '1.0' }], table), fingerprint([{ value: '1' }, { value: '2' }], table));
  table.fields = [field('Json')];
  assert.equal(fingerprint([{ value: '{"b":2,"a":1}' }], table), fingerprint([{ value: '{"a":1,"b":2}' }], table));
  assert.notEqual(fingerprint([{ value: '{"a":2}' }], table), fingerprint([{ value: '{"a":1}' }], table));
});

test('development guards reject application databases, production and missing restore acknowledgement', () => {
  const env = { DATABASE_URL: 'postgresql://test@127.0.0.1:5432/glowme_seed_demo', SEED_ALLOW_DEVELOPMENT: 'yes', SEED_RESTORE_HISTORY: 'yes' };
  assert.ok(seedConnection(env, true));
  assert.throws(() => seedConnection({ ...env, NODE_ENV: 'production' }, true), /production/);
  assert.throws(() => seedConnection({ ...env, DATABASE_URL: 'postgresql://test@127.0.0.1:5432/glowme' }, true), /dedicated/);
  assert.throws(() => seedConnection({ ...env, SEED_RESTORE_HISTORY: '' }, true), /SEED_RESTORE_HISTORY/);
  assert.throws(() => seedConnection({ ...env, DATABASE_URL: 'https://example.com/glowme_seed_demo' }, true), /dedicated/);
});

test('existing glowbook_db name is supported only for local development with restore acknowledgement', () => {
  const env = { DATABASE_URL: 'postgresql://test@127.0.0.1:5432/glowbook_db', SEED_ALLOW_DEVELOPMENT: 'yes', SEED_RESTORE_HISTORY: 'yes' };
  for (const host of ['127.0.0.1', 'localhost', '[::1]']) {
    assert.ok(seedConnection({ ...env, DATABASE_URL: `postgresql://test@${host}:5432/glowbook_db` }, true));
  }
  assert.ok(seedConnection({ DATABASE_URL: env.DATABASE_URL }, false));
  assert.throws(() => seedConnection({ ...env, DATABASE_URL: 'postgresql://test@db.example.com:5432/glowbook_db' }, true), /localhost/);
  assert.throws(() => seedConnection({ ...env, DATABASE_URL: 'postgresql://test@127.0.0.2:5432/glowbook_db' }, true), /localhost/);
  assert.throws(() => seedConnection({ ...env, NODE_ENV: 'production' }, true), /production/);
  assert.throws(() => seedConnection({ ...env, SEED_ALLOW_DEVELOPMENT: 'no' }, true), /SEED_ALLOW_DEVELOPMENT/);
  assert.throws(() => seedConnection({ ...env, SEED_RESTORE_HISTORY: 'no' }, true), /SEED_RESTORE_HISTORY/);
});

test('database guard recognizes PostgreSQL loopback inet host prefixes without admitting other addresses', () => {
  for (const host of ['127.0.0.1/32', '::1/128']) {
    assert.equal(allowedDatabase('glowbook_db', host), true);
  }
  for (const host of ['127.0.0.1/0', '::1/0', '192.168.1.2/32', '127.0.0.2/32', '127.0.0.1/32.evil']) {
    assert.equal(allowedDatabase('glowbook_db', host), false);
  }
  assert.equal(allowedDatabase('other_application', '127.0.0.1/32'), false);
});

test('full fixture retains all application/AI/media rows and rejects broken keys', () => {
  const fixture = loadFixture();
  assert.equal(fixture.tables.length, 74);
  assert.deepEqual(fixture.tables.filter(t => ['waitlist_entries', 'waitlist_offers'].includes(t.table)).map(t => t.rows.length), [0, 0]);
  assert.equal(fixture.manifest.totalRows, 37919);
  assert.equal(fixture.manifest.source.rows, 37945);
  assert.equal(fixture.tables.find(t => t.table === 'review_absa_analyses')!.rows.length, 762);
  assert.equal(fixture.tables.find(t => t.table === 'media_files')!.rows.length, 420);
  assert.equal(fixture.tables.find(t => t.table === 'chat_attachments')!.rows.length, 3);
  assert.equal(fixture.manifest.foreignKeys.length, 167);
  const users = fixture.tables.find(t => t.table === 'users')!;
  const original = users.rows[0].avatarMediaId;
  users.rows[0].avatarMediaId = '00000000-0000-4000-8000-000000000000';
  assert.throws(() => verifyFixtureKeys(fixture), /Unresolved fixture foreign key/);
  users.rows[0].avatarMediaId = original;
  users.rows.push(users.rows[0]);
  assert.throws(() => verifyFixtureKeys(fixture), /Duplicate key/);
});

test('legacy category covers are deterministic, same-business public promotional images and never use private/result images', () => {
  const fixture = loadFixture(), categories = fixture.tables.find(table => table.table === 'service_categories')!;
  const original = categories.rows.map(row => row.coverMediaId);
  assert.equal(initializeCategoryCovers(fixture.tables), 26);
  assert.deepEqual(categories.rows.map(row => row.coverMediaId), original);
  const media = fixture.tables.find(table => table.table === 'media_files')!;
  const selected = new Set(original.filter(Boolean));
  for (const file of media.rows) if (selected.has(file.id)) file.visibility = 'PRIVATE';
  initializeCategoryCovers(fixture.tables);
  assert.ok(categories.rows.every(row => row.coverMediaId === null || !selected.has(row.coverMediaId)));
  for (const file of media.rows) file.purpose = 'RESULT';
  assert.equal(initializeCategoryCovers(fixture.tables), 0);
});
