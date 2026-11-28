import { Type } from 'class-transformer';
import { IsIn, IsInt, IsISO8601, IsOptional, IsUUID, Matches, Max, Min } from 'class-validator';
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
export class OwnerReportQuery {
  @IsUUID() businessId!: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsISO8601({ strict: true, strictSeparator: true }) @Matches(INSTANT) from!: string;
  @IsISO8601({ strict: true, strictSeparator: true }) @Matches(INSTANT) to!: string;
  @IsOptional() @IsIn(['day', 'week', 'month']) period: 'day' | 'week' | 'month' = 'day';
}
export class OwnerRankingQuery extends OwnerReportQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
}
export enum RankingKind { SERVICE = 'services', STAFF = 'staff', COMBO = 'combos' }
