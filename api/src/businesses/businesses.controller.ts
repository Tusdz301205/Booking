import { AddressFieldsDto } from '../locations/addresskit.js';
import { Body, Controller, Delete, Get, Module, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import { IsEmail, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { Public, RequirePermission } from '../common/permissions.js';
import { Actor } from '../common/tenant-scope.js';
import { BusinessesService } from './businesses.service.js';
import { PublicBusinessesService } from './public-businesses.service.js';

class EditableBusiness extends AddressFieldsDto {
  @ValidateIf((_o:unknown,v:unknown)=>v!==undefined) @Transform(({value}:{value:unknown})=>typeof value==='string'?value.trim():value) @IsString() @Length(2,120) name?:string;
  @ValidateIf((_o:unknown,v:unknown)=>v!==undefined) @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/) @MaxLength(80) slug?:string;
  @IsOptional() @IsString() @MaxLength(5000) description?:string;
  @IsOptional() @IsEmail() @MaxLength(254) contactEmail?:string;
  @IsOptional() @IsString() @Matches(/^[+0-9 ()-]{8,20}$/) contactPhone?:string;
  @IsOptional() @Transform(({value}:{value:unknown})=>typeof value==='string'?value.trim():value) @IsString() @MaxLength(120) serviceFocus?:string|null;
  @IsOptional() @IsIn(['ENTERPRISE','HOUSEHOLD_BUSINESS']) legalEntityType?:'ENTERPRISE'|'HOUSEHOLD_BUSINESS'|null;
  @IsOptional() @Transform(({value}:{value:unknown})=>typeof value==='string'?value.trim():value) @IsString() @Length(2,200) legalName?:string|null;
  @IsOptional() @Transform(({value}:{value:unknown})=>typeof value==='string'?value.trim():value) @IsString() @Length(2,80) registrationNumber?:string|null;
  @IsOptional() @Transform(({value}:{value:unknown})=>typeof value==='string'?value.trim():value) @IsString() @Length(3,500) registeredAddress?:string|null;
}
class CreateBusiness extends AddressFieldsDto {
  @Transform(({value}:{value:unknown})=>typeof value==='string'?value.trim():value) @IsString() @Length(2,120) name!:string;
  @IsOptional() @Transform(({value}:{value:unknown})=>typeof value==='string'?value.trim():value) @IsString() @Length(3,500) address?:string;
  @IsOptional() @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/) @MaxLength(80) slug?:string;
  @IsOptional() @IsString() @MaxLength(5000) description?:string;
  @IsOptional() @IsEmail() @MaxLength(254) contactEmail?:string;
  @IsOptional() @IsString() @Matches(/^[+0-9 ()-]{8,20}$/) contactPhone?:string;
  @IsOptional() @Transform(({value}:{value:unknown})=>typeof value==='string'?value.trim():value) @IsString() @MaxLength(120) serviceFocus?:string;
  @IsOptional() @IsIn(['ENTERPRISE','HOUSEHOLD_BUSINESS']) legalEntityType?:'ENTERPRISE'|'HOUSEHOLD_BUSINESS';
  @IsOptional() @Transform(({value}:{value:unknown})=>typeof value==='string'?value.trim():value) @IsString() @Length(2,200) legalName?:string;
  @IsOptional() @Transform(({value}:{value:unknown})=>typeof value==='string'?value.trim():value) @IsString() @Length(2,80) registrationNumber?:string;
  @IsOptional() @Transform(({value}:{value:unknown})=>typeof value==='string'?value.trim():value) @IsString() @Length(3,500) registeredAddress?:string;
}
class BusinessLogoBody {
  @IsOptional() @IsUUID() mediaId?:string|null;
}
class PageQuery {
  @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100000) page=1;
  @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100) limit=20;
}
class SubmitBody {}
class PublicBusinessQuery extends PageQuery {
  @IsOptional() @Transform(({value}:{value:unknown})=>typeof value==='string'?value.trim():value) @IsString() @Length(1,120) search?:string;
  @IsOptional() @IsUUID() districtId?:string;
  @IsOptional() @IsUUID() wardId?:string;
  @IsOptional() @IsUUID() categoryId?:string;
}

@Controller('business')
class BusinessesController {
  constructor(private readonly businesses:BusinessesService, private readonly publicBusinesses:PublicBusinessesService) {}
  @Get() @Public()
  publicList(@Query() query:PublicBusinessQuery){return this.publicBusinesses.list(query);}
  @Get(':id/detail') @Public()
  publicGet(@Param('id',ParseUUIDPipe) id:string){return this.publicBusinesses.get(id);}
  @Post(':id/submit') @RequirePermission('business.manage',{kind:'BUSINESS',param:'id'})
  submit(@Req() req:{actor:Actor},@Param('id',ParseUUIDPipe) id:string,@Body() _body:SubmitBody){return this.businesses.submit(req.actor,id);}
  @Post() @RequirePermission('owner.onboard')
  create(@Req() req:{actor:Actor},@Body() body:CreateBusiness){return this.businesses.create(req.actor,body);}
  @Get('mine') @RequirePermission('owner.onboard')
  list(@Req() req:{actor:Actor},@Query() query:PageQuery){return this.businesses.list(req.actor,query.page,query.limit);}
  @Get(':id') @RequirePermission('business.manage',{kind:'BUSINESS',param:'id'})
  get(@Req() req:{actor:Actor},@Param('id',ParseUUIDPipe) id:string){return this.businesses.get(req.actor,id);}
  @Patch(':id') @RequirePermission('business.manage',{kind:'BUSINESS',param:'id'})
  update(@Req() req:{actor:Actor},@Param('id',ParseUUIDPipe) id:string,@Body() body:EditableBusiness){return this.businesses.update(req.actor,id,body);}
  @Patch(':id/logo') @RequirePermission('business.manage',{kind:'BUSINESS',param:'id'})
  logo(@Req() req:{actor:Actor},@Param('id',ParseUUIDPipe) id:string,@Body() body:BusinessLogoBody){return this.businesses.updateLogo(req.actor,id,body.mediaId??null);}
  @Delete(':id') @RequirePermission('business.manage',{kind:'BUSINESS',param:'id'})
  remove(@Req() req:{actor:Actor},@Param('id',ParseUUIDPipe) id:string){return this.businesses.update(req.actor,id,{},true);}
}
@Module({controllers:[BusinessesController],providers:[BusinessesService,PublicBusinessesService]})
export class BusinessesModule {}
