import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, MaxLength, Max, Min } from 'class-validator';
export class PublicPromotionQuery {
  @IsOptional() @Transform(({value}) => value === 'true' ? true : value === 'false' ? false : value) @IsBoolean() includeCodes?: boolean;
  @IsOptional() @IsString() @MaxLength(160) search?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
}
