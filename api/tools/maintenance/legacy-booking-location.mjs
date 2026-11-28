// Offline maintenance only. No dotenv, application import, API or production-DB mode.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import pg from 'pg';

const DATABASE = /^beautybook_logic010_test_[a-z0-9_]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SHA = /^[0-9a-f]{64}$/;
const MARKER = /^logic010:[0-9a-f-]{36}$/;
// Pin the complete original function body, not just the statement we replace.
const GUARD_SOURCE_HASH = 'fb608b8c6951c904e0f7f34ba5beca25b586d17ae527b9580d0bf2dac30f2c6a';
const IMMUTABLE = "PERFORM mvp48_fail('mvp48_booking_immutable','Booking identity, command and amounts are immutable');";
const ACTION = 'LEGACY_BOOKING_LOCATION_PREPARED';
export class MaintenanceError extends Error { constructor(code) { super(code); this.code = code; } }
const requireValue = (ok, code) => { if (!ok) throw new MaintenanceError(code); };
export const sha256 = value => createHash('sha256').update(value).digest('hex');
const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
function keys(value, names) { requireValue(object(value) && Object.keys(value).sort().join('|') === [...names].sort().join('|'), 'MANIFEST_SHAPE'); }
function text(value, min, max) { return typeof value === 'string' && value.length >= min && value.length <= max && value.trim() === value && !/[\u0000-\u001f\u007f]/.test(value); }
const iso = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;

export function validateManifest(bytes, expectedSha256, now = new Date()) {
  requireValue(Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= 1024 * 1024, 'MANIFEST_SIZE');
  requireValue(SHA.test(expectedSha256 ?? '') && sha256(bytes) === expectedSha256, 'MANIFEST_HASH');
  let manifest; try { manifest = JSON.parse(bytes.toString('utf8')); } catch { throw new MaintenanceError('MANIFEST_JSON'); }
  keys(manifest, ['formatVersion', 'database', 'createdAt', 'approvedBy', 'approvedAt', 'rows']);
  keys(manifest.database, ['name', 'marker']);
  requireValue(manifest.formatVersion === 1 && DATABASE.test(manifest.database.name) && MARKER.test(manifest.database.marker), 'MANIFEST_DATABASE');
  requireValue(iso(manifest.createdAt) && iso(manifest.approvedAt) && +new Date(manifest.createdAt) <= +new Date(manifest.approvedAt) && +new Date(manifest.approvedAt) <= +now && UUID.test(manifest.approvedBy), 'MANIFEST_APPROVAL');
  requireValue(Array.isArray(manifest.rows) && manifest.rows.length > 0 && manifest.rows.length <= 1000, 'MANIFEST_ROWS');
  const seen = new Set();
  for (const row of manifest.rows) {
    keys(row, ['bookingId', 'branchId', 'expectedVersion', 'expectedRowHash', 'expectedSnapshot', 'snapshot', 'evidence', 'verifiedBy', 'verifiedAt']);
    keys(row.snapshot, ['address', 'wardId', 'districtId']); keys(row.evidence, ['kind', 'reference']);
    requireValue(UUID.test(row.bookingId) && UUID.test(row.branchId) && !seen.has(row.bookingId), 'MANIFEST_IDENTITY'); seen.add(row.bookingId);
    requireValue(Number.isSafeInteger(row.expectedVersion) && row.expectedVersion >= 0 && SHA.test(row.expectedRowHash) && row.expectedSnapshot === null, 'MANIFEST_EXPECTATION');
    requireValue(text(row.snapshot.address, 3, 500) && [row.snapshot.wardId, row.snapshot.districtId].every(id => id === null || typeof id === 'string' && UUID.test(id)), 'MANIFEST_LOCATION');
    requireValue(['BOOKING_CONFIRMATION', 'ARCHIVED_RECORD', 'RESPONSIBLE_CONFIRMATION'].includes(row.evidence.kind) && text(row.evidence.reference, 3, 240), 'MANIFEST_EVIDENCE');
    requireValue(UUID.test(row.verifiedBy) && row.verifiedBy !== manifest.approvedBy && iso(row.verifiedAt) && +new Date(row.verifiedAt) <= +new Date(manifest.approvedAt), 'MANIFEST_VERIFIER');
  }
  return manifest;
}

