'use strict';
// Shared helpers for the ABSA admin tools. Connection comes from DATABASE_URL (use node --env-file=<file>).
const { Client } = require('pg');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

async function connect() {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error('DATABASE_URL is required (run with node --env-file=<env file>)');
  const url = new URL(raw);
  const client = new Client({ connectionString: url.href, connectionTimeoutMillis: 5000 });
  await client.connect();
  return { client, target: `${url.hostname}:${url.port || 5432}/${url.pathname.slice(1)}` };
}
async function model() {
  // Single source of truth: the compiled contract (run `npm run build` first; ABSA_DIST may point to another build).
  const dist = process.env.ABSA_DIST ? path.resolve(process.env.ABSA_DIST) : path.join(__dirname, '../../dist');
  const { E1_MODEL } = await import(pathToFileURL(path.join(dist, 'reviews/absa/absa.contract.js')).href);
  return E1_MODEL;
}
async function storeReady(client) {
  return (await client.query("SELECT to_regclass('glowme_ml.review_absa_analyses') IS NOT NULL AS ok")).rows[0].ok;
}
function args(argv, spec) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].replace(/^--/, '');
    if (!argv[i].startsWith('--') || !(key in spec)) throw new Error(`Unknown option ${argv[i]}`);
    if (spec[key] === 'flag') out[key] = true; else { out[key] = argv[++i]; if (out[key] === undefined) throw new Error(`--${key} needs a value`); }
  }
  return out;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
module.exports = { connect, model, storeReady, args, UUID };
