import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min, ValidateIf, ValidateNested } from 'class-validator';
import { MONEY } from '../../services/dto/services.dto.js';
const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;
export class ComboMember {
  @IsUUID() serviceId!: string;
  @IsOptional() @IsUUID() variantId?: string | null;
  @IsInt() @Min(1) @Max(100) quantity!: number;
  @IsInt() @Min(0) @Max(99) sortOrder!: number;
}
export class CreateCombo {
  @Transform(trim) @IsString() @Length(1, 160) name!: string;
  @IsOptional() @IsString() @Length(0, 4000) description?: string | null;
  @IsString() @Matches(MONEY) price!: string;
  @ValidateIf((_o: unknown, v: unknown) => v !== undefined) @IsBoolean() active?: boolean;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => ComboMember) members!: ComboMember[];
}
export class PatchCombo {
  @ValidateIf((_o: unknown, v: unknown) => v !== undefined) @Transform(trim) @IsString() @Length(1, 160) name?: string;
  @IsOptional() @IsString() @Length(0, 4000) description?: string | null;
  @ValidateIf((_o: unknown, v: unknown) => v !== undefined) @IsString() @Matches(MONEY) price?: string;
  @ValidateIf((_o: unknown, v: unknown) => v !== undefined) @IsBoolean() active?: boolean;
  @ValidateIf((_o: unknown, v: unknown) => v !== undefined) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => ComboMember) members?: ComboMember[];
}
export class ComboQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 160) search?: string;
}
