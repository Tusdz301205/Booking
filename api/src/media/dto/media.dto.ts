import { IsIn, IsOptional, IsUUID } from 'class-validator';
import type { UploadPurpose } from '../media-content.js';
export class UploadMediaBody {
  @IsIn(['PROMOTIONAL', 'RESULT', 'LEGAL_DOCUMENT', 'CONSENT_PROOF', 'AVATAR']) purpose!: UploadPurpose;
  @IsOptional() @IsUUID() businessId?: string | null;
  @IsOptional() @IsUUID() branchId?: string | null;
}
