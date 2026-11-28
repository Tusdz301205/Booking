import { Type } from 'class-transformer';
import { IsInt, IsISO8601, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
// Explicit offset and millisecond precision prevent implicit local-time parsing
// or timestamp rounding at half-open boundaries.
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
export class TimeOffBody {
  @IsISO8601({ strict: true, strictSeparator: true }) @Matches(INSTANT) startsAt!: string;
  @IsISO8601({ strict: true, strictSeparator: true }) @Matches(INSTANT) endsAt!: string;
  @IsOptional() @IsString() @MaxLength(500) reason?: string | null;
}
export class TimeOffQuery {
  @IsISO8601({ strict: true, strictSeparator: true }) @Matches(INSTANT) from!: string;
  @IsISO8601({ strict: true, strictSeparator: true }) @Matches(INSTANT) to!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
}
