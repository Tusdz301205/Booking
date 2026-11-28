import { AddressFieldsDto } from '../locations/addresskit.js';
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { Actor } from '../common/tenant-scope.js';
import { RequirePermission } from '../common/permissions.js';
import { BranchChangesService } from './branch-changes.service.js';
const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;
class PageQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
}
class QueueQuery extends PageQuery { @IsOptional() @IsIn(['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN']) status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN' = 'PENDING'; }
class ChangeBody extends AddressFieldsDto {
  @Transform(trim) @IsString() @Length(3, 500) address!: string;
  @ValidateIf((_o, value) => value !== undefined && value !== null) @IsUUID() wardId?: string | null;
  @ValidateIf((_o, value) => value !== undefined && value !== null) @IsUUID() districtId?: string | null;
  @IsIn(['BUSINESS_LOCATION', 'ENTERPRISE_BRANCH', 'EXISTING_REGISTERED_ADDRESS']) registrationType!: 'BUSINESS_LOCATION' | 'ENTERPRISE_BRANCH' | 'EXISTING_REGISTERED_ADDRESS';
  @IsUUID() mediaId!: string;
  @ValidateIf((_o, value) => value !== undefined) @Transform(trim) @IsString() @MaxLength(1000) reason?: string;
}
class VersionBody { @IsInt() @Min(0) @Max(2147483646) expectedVersion!: number; }
class ReviewBody extends VersionBody {
  @IsIn(['APPROVE', 'REJECT']) decision!: 'APPROVE' | 'REJECT';
  @ValidateIf((_o, value) => value !== undefined) @Transform(trim) @IsString() @MaxLength(1000) note?: string;
}
@Controller('branches/:id/change-requests')
@RequirePermission('branch.manage', { kind: 'BRANCH', param: 'id' })
export class BranchChangesController {
  constructor(private readonly changes: BranchChangesService) {}
  @Get() list(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Query() query: PageQuery) { return this.changes.listOwner(req.actor, id, query.page, query.limit); }
  @Post() create(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Body() body: ChangeBody) { return this.changes.create(req.actor, id, body); }
  @Post(':requestId/withdraw') @HttpCode(200)
  withdraw(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Param('requestId', ParseUUIDPipe) requestId: string, @Body() body: VersionBody) { return this.changes.withdraw(req.actor, id, requestId, body.expectedVersion); }
}
@Controller('admin/branch-change-requests')
@RequirePermission('admin.approve')
export class AdminBranchChangesController {
  constructor(private readonly changes: BranchChangesService) {}
  @Get() list(@Req() req: { actor: Actor }, @Query() query: QueueQuery) { return this.changes.listAdmin(req.actor, query.status, query.page, query.limit); }
  @Get(':id') detail(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string) { return this.changes.detailAdmin(req.actor, id); }
  @Post(':id/review') @HttpCode(200)
  review(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Body() body: ReviewBody) { return this.changes.review(req.actor, id, body); }
}
