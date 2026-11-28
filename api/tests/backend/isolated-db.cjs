const assert = require('node:assert/strict'), { Client } = require('pg');
exports.isolatedDatabase = async () => {
  const url = new URL(process.env.TEST_DATABASE_URL || 'http://invalid');
  assert.ok(['postgresql:', 'postgres:'].includes(url.protocol), 'Run npm test -- --suite backend --manifest <isolated manifest>');
  const name = decodeURIComponent(url.pathname.slice(1));
  assert.match(name, /^beautybook_logic010_test_[a-z0-9_]+$/); assert.equal(process.env.TEST_DB_CONFIRM, name);
  assert.equal(process.env.DATABASE_URL, url.href); assert.match(process.env.TEST_DB_NONCE || '', /^[a-f0-9-]{36}$/);
  const sql = new Client({ connectionString: url.href, connectionTimeoutMillis: 5000 }); await sql.connect();
  try {
    const proof = (await sql.query("SELECT current_database() name,shobj_description(oid,'pg_database') marker FROM pg_database WHERE datname=current_database()")).rows[0];
    assert.equal(proof.name, name); assert.equal(proof.marker, 'logic010:' + process.env.TEST_DB_NONCE);
  } finally { await sql.end(); }
  return url;
};
// Outbox suites historically used a fresh database for each setup, including tests in one file.
// The runner already gives this file a private database; reset only its synthetic rows between setups.
exports.freshFixtureDatabase = async () => {
  const url=await exports.isolatedDatabase(),sql=new Client({connectionString:url.href});await sql.connect();
  try{const tables=(await sql.query("SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename<>'_prisma_migrations'")).rows.map(({tablename})=>{assert.match(tablename,/^[a-z_][a-z0-9_]*$/);return '"'+tablename+'"';});if(tables.length)await sql.query('TRUNCATE '+tables.join(',')+' CASCADE');}finally{await sql.end();}
  return url;
};
