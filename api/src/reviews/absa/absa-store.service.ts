import { Injectable, Logger } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { E1_MODEL, type AbsaModelIdentity, type AbsaPrediction } from './absa.contract.js';

export interface AbsaClaim { id: string; reviewId: string; attempts: number }
export type EnqueueResult = 'QUEUED' | 'EXISTS' | 'NO_TEXT' | 'UNAVAILABLE' | 'ERROR';
export const errorCode = (error: unknown) => (error as { code?: unknown })?.code && typeof (error as { code?: unknown }).code === 'string'
  ? String((error as { code: string }).code).slice(0, 40) : error instanceof Error ? error.name : 'UNKNOWN';

/**
 * Queue + result store in the sidecar table glowme_ml.review_absa_analyses (see tools/absa/sql).
 * Rows are keyed by (review, model id, checkpoint SHA-256): results of another model version are never mixed in.
 * Every state change after a claim is fenced on (status=PROCESSING, attempts) so a reclaimed lease cannot be
 * overwritten by a slow previous worker.
 */
@Injectable()
export class AbsaStoreService {
  private readonly logger = new Logger('AbsaStore');
  private readiness?: { value: boolean; at: number };
  readonly model: AbsaModelIdentity = E1_MODEL;
  constructor(private readonly prisma: PrismaService) {}

  async isReady(): Promise<boolean> {
    if (this.readiness && (this.readiness.value || Date.now() - this.readiness.at < 60000)) return this.readiness.value;
    const rows = await this.prisma.client.$queryRaw<{ ok: boolean }[]>`SELECT to_regclass('glowme_ml.review_absa_analyses') IS NOT NULL AS ok`;
    this.readiness = { value: rows[0]?.ok === true, at: Date.now() };
    return this.readiness.value;
  }

  /** Queue one review (only if it has text). Idempotent; never throws to the caller. */
  async enqueue(reviewId: string, source: 'REVIEW_CREATED' | 'BACKFILL' = 'REVIEW_CREATED'): Promise<EnqueueResult> {
    try {
      if (!isUUID(reviewId)) return 'ERROR';
      if (!await this.isReady()) return 'UNAVAILABLE';
      const m = this.model;
      const inserted = await this.prisma.client.$queryRaw<{ id: string }[]>`
        INSERT INTO glowme_ml.review_absa_analyses (review_id, model_id, checkpoint_sha256, taxonomy_version, preprocessing_version, source)
        SELECT r.id, ${m.id}, ${m.checkpointSha256}, ${m.taxonomyVersion}, ${m.preprocessingVersion}, ${source}
        FROM public.reviews r WHERE r.id = ${reviewId}::uuid AND btrim(coalesce(r.comment, '')) <> ''
        ON CONFLICT (review_id, model_id, checkpoint_sha256) DO NOTHING RETURNING id`;
      if (inserted.length) return 'QUEUED';
      const text = await this.prisma.client.$queryRaw<{ has: boolean }[]>`SELECT btrim(coalesce(comment, '')) <> '' AS has FROM public.reviews WHERE id = ${reviewId}::uuid`;
      return text[0]?.has ? 'EXISTS' : 'NO_TEXT';
    } catch (error) {
      this.logger.warn(`ABSA enqueue failed (${errorCode(error)}); the review itself is saved`);
      return 'ERROR';
    }
  }

  /** Claim due jobs (PENDING, retryable FAILED, expired PROCESSING) with FOR UPDATE SKIP LOCKED. */
  async claim(limit: number, leaseMs: number, maxAttempts: number): Promise<AbsaClaim[]> {
    const m = this.model;
    return this.prisma.client.$transaction(async tx => {
      await tx.$executeRaw`UPDATE glowme_ml.review_absa_analyses SET status = 'FAILED', locked_until = NULL, error_retryable = false,
          error_code = 'PROCESSING_TIMEOUT', error_detail = 'Lease expired after the final attempt', updated_at = now()
        WHERE model_id = ${m.id} AND checkpoint_sha256 = ${m.checkpointSha256} AND status = 'PROCESSING' AND locked_until <= now() AND attempts >= ${maxAttempts}`;
      return tx.$queryRaw<AbsaClaim[]>`
        WITH due AS (
          SELECT id FROM glowme_ml.review_absa_analyses
          WHERE model_id = ${m.id} AND checkpoint_sha256 = ${m.checkpointSha256} AND attempts < ${maxAttempts} AND (
            (status = 'PENDING' AND available_at <= now()) OR (status = 'FAILED' AND error_retryable AND available_at <= now())
            OR (status = 'PROCESSING' AND locked_until <= now()))
          ORDER BY available_at, id FOR UPDATE SKIP LOCKED LIMIT ${limit})
        UPDATE glowme_ml.review_absa_analyses a SET status = 'PROCESSING', attempts = a.attempts + 1,
          locked_until = now() + (${leaseMs}::int * interval '1 millisecond'), started_at = now(), updated_at = now()
        FROM due WHERE a.id = due.id
        RETURNING a.id::text AS id, a.review_id::text AS "reviewId", a.attempts`;
    }, { isolationLevel: 'ReadCommitted', maxWait: 5000, timeout: 15000 });
  }

  async loadTexts(reviewIds: string[]): Promise<Map<string, string | null>> {
    if (!reviewIds.length) return new Map();
    const rows = await this.prisma.client.$queryRaw<{ id: string; comment: string | null }[]>`
      SELECT id::text AS id, comment FROM public.reviews WHERE id IN (${Prisma.join(reviewIds.map(id => Prisma.sql`${id}::uuid`))})`;
    return new Map(rows.map(r => [r.id, r.comment]));
  }

  async complete(claim: AbsaClaim, item: AbsaPrediction, textSha256: string): Promise<boolean> {
    const l = item.labels;
    const changed = await this.prisma.client.$executeRaw`UPDATE glowme_ml.review_absa_analyses SET status = 'COMPLETED',
        service_quality = ${l.SERVICE_QUALITY}, staff_attitude = ${l.STAFF_ATTITUDE}, wait_time = ${l.WAIT_TIME}, price = ${l.PRICE},
        probabilities = ${JSON.stringify(item.probabilities)}::jsonb, n_tokens = ${item.nTokens}, truncated = ${item.truncated},
        text_sha256 = ${textSha256}, completed_at = now(), locked_until = NULL, error_code = NULL, error_detail = NULL,
        error_retryable = true, updated_at = now()
      WHERE id = ${claim.id}::uuid AND status = 'PROCESSING' AND attempts = ${claim.attempts}`;
    return changed === 1;
  }

  async fail(claim: AbsaClaim, code: string, detail: string, retryable: boolean, maxAttempts: number, delayMs: number): Promise<boolean> {
    const safeCode = /^[A-Z_]{3,48}$/.test(code) ? code : 'UNKNOWN_ERROR';
    const changed = await this.prisma.client.$executeRaw`UPDATE glowme_ml.review_absa_analyses SET status = 'FAILED', locked_until = NULL,
        error_code = ${safeCode}, error_detail = ${detail.slice(0, 300)}, error_retryable = (${retryable} AND attempts < ${maxAttempts}),
        available_at = now() + (${Math.max(0, Math.round(delayMs))}::int * interval '1 millisecond'), updated_at = now()
      WHERE id = ${claim.id}::uuid AND status = 'PROCESSING' AND attempts = ${claim.attempts}`;
    return changed === 1;
  }
}
