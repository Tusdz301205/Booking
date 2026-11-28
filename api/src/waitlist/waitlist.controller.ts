import { Body, Controller, Get, Headers, HttpCode, Module, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { RequirePermission } from '../common/permissions.js';
import type { Actor } from '../common/tenant-scope.js';
import { BookingsModule } from '../bookings/bookings.controller.js';
import { WaitlistService } from './waitlist.service.js';
import { WaitlistWorker } from './waitlist.worker.js';
import { AcceptWaitlistBody, JoinWaitlistBody, WaitlistPageQuery } from './waitlist.dto.js';
@Controller('waitlist')
@UseGuards(ThrottlerGuard)
@Throttle({ default: { ttl: 60000, limit: 40 } })
@RequirePermission('customer.booking')
class WaitlistController {
  constructor(private readonly service: WaitlistService) {}
  @Post() join(@Req() r: { actor: Actor }, @Headers('idempotency-key') key: string | undefined, @Body() body: JoinWaitlistBody) { return this.service.join(r.actor, key, body); }
  @Get() mine(@Req() r: { actor: Actor }, @Query() q: WaitlistPageQuery) { return this.service.mine(r.actor, q); }
  @Post('offers/:id/accept') @HttpCode(200) accept(@Req() r: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Headers('idempotency-key') key: string | undefined, @Body() body: AcceptWaitlistBody) { return this.service.accept(r.actor, id, key, body); }
  @Post('offers/:id/resolve') @HttpCode(200) resolve(@Req() r: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Headers('idempotency-key') key: string | undefined, @Body() body: AcceptWaitlistBody) { return this.service.resolve(r.actor, id, key, body); }
  @Get('offers/:id/preview') preview(@Req() r: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string) { return this.service.preview(r.actor, id); }
  @Get(':id') detail(@Req() r: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string) { return this.service.detail(r.actor, id); }
  @Post(':id/cancel') @HttpCode(200) cancel(@Req() r: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string) { return this.service.close(r.actor, id); }
  @Post(':id/offers/:offerId/decline') @HttpCode(200) decline(@Req() r: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Param('offerId', ParseUUIDPipe) offerId: string) { return this.service.close(r.actor, id, offerId); }
}
@Module({ imports: [BookingsModule], controllers: [WaitlistController], providers: [WaitlistService, WaitlistWorker] })
export class WaitlistModule {}
