import { Type } from 'class-transformer';
import { IsEnum, IsIn, IsInt, IsISO8601, IsOptional, IsUUID, Matches, Max, Min } from 'class-validator';
import { BookingStatus } from '../../generated/prisma/client.js';
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
export class BookingPageQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
}
export class MyBookingsQuery extends BookingPageQuery {
  @IsOptional() @IsIn(['upcoming', 'overdue', 'completed', 'cancelled', 'all']) tab: 'upcoming' | 'overdue' | 'completed' | 'cancelled' | 'all' = 'upcoming';
  @IsOptional() @IsEnum(BookingStatus) status?: BookingStatus;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsIn(['true', 'false']) futureOnly?: 'true' | 'false';
  @IsOptional() @IsISO8601({ strict: true, strictSeparator: true }) @Matches(INSTANT) from?: string;
  @IsOptional() @IsISO8601({ strict: true, strictSeparator: true }) @Matches(INSTANT) to?: string;
}
export class CalendarRangeQuery extends BookingPageQuery {
  @IsISO8601({ strict: true, strictSeparator: true }) @Matches(INSTANT) from!: string;
  @IsISO8601({ strict: true, strictSeparator: true }) @Matches(INSTANT) to!: string;
  @IsOptional() @IsEnum(BookingStatus) status?: BookingStatus;
  @IsOptional() @IsUUID() staffId?: string;
}
export class OwnCalendarSummaryQuery {
  @IsISO8601({ strict: true, strictSeparator: true }) @Matches(INSTANT) from!: string;
  @IsISO8601({ strict: true, strictSeparator: true }) @Matches(INSTANT) to!: string;
  @IsOptional() @IsUUID() branchId?: string;
}
export class SalonCalendarQuery extends CalendarRangeQuery { @IsUUID() branchId!: string; }
export class SalonQueueQuery extends BookingPageQuery {
  @IsUUID() branchId!: string;
  @IsOptional() @IsIn(['PENDING', 'CONFIRMED', 'CHECKED_IN']) status?: 'PENDING' | 'CONFIRMED' | 'CHECKED_IN';
  @IsOptional() @IsUUID() staffId?: string;
}
