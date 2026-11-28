import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min, ValidateIf } from 'class-validator';
const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;
export const MONEY = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/;
export class CreateService {
  @Transform(trim) @IsString() @Length(1, 160) name!: string;
  @IsOptional() @IsString() @Length(0, 4000) description?: string | null;
  @IsUUID() categoryId!: string;
  @IsString() @Matches(MONEY) price!: string;
  @IsInt() @Min(1) @Max(2147483647) durationMinutes!: number;
  @ValidateIf((_o: unknown, v: unknown) => v !== undefined) @IsIn(['ACTIVE', 'INACTIVE']) status?: 'ACTIVE' | 'INACTIVE';
  @ValidateIf((_o: unknown, v: unknown) => v !== undefined) @IsBoolean() isBookable?: boolean;
}
export class PatchService {
  @ValidateIf((_o: unknown, v: unknown) => v !== undefined) @Transform(trim) @IsString() @Length(1, 160) name?: string;
  @IsOptional() @IsString() @Length(0, 4000) description?: string | null;
  @ValidateIf((_o: unknown, v: unknown) => v !== undefined) @IsUUID() categoryId?: string;
  @ValidateIf((_o: unknown, v: unknown) => v !== undefined) @IsString() @Matches(MONEY) price?: string;
  @ValidateIf((_o: unknown, v: unknown) => v !== undefined) @IsInt() @Min(1) @Max(2147483647) durationMinutes?: number;
  @ValidateIf((_o: unknown, v: unknown) => v !== undefined) @IsIn(['ACTIVE', 'INACTIVE']) status?: 'ACTIVE' | 'INACTIVE';
  @ValidateIf((_o: unknown, v: unknown) => v !== undefined) @IsBoolean() isBookable?: boolean;
}
export class ServiceQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 160) search?: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsUUID() businessId?: string;
  @IsOptional() @IsUUID() categoryId?: string;
  @IsOptional() @IsUUID() districtId?: string;
  @IsOptional() @IsUUID() wardId?: string;
  @IsOptional() @IsString() @Matches(MONEY) minPrice?: string;
  @IsOptional() @IsString() @Matches(MONEY) maxPrice?: string;
  @IsOptional() @IsIn(['name', 'price-asc', 'price-desc']) sort: 'name' | 'price-asc' | 'price-desc' = 'name';
}
