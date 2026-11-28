import { AddressFieldsDto } from '../locations/addresskit.js';
import { Body, Controller, Delete, Get, Module, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';
import { Public, RequirePermission } from '../common/permissions.js';
import { Actor } from '../common/tenant-scope.js';
import { BranchesService } from './branches.service.js';
import { BranchHoursService } from './branch-hours.service.js';
import { BranchHolidaysService } from './branch-holidays.service.js';
import { BranchPolicyService } from './branch-policy.service.js';
import { BranchChangesService } from './branch-changes.service.js';
import { BranchChangesController, AdminBranchChangesController } from './branch-changes.controller.js';

class PolicyBody {
 @ValidateIf((_o:unknown,v:unknown)=>v!==undefined) @IsInt() @Min(15) @Max(2147483647) leadTimeMinutes?:number;
 @ValidateIf((_o:unknown,v:unknown)=>v!==undefined) @IsInt() @Min(1) @Max(2147483647) bookingHorizonDays?:number;
 @ValidateIf((_o:unknown,v:unknown)=>v!==undefined) @IsInt() @Min(1) @Max(2147483647) pendingHoldMinutes?:number;
 @ValidateIf((_o:unknown,v:unknown)=>v!==undefined) @IsInt() @Min(1) @Max(2147483647) cancellationHours?:number;
 @ValidateIf((_o:unknown,v:unknown)=>v!==undefined) @IsInt() @Min(1) @Max(2147483647) rescheduleHours?:number;
 @ValidateIf((_o:unknown,v:unknown)=>v!==undefined) @IsInt() @Min(0) @Max(2147483647) earlyCheckInMinutes?:number;
 @ValidateIf((_o:unknown,v:unknown)=>v!==undefined) @IsInt() @Min(5) @Max(2147483647) noShowGraceMinutes?:number;
 @ValidateIf((_o:unknown,v:unknown)=>v!==undefined) @IsInt() @Min(0) @Max(2147483647) defaultBufferMinutes?:number;
 @ValidateIf((_o:unknown,v:unknown)=>v!==undefined) @IsInt() @Min(1) @Max(2147483647) maxFutureBookings?:number;
 @ValidateIf((_o:unknown,v:unknown)=>v!==undefined) @IsInt() @Min(1) @Max(2147483647) maxPendingBookings?:number;
 @ValidateIf((_o:unknown,v:unknown)=>v!==undefined) @IsIn(['MANUAL','AUTO']) confirmationMode?:'MANUAL'|'AUTO';
}

class HolidayBody {
 @IsIn(['CLOSED','OVERRIDE']) mode!:'CLOSED'|'OVERRIDE';
 @IsOptional() @Matches(/^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/) openTime?:string;
 @IsOptional() @Matches(/^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/) closeTime?:string;
 @IsOptional() @IsString() @MaxLength(500) reason?:string;
}
class HolidayQuery {
 @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?:string;
 @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?:string;
}
class SubmitBody { @IsOptional() @IsBoolean() confirmed?:boolean; }

class WorkingDay {
 @IsInt() @Min(0) @Max(6) dayOfWeek!:number;
 @IsBoolean() isOff!:boolean;
 @IsOptional() @Matches(/^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/) openTime?:string;
 @IsOptional() @Matches(/^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/) closeTime?:string;
}
class WeeklyHours {@IsArray() @ArrayMinSize(7) @ArrayMaxSize(7) @ValidateNested({each:true}) @Type(()=>WorkingDay) days!:WorkingDay[];}
const trim=({value}:{value:unknown})=>typeof value==='string'?value.trim():value;
class CreateBranch extends AddressFieldsDto {
 @Transform(trim) @IsString() @Length(2,120) name!:string;
 @Transform(trim) @IsString() @Length(3,500) address!:string;
 @IsOptional() @Transform(trim) @IsString() @Length(8,20) contactPhone?:string;
 @IsOptional() @Transform(trim) @IsString() @MaxLength(2000) description?:string;
 @IsOptional() @IsUUID() wardId?:string;
 @IsOptional() @IsIn(['BUSINESS_LOCATION','ENTERPRISE_BRANCH','EXISTING_REGISTERED_ADDRESS']) registrationType?:'BUSINESS_LOCATION'|'ENTERPRISE_BRANCH'|'EXISTING_REGISTERED_ADDRESS';
 @IsOptional() @IsUUID() districtId?:string;
 @IsOptional() @IsString() @Length(2,120) districtName?:string;
}
class PatchBranch extends AddressFieldsDto {
 @ValidateIf((_o:unknown,v:unknown)=>v!==undefined) @Transform(trim) @IsString() @Length(2,120) name?:string;
 @ValidateIf((_o:unknown,v:unknown)=>v!==undefined) @Transform(trim) @IsString() @Length(3,500) address?:string;
 @ValidateIf((_o:unknown,v:unknown)=>v!==undefined) @Transform(trim) @IsString() @Length(8,20) contactPhone?:string;
 @IsOptional() @Transform(trim) @IsString() @MaxLength(2000) description?:string;
 @IsOptional() @IsUUID() wardId?:string;
 @ValidateIf((_o:unknown,v:unknown)=>v!==undefined) @IsIn(['BUSINESS_LOCATION','ENTERPRISE_BRANCH','EXISTING_REGISTERED_ADDRESS']) registrationType?:'BUSINESS_LOCATION'|'ENTERPRISE_BRANCH'|'EXISTING_REGISTERED_ADDRESS';
 @IsOptional() @IsUUID() districtId?:string|null;
 @IsOptional() @IsString() @Length(2,120) districtName?:string;
}
class PageQuery {
 @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100000) page=1;
 @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100) limit=20;
}
class PublicBranchQuery extends PageQuery {
 @IsOptional() @Transform(trim) @IsString() @Length(1,120) search?:string;
 @IsOptional() @IsUUID() districtId?:string;
 @IsOptional() @IsUUID() wardId?:string;
 @IsOptional() @IsUUID() categoryId?:string;
}
@Controller('branches')
class BranchesController {
 constructor(private readonly branches:BranchesService,private readonly hours:BranchHoursService,private readonly holidays:BranchHolidaysService,private readonly policy:BranchPolicyService){}
 @Get() @Public()
 searchPublic(@Query() query:PublicBranchQuery){return this.branches.publicSearch(query);}
 @Post(':id/submit') @RequirePermission('branch.manage',{kind:'BRANCH',param:'id'})
 submit(@Req() req:{actor:Actor},@Param('id',ParseUUIDPipe) id:string,@Body() body:SubmitBody){return this.branches.submit(req.actor,id,body.confirmed);}
 @Put(':id/booking-policy') @RequirePermission('branch.manage',{kind:'BRANCH',param:'id'})
 policyUpdate(@Req() req:{actor:Actor},@Param('id',ParseUUIDPipe) id:string,@Body() body:PolicyBody){return this.policy.update(req.actor,id,body);}
 @Get(':id/booking-policy/manage') @RequirePermission('branch.read',{kind:'BRANCH',param:'id'})
 policyPrivate(@Param('id',ParseUUIDPipe) id:string){return this.policy.get(id);}
 @Get(':id/booking-policy') @Public()
 async policyPublic(@Param('id',ParseUUIDPipe) id:string){await this.branches.publicGet(id);return this.policy.get(id);}
 @Put(':id/holidays/:date') @RequirePermission('branch.manage',{kind:'BRANCH',param:'id'})
 holidayUpsert(@Req() req:{actor:Actor},@Param('id',ParseUUIDPipe) id:string,@Param('date') date:string,@Body() body:HolidayBody){return this.holidays.change(req.actor,id,date,body);}
 @Delete(':id/holidays/:date') @RequirePermission('branch.manage',{kind:'BRANCH',param:'id'})
 holidayDelete(@Req() req:{actor:Actor},@Param('id',ParseUUIDPipe) id:string,@Param('date') date:string){return this.holidays.change(req.actor,id,date);}
 @Get(':id/holidays/manage') @RequirePermission('branch.read',{kind:'BRANCH',param:'id'})
 holidayPrivate(@Param('id',ParseUUIDPipe) id:string,@Query() query:HolidayQuery){return this.holidays.list(id,query.from,query.to,true);}
 @Get(':id/holidays') @Public()
 async holidayPublic(@Param('id',ParseUUIDPipe) id:string,@Query() query:HolidayQuery){await this.branches.publicGet(id);return this.holidays.list(id,query.from,query.to);}
 @Put(':id/working-hours') @RequirePermission('branch.manage',{kind:'BRANCH',param:'id'})
 hoursReplace(@Req() req:{actor:Actor},@Param('id',ParseUUIDPipe) id:string,@Body() body:WeeklyHours){return this.hours.replace(req.actor,id,body.days);}
 @Get(':id/working-hours/manage') @RequirePermission('branch.read',{kind:'BRANCH',param:'id'})
 hoursPrivate(@Param('id',ParseUUIDPipe) id:string){return this.hours.get(id);}
 @Get(':id/working-hours') @Public()
 async hoursPublic(@Param('id',ParseUUIDPipe) id:string){await this.branches.publicGet(id);return this.hours.get(id);}
 @Post('business/:businessId') @RequirePermission('branch.manage',{kind:'BUSINESS',param:'businessId'})
 create(@Req() req:{actor:Actor},@Param('businessId',ParseUUIDPipe) id:string,@Body() body:CreateBranch){return this.branches.create(req.actor,id,body);}
 @Get('business/:businessId/manage') @RequirePermission('branch.manage',{kind:'BUSINESS',param:'businessId'})
 listPrivate(@Param('businessId',ParseUUIDPipe) id:string,@Query() query:PageQuery){return this.branches.listPrivate(id,query.page,query.limit);}
 @Get('business/:businessId') @Public()
 listPublic(@Param('businessId',ParseUUIDPipe) id:string,@Query() query:PageQuery){return this.branches.publicList(id,query.page,query.limit);}
 @Get(':id/manage') @RequirePermission('branch.read',{kind:'BRANCH',param:'id'})
 getPrivate(@Param('id',ParseUUIDPipe) id:string){return this.branches.getPrivate(id);}
 @Get(':id') @Public()
 getPublic(@Param('id',ParseUUIDPipe) id:string){return this.branches.publicGet(id);}
 @Patch(':id') @RequirePermission('branch.manage',{kind:'BRANCH',param:'id'})
 update(@Req() req:{actor:Actor},@Param('id',ParseUUIDPipe) id:string,@Body() body:PatchBranch){return this.branches.update(req.actor,id,body);}
 @Delete(':id') @RequirePermission('branch.manage',{kind:'BRANCH',param:'id'})
 remove(@Req() req:{actor:Actor},@Param('id',ParseUUIDPipe) id:string){return this.branches.update(req.actor,id,{},true);}
}
@Module({controllers:[BranchesController,BranchChangesController,AdminBranchChangesController],providers:[BranchesService,BranchHoursService,BranchHolidaysService,BranchPolicyService,BranchChangesService]})
export class BranchesModule {}
