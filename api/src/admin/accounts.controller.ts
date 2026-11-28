import { Body, Controller, Get, Module, Param, ParseUUIDPipe, Patch, Query, Req } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { Actor } from '../common/tenant-scope.js';
import { RequirePermission } from '../common/permissions.js';
import { AccountsService } from './accounts.service.js';
class AccountQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
  @IsOptional() @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value) @IsString() @Length(1, 120) search?: string;
  @IsOptional() @IsIn(['ACTIVE', 'INACTIVE']) status?: 'ACTIVE' | 'INACTIVE';
}
class AccountStatusBody {
  @IsBoolean() isActive!: boolean;
  @IsDateString({ strict: true }) expectedUpdatedAt!: string;
}
@Controller('admin/users')
@RequirePermission('admin.accounts')
class AccountsController {
  constructor(private readonly accounts: AccountsService) {}
  @Get()
  list(@Query() query: AccountQuery) { return this.accounts.list(query.page, query.limit, query.search, query.status); }
  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) { return this.accounts.get(id); }
  @Patch(':id/status')
  status(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Body() body: AccountStatusBody) { return this.accounts.setStatus(req.actor, id, body.isActive, body.expectedUpdatedAt); }
}
@Module({ controllers: [AccountsController], providers: [AccountsService] })
export class AccountsModule {}
