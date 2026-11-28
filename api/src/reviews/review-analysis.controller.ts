import { Controller, Get, Header, Module, Query, Req, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsUUID, Matches, Max, Min } from 'class-validator';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Actor } from '../common/tenant-scope.js';
import { RequirePermission } from '../common/permissions.js';
import { BookingReaderService } from '../bookings/booking-reader.service.js';
import { ABSA_ASPECTS, ABSA_SENTIMENTS, type AbsaAspect, type AbsaSentiment } from './absa/absa.contract.js';
import { ABSA_REVIEW_STATUSES, AbsaReadService, type AbsaReviewStatus } from './absa/absa-read.service.js';
import { AbsaModule } from './absa/absa.module.js';

const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export class AbsaSummaryQuery {
  @IsUUID() branchId!: string;
  @IsOptional() @Matches(DATE) from?: string;
  @IsOptional() @Matches(DATE) to?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(5) rating?: number;
  @IsOptional() @IsIn(['PUBLIC', 'PRIVATE']) visibility?: 'PUBLIC' | 'PRIVATE';
}
export class AbsaReviewsQuery extends AbsaSummaryQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit = 10;
  @IsOptional() @IsIn(ABSA_ASPECTS) aspect?: AbsaAspect;
  @IsOptional() @IsIn(ABSA_SENTIMENTS) sentiment?: AbsaSentiment;
  @IsOptional() @IsIn(ABSA_REVIEW_STATUSES) status?: AbsaReviewStatus;
}

/** Owner reads of AI (PhoBERT E1) review analysis. Results come from the database; nothing is inferred per request. */
@Controller('reviews/manage/absa')
@RequirePermission('account.self')
export class ReviewAnalysisController {
  constructor(private readonly absa: AbsaReadService) {}
  @Get('summary')
  @UseGuards(ThrottlerGuard) @Throttle({ default: { ttl: 60000, limit: 60 } })
  @Header('Cache-Control', 'private, no-store') @Header('Vary', 'Authorization')
  summary(@Req() request: { actor: Actor }, @Query() query: AbsaSummaryQuery) { return this.absa.summary(request.actor, query); }

  @Get('reviews')
  @UseGuards(ThrottlerGuard) @Throttle({ default: { ttl: 60000, limit: 120 } })
  @Header('Cache-Control', 'private, no-store') @Header('Vary', 'Authorization')
  reviews(@Req() request: { actor: Actor }, @Query() query: AbsaReviewsQuery) { return this.absa.list(request.actor, query); }
}
@Module({ imports: [AbsaModule], controllers: [ReviewAnalysisController], providers: [AbsaReadService, BookingReaderService] })
export class ReviewAnalysisModule {}
