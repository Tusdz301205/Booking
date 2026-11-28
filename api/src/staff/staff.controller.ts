import { Body, Controller, Delete, Get, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateIf } from 'class-validator';
import { Public, RequirePermission } from '../common/permissions.js';
import { Actor } from '../common/tenant-scope.js';
import { StaffService } from './staff.service.js';
import { StaffServicesService } from './staff-services.service.js';
import { StaffHoursService } from './staff-hours.service.js';
import { StaffWeek } from './dto/staff-hours.dto.js';
import { StaffTimeOffService } from './staff-time-off.service.js';
import { TimeOffBody, TimeOffQuery } from './dto/staff-time-off.dto.js';
const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;
class CreateStaff {
  @Transform(trim) @IsString() @Length(1, 160) name!: string;
  @IsOptional() @IsString() @Length(0, 4000) bio?: string | null;
  @ValidateIf((_o: unknown, v: unknown) => v !== undefined) @IsIn(['ACTIVE', 'INACTIVE']) status?: 'ACTIVE' | 'INACTIVE';
  @ValidateIf((_o: unknown, v: unknown) => v !== undefined) @IsBoolean() isBookable?: boolean;
  @ValidateIf((_o: unknown, v: unknown) => v !== undefined) @IsBoolean() publicVisible?: boolean;
}
class PatchStaff {
  @ValidateIf((_o: unknown, v: unknown) => v !== undefined) @Transform(trim) @IsString() @Length(1, 160) name?: string;
  @IsOptional() @IsString() @Length(0, 4000) bio?: string | null;
  @ValidateIf((_o: unknown, v: unknown) => v !== undefined) @IsIn(['ACTIVE', 'INACTIVE']) status?: 'ACTIVE' | 'INACTIVE';
  @ValidateIf((_o: unknown, v: unknown) => v !== undefined) @IsBoolean() isBookable?: boolean;
  @ValidateIf((_o: unknown, v: unknown) => v !== undefined) @IsBoolean() publicVisible?: boolean;
}
class PageQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
}
class StaffQuery extends PageQuery {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 160) search?: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsUUID() serviceId?: string;
}
class EmptyBody {}
@Controller('staff')
class StaffController {
  constructor(private readonly staff: StaffService, private readonly qualifications: StaffServicesService, private readonly hours: StaffHoursService, private readonly timeOff: StaffTimeOffService) {}
  @Get(':id/time-off') @Public()
  timeOffPublic(@Param('id', ParseUUIDPipe) id: string, @Query() query: TimeOffQuery) { return this.timeOff.list(id, query); }
  @Get(':id/time-off/manage') @RequirePermission('branch.read', { kind: 'STAFF', param: 'id' })
  timeOffPrivate(@Param('id', ParseUUIDPipe) id: string, @Query() query: TimeOffQuery) { return this.timeOff.list(id, query, true); }
  @Post(':id/time-off') @RequirePermission('staff.manage', { kind: 'STAFF', param: 'id' })
  timeOffCreate(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Body() body: TimeOffBody) { return this.timeOff.write(req.actor, id, body); }
  @Put(':id/time-off/:offId') @RequirePermission('staff.manage', { kind: 'STAFF', param: 'id' })
  timeOffUpdate(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Param('offId', ParseUUIDPipe) offId: string, @Body() body: TimeOffBody) { return this.timeOff.write(req.actor, id, body, offId); }
  @Delete(':id/time-off/:offId') @RequirePermission('staff.manage', { kind: 'STAFF', param: 'id' })
  timeOffDelete(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Param('offId', ParseUUIDPipe) offId: string) { return this.timeOff.write(req.actor, id, undefined, offId); }
  @Get(':id/working-hours') @Public()
  hoursPublic(@Param('id', ParseUUIDPipe) id: string) { return this.hours.get(id); }
  @Get(':id/working-hours/manage') @RequirePermission('branch.read', { kind: 'STAFF', param: 'id' })
  hoursPrivate(@Param('id', ParseUUIDPipe) id: string) { return this.hours.get(id, true); }
  @Put(':id/working-hours') @RequirePermission('staff.manage', { kind: 'STAFF', param: 'id' })
  hoursReplace(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Body() body: StaffWeek) { return this.hours.replace(req.actor, id, body); }
  @Get(':id/services') @Public()
  servicesPublic(@Param('id', ParseUUIDPipe) id: string, @Query() query: PageQuery) { return this.qualifications.list(id, query.page, query.limit); }
  @Get(':id/services/manage') @RequirePermission('branch.read', { kind: 'STAFF', param: 'id' })
  servicesPrivate(@Param('id', ParseUUIDPipe) id: string, @Query() query: PageQuery) { return this.qualifications.list(id, query.page, query.limit, true); }
  @Put(':id/services/:serviceId') @RequirePermission('staff.manage', { kind: 'STAFF', param: 'id' })
  assign(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Param('serviceId', ParseUUIDPipe) serviceId: string, @Body() _body: EmptyBody) { return this.qualifications.set(req.actor, id, serviceId, true); }
  @Delete(':id/services/:serviceId') @RequirePermission('staff.manage', { kind: 'STAFF', param: 'id' })
  unassign(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Param('serviceId', ParseUUIDPipe) serviceId: string) { return this.qualifications.set(req.actor, id, serviceId, false); }
  @Get() @Public()
  list(@Query() query: StaffQuery) { return this.staff.list(query); }
  @Post('branch/:branchId') @RequirePermission('staff.manage', { kind: 'BRANCH', param: 'branchId' })
  create(@Req() req: { actor: Actor }, @Param('branchId', ParseUUIDPipe) branchId: string, @Body() body: CreateStaff) { return this.staff.write(req.actor, body, branchId); }
  @Get('branch/:branchId/manage') @RequirePermission('branch.read', { kind: 'BRANCH', param: 'branchId' })
  privateList(@Param('branchId', ParseUUIDPipe) branchId: string, @Query() query: StaffQuery) { return this.staff.list(query, branchId); }
  @Get(':id/manage') @RequirePermission('branch.read', { kind: 'STAFF', param: 'id' })
  privateGet(@Param('id', ParseUUIDPipe) id: string) { return this.staff.get(id, true); }
  @Get(':id') @Public()
  get(@Param('id', new ParseUUIDPipe({ exceptionFactory: () => new NotFoundException('Staff resource not found') })) id: string) { return this.staff.get(id); }
  @Patch(':id') @RequirePermission('staff.manage', { kind: 'STAFF', param: 'id' })
  update(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Body() body: PatchStaff) { return this.staff.write(req.actor, body, undefined, id); }
  @Delete(':id') @RequirePermission('staff.manage', { kind: 'STAFF', param: 'id' })
  remove(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string) { return this.staff.write(req.actor, {}, undefined, id, true); }
}
@Module({ controllers: [StaffController], providers: [StaffService, StaffServicesService, StaffHoursService, StaffTimeOffService] })
export class StaffModule {}
