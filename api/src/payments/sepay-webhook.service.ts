import { Injectable } from '@nestjs/common';
import type { IncomingHttpHeaders } from 'node:http';
import { PrismaService } from '../prisma/prisma.service.js';
import { receiveTestWalletReceipt } from './test-wallet-inbox.js';

@Injectable()
export class SePayWebhookService {
  constructor(private readonly prisma: PrismaService) {}
  receiveTestWallet(raw: Buffer | undefined, headers: IncomingHttpHeaders) {
    return receiveTestWalletReceipt(this.prisma.client, raw, headers);
  }
}
