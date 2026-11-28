import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
export class ChatListQuery {
  @Type(() => Number) @IsInt() @Min(1) @Max(100000) page = 1;
  @Type(() => Number) @IsInt() @Min(1) @Max(50) limit = 20;
  @IsOptional() @IsUUID() businessId?: string;
  @IsOptional() @IsUUID() branchId?: string;
}
export class ChatMessagesQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) after?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) before?: number;
}
export class OpenChatBody { @IsUUID() bookingId!: string; }
export class SendChatBody {
  @IsUUID() clientMessageId!: string;
  @IsOptional() @IsString() @MaxLength(4000) body?: string;
  @IsOptional() @IsUUID() attachmentId?: string;
  @IsOptional() @IsUUID() bookingId?: string;
}
export class ReadChatBody { @Type(() => Number) @IsInt() @Min(0) sequence!: number; }
