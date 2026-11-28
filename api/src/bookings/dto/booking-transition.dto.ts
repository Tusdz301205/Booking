import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { SalonTransition } from '../booking-state.js';
export class BookingVersionBody {
  @IsInt() @Min(0) @Max(2147483646) expectedVersion!: number;
  @IsOptional() @IsString() @MaxLength(1000) reason?: string;
}
export class BookingStatusBody extends BookingVersionBody {
  @IsIn(['CONFIRMED', 'REJECTED', 'CHECKED_IN', 'COMPLETED', 'CANCELLED', 'NO_SHOW']) status!: SalonTransition | 'CANCELLED' | 'NO_SHOW';
}
export class BookingActionBody extends BookingVersionBody {
  @IsIn(['confirm', 'reject']) action!: 'confirm' | 'reject';
}
