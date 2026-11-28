import { Prisma } from '../generated/prisma/client.js';

// Receipt dates drive activity; wallet allocation is not a bank receipt/payout.
export function ownerFinanceQuery(businessId: string, branchId: string | undefined, from: Date, to: Date) {
  return Prisma.sql`WITH scoped AS (
    SELECT d.*,b.status AS booking_status,b.start_at,w.scope AS wallet_scope
    FROM booking_deposits d JOIN bookings b ON b.id=d.booking_id
    JOIN branches br ON br.id=b.branch_id LEFT JOIN wallets w ON w.id=d.wallet_id
    WHERE br.business_id=${businessId}::uuid
      AND (${branchId ?? null}::uuid IS NULL OR b.branch_id=${branchId ?? null}::uuid)
  ), rows AS (
    SELECT s.*,start_at>=${from} AND start_at<${to} AS in_cohort,
      COALESCE((SELECT sum(r.amount_vnd) FROM deposit_refunds r WHERE r.deposit_id=s.id
        AND r.status='CONFIRMED' AND r.confirmed_at>=${from} AND r.confirmed_at<${to}),0) AS refunded
    FROM scoped s
  ) SELECT funding_source AS "fundingSource",wallet_scope AS "walletScope",environment,
    COALESCE(sum(total_vnd) FILTER(WHERE in_cohort AND booking_status='COMPLETED'),0)::text AS "completedServiceVnd",
    COALESCE(sum(amount_vnd) FILTER(WHERE in_cohort AND status IN ('HELD','PAID')),0)::text AS "heldDepositVnd",
    COALESCE(sum(remaining_vnd) FILTER(WHERE in_cohort AND booking_status='COMPLETED' AND store_received_at IS NULL),0)::text AS "unconfirmedStoreVnd",
    count(*) FILTER(WHERE in_cohort AND booking_status='COMPLETED' AND store_received_at IS NULL)::int AS "unconfirmedStoreCount",
    COALESCE(sum(amount_vnd) FILTER(WHERE paid_at>=${from} AND paid_at<${to}),0)::text AS "depositActivityVnd",
    COALESCE(sum(remaining_vnd) FILTER(WHERE booking_status='COMPLETED' AND store_received_at>=${from} AND store_received_at<${to}),0)::text AS "storeReceivedVnd",
    COALESCE(sum(refunded),0)::text AS "refundedVnd"
    FROM rows WHERE in_cohort OR (paid_at>=${from} AND paid_at<${to})
      OR (store_received_at>=${from} AND store_received_at<${to}) OR refunded>0
    GROUP BY funding_source,wallet_scope,environment ORDER BY funding_source,wallet_scope,environment`;
}

export function ownerFinanceTrendQuery(businessId:string,branchId:string|undefined,from:Date,to:Date,period:string) {
  return Prisma.sql`WITH scoped AS (
    SELECT d.*,b.status AS booking_status,w.scope AS wallet_scope FROM booking_deposits d JOIN bookings b ON b.id=d.booking_id
    JOIN branches br ON br.id=b.branch_id LEFT JOIN wallets w ON w.id=d.wallet_id
    WHERE br.business_id=${businessId}::uuid AND (${branchId??null}::uuid IS NULL OR b.branch_id=${branchId??null}::uuid)
  ), events AS (
    SELECT funding_source,wallet_scope,environment,paid_at AS at,amount_vnd AS deposit,0::bigint AS store,0::bigint AS refund FROM scoped WHERE paid_at>=${from} AND paid_at<${to}
    UNION ALL SELECT funding_source,wallet_scope,environment,store_received_at,0,remaining_vnd,0 FROM scoped WHERE booking_status='COMPLETED' AND store_received_at>=${from} AND store_received_at<${to}
    UNION ALL SELECT d.funding_source,d.wallet_scope,d.environment,r.confirmed_at,0,0,r.amount_vnd FROM scoped d JOIN deposit_refunds r ON r.deposit_id=d.id WHERE r.status='CONFIRMED' AND r.confirmed_at>=${from} AND r.confirmed_at<${to}
  ) SELECT funding_source AS "fundingSource",wallet_scope AS "walletScope",environment,
    to_char(date_trunc(${period},at AT TIME ZONE 'Asia/Ho_Chi_Minh'),'YYYY-MM-DD') AS bucket,
    sum(deposit)::text AS "depositActivityVnd",sum(store)::text AS "storeReceivedVnd",sum(refund)::text AS "refundedVnd"
    FROM events GROUP BY funding_source,wallet_scope,environment,bucket ORDER BY bucket`;
}
