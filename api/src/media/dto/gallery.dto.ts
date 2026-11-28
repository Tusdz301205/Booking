import { Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';
export enum GalleryKind { BUSINESS = 'business', BRANCH = 'branch', SERVICE = 'service', COMBO = 'combo', STAFF = 'staff' }
export class GalleryLinkBody {
  @IsBoolean() active = false;
  @IsInt() @Min(0) @Max(100000) sortOrder = 0;
}
export class GalleryQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
}
