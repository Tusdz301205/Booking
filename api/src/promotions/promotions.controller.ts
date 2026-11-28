import { Body, Controller, Delete, Get, Module, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { Actor } from '../common/tenant-scope.js';
import { Public, RequirePermission } from '../common/permissions.js';
import { CreatePromotion, PatchPromotion, PromotionQuery, PromotionTargetsDto } from './dto/promotion.dto.js';
import { PromotionsService } from './promotions.service.js';
import { PublicPromotionsService } from './public-promotions.service.js';
import { PublicPromotionQuery } from './dto/public-promotion.dto.js';
@Controller('promotions')
@RequirePermission('account.self')
class PromotionsController {
  constructor(private readonly promotions: PromotionsService, private readonly publicPromotions: PublicPromotionsService) {}
  @Get('public') @Public() feed(@Query() query: PublicPromotionQuery) { return this.publicPromotions.feed(query); }
  @Get('branch/:id') @Public() branch(@Param('id', ParseUUIDPipe) id: string, @Query() query: PublicPromotionQuery) { return this.publicPromotions.list('BRANCH', id, query); }
  @Get('service/:id') @Public() service(@Param('id', ParseUUIDPipe) id: string, @Query() query: PublicPromotionQuery) { return this.publicPromotions.list('SERVICE', id, query); }
  @Get('combo/:id') @Public() combo(@Param('id', ParseUUIDPipe) id: string, @Query() query: PublicPromotionQuery) { return this.publicPromotions.list('COMBO', id, query); }
  @Get() list(@Req() req: { actor: Actor }, @Query() query: PromotionQuery) { return this.promotions.list(req.actor, query); }
  @Post() create(@Req() req: { actor: Actor }, @Body() body: CreatePromotion) { return this.promotions.write(req.actor, body); }
  @Get(':id') get(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string) { return this.promotions.get(req.actor, id); }
  @Patch(':id') patch(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Body() body: PatchPromotion) { return this.promotions.write(req.actor, body, id); }
  @Patch(':id/targets') targets(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Body() body: PromotionTargetsDto) { return this.promotions.write(req.actor, {}, id, false, body); }
  @Delete(':id') remove(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string) { return this.promotions.write(req.actor, {}, id, true); }
}
@Module({ controllers: [PromotionsController], providers: [PromotionsService, PublicPromotionsService] })
export class PromotionsModule {}
