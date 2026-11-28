import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import { IsInt, IsISO8601, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator';
import { Actor } from '../common/tenant-scope.js';
import { RequirePermission } from '../common/permissions.js';
import { OutboxRecoveryService } from './outbox-recovery.service.js';
class RecoveryQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(20) limit = 20;
}
class RecoveryBody {
  @IsInt() @Min(8) @Max(2147483646) expectedAttempts!: number;
  @IsISO8601({ strict: true }) @Matches(/T/) expectedUpdatedAt!: string;
  @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value) @IsString() @Length(3, 500) reason!: string;
}
@Controller('admin/notification-outbox')
@RequirePermission('admin.notifications')
export class OutboxRecoveryController {
  constructor(private readonly recovery: OutboxRecoveryService) {}
  @Get() list(@Req() req: { actor: Actor }, @Query() query: RecoveryQuery) { return this.recovery.list(req.actor, query.page, query.limit); }
  @Get(':id') get(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string) { return this.recovery.get(req.actor, id); }
  @Post(':id/requeue') @HttpCode(200)
  requeue(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Body() body: RecoveryBody) { return this.recovery.requeue(req.actor, id, body); }
}
