import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { RequirePermission } from '../common/permissions.js';
import { Actor } from '../common/tenant-scope.js';
import { ApprovalsService } from './approvals.service.js';
class QueueQuery {
 @IsOptional() @IsIn(['DRAFT','PENDING','APPROVED','REJECTED']) status:'DRAFT'|'PENDING'|'APPROVED'|'REJECTED'='PENDING';
 @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100000) page=1;
 @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100) limit=20;
}
class DecisionBody {
 @IsIn(['APPROVE','REJECT']) decision!:'APPROVE'|'REJECT';
 @IsDateString({strict:true}) expectedUpdatedAt!:string;
 @IsOptional() @IsString() @MaxLength(1000) note?:string;
}
@Controller('admin/approvals')
@RequirePermission('admin.approve')
class ApprovalsController {
 constructor(private readonly approvals:ApprovalsService){}
 @Get('businesses') listBusiness(@Query() query:QueueQuery){return this.approvals.list('BUSINESS',query.status,query.page,query.limit);}
 @Get('branches') listBranches(@Query() query:QueueQuery){return this.approvals.list('BRANCH',query.status,query.page,query.limit);}
 @Get('businesses/:id') detailBusiness(@Param('id',ParseUUIDPipe) id:string){return this.approvals.detail('BUSINESS',id);}
 @Get('branches/:id') detailBranch(@Param('id',ParseUUIDPipe) id:string){return this.approvals.detail('BRANCH',id);}
 @Post('businesses/:id/review') @HttpCode(200)
 reviewBusiness(@Req() req:{actor:Actor},@Param('id',ParseUUIDPipe) id:string,@Body() body:DecisionBody){return this.approvals.review(req.actor,'BUSINESS',id,body);}
 @Post('branches/:id/review') @HttpCode(200)
 reviewBranch(@Req() req:{actor:Actor},@Param('id',ParseUUIDPipe) id:string,@Body() body:DecisionBody){return this.approvals.review(req.actor,'BRANCH',id,body);}
}
@Module({controllers:[ApprovalsController],providers:[ApprovalsService]})
export class ApprovalsModule {}
