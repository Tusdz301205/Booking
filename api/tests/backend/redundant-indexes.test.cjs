const {test} = require('node:test'), assert = require('node:assert/strict'), {Client} = require('pg');

test('Index cleanup removes only the nine plain duplicates and keeps their UNIQUE constraints and foreign keys', async () => {
  const url = await require('./isolated-db.cjs').isolatedDatabase();
  const client = new Client({connectionString: url.href, connectionTimeoutMillis: 5000});
  await client.connect();
  try {
    await client.query('BEGIN READ ONLY');
    const {rows} = await client.query(`
      WITH expected(table_name,column_name) AS (VALUES
        ('customer_profiles','user_id'), ('business_owner_profiles','user_id'),
        ('branch_booking_policies','branch_id'), ('booking_contacts','booking_id'),
        ('reviews','booking_id'), ('review_service_ratings','booking_service_id'),
        ('notification_outboxs','notification_id'), ('booking_violation_events','source_request_id'),
        ('customer_booking_policies','trigger_event_id')
      )
      SELECT e.table_name,e.column_name,
        to_regclass('public.'||e.table_name||'_'||e.column_name||'_idx') IS NULL AS duplicate_removed,
        EXISTS (
          SELECT 1 FROM pg_index i
          WHERE i.indexrelid=to_regclass('public.'||e.table_name||'_'||e.column_name||'_key')
            AND i.indisunique AND i.indisvalid AND i.indisready AND i.indnatts=1
            AND i.indrelid=to_regclass('public.'||e.table_name) AND i.indkey::text=a.attnum::text
        ) AS unique_preserved,
        EXISTS (
          SELECT 1 FROM pg_constraint c WHERE c.conrelid=to_regclass('public.'||e.table_name)
            AND c.contype='f' AND c.convalidated AND c.conkey=ARRAY[a.attnum]::smallint[]
        ) AS foreign_key_preserved
      FROM expected e JOIN pg_attribute a ON a.attrelid=to_regclass('public.'||e.table_name)
        AND a.attname=e.column_name AND NOT a.attisdropped
      ORDER BY e.table_name`);
    assert.equal(rows.length, 9);
    for (const row of rows) {
      assert.equal(row.duplicate_removed, true, row.table_name);
      assert.equal(row.unique_preserved, true, row.table_name);
      assert.equal(row.foreign_key_preserved, true, row.table_name);
    }
  } finally {await client.query('ROLLBACK'); await client.end();}
});
