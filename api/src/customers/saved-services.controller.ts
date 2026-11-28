import { Body, Controller, Delete, Get, Header, Module, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { RequirePermission } from '../common/permissions.js';
import { Actor } from '../common/tenant-scope.js';
import { SavedServicesService } from './saved-services.service.js';
class SavedBody { @IsUUID() serviceId!: string; }
class EmptyBody {}
class PageQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
}
class StatusQuery {
  @Transform(({ value }: { value: unknown }) => typeof value === 'string' && value.length <= 3699
    ? value.split(',').map(id => id.toLowerCase()) : { invalidScalar: true })
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ArrayUnique() @IsUUID('all', { each: true })
  serviceIds!: string[];
}
@Controller(['saved-services', 'customer/saved-services'])
@RequirePermission('customer.saved')
class SavedServicesController {
  constructor(private readonly saved: SavedServicesService) {}
  @Get('status')
  @Header('Cache-Control', 'private, no-store')
  @Header('Vary', 'Authorization')
  status(@Req() req: { actor: Actor }, @Query() query: StatusQuery) { return this.saved.status(req.actor, query.serviceIds); }
  @Get()
  list(@Req() req: { actor: Actor }, @Query() query: PageQuery) { return this.saved.list(req.actor, query.page, query.limit); }
  @Post()
  save(@Req() req: { actor: Actor }, @Body() body: SavedBody) { return this.saved.set(req.actor, body.serviceId, true); }
  @Post(':serviceId')
  saveByPath(@Req() req: { actor: Actor }, @Param('serviceId', ParseUUIDPipe) serviceId: string, @Body() _body: EmptyBody) { return this.saved.set(req.actor, serviceId, true); }
  @Delete(':serviceId')
  remove(@Req() req: { actor: Actor }, @Param('serviceId', ParseUUIDPipe) serviceId: string) { return this.saved.set(req.actor, serviceId, false); }
}
@Module({ controllers: [SavedServicesController], providers: [SavedServicesService] })
export class SavedServicesModule {}
