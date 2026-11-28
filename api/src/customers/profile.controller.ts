import { Body, Controller, Get, Module, Patch, Query, Req } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsEnum, IsISO8601, IsOptional, IsString, IsUUID, Length, Matches, ValidateIf } from 'class-validator';
import { RequirePermission } from '../common/permissions.js';
import { Actor } from '../common/tenant-scope.js';
import { BookingStatus } from '../generated/prisma/client.js';
import { ProfileService } from './profile.service.js';
class ProfileBody {
  @ValidateIf((_o: unknown, v: unknown) => v !== undefined) @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value) @IsString() @Length(2, 120) fullName?: string;
  @IsOptional() @Matches(/^\+?[0-9]{8,15}$/) phone?: string | null;
  @IsOptional() @IsString() @Length(0, 500) address?: string | null;
  @IsOptional() @IsISO8601({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}$/) dateOfBirth?: string | null;
  @IsOptional() @IsUUID() avatarMediaId?: string | null;
}
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
class StatsQuery {
  @IsOptional() @IsISO8601({ strict: true, strictSeparator: true }) @Matches(INSTANT) from?: string;
  @IsOptional() @IsISO8601({ strict: true, strictSeparator: true }) @Matches(INSTANT) to?: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsEnum(BookingStatus) status?: BookingStatus;
}
@Controller('users')
class ProfileController {
  constructor(private readonly profile: ProfileService) {}
  @Get(['me', 'me/profile']) @RequirePermission('account.self')
  get(@Req() req: { actor: Actor }) { return this.profile.get(req.actor); }
  @Patch(['me', 'me/profile']) @RequirePermission('account.self')
  update(@Req() req: { actor: Actor }, @Body() body: ProfileBody) { return this.profile.update(req.actor, body); }
  @Get('me/booking-stats') @RequirePermission('customer.profile')
  stats(@Req() req: { actor: Actor }, @Query() query: StatsQuery) { return this.profile.stats(req.actor, query); }
}
@Module({ controllers: [ProfileController], providers: [ProfileService] })
export class ProfileModule {}
