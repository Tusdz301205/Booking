import { IsIn, IsString, IsUUID, Length, Matches } from 'class-validator';
export class RegisterPushDevice {
  @IsUUID() installationId!: string;
  @IsIn(['android']) platform!: 'android';
  @IsString() @Length(32, 4096) @Matches(/^[A-Za-z0-9_:.-]+$/) token!: string;
}
