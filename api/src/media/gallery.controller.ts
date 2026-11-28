import { Body, Controller, Delete, Get, Module, Param, ParseEnumPipe, ParseUUIDPipe, Put, Query, Req } from '@nestjs/common';
import { Actor } from '../common/tenant-scope.js';
import { Public, RequirePermission } from '../common/permissions.js';
import { GalleryKind, GalleryLinkBody, GalleryQuery } from './dto/gallery.dto.js';
import { GalleryService } from './gallery.service.js';
@Controller('media/gallery')
@RequirePermission('account.self')
class GalleryController {
  constructor(private readonly gallery: GalleryService) {}
  @Public() @Get('public/:kind/:targetId')
  publicList(@Param('kind', new ParseEnumPipe(GalleryKind)) kind: GalleryKind, @Param('targetId', ParseUUIDPipe) id: string, @Query() query: GalleryQuery) { return this.gallery.list(kind, id, query); }
  @Get(':kind/:targetId')
  privateList(@Req() req: { actor: Actor }, @Param('kind', new ParseEnumPipe(GalleryKind)) kind: GalleryKind, @Param('targetId', ParseUUIDPipe) id: string, @Query() query: GalleryQuery) { return this.gallery.list(kind, id, query, req.actor); }
  @Put(':kind/:targetId/:mediaId')
  set(@Req() req: { actor: Actor }, @Param('kind', new ParseEnumPipe(GalleryKind)) kind: GalleryKind, @Param('targetId', ParseUUIDPipe) id: string, @Param('mediaId', ParseUUIDPipe) mediaId: string, @Body() body: GalleryLinkBody) { return this.gallery.write(req.actor, kind, id, mediaId, body); }
  @Delete(':kind/:targetId/:mediaId')
  remove(@Req() req: { actor: Actor }, @Param('kind', new ParseEnumPipe(GalleryKind)) kind: GalleryKind, @Param('targetId', ParseUUIDPipe) id: string, @Param('mediaId', ParseUUIDPipe) mediaId: string) { return this.gallery.write(req.actor, kind, id, mediaId, new GalleryLinkBody(), true); }
}
@Module({ controllers: [GalleryController], providers: [GalleryService] })
export class GalleryModule {}