function target(connectionString, expectedDatabase) {
  let url; try { url = new URL(connectionString); } catch { throw new MaintenanceError('TEST_DATABASE_REQUIRED'); }
  requireValue(['postgresql:', 'postgres:'].includes(url.protocol) && DATABASE.test(expectedDatabase ?? '') && decodeURIComponent(url.pathname.slice(1)) === expectedDatabase, 'TEST_DATABASE_REQUIRED');
  return { connectionString: url.href, connectionTimeoutMillis: 5000, query_timeout: 15000, application_name: 'logic010_legacy_maintenance_test' };
}
async function identity(client, name, marker) {
  const row = (await client.query("SELECT current_database() AS name,shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()")).rows[0];
  requireValue(row?.name === name && MARKER.test(row.marker ?? '') && (!marker || row.marker === marker), 'DATABASE_IDENTITY');
  requireValue((await client.query("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='bookings' AND column_name='branch_location_snapshot'")).rowCount === 1, 'MIGRATION_REQUIRED');
  return row;
}
async function guardState(client) {
  const functionRow = (await client.query("SELECT p.oid,p.prosrc,pg_get_functiondef(p.oid) AS definition,p.proowner,p.proacl,p.prosecdef,p.proconfig FROM pg_proc p WHERE p.oid='public.mvp48_booking_guard()'::regprocedure")).rows[0];
  requireValue(functionRow && sha256(functionRow.prosrc.replaceAll('\r\n', '\n').trim()) === GUARD_SOURCE_HASH, 'UNEXPECTED_GUARD');
  requireValue(functionRow.definition.split(IMMUTABLE).length === 2, 'UNEXPECTED_GUARD');
  const triggers = (await client.query("SELECT t.tgname,t.tgenabled,t.tgfoid,pg_get_triggerdef(t.oid) AS definition FROM pg_trigger t WHERE t.tgrelid='public.bookings'::regclass AND NOT t.tgisinternal ORDER BY t.tgname")).rows;
  requireValue(triggers.some(t => t.tgname === 'booking_guard' && t.tgenabled === 'O' && t.tgfoid === functionRow.oid), 'UNEXPECTED_GUARD');
  return { functionRow, triggers };
}
async function readRows(client, ids) {
  return (await client.query(`SELECT b.id,b.branch_id,b.version,b.branch_location_snapshot,b.branch_location_snapshot IS NULL AS is_null,
    to_jsonb(b)::text AS row_text,(to_jsonb(b)-'branch_location_snapshot')::text AS without_snapshot,
    (to_jsonb(b)||jsonb_build_object('branch_location_snapshot',NULL))::text AS legacy_row_text
    FROM public.bookings b WHERE b.id=ANY($1::uuid[]) ORDER BY b.id`, [ids])).rows;
}
async function actors(client, manifest, locked) {
  const users = [...new Set([manifest.approvedBy, ...manifest.rows.map(r => r.verifiedBy)])].sort();
  const accounts = (await client.query(`SELECT id,is_active,deleted_at FROM public.users WHERE id=ANY($1::uuid[]) ORDER BY id ${locked ? 'FOR SHARE NOWAIT' : ''}`, [users])).rows;
  requireValue(accounts.length === users.length && accounts.every(u => u.is_active && u.deleted_at === null), 'INVALID_ACTOR');
  const grants = (await client.query(`SELECT g.user_id,g.business_id,g.branch_id,g.expires_at,r.code::text AS code FROM public.user_roles g JOIN public.roles r ON r.id=g.role_id WHERE g.user_id=ANY($1::uuid[]) ORDER BY g.id ${locked ? 'FOR SHARE OF g,r NOWAIT' : ''}`, [users])).rows;
  // clock_timestamp, rather than transaction_timestamp, fences an expiring grant.
  const now = +(await client.query('SELECT clock_timestamp() AS now')).rows[0].now;
  const valid = grants.filter(g => g.expires_at === null || +g.expires_at > now);
  const admin = user => valid.some(g => g.user_id === user && g.code === 'PLATFORM_ADMIN' && g.business_id === null && g.branch_id === null);
  requireValue(admin(manifest.approvedBy), 'APPROVER_ACCESS');
  const branches = (await client.query(`SELECT br.id,br.business_id,o.user_id AS owner_id FROM public.branches br JOIN public.businesses b ON b.id=br.business_id JOIN public.business_owner_profiles o ON o.id=b.owner_id WHERE br.id=ANY($1::uuid[]) ORDER BY br.id ${locked ? 'FOR SHARE OF o NOWAIT' : ''}`, [[...new Set(manifest.rows.map(r => r.branchId))]])).rows;
  for (const row of manifest.rows) {
    const br = branches.find(b => b.id === row.branchId);
    requireValue(br && (admin(row.verifiedBy) || br.owner_id === row.verifiedBy && valid.some(g => g.user_id === row.verifiedBy && g.code === 'BUSINESS_OWNER' && g.business_id === br.business_id && g.branch_id === null)), 'VERIFIER_ACCESS');
  }
}
async function preflight(client, manifest, digest, locked) {
  await actors(client, manifest, locked);
  const actual = await readRows(client, manifest.rows.map(r => r.bookingId));
  requireValue(actual.length === manifest.rows.length, 'BOOKING_NOT_FOUND');
  for (const entry of manifest.rows) {
    const row = actual.find(r => r.id === entry.bookingId);
    requireValue(row && row.branch_id === entry.branchId && row.version === entry.expectedVersion && sha256(row.legacy_row_text) === entry.expectedRowHash, 'STALE_BOOKING');
    for (const [id, table] of [[entry.snapshot.wardId, 'wards'], [entry.snapshot.districtId, 'districts']]) if (id) {
      requireValue((await client.query(`SELECT 1 FROM public.${table} x JOIN public.provinces p ON p.id=x.province_id WHERE x.id=$1::uuid AND p.code='HCM'`, [id])).rowCount === 1, 'LOCATION_REFERENCE');
    }
  }
  const audits = (await client.query('SELECT actor_id,metadata FROM public.audit_logs WHERE action=$1 AND entity_type=$2 AND entity_id=$3', [ACTION, 'LegacyBookingLocationManifest', digest])).rows;
  if (actual.every(r => r.is_null)) { requireValue(audits.length === 0, 'AUDIT_STATE'); return { actual, alreadyApplied: false }; }
  requireValue(actual.every(r => !r.is_null) && audits.length === 1 && audits[0].actor_id === manifest.approvedBy && audits[0].metadata?.manifestHash === digest && audits[0].metadata?.rowCount === manifest.rows.length && audits[0].metadata?.guardSourceHash === GUARD_SOURCE_HASH, 'SNAPSHOT_ALREADY_EXISTS');
  for (const entry of manifest.rows) {
    const row = actual.find(r => r.id === entry.bookingId);
    requireValue(row.branch_location_snapshot.address === entry.snapshot.address && row.branch_location_snapshot.wardId === entry.snapshot.wardId && row.branch_location_snapshot.districtId === entry.snapshot.districtId && Object.keys(row.branch_location_snapshot).length === 3, 'SNAPSHOT_ALREADY_EXISTS');
  }
  return { actual, alreadyApplied: true };
}
async function relations(client, ids) {
  const result = {};
  for (const table of ['booking_services', 'booking_contacts', 'booking_status_histories', 'appointment_change_requests', 'booking_violation_events']) {
    result[table] = (await client.query(`SELECT to_jsonb(t)::text AS value FROM public.${table} t WHERE booking_id=ANY($1::uuid[]) ORDER BY id`, [ids])).rows;
  }
  return sha256(JSON.stringify(result));
}
function maintenanceGuard(original) {
  return original.replace(IMMUTABLE, `IF NOT (
    OLD.branch_location_snapshot IS NULL AND NEW.branch_location_snapshot IS NOT NULL
    AND (to_jsonb(NEW)-'branch_location_snapshot') IS NOT DISTINCT FROM (to_jsonb(OLD)-'branch_location_snapshot')
    AND EXISTS (SELECT 1 FROM pg_temp.logic010_location_allow a WHERE a.booking_id=OLD.id
      AND a.old_row=to_jsonb(OLD) AND a.new_snapshot=NEW.branch_location_snapshot)
  ) THEN ${IMMUTABLE} END IF;`);
}

