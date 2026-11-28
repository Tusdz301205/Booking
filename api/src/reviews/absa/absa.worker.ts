import { createHash } from 'node:crypto';
import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AbsaClient } from './absa-client.js';
import { absaConfig, type AbsaConfig } from './absa.config.js';
import { AbsaServiceError, TERMINAL_ITEM_ERRORS } from './absa.contract.js';
import { AbsaStoreService, errorCode, type AbsaClaim } from './absa-store.service.js';

export interface AbsaBatchResult { claimed: number; completed: number; failed: number; lost: number; busy?: boolean; serviceError?: string }
export const backoffMs = (attempts: number) => Math.min(30000 * 2 ** Math.max(0, attempts - 1), 30 * 60000);
export const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

/**
 * Background analysis of review comments with the long-running E1 service. Review creation never waits for it.
 * One batch at a time per process; several API processes are safe because claims use SKIP LOCKED and fencing.
 * Logs contain counts and error codes only, never review text.
 */
@Injectable()
export class AbsaWorker implements OnModuleDestroy {
  private readonly logger = new Logger('AbsaWorker');
  private timer?: NodeJS.Timeout;
  private running = false;
  private stopping = false;
  private completion?: Promise<void>;
  private finish?: () => void;
  config: AbsaConfig = absaConfig();
  client?: AbsaClient;

  constructor(private readonly store: AbsaStoreService, prisma?: PrismaService) { prisma?.beforeDisconnect(() => this.onModuleDestroy()); }

  start(): boolean {
    if (this.timer) return true;
    this.config = absaConfig();
    if (!this.config.workerEnabled) { this.logger.log(`ABSA worker disabled: ${this.config.disabledReason}`); return false; }
    this.client = new AbsaClient({ serviceUrl: this.config.serviceUrl!, token: this.config.token!, timeoutMs: this.config.timeoutMs, model: this.config.model });
    this.stopping = false;
    const tick = () => { void this.drain().catch(error => this.logger.warn(`ABSA batch failed (${errorCode(error)})`)); };
    this.timer = setInterval(tick, this.config.intervalMs); this.timer.unref(); tick();
    this.logger.log(`ABSA worker started: model ${this.config.model.id} ${this.config.model.checkpointSha256.slice(0, 12)}, batch ${this.config.batchSize}`);
    return true;
  }

  async onModuleDestroy() { this.stopping = true; if (this.timer) clearInterval(this.timer); this.timer = undefined; await this.completion; }

  /** Process consecutive full batches (bounded) so a backlog drains without waiting for every tick. */
  async drain(maxBatches = 20) {
    for (let n = 0; n < maxBatches && !this.stopping; n++) {
      const result = await this.runBatch();
      if (result.busy || result.serviceError || result.claimed < this.config.batchSize) return;
    }
  }

  async runBatch(): Promise<AbsaBatchResult> {
    if (this.running || this.stopping) return { claimed: 0, completed: 0, failed: 0, lost: 0, busy: true };
    if (!this.client) throw new Error('ABSA worker is not started');
    // Taken synchronously, before any await, so two overlapping calls can never both run.
    this.running = true; this.completion = new Promise(resolve => { this.finish = resolve; });
    const result: AbsaBatchResult = { claimed: 0, completed: 0, failed: 0, lost: 0 };
    const { batchSize, leaseMs, maxAttempts } = this.config;
    const fail = async (claim: AbsaClaim, code: string, detail: string, retryable: boolean) => {
      if (await this.store.fail(claim, code, detail, retryable, maxAttempts, retryable ? backoffMs(claim.attempts) : 0)) result.failed++; else result.lost++;
    };
    try {
      if (!await this.store.isReady()) return { ...result, serviceError: 'STORE_NOT_INSTALLED' };
      const claims = await this.store.claim(batchSize, leaseMs, maxAttempts);
      result.claimed = claims.length;
      if (!claims.length) return result;
      const texts = await this.store.loadTexts(claims.map(c => c.reviewId));
      const ready: { claim: AbsaClaim; text: string }[] = [];
      for (const claim of claims) {
        const text = texts.get(claim.reviewId);
        if (typeof text === 'string' && text.trim()) ready.push({ claim, text });
        else await fail(claim, 'NO_TEXT', 'Review has no comment to analyse', false);
      }
      if (!ready.length) return result;
      let items;
      try {
        items = await this.client.predict(ready.map(r => ({ id: r.claim.reviewId, text: r.text })));
      } catch (error) {
        const e = error instanceof AbsaServiceError ? error : new AbsaServiceError('UNEXPECTED_ERROR', true, errorCode(error));
        result.serviceError = e.code;
        for (const r of ready) await fail(r.claim, e.code, e.message, e.retryable);
        this.logger.warn(`ABSA service call failed: ${e.code} (${ready.length} reviews, retryable=${e.retryable})`);
        return result;
      }
      const byReview = new Map(items.map(item => [item.id, item]));
      for (const r of ready) {
        const item = byReview.get(r.claim.reviewId)!;
        if (item.status === 'ok') {
          if (await this.store.complete(r.claim, item, sha256(r.text))) result.completed++; else result.lost++;
        } else await fail(r.claim, item.code, 'Model rejected this review text', !TERMINAL_ITEM_ERRORS.has(item.code));
      }
      if (result.failed || result.lost) this.logger.warn(`ABSA batch: ${result.completed} completed, ${result.failed} failed, ${result.lost} lost leases`);
      return result;
    } finally { this.running = false; this.finish?.(); this.finish = undefined; this.completion = undefined; }
  }
}
