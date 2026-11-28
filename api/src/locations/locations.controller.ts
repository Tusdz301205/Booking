import { addressKit } from './addresskit.js';
import { Controller, Get, Module, Query, Param } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { Public } from '../common/permissions.js';
import { LocationsService } from './locations.service.js';
class PageQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
  @IsOptional() @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value) @IsString() @Length(1, 120) search?: string;
}
class DistrictQuery extends PageQuery { @IsOptional() @IsUUID() provinceId?: string; }
@Controller('locations')
@Public()
class LocationsController {
  constructor(private readonly locations: LocationsService) {}
  @Get('public-wards')
  publicWards(@Query() query: PageQuery) { return this.locations.publicWards(query); }
  @Get('addresskit/provinces')
  administrativeProvinces() { return addressKit.provinces(); }
  @Get('addresskit/provinces/:code/wards')
  administrativeWards(@Param('code') code:string) { return addressKit.wards(code); }
  @Get('provinces')
  provinces(@Query() query: PageQuery) { return this.locations.provinces(query); }
  @Get('districts')
  districts(@Query() query: DistrictQuery) { return this.locations.districts(query); }
  @Get('wards')
  wards(@Query() query: DistrictQuery) { return this.locations.wards(query); }
}
@Module({ controllers: [LocationsController], providers: [LocationsService] })
export class LocationsModule {}
