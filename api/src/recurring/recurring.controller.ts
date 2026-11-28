import { Body, Controller, Delete, Get, Headers, HttpCode, Module, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsISO8601, IsObject, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { RequirePermission } from '../common/permissions.js';
import { Actor } from '../common/tenant-scope.js';
import { Frequency } from './recurrence-schedule.js';
import { RecurringService } from './recurring.service.js';
import { RecurringManagementService, PlanStatus } from './recurring-management.service.js';
import { BookingCancellationService } from '../bookings/booking-cancellation.service.js';
import { BookingVersionBody } from '../bookings/dto/booking-transition.dto.js';
export class RecurringPreviewBody {
  @IsOptional() @IsString() @Matches(/^[A-Za-z0-9][A-Za-z0-9_-]{2,31}$/) promotionCode?: string;
  @IsUUID() branchId!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) selections!: unknown[];
  @IsIn(['SAME_STAFF', 'ANY_AVAILABLE']) staffMode!: 'SAME_STAFF' | 'ANY_AVAILABLE';
  @IsOptional() @IsUUID() staffId?: string;
  @IsIn(['WEEKLY', 'BIWEEKLY', 'MONTHLY']) frequency!: Frequency;
  @IsISO8601({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}$/) startDate!: string;
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) preferredTime!: string;
  @IsInt() @Min(1) @Max(12) occurrenceCount!: number;
  @IsOptional() @IsISO8601({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}$/) endDate?: string;
}
export class CreateRecurringBody extends RecurringPreviewBody {
  @IsOptional() @IsString() @Matches(/^[a-f0-9]{64}$/) bookingQuote?: string;
  @IsOptional() @IsString() @Matches(/^[a-f0-9]{64}$/) depositQuote?: string;
  @IsObject() contact!: Record<string, unknown>;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
  @ValidateIf((_o: unknown, value: unknown) => value !== undefined) @IsBoolean() violationAcknowledged?: boolean;
}
class RecurringQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
  @IsOptional() @IsIn(['ACTIVE', 'PAUSED', 'CANCELLED']) status?: PlanStatus;
}
class PlanExpectationBody { @IsOptional() @IsIn(['ACTIVE', 'PAUSED', 'CANCELLED']) expectedStatus?: PlanStatus; }
class PlanStatusBody extends PlanExpectationBody { @IsIn(['ACTIVE', 'PAUSED']) status!: 'ACTIVE' | 'PAUSED'; }
@Controller('recurring')
@UseGuards(ThrottlerGuard)
@Throttle({ default: { ttl: 60000, limit: 30 } })
class RecurringController {
  constructor(private readonly recurring: RecurringService, private readonly management: RecurringManagementService) {}
  @Post('preview') @HttpCode(200) @RequirePermission('customer.booking')
  preview(@Req() req: { actor: Actor }, @Body() body: RecurringPreviewBody) { return this.recurring.preview(req.actor, body); }
  @Post() @RequirePermission('customer.booking')
  create(@Req() req: { actor: Actor }, @Headers('idempotency-key') key: string | undefined, @Body() body: CreateRecurringBody) { return this.recurring.create(req.actor, key, body); }
  @Get('mine') @RequirePermission('customer.booking')
  mine(@Req() req: { actor: Actor }, @Query() query: RecurringQuery) { return this.management.mine(req.actor, query); }
  @Get(':id') @RequirePermission('customer.booking')
  get(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string) { return this.management.get(req.actor, id); }
  @Patch(':id/status') @RequirePermission('customer.booking')
  status(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Body() body: PlanStatusBody) { return this.management.changeStatus(req.actor, id, body.status, body.expectedStatus); }
  @Delete(':id/occurrences/:bookingId') @RequirePermission('customer.booking')
  cancelOccurrence(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Param('bookingId', ParseUUIDPipe) bookingId: string, @Body() body: BookingVersionBody) { return this.management.cancelOccurrence(req.actor, id, bookingId, body.expectedVersion, body.reason); }
  @Delete(':id') @RequirePermission('customer.booking')
  cancel(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Body() body: PlanExpectationBody) { return this.management.changeStatus(req.actor, id, 'CANCELLED', body?.expectedStatus); }
}
@Module({ controllers: [RecurringController], providers: [RecurringService, RecurringManagementService, BookingCancellationService] })
export class RecurringModule {}
