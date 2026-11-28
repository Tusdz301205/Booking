import { Module } from '@nestjs/common';
import { AbsaStoreService } from './absa-store.service.js';
import { AbsaWorker } from './absa.worker.js';

/** PhoBERT E1 review analysis: sidecar queue/result store + background worker (started from main.ts). */
@Module({ providers: [AbsaStoreService, AbsaWorker], exports: [AbsaStoreService, AbsaWorker] })
export class AbsaModule {}
