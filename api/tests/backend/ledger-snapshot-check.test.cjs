const {test} = require('node:test'), assert = require('node:assert/strict'), {Client} = require('pg');
const {verifyLedgerSnapshotCheck} = require('./fixtures/ledger-snapshot-check.cjs');

test('Applied ledger snapshot constraint rejects all partial/negative combinations using real PostgreSQL semantics', async () => {
  const url = await require('./isolated-db.cjs').isolatedDatabase();
  const client = new Client({connectionString: url.href, connectionTimeoutMillis: 5000});
  await client.connect();
  try {
    await client.query('BEGIN READ ONLY');
    const {rows: [constraint]} = await client.query("SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid='public.wallet_transfers'::regclass AND conname='ledger_after_values' AND convalidated");
    assert.ok(constraint);
    const expression = constraint.definition.match(/^CHECK \((.*)\)$/s)?.[1]; assert.ok(expression);
    await verifyLedgerSnapshotCheck(client, expression);
  } finally {await client.query('ROLLBACK'); await client.end();}
});
