import { Body, Controller, Get, HttpCode, Module, Post, Req, UseGuards } from '@nestjs/common';
import { IsString, Length } from 'class-validator';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { AuthModule } from '../auth/auth.controller.js';
import { RequirePermission } from '../common/permissions.js';
import { Actor } from '../common/tenant-scope.js';
import { AccountDeletionService } from './account-deletion.service.js';
class DeleteAccountBody { @IsString() @Length(1, 128) currentPassword!: string; }
class EmptyBody {}
@Controller('users/me/deletion-request')
@RequirePermission('account.self')
@UseGuards(ThrottlerGuard)
@Throttle({ default: { limit: 60, ttl: 60000 } })
class AccountDeletionController {
  constructor(private readonly service: AccountDeletionService) {}
  @Get() status(@Req() r: { actor: Actor }) { return this.service.status(r.actor); }
  @Post() @HttpCode(200) @Throttle({ default: { limit: 5, ttl: 60000 } }) request(@Req() r: { actor: Actor }, @Body() b: DeleteAccountBody) { return this.service.request(r.actor, b.currentPassword); }
  @Post('cancel') @HttpCode(200) cancel(@Req() r: { actor: Actor }, @Body() _b: EmptyBody) { return this.service.cancel(r.actor); }
}
@Controller('admin/account-deletion-requests')
@RequirePermission('admin.accounts')
class AdminAccountDeletionController {
  constructor(private readonly service: AccountDeletionService) {}
  @Get() list(@Req() r: { actor: Actor }) { return this.service.admin(r.actor); }
}
@Module({ imports: [AuthModule], controllers: [AccountDeletionController, AdminAccountDeletionController], providers: [AccountDeletionService] })
export class AccountDeletionModule {}
