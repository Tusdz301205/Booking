import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import type { Actor } from '../../common/tenant-scope.js';
import { BookingReaderService } from '../../bookings/booking-reader.service.js';
import { absaConfig } from './absa.config.js';
import { ABSA_ASPECTS, ABSA_LABELS, ABSA_SENTIMENTS, ASPECT_COLUMNS, type AbsaAspect, type AbsaLabel, type AbsaSentiment } from './absa.contract.js';
import { AbsaStoreService } from './absa-store.service.js';
import { sha256 } from './absa.worker.js';

export type AbsaReviewStatus = 'ANALYZED' | 'PROCESSING' | 'FAILED' | 'NOT_ANALYZED' | 'NO_TEXT';
export const ABSA_REVIEW_STATUSES: readonly AbsaReviewStatus[] = ['ANALYZED', 'PROCESSING', 'FAILED', 'NOT_ANALYZED', 'NO_TEXT'];
export interface AbsaScopeQuery { branchId: string; from?: string; to?: string; rating?: number; visibility?: 'PUBLIC' | 'PRIVATE' }
export interface AbsaListQuery extends AbsaScopeQuery { page: number; limit: number; aspect?: AbsaAspect; sentiment?: AbsaSentiment; status?: AbsaReviewStatus }

const DAY_MS = 86400000;
/** Calendar dates are interpreted in Vietnam time (UTC+7, no DST); `to` is inclusive. */
export function dateRange(from?: string, to?: string) {
  const valid = (value: string) => {
    if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(value)) return false;
    const day = new Date(value + 'T00:00:00Z');
    return Number.isFinite(+day) && day.toISOString().slice(0, 10) === value;
  };
  if ((from !== undefined && !valid(from)) || (to !== undefined && !valid(to))) throw new BadRequestException('Invalid date range');
  const start = from ? new Date(`${from}T00:00:00+07:00`) : undefined, endDay = to ? new Date(`${to}T00:00:00+07:00`) : undefined;
  if ((start && !Number.isFinite(+start)) || (endDay && !Number.isFinite(+endDay))) throw new BadRequestException('Invalid date range');
  const end = endDay ? new Date(+endDay + DAY_MS) : undefined;
  if (start && end && start >= end) throw new BadRequestException('Empty date range');
  return { start, end };
}
const n = (v: unknown) => Number(v ?? 0);

const REVIEW_SELECT = {
  id: true, bookingId: true, rating: true, comment: true, visibility: true, createdAt: true,
  photos: { where: { media: { deletedAt: null } }, take: 5, orderBy: { sortOrder: 'asc' as const }, select: { id: true, mediaId: true } },
  customer: { select: { deletedAt: true, user: { select: { fullName: true, isActive: true, deletedAt: true } } } },
  review_service_rating_review: { take: 100, orderBy: { bookingServiceId: 'asc' as const }, select: { rating: true, comment: true, staff: { select: { id: true, name: true } },
    bookingService: { select: { serviceId: true, serviceNameSnapshot: true, variantNameSnapshot: true, comboNameSnapshot: true, selectionOrder: true, unitOrdinal: true } } } },
} as const;

/** Owner-only, branch-scoped reads of reviews joined with the E1 results. */
@Injectable()
export class AbsaReadService {
  constructor(private readonly reader: BookingReaderService, private readonly store: AbsaStoreService) {}

