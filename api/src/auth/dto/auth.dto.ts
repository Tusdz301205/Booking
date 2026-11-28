import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsOptional, IsString, IsUUID, Length, Matches, MaxLength } from 'class-validator';

export class RegisterCustomerDto {
  @IsOptional()
  @IsIn(['CUSTOMER','BUSINESS_OWNER'])
  accountType?: 'CUSTOMER'|'BUSINESS_OWNER';

  @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.trim().toLowerCase() : value)
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @Length(10, 128)
  password!: string;

  @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @Length(2, 120)
  fullName!: string;
}

export class LoginDto {
  @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.trim().toLowerCase() : value)
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @Length(1, 128)
  password!: string;

  @IsOptional()
  @IsIn(['CUSTOMER', 'SALON', 'PLATFORM'])
  workspace?: 'CUSTOMER' | 'SALON' | 'PLATFORM';

  @IsOptional()
  @IsUUID()
  businessId?: string;

  @IsOptional()
  @IsUUID()
  branchId?: string;

  @IsOptional()
  @IsIn(['BODY'])
  refreshTokenTransport?: 'BODY';
}

export class RefreshDto {
  @IsOptional()
  @IsString()
  @Length(1, 512)
  refreshToken?: string;

  @IsOptional()
  @IsIn(['BODY'])
  refreshTokenTransport?: 'BODY';
}

export class SessionContextQuery {
  @IsOptional()
  @IsIn(['CUSTOMER','SALON','PLATFORM'])
  workspace?: 'CUSTOMER'|'SALON'|'PLATFORM';
}

export class ForgotPasswordDto {
  @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.trim().toLowerCase() : value)
  @IsEmail()
  @MaxLength(254)
  email!: string;
}

export class ResetPasswordDto {
  @IsString()
  @Matches(/^[a-f0-9]{64}$/)
  token!: string;

  @IsString()
  @Length(10, 128)
  newPassword!: string;
}

export class ChangePasswordDto {
  @IsString()
  @Length(1,128)
  currentPassword!: string;

  @IsString()
  @Length(10,128)
  newPassword!: string;
}

export class GoogleSignInDto {
  @IsString()
  @Length(100, 10000)
  credential!: string;

  @IsOptional()
  @IsIn(['CUSTOMER', 'BUSINESS_OWNER'])
  accountType?: 'CUSTOMER' | 'BUSINESS_OWNER';
}

export class VerifyRecoveryCodeDto {
  @IsUUID()
  requestId!: string;

  @IsString()
  @Matches(/^\d{6}$/)
  code!: string;
}

export class ResetPasswordCodeDto extends VerifyRecoveryCodeDto {
  @IsString()
  @Length(10, 128)
  newPassword!: string;
}

export class VerifyRegistrationDto {
  @IsUUID() requestId!: string;
  @IsString() @Matches(/^\d{6}$/) code!: string;
}
