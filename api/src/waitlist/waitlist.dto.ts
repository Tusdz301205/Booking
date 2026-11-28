import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsInt, IsISO8601, IsObject, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';
export class JoinWaitlistBody {
  @IsUUID() branchId!: string;
  @IsISO8601({ strict: true }) @Matches(/^(?!0000)\d{4}-\d{2}-\d{2}$/) date!: string;
  @IsInt() @Min(0) @Max(1439) fromMinute!: number;
  @IsInt() @Min(1) @Max(1440) toMinute!: number;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) selections!: unknown[];
}
export class WaitlistPageQuery {
  @IsOptional() @Transform(({ value }) => /^\d+$/.test(value) ? Number(value) : value) @IsInt() @Min(1) @Max(10000) page = 1;
  @IsOptional() @Transform(({ value }) => /^\d+$/.test(value) ? Number(value) : value) @IsInt() @Min(1) @Max(50) limit = 10;
}
export class AcceptWaitlistBody {
  @IsOptional() @IsString() @Matches(/^[a-f0-9]{64}$/) bookingQuote?: string;
  @IsObject() contact!: Record<string, unknown>;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
  @IsOptional() @IsString() @Matches(/^[a-f0-9]{64}$/) depositQuote?: string;
  @IsOptional() @IsString() @MaxLength(32) promotionCode?: string;
  @IsOptional() @IsBoolean() violationAcknowledged?: boolean;
}