export async function inspectLegacy({ connectionString, expectedDatabase }) {
  const client = new pg.Client(target(connectionString, expectedDatabase)); client.on('error', () => {}); await client.connect();
  try {
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await client.query("SET LOCAL TIME ZONE 'UTC'");
    const database = await identity(client, expectedDatabase);
    const rows = (await client.query("SELECT id AS \"bookingId\",branch_id AS \"branchId\",version AS \"expectedVersion\",status::text,to_jsonb(b)::text AS row_text FROM public.bookings b WHERE branch_location_snapshot IS NULL ORDER BY id LIMIT 1001")).rows;
    const truncated = rows.length > 1000;
    const candidates = rows.slice(0, 1000).map(({ row_text, ...row }) => ({ ...row, expectedRowHash: sha256(row_text), expectedSnapshot: null }));
    await client.query('ROLLBACK'); return { database, candidates, truncated };
  } finally { await client.end(); }
}

export async function runMaintenance({ connectionString, expectedDatabase, mode, manifestBytes, expectedSha256 }) {
  requireValue(['dry-run', 'apply-test'].includes(mode), 'INVALID_MODE');
  const manifest = validateManifest(manifestBytes, expectedSha256);
  requireValue(manifest.database.name === expectedDatabase, 'DATABASE_IDENTITY');
  const client = new pg.Client(target(connectionString, expectedDatabase)); client.on('error', () => {}); await client.connect();
  try {
    await identity(client, expectedDatabase, manifest.database.marker);
    await client.query(mode === 'dry-run' ? 'BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN');
    await client.query("SET LOCAL lock_timeout='1000ms'; SET LOCAL statement_timeout='10000ms'; SET LOCAL idle_in_transaction_session_timeout='10000ms'; SET LOCAL search_path=pg_catalog,public; SET LOCAL TIME ZONE 'UTC'");
    if (mode === 'apply-test') {
      // First locking gate: stop immediately if any writer/reader owns bookings.
      await client.query('LOCK TABLE public.bookings IN ACCESS EXCLUSIVE MODE NOWAIT');
      await client.query('LOCK TABLE public.booking_services,public.booking_contacts,public.booking_status_histories,public.appointment_change_requests,public.booking_violation_events IN SHARE MODE NOWAIT');
      const ids = [...new Set(manifest.rows.map(r => r.branchId))].sort();
      await client.query('SELECT b.id FROM public.businesses b WHERE b.id IN (SELECT business_id FROM public.branches WHERE id=ANY($1::uuid[])) ORDER BY b.id FOR UPDATE NOWAIT', [ids]);
      await client.query('SELECT id FROM public.branches WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE NOWAIT', [ids]);
    }
    await identity(client, expectedDatabase, manifest.database.marker);
    const beforeGuard = await guardState(client), proof = await preflight(client, manifest, expectedSha256, mode === 'apply-test');
    const summary = { mode, manifestHash: expectedSha256, rowCount: manifest.rows.length, alreadyApplied: proof.alreadyApplied };
    if (mode === 'dry-run' || proof.alreadyApplied) { await client.query('ROLLBACK'); return { ...summary, written: 0 }; }
    const ids = manifest.rows.map(r => r.bookingId), related = await relations(client, ids);
    const branchesBefore = (await client.query('SELECT to_jsonb(br)::text AS value FROM public.branches br WHERE id=ANY($1::uuid[]) ORDER BY id', [[...new Set(manifest.rows.map(r => r.branchId))]])).rows;
    await client.query('CREATE TEMP TABLE logic010_location_allow (booking_id uuid PRIMARY KEY,old_row jsonb NOT NULL,new_snapshot jsonb NOT NULL) ON COMMIT DROP');
    for (const entry of manifest.rows) await client.query('INSERT INTO pg_temp.logic010_location_allow VALUES ($1::uuid,$2::jsonb,$3::jsonb)', [entry.bookingId, proof.actual.find(r => r.id === entry.bookingId).row_text, JSON.stringify(entry.snapshot)]);
    await client.query(maintenanceGuard(beforeGuard.functionRow.definition));
    for (const entry of manifest.rows) {
      const changed = await client.query('UPDATE public.bookings SET branch_location_snapshot=$1::jsonb WHERE id=$2::uuid AND branch_location_snapshot IS NULL', [JSON.stringify(entry.snapshot), entry.bookingId]);
      requireValue(changed.rowCount === 1, 'WRITE_COUNT');
    }
    const after = await readRows(client, ids);
    requireValue(after.length === manifest.rows.length, 'WRITE_COUNT');
    for (const row of after) {
      const old = proof.actual.find(r => r.id === row.id), expected = manifest.rows.find(r => r.bookingId === row.id).snapshot;
      requireValue(old?.without_snapshot === row.without_snapshot && !row.is_null && row.branch_location_snapshot.address === expected.address && row.branch_location_snapshot.wardId === expected.wardId && row.branch_location_snapshot.districtId === expected.districtId, 'PRESERVATION_FAILED');
    }
    requireValue(await relations(client, ids) === related, 'RELATED_DATA_CHANGED');
    const branchesAfter = (await client.query('SELECT to_jsonb(br)::text AS value FROM public.branches br WHERE id=ANY($1::uuid[]) ORDER BY id', [[...new Set(manifest.rows.map(r => r.branchId))]])).rows;
    requireValue(JSON.stringify(branchesBefore) === JSON.stringify(branchesAfter), 'BRANCH_CHANGED');
    await client.query('INSERT INTO public.audit_logs (id,action,entity_type,entity_id,actor_id,metadata,created_at,updated_at) VALUES ($1::uuid,$2,$3,$4,$5::uuid,$6::jsonb,clock_timestamp(),clock_timestamp())', [randomUUID(), ACTION, 'LegacyBookingLocationManifest', expectedSha256, manifest.approvedBy, JSON.stringify({ manifestHash: expectedSha256, rowCount: manifest.rows.length, guardSourceHash: GUARD_SOURCE_HASH })]);
    await client.query(beforeGuard.functionRow.definition);
    requireValue(JSON.stringify(await guardState(client)) === JSON.stringify(beforeGuard), 'GUARD_RESTORE_FAILED');
    await client.query('DROP TABLE pg_temp.logic010_location_allow');
    await client.query('SET CONSTRAINTS ALL IMMEDIATE');
    await actors(client, manifest, true);
    await client.query('COMMIT');
    return { ...summary, written: manifest.rows.length, guardRestored: true };
  } catch (error) { try { await client.query('ROLLBACK'); } catch {} throw error; }
  finally { await client.end(); }
}

async function main() {
  const [mode, file, expectedSha256, ...extra] = process.argv.slice(2);
  requireValue(extra.length === 0 && ['--inspect', '--dry-run', '--apply-test'].includes(mode), 'CLI_USAGE');
  const config = { connectionString: process.env.TEST_DATABASE_URL, expectedDatabase: process.env.TEST_DB_CONFIRM };
  if (mode === '--inspect') { requireValue(file === undefined && expectedSha256 === undefined, 'CLI_USAGE'); return inspectLegacy(config); }
  requireValue(typeof file === 'string' && SHA.test(expectedSha256 ?? ''), 'CLI_USAGE');
  return runMaintenance({ ...config, mode: mode.slice(2), manifestBytes: fs.readFileSync(file), expectedSha256 });
}
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try { console.log(JSON.stringify({ ok: true, ...await main() })); }
  catch (error) { console.error(JSON.stringify({ ok: false, code: error instanceof MaintenanceError ? error.code : /^[0-9A-Z]{5}$/.test(error?.code ?? '') ? error.code : 'MAINTENANCE_FAILED' })); process.exitCode = 1; }
}
