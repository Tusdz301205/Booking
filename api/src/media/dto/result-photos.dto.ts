import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsISO8601, IsObject, IsString, IsUUID, Length, Matches, ValidateIf, ValidateNested } from 'class-validator';
import { GalleryQuery } from './gallery.dto.js';
const text = ({ value }: { value: unknown }) => typeof value === 'string' ? value.normalize('NFC').trim() : value;
const optional = (_o: unknown, value: unknown) => value !== undefined;
export class CreateResultPhoto {
  @IsUUID() serviceId!: string;
  @IsUUID() mediaId!: string;
  @ValidateIf(optional) @IsUUID() bookingId?: string;
  @ValidateIf(optional) @IsUUID() bookingServiceId?: string;
  @ValidateIf(optional) @Transform(text) @IsString() @Length(1, 1000) consentSubjectReference?: string;
  @ValidateIf(optional) @IsUUID() proofMediaId?: string;
}
export class CaptureResultConsent {
  @IsISO8601({ strict: true, strictSeparator: true }) @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/) capturedAt!: string;
  @Transform(text) @IsString() @Length(1, 1000) source!: string;
  @Transform(text) @IsString() @Length(1, 120) version!: string;
}
export class ResultPhotoQuery extends GalleryQuery { @IsUUID() serviceId!: string; }
export class ResultPhotoVersion {
  @IsISO8601({ strict: true, strictSeparator: true }) @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/) expectedUpdatedAt!: string;
}
export class ResultPhotoRevision extends ResultPhotoVersion { @IsUUID() id!: string; }
export class PublishResultPhotos {
  @IsUUID() mediaId!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @IsObject({ each: true }) @ValidateNested({ each: true }) @Type(() => ResultPhotoRevision) photos!: ResultPhotoRevision[];
}
