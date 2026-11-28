import { Body, Controller, Delete, Get, Module, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { Actor } from '../common/tenant-scope.js';
import { Public, RequirePermission } from '../common/permissions.js';
import { CombosService } from './combos.service.js';
import { ComboQuery, CreateCombo, PatchCombo } from './dto/combos.dto.js';
@Controller('combos')
class CombosController {
  constructor(private readonly combos: CombosService) {}
  @Get() @Public()
  list(@Query() query: ComboQuery) { return this.combos.list(query); }
  @Post('branch/:branchId') @RequirePermission('catalog.manage', { kind: 'BRANCH', param: 'branchId' })
  create(@Req() req: { actor: Actor }, @Param('branchId', ParseUUIDPipe) branchId: string, @Body() body: CreateCombo) { return this.combos.write(req.actor, body, branchId); }
  @Get('branch/:branchId/manage') @RequirePermission('catalog.manage', { kind: 'BRANCH', param: 'branchId' })
  privateList(@Param('branchId', ParseUUIDPipe) branchId: string, @Query() query: ComboQuery) { return this.combos.list(query, branchId); }
  @Get(':id/manage') @RequirePermission('catalog.manage', { kind: 'COMBO', param: 'id' })
  privateGet(@Param('id', ParseUUIDPipe) id: string) { return this.combos.get(id, true); }
  @Get(':id') @Public()
  get(@Param('id', ParseUUIDPipe) id: string) { return this.combos.get(id); }
  @Patch(':id') @RequirePermission('catalog.manage', { kind: 'COMBO', param: 'id' })
  update(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Body() body: PatchCombo) { return this.combos.write(req.actor, body, undefined, id); }
  @Delete(':id') @RequirePermission('catalog.manage', { kind: 'COMBO', param: 'id' })
  remove(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string) { return this.combos.write(req.actor, {}, undefined, id, true); }
}
@Module({ controllers: [CombosController], providers: [CombosService] })
export class CombosModule {}
