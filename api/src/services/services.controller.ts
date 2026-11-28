import { Body, Controller, Delete, Get, Module, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { Actor } from '../common/tenant-scope.js';
import { Public, RequirePermission } from '../common/permissions.js';
import { CreateService, PatchService, ServiceQuery } from './dto/services.dto.js';
import { ServicesService } from './services.service.js';
@Controller('services')
class ServicesController {
  constructor(private readonly services: ServicesService) {}
  @Get() @Public()
  list(@Query() query: ServiceQuery) { return this.services.list(query); }
  @Post('branch/:branchId') @RequirePermission('catalog.manage', { kind: 'BRANCH', param: 'branchId' })
  create(@Req() req: { actor: Actor }, @Param('branchId', ParseUUIDPipe) branchId: string, @Body() body: CreateService) { return this.services.write(req.actor, body, branchId); }
  @Get('branch/:branchId/manage') @RequirePermission('catalog.manage', { kind: 'BRANCH', param: 'branchId' })
  privateList(@Param('branchId', ParseUUIDPipe) branchId: string, @Query() query: ServiceQuery) { return this.services.list(query, branchId); }
  @Get(':id/manage') @RequirePermission('catalog.manage', { kind: 'SERVICE', param: 'id' })
  privateGet(@Param('id', ParseUUIDPipe) id: string) { return this.services.get(id, true); }
  @Get(':id') @Public()
  get(@Param('id', ParseUUIDPipe) id: string) { return this.services.get(id); }
  @Patch(':id') @RequirePermission('catalog.manage', { kind: 'SERVICE', param: 'id' })
  update(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Body() body: PatchService) { return this.services.write(req.actor, body, undefined, id); }
  @Delete(':id') @RequirePermission('catalog.manage', { kind: 'SERVICE', param: 'id' })
  remove(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string) { return this.services.write(req.actor, {}, undefined, id, true); }
}
@Module({ controllers: [ServicesController], providers: [ServicesService] })
export class ServicesModule {}
