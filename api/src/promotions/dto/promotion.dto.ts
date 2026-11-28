import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDefined, IsIn, IsInt, IsObject, IsOptional, IsString, IsUUID, Length, Matches, Max, Min, ValidateIf, ValidateNested } from 'class-validator';
import { MONEY } from '../../services/dto/services.dto.js';
const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;
const present = (_o: unknown, value: unknown) => value !== undefined;
export class PromotionTargetsDto {
  @IsIn(['ALL', 'SELECTED']) targetMode!: 'ALL' | 'SELECTED';
  @ValidateIf(present) @IsArray() @ArrayMaxSize(100) @IsUUID(undefined, { each: true }) serviceIds?: string[];
  @ValidateIf(present) @IsArray() @ArrayMaxSize(100) @IsUUID(undefined, { each: true }) comboIds?: string[];
}
export class CreatePromotion {
  @ValidateIf(present) @Transform(({value}) => typeof value === 'string' ? value.trim().toUpperCase() : value) @IsString() @Matches(/^[A-Z0-9][A-Z0-9_-]{2,31}$/) code?: string;
  @IsUUID() businessId!: string;
  @IsOptional() @IsUUID() branchId?: string | null;
  @Transform(trim) @IsString() @Length(1, 160) name!: string;
  @IsIn(['FIXED', 'PERCENT']) type!: 'FIXED' | 'PERCENT';
  @IsString() @Matches(MONEY) value!: string;
  @IsString() @Length(20, 40) startsAt!: string;
  @IsString() @Length(20, 40) endsAt!: string;
  @ValidateIf(present) @IsBoolean() active?: boolean;
  @ValidateIf(present) @IsBoolean() autoApply?: boolean;
  @IsDefined() @ValidateNested() @Type(() => PromotionTargetsDto) targets!: PromotionTargetsDto;
}
export class PatchPromotion {
  @ValidateIf((_o, value) => value !== undefined && value !== null) @Transform(({value}) => typeof value === 'string' ? value.trim().toUpperCase() : value) @IsString() @Matches(/^[A-Z0-9][A-Z0-9_-]{2,31}$/) code?: string | null;
  @ValidateIf(present) @IsDefined() @IsObject() @ValidateNested() @Type(() => PromotionTargetsDto) targets?: PromotionTargetsDto;
  @ValidateIf(present) @Transform(trim) @IsString() @Length(1, 160) name?: string;
  @ValidateIf(present) @IsIn(['FIXED', 'PERCENT']) type?: 'FIXED' | 'PERCENT';
  @ValidateIf(present) @IsString() @Matches(MONEY) value?: string;
  @ValidateIf(present) @IsString() @Length(20, 40) startsAt?: string;
  @ValidateIf(present) @IsString() @Length(20, 40) endsAt?: string;
  @ValidateIf(present) @IsBoolean() active?: boolean;
  @ValidateIf(present) @IsBoolean() autoApply?: boolean;
}
export class PromotionQuery {
  @IsUUID() businessId!: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsIn(['ALL', 'ACTIVE', 'INACTIVE']) status: 'ALL' | 'ACTIVE' | 'INACTIVE' = 'ALL';
  @IsOptional() @Transform(trim) @IsString() @Length(1, 160) search?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
}
