import { IsISO8601, IsString, IsUUID, Matches } from 'class-validator';
export class AttachDocument {
  @IsUUID() mediaId!: string;
  @IsString() @Matches(/^[A-Z][A-Z0-9_]{1,59}$/) documentType!: string;
}
export class ReplaceDocument {
  @IsUUID() mediaId!: string;
  @IsISO8601({ strict: true, strictSeparator: true }) @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/) expectedUpdatedAt!: string;
}
