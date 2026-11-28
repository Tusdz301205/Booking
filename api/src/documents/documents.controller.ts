import { Body, Controller, Get, Module, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { Actor } from '../common/tenant-scope.js';
import { RequirePermission } from '../common/permissions.js';
import { GalleryQuery } from '../media/dto/gallery.dto.js';
import { AttachDocument, ReplaceDocument } from './dto/documents.dto.js';
import { DocumentsService } from './documents.service.js';
@Controller() @RequirePermission('account.self')
class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}
  @Get('business/:id/documents') business(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Query() query: GalleryQuery) { return this.documents.list(req.actor, 'BUSINESS', id, query); }
  @Get('branches/:id/documents') branch(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Query() query: GalleryQuery) { return this.documents.list(req.actor, 'BRANCH', id, query); }
  @Post('business/:id/documents') attachBusiness(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Body() body: AttachDocument) { return this.documents.write(req.actor, 'BUSINESS', id, body); }
  @Post('branches/:id/documents') attachBranch(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Body() body: AttachDocument) { return this.documents.write(req.actor, 'BRANCH', id, body); }
  @Patch('business/:id/documents/:documentId') replaceBusiness(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Param('documentId', ParseUUIDPipe) documentId: string, @Body() body: ReplaceDocument) { return this.documents.write(req.actor, 'BUSINESS', id, body, documentId); }
  @Patch('branches/:id/documents/:documentId') replaceBranch(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Param('documentId', ParseUUIDPipe) documentId: string, @Body() body: ReplaceDocument) { return this.documents.write(req.actor, 'BRANCH', id, body, documentId); }
}
@Module({ controllers: [DocumentsController], providers: [DocumentsService] })
export class DocumentsModule {}
