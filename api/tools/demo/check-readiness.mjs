// Observation only. Never starts the application, expires bookings or moves money.
import pg from 'pg';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
if(!process.env.DATABASE_URL)process.loadEnvFile(path.join(root,'.env'));
const client=new pg.Client({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:5000,application_name:'glowme_demo_readiness_readonly'});
try {
 await client.connect();
 await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
 await client.query("SET LOCAL statement_timeout='10s'");
 const stale=(await client.query(`
  SELECT b.id,b.booking_code AS "bookingCode",b.end_at AS "scheduledEndAt",
         br.name AS "branchName",count(DISTINCT bs.staff_id)::int AS "affectedStaff"
  FROM bookings b JOIN branches br ON br.id=b.branch_id
  LEFT JOIN booking_services bs ON bs.booking_id=b.id
  WHERE b.status='CHECKED_IN' AND b.deleted_at IS NULL
    AND b.end_at < CURRENT_TIMESTAMP - INTERVAL '12 hours'
  GROUP BY b.id,br.name ORDER BY b.end_at,b.id LIMIT 100`)).rows;
 const totals=(await client.query(`
  SELECT count(*) FILTER(WHERE status='CHECKED_IN' AND end_at<CURRENT_TIMESTAMP-INTERVAL '12 hours')::int AS "overdueCheckedIn",
         count(*) FILTER(WHERE status='CONFIRMED' AND end_at<CURRENT_TIMESTAMP)::int AS "pastConfirmed"
  FROM bookings WHERE deleted_at IS NULL`)).rows[0];
 await client.query('COMMIT');
 console.log(JSON.stringify({status:totals.overdueCheckedIn?'REVIEW_REQUIRED':'READY',observedAt:new Date().toISOString(),...totals,staleBookings:stale,
  guidance:'Review old active bookings in the salon execution screen. Resolve each real case through normal actions after checking deposits. Do not mass UPDATE booking statuses or wallet balances. This command changes no data.'},null,2));
 if(totals.overdueCheckedIn)process.exitCode=2;
} catch(e) {
 try{await client.query('ROLLBACK');}catch{}
 console.error('Demo readiness check failed:',typeof e.code==='string'?e.code:'CHECK_FAILED');process.exitCode=1;
} finally {await client.end();}
