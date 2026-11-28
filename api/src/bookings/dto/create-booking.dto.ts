import { IsBoolean, IsObject, IsOptional, IsString, MaxLength, ValidateIf } from 'class-validator';
import { PricePreviewBody } from './available-slots.dto.js';
export class CreateBookingBody extends PricePreviewBody {
  @IsOptional() @IsString() @MaxLength(64) bookingQuote?: string;
  @IsOptional() @IsString() @MaxLength(64) depositQuote?: string;
  @IsString() @MaxLength(40) startAt!: string;
  @IsObject() contact!: Record<string, unknown>;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
  @ValidateIf((_o: unknown, value: unknown) => value !== undefined) @IsBoolean() violationAcknowledged?: boolean;
}
