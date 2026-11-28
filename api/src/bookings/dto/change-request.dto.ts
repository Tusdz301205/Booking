import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { BookingPageQuery } from './booking-read.dto.js';
export class CreateChangeRequestBody {
  @IsOptional() @IsBoolean() allowLateReschedule?: boolean;
  @IsIn(['RESCHEDULE', 'CANCEL']) requestType!: 'RESCHEDULE' | 'CANCEL';
  @IsInt() @Min(0) @Max(2147483646) expectedBookingVersion!: number;
  @IsString() @MaxLength(1000) reason!: string;
  @IsOptional() @IsString() @MaxLength(40) proposedStartAt?: string;
  @IsOptional() @IsUUID() proposedStaffId?: string;
}
export class ReviewChangeRequestBody {
  @IsOptional() @IsBoolean() approveLateReschedule?: boolean;
  @IsInt() @Min(0) @Max(2147483646) expectedVersion!: number;
  @IsInt() @Min(0) @Max(2147483646) expectedBookingVersion!: number;
  @IsOptional() @IsString() @MaxLength(1000) reviewNote?: string;
}
export type RequestStatusFilter = 'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED';
export class ChangeRequestHistoryQuery extends BookingPageQuery {
  @IsOptional() @IsIn(['ALL', 'PENDING', 'APPROVED', 'REJECTED', 'EXPIRED']) status: RequestStatusFilter = 'ALL';
  @IsOptional() @IsIn(['RESCHEDULE', 'CANCEL']) requestType?: 'RESCHEDULE' | 'CANCEL';
}
export class MyChangeRequestsQuery extends ChangeRequestHistoryQuery {
  @IsOptional() @IsUUID() bookingId?: string;
  @IsOptional() @IsUUID() branchId?: string;
}
export class SalonChangeRequestsQuery extends ChangeRequestHistoryQuery {
  @IsUUID() branchId!: string;
  @IsOptional() @IsUUID() bookingId?: string;
  status: RequestStatusFilter = 'PENDING';
}
export class PendingChangeRequestsQuery extends BookingPageQuery {
  @IsUUID() branchId!: string;
  @IsOptional() @IsUUID() bookingId?: string;
  @IsOptional() @IsIn(['RESCHEDULE', 'CANCEL']) requestType?: 'RESCHEDULE' | 'CANCEL';
}
