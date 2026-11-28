import { Controller, Header, HttpCode, Module, Post, Req, type RawBodyRequest } from '@nestjs/common';
import type { IncomingMessage } from 'node:http';
import { Public } from '../common/permissions.js';
import { SePayWebhookService } from './sepay-webhook.service.js';

@Controller('payments/sepay')
export class SePayWebhookController {
  constructor(private readonly webhooks: SePayWebhookService) {}

  // Public to the customer JWT guard; signed sandbox callbacks are mandatory.
  @Post('wallet/test/webhook') @Public() @HttpCode(200) @Header('Cache-Control', 'no-store')
  receiveTestWallet(@Req() request: RawBodyRequest<IncomingMessage>) {
    return this.webhooks.receiveTestWallet(request.rawBody, request.headers);
  }
}

@Module({ controllers: [SePayWebhookController], providers: [SePayWebhookService] })
export class SePayWebhookModule {}