  private async scope(tx: Prisma.TransactionClient, actor: Actor, branchId: string, now: Date) {
    const branch = await tx.branch.findFirst({ where: { id: branchId, deletedAt: null, business: { deletedAt: null, owner: { userId: actor.userId, deletedAt: null } } }, select: { businessId: true } });
    if (!branch) throw new NotFoundException('Branch not found');
    if (!await tx.userRole.findFirst({ where: { userId: actor.userId, businessId: branch.businessId, branchId: null, role: { code: 'BUSINESS_OWNER' }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, select: { id: true } })) throw new ForbiddenException('Owner access required');
    return { businessId: branch.businessId, branchId };
  }

  /** LEFT JOIN of the pinned model's rows; an inert empty relation when the sidecar store is not installed. */
  private join(ready: boolean) {
    const m = this.store.model;
    return ready
      ? Prisma.sql`LEFT JOIN glowme_ml.review_absa_analyses a ON a.review_id = r.id AND a.model_id = ${m.id} AND a.checkpoint_sha256 = ${m.checkpointSha256}`
      : Prisma.sql`LEFT JOIN (SELECT NULL::uuid AS id, NULL::text AS status, false AS error_retryable, 0 AS attempts, NULL::text AS service_quality,
          NULL::text AS staff_attitude, NULL::text AS wait_time, NULL::text AS price, NULL::jsonb AS probabilities, NULL::timestamptz AS completed_at,
          NULL::text AS error_code, NULL::text AS text_sha256, NULL::uuid AS review_id) a ON false`;
  }

  private statusExpr(maxAttempts: number) {
    return Prisma.sql`(CASE WHEN btrim(coalesce(r.comment, '')) = '' THEN 'NO_TEXT' WHEN a.id IS NULL THEN 'NOT_ANALYZED'
      WHEN a.status = 'COMPLETED' THEN 'ANALYZED' WHEN a.status = 'FAILED' AND NOT (a.error_retryable AND a.attempts < ${maxAttempts}) THEN 'FAILED'
      ELSE 'PROCESSING' END)`;
  }

  private scopeConditions(q: AbsaScopeQuery) {
    const { start, end } = dateRange(q.from, q.to);
    const conds = [Prisma.sql`b.branch_id = ${q.branchId}::uuid`, Prisma.sql`b.status = 'COMPLETED'`];
    if (q.rating) conds.push(Prisma.sql`r.rating = ${q.rating}`);
    if (q.visibility) conds.push(Prisma.sql`r.visibility::text = ${q.visibility}`);
    if (start) conds.push(Prisma.sql`r.created_at >= ${start}`);
    if (end) conds.push(Prisma.sql`r.created_at < ${end}`);
    return conds;
  }

  async summary(actor: Actor, q: AbsaScopeQuery) {
    const ready = await this.store.isReady(), { maxAttempts } = absaConfig(), m = this.store.model;
    return this.reader.readSnapshot(actor, async (tx, now) => {
      const scope = await this.scope(tx, actor, q.branchId, now);
      const analyzed = Prisma.sql`a.status = 'COMPLETED'`;
      const anyIs = (label: AbsaSentiment) => Prisma.join(ABSA_ASPECTS.map(asp => Prisma.sql`a.${Prisma.raw(ASPECT_COLUMNS[asp])} = ${label}`), ' OR ');
      const aspectCounts = ABSA_ASPECTS.flatMap(asp => ABSA_LABELS.map(label =>
        Prisma.sql`count(*) FILTER (WHERE ${analyzed} AND a.${Prisma.raw(ASPECT_COLUMNS[asp])} = ${label}) AS ${Prisma.raw(`"${asp}_${label}"`)}`));
      const status = this.statusExpr(maxAttempts);
      const [row] = await tx.$queryRaw<Record<string, unknown>[]>`
        SELECT count(*) AS reviews,
          count(*) FILTER (WHERE btrim(coalesce(r.comment, '')) <> '') AS with_text,
          count(*) FILTER (WHERE ${status} = 'ANALYZED') AS analyzed,
          count(*) FILTER (WHERE ${status} = 'PROCESSING') AS processing,
          count(*) FILTER (WHERE ${status} = 'FAILED') AS failed,
          count(*) FILTER (WHERE ${status} = 'NOT_ANALYZED') AS not_analyzed,
          count(*) FILTER (WHERE ${analyzed} AND (${anyIs('POS')})) AS with_positive,
          count(*) FILTER (WHERE ${analyzed} AND (${anyIs('NEG')})) AS with_negative,
          count(*) FILTER (WHERE ${analyzed} AND a.service_quality = 'NOT_MENTIONED' AND a.staff_attitude = 'NOT_MENTIONED'
            AND a.wait_time = 'NOT_MENTIONED' AND a.price = 'NOT_MENTIONED') AS no_aspect,
          avg(r.rating)::float8 AS rating_average,
          ${Prisma.join(aspectCounts, ', ')}
        FROM public.reviews r JOIN public.bookings b ON b.id = r.booking_id ${this.join(ready)}
        WHERE ${Prisma.join(this.scopeConditions(q), ' AND ')}`;
      const reviews = n(row.reviews), withText = n(row.with_text), analyzedCount = n(row.analyzed);
      const aspects = ABSA_ASPECTS.map(aspect => {
        const counts = Object.fromEntries(ABSA_LABELS.map(label => [label, n(row[`${aspect}_${label}`])])) as Record<AbsaLabel, number>;
        const mentioned = counts.POS + counts.NEG + counts.NEU;
        return { aspect, counts, mentioned, positiveShare: mentioned ? counts.POS / mentioned : null, negativeShare: mentioned ? counts.NEG / mentioned : null, neutralShare: mentioned ? counts.NEU / mentioned : null };
      });
      return {
        scope, filters: { from: q.from ?? null, to: q.to ?? null, rating: q.rating ?? null, visibility: q.visibility ?? null },
        store: { ready },
        model: { id: m.id, checkpointSha256: m.checkpointSha256, taxonomyVersion: m.taxonomyVersion, preprocessingVersion: m.preprocessingVersion,
          kind: 'AI_PREDICTION', validation: 'SYNTHETIC_TEST_ONLY' },
        totals: { reviews, withText, noText: reviews - withText, analyzed: analyzedCount, processing: n(row.processing), failed: n(row.failed),
          notAnalyzed: n(row.not_analyzed), ratingAverage: row.rating_average === null ? null : Number(row.rating_average) },
        sentimentReviews: { withPositive: n(row.with_positive), withNegative: n(row.with_negative), noAspect: n(row.no_aspect), denominator: analyzedCount },
        aspects,
        definitions: {
          aspectCounts: 'Per aspect, over AI-analysed reviews only; one review can mention several aspects. NOT_MENTIONED is not negative.',
          shares: 'Shares use the reviews that mention that aspect (POS+NEG+NEU) as the denominator.',
          sentimentReviews: 'Reviews with at least one positive / negative aspect, over analysed reviews; a review can be in both.',
        },
      };
    });
  }

  async list(actor: Actor, q: AbsaListQuery) {
    const ready = await this.store.isReady(), { maxAttempts } = absaConfig();
    return this.reader.readSnapshot(actor, async (tx, now) => {
      await this.scope(tx, actor, q.branchId, now);
      const conds = this.scopeConditions(q), status = this.statusExpr(maxAttempts);
      if (q.status) conds.push(Prisma.sql`${status} = ${q.status}`);
      if (q.aspect || q.sentiment) {
        conds.push(Prisma.sql`a.status = 'COMPLETED'`);
        const columns = q.aspect ? [q.aspect] : [...ABSA_ASPECTS];
        const match = (asp: AbsaAspect) => q.sentiment ? Prisma.sql`a.${Prisma.raw(ASPECT_COLUMNS[asp])} = ${q.sentiment}` : Prisma.sql`a.${Prisma.raw(ASPECT_COLUMNS[asp])} <> 'NOT_MENTIONED'`;
        conds.push(Prisma.sql`(${Prisma.join(columns.map(match), ' OR ')})`);
      }
      const where = Prisma.join(conds, ' AND ');
      const page = await tx.$queryRaw<Record<string, unknown>[]>`
        SELECT r.id::text AS id, ${status} AS absa_status, a.service_quality, a.staff_attitude, a.wait_time, a.price, a.probabilities,
          a.completed_at, a.attempts, a.error_code, a.text_sha256, count(*) OVER () AS total
        FROM public.reviews r JOIN public.bookings b ON b.id = r.booking_id ${this.join(ready)}
        WHERE ${where} ORDER BY r.created_at DESC, r.id DESC LIMIT ${q.limit} OFFSET ${(q.page - 1) * q.limit}`;
      const total = page.length ? n(page[0].total) : n((await tx.$queryRaw<{ total: unknown }[]>`
        SELECT count(*) AS total FROM public.reviews r JOIN public.bookings b ON b.id = r.booking_id ${this.join(ready)} WHERE ${where}`)[0]?.total);
      const ids = page.map(p => String(p.id));
      const rows = ids.length ? await tx.review.findMany({ where: { id: { in: ids } }, select: REVIEW_SELECT }) : [];
      const byId = new Map(rows.map(r => [r.id, r]));
      return { items: page.map(p => {
        const row = byId.get(String(p.id))!, absaStatus = p.absa_status as AbsaReviewStatus;
        const labels = absaStatus === 'ANALYZED' ? Object.fromEntries(ABSA_ASPECTS.map(asp => [asp, p[ASPECT_COLUMNS[asp]]])) as Record<AbsaAspect, AbsaLabel> : null;
        return { id: row.id, rating: row.rating, comment: row.comment, createdAt: row.createdAt, visibility: row.visibility, bookingId: row.bookingId,
          customerName: !row.customer.deletedAt && row.customer.user.isActive && !row.customer.user.deletedAt ? row.customer.user.fullName : 'Khách hàng',
          photos: row.photos.map(photo => ({ ...photo, contentUrl: `/api/v1/media/${photo.mediaId}/content` })),
          itemRatings: row.review_service_rating_review.map(item => ({ rating: item.rating, comment: item.comment, staff: item.staff, service: item.bookingService })),
          absa: { status: absaStatus, labels, probabilities: labels ? p.probabilities : null, analyzedAt: labels ? p.completed_at : null,
            attempts: p.attempts === null || p.attempts === undefined ? null : n(p.attempts), errorCode: absaStatus === 'FAILED' ? p.error_code ?? null : null,
            stale: Boolean(labels && row.comment && p.text_sha256 !== sha256(row.comment)) } };
      }), total, page: q.page, limit: q.limit, store: { ready } };
    });
  }
}

export { ABSA_SENTIMENTS };
