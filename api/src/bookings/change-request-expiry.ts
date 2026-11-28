import { Prisma } from '../generated/prisma/client.js';
// Caller owns the ordered Customer/Business/Branch/Booking locks. Set-based SQL
// preserves one atomic event per changed request without loading unbounded rows.
export async function expireChangeRequests(tx: Prisma.TransactionClient, input: { bookingId: string; requestId?: string; dueOnly: boolean; now: Date; actorId?: string }) {
  const rows = await tx.$queryRaw<{ count: number; auditCount: number; outboxCount: number }[]>`
    WITH expired AS (
      UPDATE appointment_change_requests r SET status='EXPIRED',version=r.version+1,updated_at=${input.now}
      WHERE r.booking_id=${input.bookingId}::uuid AND r.status='PENDING'
        AND (${input.requestId ?? null}::uuid IS NULL OR r.id=${input.requestId ?? null}::uuid)
        AND (NOT ${input.dueOnly}::boolean OR r.expires_at<=${input.now})
      RETURNING r.id,r.booking_id
    ), scoped AS (
      SELECT e.id,e.booking_id,b.branch_id,c.user_id,br.business_id FROM expired e
      JOIN bookings b ON b.id=e.booking_id JOIN customer_profiles c ON c.id=b.customer_id JOIN branches br ON br.id=b.branch_id
    ), audits AS (
      INSERT INTO audit_logs(id,actor_id,business_id,branch_id,action,entity_type,entity_id,occurred_at,metadata,updated_at)
      SELECT gen_random_uuid(),${input.actorId ?? null}::uuid,business_id,branch_id,'BOOKING_CHANGE_REQUEST_EXPIRED','AppointmentChangeRequest',id::text,${input.now},
        jsonb_build_object('bookingId',booking_id),${input.now} FROM scoped RETURNING id
    ), events AS (
      INSERT INTO notification_outboxs(id,event_type,aggregate_id,dedupe_key,status,available_at,attempts,payload,user_id,booking_id,change_request_id,updated_at)
      SELECT gen_random_uuid(),'BOOKING_CHANGE_EXPIRED',id::text,'BOOKING_CHANGE_EXPIRED:'||id::text||':'||user_id::text,'PENDING',${input.now},0,
        jsonb_build_object('bookingId',booking_id,'changeRequestId',id,'branchId',branch_id),user_id,booking_id,id,${input.now} FROM scoped RETURNING id
    ) SELECT (SELECT count(*) FROM expired)::integer count,(SELECT count(*) FROM audits)::integer "auditCount",(SELECT count(*) FROM events)::integer "outboxCount"`;
  return rows[0];
}
