import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize,ArrayUnique, IsArray, IsInt, IsObject, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';
export class ReviewItemRating {
  @IsUUID() bookingServiceId!: string;
  @IsInt() @Min(1) @Max(5) rating!: number;
  @IsOptional() @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.normalize('NFC').trim() : value) @IsString() @MaxLength(4000) comment?: string | null;
}
export class CreateReview {
  @ValidateIf((_o:unknown,value:unknown)=>value!==undefined) @IsArray() @ArrayMaxSize(5) @ArrayUnique() @IsUUID('all',{each:true}) photoIds?:string[];
  @IsUUID() bookingId!: string;
  @IsInt() @Min(1) @Max(5) rating!: number;
  @IsOptional() @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.normalize('NFC').trim() : value) @IsString() @MaxLength(4000) comment?: string | null;
  @ValidateIf((_o: unknown, value: unknown) => value !== undefined) @IsArray() @ArrayMaxSize(100) @IsObject({ each: true }) @ValidateNested({ each: true }) @Type(() => ReviewItemRating) itemRatings?: ReviewItemRating[];
}
