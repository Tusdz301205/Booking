import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { OutboxService } from './outbox.service.js';
@Injectable()
export class OutboxWorker implements OnModuleDestroy {
  private readonly logger = new Logger(OutboxWorker.name);
  private timer?: NodeJS.Timeout;
  private running = false;
  private stopping = false;
  private completion?: Promise<void>;
  private finish?: () => void;
  constructor(private readonly outbox: OutboxService, prisma: PrismaService) { prisma.beforeDisconnect(() => this.onModuleDestroy()); }
  start() {
    if (this.timer) return;
    const interval = Number(process.env.OUTBOX_INTERVAL_MS ?? 1000);
    if (!Number.isInteger(interval) || interval < 1000 || interval > 3600000) throw new Error('Invalid outbox interval');
    this.stopping = false;
    const tick = () => { void this.runBatch().then(result => { if (result.failed) this.logger.warn('Outbox batch contains failed deliveries'); }).catch(() => this.logger.warn('Outbox batch failed')); };
    this.timer = setInterval(tick, interval); this.timer.unref(); tick();
  }
  async onModuleDestroy() { this.stopping = true; if (this.timer) clearInterval(this.timer); this.timer = undefined; await this.completion; }
  async runBatch(limit = 50) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('Invalid outbox batch size');
    if (this.running || this.stopping) return { claimed: 0, delivered: 0, lost: 0, failed: 0, busy: true };
    this.running = true; this.completion = new Promise(resolve => { this.finish = resolve; });
    try {
      const claims = await this.outbox.claim(limit); let delivered = 0, lost = 0, failed = 0;
      for (const claim of claims) {
        if (this.stopping) break;
        try { if (await this.outbox.deliver(claim)) delivered++; else lost++; }
        catch (error) { failed++; await this.outbox.fail(claim, error); }
      }
      return { claimed: claims.length, delivered, lost, failed, busy: false };
    } finally { this.running = false; this.finish?.(); this.finish = undefined; this.completion = undefined; }
  }
}
