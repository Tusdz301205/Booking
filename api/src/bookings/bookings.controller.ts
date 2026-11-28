import { Body, Controller, Get, Header, Headers, HttpCode, Module, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { IsUUID } from 'class-validator';
import { Public, RequirePermission } from '../common/permissions.js';
import { Actor } from '../common/tenant-scope.js';
import { BookingsService } from './bookings.service.js';
import { CreateBookingBody } from './dto/create-booking.dto.js';
import { PendingExpiryWorker } from './pending-expiry.worker.js';
import { BookingTransitionsService } from './booking-transitions.service.js';
import { BookingCancellationService } from './booking-cancellation.service.js';
import { ChangeRequestsService } from './change-requests.service.js';
import { ChangeRequestHistoryQuery, CreateChangeRequestBody, MyChangeRequestsQuery, PendingChangeRequestsQuery, ReviewChangeRequestBody, SalonChangeRequestsQuery } from './dto/change-request.dto.js';
import { ChangeRequestReviewService } from './change-request-review.service.js';
import { ChangeRequestExpiryWorker } from './change-request-expiry.worker.js';
import { BookingActionBody, BookingStatusBody, BookingVersionBody } from './dto/booking-transition.dto.js';
import { AvailableSlotsService } from './available-slots.service.js';
import { LegacySlotsQuery, PricePreviewBody, RescheduleSlotsQuery, SlotsBody } from './dto/available-slots.dto.js';
import { RescheduleSlotsService } from './reschedule-slots.service.js';
import { BookingPricingService } from './booking-pricing.js';
import { BookingPolicyReaderService } from './booking-policy-reader.service.js';
import { BookingReaderService } from './booking-reader.service.js';
import { BookingPageQuery, CalendarRangeQuery, MyBookingsQuery, OwnCalendarSummaryQuery, SalonCalendarQuery, SalonQueueQuery } from './dto/booking-read.dto.js';
import { ChangeRequestReaderService } from './change-request-reader.service.js';
class SelfBookingPolicyQuery { @IsUUID() branchId!: string; }
@Controller('bookings')
@UseGuards(ThrottlerGuard)
@Throttle({ default: { ttl: 60000, limit: 30 } })
class BookingsController {
  constructor(private readonly slots: AvailableSlotsService, private readonly pricing: BookingPricingService, private readonly bookings: BookingsService, private readonly transitions: BookingTransitionsService, private readonly cancellation: BookingCancellationService, private readonly changes: ChangeRequestsService, private readonly review: ChangeRequestReviewService, private readonly policies: BookingPolicyReaderService, private readonly reader: BookingReaderService, private readonly requestReader: ChangeRequestReaderService, private readonly reschedule: RescheduleSlotsService) {}
  @Get(':id/reschedule-slots') @RequirePermission('customer.booking')
  @Header('Cache-Control', 'private, no-store') @Header('Vary', 'Authorization')
  rescheduleSlots(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Query() query: RescheduleSlotsQuery) { return this.reschedule.list(req.actor, id, query); }
  @Get('self-booking-policy') @RequirePermission('customer.booking')
  selfPolicy(@Req() req: { actor: Actor }, @Query() query: SelfBookingPolicyQuery) { return this.policies.self(req.actor, query.branchId); }
  @Get('change-requests/mine') @RequirePermission('customer.booking')
  myChangeRequests(@Req() req: { actor: Actor }, @Query() query: MyChangeRequestsQuery) { return this.requestReader.mine(req.actor, query); }
  @Get('change-requests/pending') @RequirePermission('account.self')
  pendingChangeRequests(@Req() req: { actor: Actor }, @Query() query: PendingChangeRequestsQuery) { return this.requestReader.queue(req.actor, { ...query, status: 'PENDING' }); }
  @Get('change-requests') @RequirePermission('account.self')
  changeRequestQueue(@Req() req: { actor: Actor }, @Query() query: SalonChangeRequestsQuery) { return this.requestReader.queue(req.actor, query); }
  @Get('change-requests/:reqId') @RequirePermission('account.self')
  changeRequestDetail(@Req() req: { actor: Actor }, @Param('reqId', ParseUUIDPipe) id: string) { return this.requestReader.detail(req.actor, id); }
  @Get(':id/change-requests') @RequirePermission('account.self')
  changeRequestHistory(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Query() query: ChangeRequestHistoryQuery) { return this.requestReader.history(req.actor, id, query); }
  @Patch('change-requests/:reqId/approve') @RequirePermission('account.self')
  approveChange(@Req() req: { actor: Actor }, @Param('reqId', ParseUUIDPipe) id: string, @Body() body: ReviewChangeRequestBody) { return this.review.approve(req.actor, id, body); }
  @Patch('change-requests/:reqId/reject') @RequirePermission('account.self')
  rejectChange(@Req() req: { actor: Actor }, @Param('reqId', ParseUUIDPipe) id: string, @Body() body: ReviewChangeRequestBody) { return this.review.reject(req.actor, id, body); }
  @Post(':id/change-requests') @RequirePermission('customer.booking')
  createChange(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Headers('idempotency-key') key: string | undefined, @Body() body: CreateChangeRequestBody) { return this.changes.create(req.actor, id, key, body); }
  @Post(':id/cancel') @HttpCode(200) @RequirePermission('account.self')
  cancel(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Body() body: BookingVersionBody) { return this.cancellation.cancel(req.actor, id, body.expectedVersion, body.reason); }
  @Patch(':id/status') @RequirePermission('account.self')
  status(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Body() body: BookingStatusBody) { return body.status === 'CANCELLED' ? this.cancellation.cancel(req.actor, id, body.expectedVersion, body.reason) : this.transitions.transition(req.actor, id, body.status, body.expectedVersion, body.reason); }
  @Put(':id') @RequirePermission('booking.read', { kind: 'BOOKING', param: 'id' })
  action(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Body() body: BookingActionBody) { return this.transitions.transition(req.actor, id, body.action === 'confirm' ? 'CONFIRMED' : 'REJECTED', body.expectedVersion, body.reason); }
  @Post(':id/checkin') @HttpCode(200) @RequirePermission('booking.checkin', { kind: 'BOOKING', param: 'id' })
  checkin(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Body() body: BookingVersionBody) { return this.transitions.transition(req.actor, id, 'CHECKED_IN', body.expectedVersion, body.reason); }
  @Post(':id/no-show') @HttpCode(200) @RequirePermission('account.self')
  noShow(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Body() body: BookingVersionBody) { return this.transitions.transition(req.actor, id, 'NO_SHOW', body.expectedVersion, body.reason); }
  @Post() @RequirePermission('customer.booking')
  create(@Req() req: { actor: Actor }, @Headers('idempotency-key') key: string | undefined, @Body() body: CreateBookingBody) { return this.bookings.create(req.actor, key, body); }
  @Post('preview-price') @HttpCode(200) @Public()
  previewPrice(@Body() body: PricePreviewBody) { return this.pricing.preview(body); }
  @Get('available-slots') @Public()
  legacySlots(@Query() query: LegacySlotsQuery) { return this.slots.legacy(query); }
  @Post('available-slots') @HttpCode(200) @Public()
  availableSlots(@Body() body: SlotsBody) { return this.slots.list(body); }
  @Get('mine/calendar-summary') @RequirePermission('customer.booking')
  ownCalendarSummary(@Req() req: { actor: Actor }, @Query() query: OwnCalendarSummaryQuery) { return this.reader.ownCalendarSummary(req.actor, query); }
  @Get(['my-appointments', 'mine']) @RequirePermission('customer.booking')
  myAppointments(@Req() req: { actor: Actor }, @Query() query: MyBookingsQuery) { return this.reader.mine(req.actor, query); }
  @Get() @RequirePermission('account.self')
  calendar(@Req() req: { actor: Actor }, @Query() query: SalonCalendarQuery) { return this.reader.calendar(req.actor, query.branchId, query); }
  @Get('by-branch/:branchId') @RequirePermission('account.self')
  branchCalendar(@Req() req: { actor: Actor }, @Param('branchId', ParseUUIDPipe) id: string, @Query() query: CalendarRangeQuery) { return this.reader.calendar(req.actor, id, query); }
  @Get('salon-queue') @RequirePermission('account.self')
  salonQueue(@Req() req: { actor: Actor }, @Query() query: SalonQueueQuery) { return this.reader.queue(req.actor, query); }
  @Get(':id/history') @RequirePermission('account.self')
  history(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Query() query: BookingPageQuery) { return this.reader.history(req.actor, id, query); }
  @Get(':id') @RequirePermission('account.self')
  detail(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string) { return this.reader.detail(req.actor, id); }
}
@Module({ controllers: [BookingsController], exports: [AvailableSlotsService, BookingsService, BookingPricingService], providers: [AvailableSlotsService, BookingPricingService, BookingsService, PendingExpiryWorker, BookingTransitionsService, BookingCancellationService, ChangeRequestsService, ChangeRequestReviewService, ChangeRequestExpiryWorker, BookingPolicyReaderService, BookingReaderService, ChangeRequestReaderService, RescheduleSlotsService] })
  export class BookingsModule {}
