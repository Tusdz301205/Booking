import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { Prisma, BookingStatus } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { requireMediaOwner } from '../media/media-access.js';
import { OwnerRankingQuery, OwnerReportQuery, RankingKind } from './dto/reports.dto.js';
import { ownerFinanceQuery, ownerFinanceTrendQuery } from './owner-finance.js';
type Range = { from: Date; to: Date };
const rankConfig = { services: ['service_id', 'services'], staff: ['staff_id', 'staff_profiles'], combos: ['combo_id', 'combos'] } as const;
function range(query: OwnerReportQuery): Range {
  const from = new Date(query.from), to = new Date(query.to);
  if (!isUUID(query.businessId) || query.branchId !== undefined && !isUUID(query.branchId) || !Number.isFinite(+from) || !Number.isFinite(+to) || +from >= +to || +to - +from > 366 * 86400000) throw new BadRequestException('Provide business scope and a positive range up to 366 days');
  return { from, to };
}
function cohort(query: OwnerReportQuery, dates: Range) {
  return Prisma.sql`SELECT b.id,b.status,b.start_at FROM bookings b JOIN branches br ON br.id=b.branch_id
    WHERE br.business_id=${query.businessId}::uuid AND (${query.branchId ?? null}::uuid IS NULL OR b.branch_id=${query.branchId ?? null}::uuid)
      AND b.start_at>=${dates.from} AND b.start_at<${dates.to}`;
}
async function owner(tx: Prisma.TransactionClient, actor: Actor, query: OwnerReportQuery) {
  await requireMediaOwner(tx, actor, query.businessId, null);
  if (query.branchId && !await tx.branch.findFirst({ where: { id: query.branchId, businessId: query.businessId }, select: { id: true } })) throw new NotFoundException('Report branch not found');
}
async function ranking(tx: Prisma.TransactionClient, query: OwnerReportQuery, dates: Range, kind: RankingKind, page: number, limit: number) {
  if (!Object.hasOwn(rankConfig, kind)) throw new BadRequestException('Invalid ranking kind');
  const [column, table] = rankConfig[kind], identity = Prisma.raw('i.' + column);
  const total = await tx.$queryRaw<{ total: number }[]>(Prisma.sql`WITH scoped AS (${cohort(query, dates)}) SELECT count(DISTINCT ${identity})::int total FROM scoped b JOIN booking_services i ON i.booking_id=b.id`);
  const items = await tx.$queryRaw<{ id: string; name: string; bookingCount: number; itemCount: number; ratingCount: number; averageUnitRating: string | null }[]>(Prisma.sql`
    WITH scoped AS (${cohort(query, dates)}) SELECT ${identity} AS id,r.name,count(DISTINCT b.id)::int AS "bookingCount",count(*)::int AS "itemCount",
      count(v.id) FILTER(WHERE b.status='COMPLETED')::int AS "ratingCount",round(avg(v.rating) FILTER(WHERE b.status='COMPLETED'),2)::text AS "averageUnitRating"
    FROM scoped b JOIN booking_services i ON i.booking_id=b.id JOIN ${Prisma.raw(table)} r ON r.id=${identity}
      LEFT JOIN review_service_ratings v ON v.booking_service_id=i.id WHERE ${identity} IS NOT NULL
    GROUP BY ${identity},r.name ORDER BY "bookingCount" DESC,"itemCount" DESC,id ASC OFFSET ${(page - 1) * limit} LIMIT ${limit}`);
  return { items, total: total[0].total, page, limit };
}
@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}
  top(actor: Actor, query: OwnerRankingQuery, kind: RankingKind) {
    const dates = range(query);
    return this.prisma.client.$transaction(async tx => { await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY'); await owner(tx, actor, query); return ranking(tx, query, dates, kind, query.page, query.limit); }, { isolationLevel: 'RepeatableRead', timeout: 15000 });
  }
  overview(actor: Actor, query: OwnerReportQuery) {
    const dates = range(query);
    return this.prisma.client.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY'); await owner(tx, actor, query);
      const statuses = await tx.$queryRaw<{ status: BookingStatus; count: number }[]>(Prisma.sql`WITH scoped AS (${cohort(query, dates)}) SELECT status,count(*)::int count FROM scoped GROUP BY status`);
      const byStatus = Object.fromEntries(Object.values(BookingStatus).map(status => [status, 0])); for (const row of statuses) byStatus[row.status] = row.count;
      const totals = await tx.$queryRaw<{ bookingCount: number; itemCount: number; noShowRatePercent: string | null; noShowRateDenominator: number }[]>(Prisma.sql`
        WITH scoped AS (${cohort(query, dates)}) SELECT count(*)::int AS "bookingCount",(SELECT count(*)::int FROM booking_services WHERE booking_id IN (SELECT id FROM scoped)) AS "itemCount",
          count(*) FILTER(WHERE status IN ('COMPLETED','NO_SHOW'))::int AS "noShowRateDenominator",
          round(100.0*count(*) FILTER(WHERE status='NO_SHOW')/nullif(count(*) FILTER(WHERE status IN ('COMPLETED','NO_SHOW')),0),2)::text AS "noShowRatePercent" FROM scoped`);
      const roots = await tx.$queryRaw<{ count: number; average: string | null }[]>(Prisma.sql`WITH scoped AS (${cohort(query, dates)}) SELECT count(*)::int count,round(avg(r.rating),2)::text average FROM reviews r JOIN scoped b ON b.id=r.booking_id WHERE b.status='COMPLETED'`);
      const units = await tx.$queryRaw<{ count: number; average: string | null }[]>(Prisma.sql`WITH scoped AS (${cohort(query, dates)}) SELECT count(*)::int count,round(avg(v.rating),2)::text average FROM review_service_ratings v JOIN booking_services i ON i.id=v.booking_service_id JOIN scoped b ON b.id=i.booking_id WHERE b.status='COMPLETED'`);
      const trend = await tx.$queryRaw<{ bucket: string; bookingCount: number; completedCount: number; noShowCount: number }[]>(Prisma.sql`
        WITH scoped AS (${cohort(query, dates)}) SELECT to_char(date_trunc(${query.period},start_at AT TIME ZONE 'Asia/Ho_Chi_Minh'),'YYYY-MM-DD') AS bucket,
          count(*)::int AS "bookingCount",count(*) FILTER(WHERE status='COMPLETED')::int AS "completedCount",count(*) FILTER(WHERE status='NO_SHOW')::int AS "noShowCount"
        FROM scoped GROUP BY bucket ORDER BY bucket`);
      const topServices = await ranking(tx, query, dates, RankingKind.SERVICE, 1, 5), topStaff = await ranking(tx, query, dates, RankingKind.STAFF, 1, 5), topCombos = await ranking(tx, query, dates, RankingKind.COMBO, 1, 5);
      const finance = await tx.$queryRaw(ownerFinanceQuery(query.businessId, query.branchId, dates.from, dates.to));
      const financeTrend = await tx.$queryRaw(ownerFinanceTrendQuery(query.businessId, query.branchId, dates.from, dates.to, query.period));
      const coverage = await tx.$queryRaw<{untrackedCompletedCount:number;untrackedCompletedVnd:string}[]>(Prisma.sql`WITH scoped AS (${cohort(query, dates)})
        SELECT count(*)::int AS "untrackedCompletedCount",COALESCE(sum(b.total_estimated_amount),0)::text AS "untrackedCompletedVnd"
        FROM scoped s JOIN bookings b ON b.id=s.id LEFT JOIN booking_deposits d ON d.booking_id=s.id WHERE s.status='COMPLETED' AND d.id IS NULL`);
      return { finance, financeTrend, financeCoverage:coverage[0], filters: { businessId: query.businessId, branchId: query.branchId ?? null, from: dates.from.toISOString(), to: dates.to.toISOString(), period: query.period },
        totals: totals[0], byStatus, ratings: { bookingReviewCount: roots[0].count, overallRatingAverage: roots[0].average, unitRatingCount: units[0].count, averageUnitRating: units[0].average }, trend, topServices, topStaff, topCombos,
        definitions: { timezone: 'Asia/Ho_Chi_Minh', cohort: 'Planned Booking.startAt in [from,to); all persisted states and historical deleted records included', bookingCount: 'Each Booking once', itemCount: 'Purchased BookingService units', noShowRate: 'NO_SHOW / (COMPLETED + NO_SHOW) * 100; null when denominator is zero', ratings: 'Completed bookings in the same planned-start cohort; root reviews and unit ratings counted separately', ranking: 'All-status cohort; distinct bookings per resource plus separate unit count; combo counts are not purchase quantities', rankingLabels: 'Current retained resource names, historical purchased resource IDs', trend: 'Occupied HCMC calendar buckets; missing buckets have zero bookings' } };
    }, { isolationLevel: 'RepeatableRead', timeout: 15000 });
  }
}
