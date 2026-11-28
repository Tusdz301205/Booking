// User-authorized additive development fixtures. Never resets existing bookings.
import 'dotenv/config';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import pg from 'pg';

const mode = process.argv[2];
assert.ok(['--dry-run', '--apply'].includes(mode));
const url = new URL(process.env.DATABASE_URL);
assert.equal(decodeURIComponent(url.pathname.slice(1)), 'glowbook_db');
assert.notEqual(process.env.NODE_ENV, 'production');
const scope = 'MANUAL_SPA_COMPLETION_REVIEW_20261028';
const email = 'addon-v2-customer-2@showcase.example.invalid';
const branchId = 'cbe3230d-4fe0-4276-a756-fd5bf0cef0ed';
const codes = ['BB-TEST-281028-SOON', 'BB-TEST-281028-DONE'];
const dir = path.resolve('.local/manual-spa-bookings-20261028');
fs.mkdirSync(dir, { recursive: true });
const c = new pg.Client({ connectionString: url.href, connectionTimeoutMillis: 5000, query_timeout: 15000 });
const hash = x => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const local = date => new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' }).format(date);
const insert = async (table, data) => {
  assert.match(table, /^[a-z_]+$/);
  const row = { ...data, updated_at: new Date() }, keys = Object.keys(row);
  return (await c.query(`INSERT INTO public.${table} (${keys.map(k => '"' + k + '"').join(',')}) VALUES (${keys.map((_, i) => '$' + (i + 1)).join(',')}) RETURNING *`, Object.values(row))).rows[0];
};
async function fingerprint() {
  const tables = (await c.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).rows;
  const result = {};
  for (const { tablename: table } of tables) {
    assert.match(table, /^[a-z_]+$/);
    const filter = ['bookings', 'booking_services', 'booking_contacts', 'booking_status_histories', 'audit_logs'].includes(table)
      ? table === 'bookings' ? 'WHERE NOT (id=ANY($1::uuid[]))'
        : table === 'audit_logs' ? 'WHERE NOT (entity_id=ANY($1::text[]) AND action=$2)'
          : 'WHERE NOT (booking_id=ANY($1::uuid[]))' : '';
    const params = filter ? table === 'audit_logs' ? [ids, scope] : [ids] : [];
    result[table] = (await c.query(`SELECT count(*)::int n,md5(coalesce(string_agg(to_jsonb(t)::text,'' ORDER BY to_jsonb(t)::text),'')) digest FROM public."${table}" t ${filter}`, params)).rows[0];
  }
  return result;
}
const ids = [randomUUID(), randomUUID()];
try {
  await c.connect();
  await c.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
  await c.query("SET LOCAL lock_timeout='1500ms'; SET LOCAL statement_timeout='15000ms'; SET LOCAL TIME ZONE 'UTC'");
  assert.equal((await c.query('SELECT current_database() name')).rows[0].name, 'glowbook_db');
  assert.equal((await c.query('SELECT count(*)::int n FROM bookings WHERE booking_code=ANY($1::text[])', [codes])).rows[0].n, 0, 'These manual fixtures already exist; never duplicate or overwrite them');
  const customer = (await c.query('SELECT cp.id,u.id user_id,u.full_name,u.email FROM customer_profiles cp JOIN users u ON u.id=cp.user_id WHERE u.email=$1 AND u.is_active AND u.deleted_at IS NULL AND cp.deleted_at IS NULL FOR UPDATE OF cp,u', [email])).rows[0];
  assert.ok(customer);
  const branch = (await c.query("SELECT br.*,o.user_id owner_id,u.email owner_email FROM branches br JOIN businesses bu ON bu.id=br.business_id JOIN business_owner_profiles o ON o.id=bu.owner_id JOIN users u ON u.id=o.user_id WHERE br.id=$1 AND br.status='APPROVED' AND bu.status='APPROVED' AND br.deleted_at IS NULL AND bu.deleted_at IS NULL AND o.deleted_at IS NULL AND u.is_active AND u.deleted_at IS NULL FOR UPDATE OF bu,br", [branchId])).rows[0];
  assert.ok(branch);
  for (const [user, role, business] of [[customer.user_id, 'CUSTOMER', null], [branch.owner_id, 'BUSINESS_OWNER', branch.business_id]]) {
    assert.ok((await c.query('SELECT 1 FROM user_roles g JOIN roles r ON r.id=g.role_id WHERE g.user_id=$1 AND r.code::text=$2 AND g.business_id IS NOT DISTINCT FROM $3::uuid AND g.branch_id IS NULL AND (g.expires_at IS NULL OR g.expires_at>now())', [user, role, business])).rowCount);
  }
  const now = (await c.query('SELECT clock_timestamp() now')).rows[0].now;
  const start = new Date(Math.ceil((+now + 10 * 60000) / 60000) * 60000);
  const policy = (await c.query('SELECT early_check_in_minutes FROM branch_booking_policies WHERE branch_id=$1', [branchId])).rows[0];
  assert.ok(+start - +now <= (policy?.early_check_in_minutes ?? 30) * 60000, 'Must be check-in eligible now');
  const candidates = (await c.query("SELECT s.id,s.name,s.price::text,s.duration_minutes,s.category_id,cat.name category_name,st.id staff_id,st.name staff_name FROM services s JOIN service_categories cat ON cat.id=s.category_id JOIN staff_services ss ON ss.service_id=s.id AND ss.active JOIN staff_profiles st ON st.id=ss.staff_id AND st.branch_id=s.branch_id WHERE s.branch_id=$1 AND s.status='ACTIVE' AND s.is_bookable AND s.deleted_at IS NULL AND cat.deleted_at IS NULL AND st.status='ACTIVE' AND st.is_bookable AND st.deleted_at IS NULL ORDER BY s.duration_minutes,s.name,st.name FOR SHARE OF s,cat,ss,st", [branchId])).rows;
  async function slotFree(service, time) {
    const end = new Date(+time + service.duration_minutes * 60000);
    const overlap = (await c.query("SELECT EXISTS(SELECT 1 FROM bookings WHERE customer_id=$1 AND status IN ('PENDING','CONFIRMED','CHECKED_IN') AND start_at<$4 AND end_at>$3) OR EXISTS(SELECT 1 FROM booking_services WHERE staff_id=$2 AND blocks_capacity AND start_at<$4 AND end_at>$3) OR EXISTS(SELECT 1 FROM staff_time_offs WHERE staff_id=$2 AND starts_at<$4 AND ends_at>$3) AS busy", [customer.id, service.staff_id, time, end])).rows[0].busy;
    if (overlap) return false;
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: branch.timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(time);
    const get = type => parts.find(p => p.type === type).value;
    const date = `${get('year')}-${get('month')}-${get('day')}`, minute = +get('hour') * 60 + +get('minute');
    const day = new Date(date + 'T00:00:00Z').getUTCDay();
    const holiday = (await c.query('SELECT * FROM branch_holidays WHERE branch_id=$1 AND date=$2::date', [branchId, date])).rows[0];
    const hours = holiday ? holiday.mode === 'CLOSED' ? null : holiday : (await c.query('SELECT * FROM branch_working_hours WHERE branch_id=$1 AND day_of_week=$2 AND NOT is_off', [branchId, day])).rows[0];
    const staffHours = (await c.query('SELECT * FROM staff_working_hours WHERE staff_id=$1 AND day_of_week=$2 AND NOT is_off', [service.staff_id, day])).rows;
    return !!hours && minute >= hours.open_minute && minute + service.duration_minutes <= hours.close_minute && staffHours.some(h => minute >= h.start_minute && minute + service.duration_minutes <= h.end_minute);
  }
  let chosen;
  for (const candidate of candidates) if (await slotFree(candidate, start)) { chosen = candidate; break; }
  assert.ok(chosen, 'No eligible near-term slot; nothing written');
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const yesterday = new Date(+new Date(today + 'T00:00:00+07:00') - 86400000);
  let completedStart;
  for (let minute = 540; minute < 1080; minute += 30) {
    const time = new Date(+yesterday + minute * 60000);
    if (await slotFree(chosen, time)) { completedStart = time; break; }
  }
  assert.ok(completedStart);
  const before = await fingerprint();
  const result = [];
  for (let index = 0; index < 2; index++) {
    const time = index === 0 ? start : completedStart, end = new Date(+time + chosen.duration_minutes * 60000);
    const note = index === 0 ? 'DỮ LIỆU TEST: check-in rồi xác nhận hoàn thành dịch vụ.' : 'DỮ LIỆU TEST: đã hoàn thành, chưa đánh giá spa và nhân viên.';
    const b = await insert('bookings', { id: ids[index], booking_code: codes[index], customer_id: customer.id, branch_id: branchId, branch_location_snapshot: JSON.stringify({ address: branch.address, wardId: branch.ward_id, districtId: branch.district_id }), start_at: time, end_at: end, pending_expires_at: new Date(+now + 30 * 60000), total_original_amount: chosen.price, total_discount_amount: '0.00', total_estimated_amount: chosen.price, note });
    const item = await insert('booking_services', { id: randomUUID(), booking_id: b.id, service_id: chosen.id, staff_id: chosen.staff_id, category_snapshot_id: chosen.category_id, selection_order: 0, unit_ordinal: 0, start_at: time, end_at: end, service_name_snapshot: chosen.name, category_name_snapshot: chosen.category_name, duration_snapshot: chosen.duration_minutes, price_original_snapshot: chosen.price, discount_snapshot: '0.00', price_final_snapshot: chosen.price });
    await insert('booking_contacts', { id: randomUUID(), booking_id: b.id, name: customer.full_name, phone: '0900000000', email });
    const occurrence = status => status === 'PENDING' ? new Date(+time - 60 * 60000) : status === 'CONFIRMED' ? new Date(+time - 45 * 60000) : status === 'CHECKED_IN' ? time : end;
    await insert('booking_status_histories', { id: randomUUID(), booking_id: b.id, from_status: null, to_status: 'PENDING', actor_id: customer.user_id, reason: scope + ': synthetic manual test fixture', occurred_at: occurrence('PENDING') });
    let previous = 'PENDING';
    for (const status of index === 0 ? ['CONFIRMED'] : ['CONFIRMED', 'CHECKED_IN', 'COMPLETED']) {
      await c.query('UPDATE bookings SET status=$1,pending_expires_at=NULL,version=version+1 WHERE id=$2', [status, b.id]);
      await insert('booking_status_histories', { id: randomUUID(), booking_id: b.id, from_status: previous, to_status: status, actor_id: branch.owner_id, occurred_at: occurrence(status), reason: scope + ': synthetic fixture lifecycle' });
      previous = status;
    }
    await insert('audit_logs', { id: randomUUID(), action: scope, entity_type: 'Booking', entity_id: b.id, actor_id: branch.owner_id, business_id: branch.business_id, branch_id: branchId, metadata: JSON.stringify({ synthetic: true, purpose: index === 0 ? 'manual-checkin-completion' : 'manual-customer-staff-review', bookingServiceId: item.id }) });
    result.push({ id: b.id, bookingCode: b.booking_code, status: previous, bookingServiceId: item.id, startAt: time.toISOString(), endAt: end.toISOString(), localStart: local(time), localEnd: local(end) });
  }
  await c.query('SET CONSTRAINTS ALL IMMEDIATE');
  const check = (await c.query('SELECT b.id,b.status,b.version,b.branch_location_snapshot,(SELECT count(*)::int FROM reviews r WHERE r.booking_id=b.id) reviews,(SELECT count(*)::int FROM booking_services s WHERE s.booking_id=b.id) items FROM bookings b WHERE b.id=ANY($1::uuid[]) ORDER BY b.id', [ids])).rows;
  assert.equal(check.length, 2);assert.ok(check.every(b => b.reviews === 0 && b.items === 1 && b.branch_location_snapshot));
  assert.equal(check.find(b => b.id === ids[0]).status, 'CONFIRMED');assert.equal(check.find(b => b.id === ids[1]).status, 'COMPLETED');
  assert.deepEqual(await fingerprint(), before, 'Existing data changed; rollback');
  const proof = { mode, scope, customer: { name: customer.full_name, email }, salon: branch.name, ownerEmail: branch.owner_email, service: chosen.name, staff: chosen.staff_name, amount: chosen.price, bookings: result, existingDataUnchanged: true, existingFingerprint: hash(before), reviewCount: 0 };
  if (mode === '--apply') await c.query('COMMIT'); else await c.query('ROLLBACK');
  fs.writeFileSync(path.join(dir, mode === '--apply' ? 'created.json' : 'dry-run.json'), JSON.stringify(proof, null, 2));
  console.log(JSON.stringify(proof));
} catch (error) {
  try { await c.query('ROLLBACK'); } catch {}
  console.error(JSON.stringify({ ok: false, code: error.code ?? 'FIXTURE_FAILED', message: error.code ? 'Database rejected fixture; transaction rolled back' : error.message }));
  process.exitCode = 1;
} finally { await c.end(); }
