import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';
import { Transform } from 'class-transformer';
export class RescheduleSlotsQuery {
  @IsISO8601({ strict: true }) @Matches(/^(?!0000)\d{4}-\d{2}-\d{2}$/) date!: string;
  @Transform(({ value }) => typeof value === 'string' && /^(0|[1-9]\d{0,9})$/.test(value) ? Number(value) : value)
  @IsInt() @Min(0) @Max(2147483646) expectedBookingVersion!: number;
}
export class PricePreviewBody {
  @IsOptional() @IsString() @Matches(/^[A-Za-z0-9][A-Za-z0-9_-]{2,31}$/) promotionCode?: string;
  @IsUUID() branchId!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) selections!: unknown[];
}
export class SlotsBody extends PricePreviewBody {
  @IsISO8601({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}$/) date!: string;
}
export class LegacySlotsQuery {
  @IsUUID() branchId!: string;
  @IsISO8601({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}$/) date!: string;
  @IsString() @MaxLength(4000) serviceIds!: string;
  @IsOptional() @IsUUID() staffId?: string;
  @IsOptional() @IsString() @MaxLength(8000) variantSelections?: string;
}
