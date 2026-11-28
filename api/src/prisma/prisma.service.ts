import { Global, Injectable, Module, OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { SerializedPgClient } from './serialized-pg-client.js';

@Injectable()
export class PrismaService implements OnModuleDestroy {
  private instance?: PrismaClient;
  private readonly shutdownDrains = new Set<() => Promise<void>>();
  beforeDisconnect(drain: () => Promise<void>) { this.shutdownDrains.add(drain); }

  // Health is liveness-only. Database-dependent operations fail closed if their
  // connection is not configured; no fallback to any previous project's URL.
  get client(): PrismaClient {
    if (!this.instance) {
      const raw = process.env.DATABASE_URL;
      if (!raw) throw new Error('DATABASE_URL is required');
      let url: URL;
      try { url = new URL(raw); } catch { throw new Error('Invalid DATABASE_URL'); }
      if (!['postgresql:', 'postgres:'].includes(url.protocol) || !url.hostname || url.pathname === '/') {
        throw new Error('Invalid DATABASE_URL');
      }
      // The installed adapter decodes timestamptz as UTC wall time. Establish
      // that invariant before any pool query, preserving other startup options.
      const startupOptions = url.searchParams.getAll('options').join(' ').trim();
      url.searchParams.set('options', (startupOptions + ' -c timezone=UTC').trim());
      this.instance = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.href, Client: SerializedPgClient }) });
    }
    return this.instance;
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([...this.shutdownDrains].map(drain => drain()));
    if (this.instance) await this.instance.$disconnect();
  }
}

@Global()
@Module({ providers: [PrismaService], exports: [PrismaService] })
export class PrismaModule {}
