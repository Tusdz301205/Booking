import { Body, Controller, Delete, Get, Module, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { Actor } from '../common/tenant-scope.js';
import { Public, RequirePermission } from '../common/permissions.js';
import { CaptureResultConsent, CreateResultPhoto, PublishResultPhotos, ResultPhotoQuery, ResultPhotoVersion } from './dto/result-photos.dto.js';
import { GalleryQuery } from './dto/gallery.dto.js';
import { ResultPhotosService } from './result-photos.service.js';
@Controller('media/result-photos') @RequirePermission('account.self')
class ResultPhotosController {
  constructor(private readonly photos: ResultPhotosService) {}
  @Post() create(@Req() req: { actor: Actor }, @Body() body: CreateResultPhoto) { return this.photos.create(req.actor, body); }
  @Public() @Get('public/:serviceId') publicList(@Param('serviceId', ParseUUIDPipe) id: string, @Query() query: GalleryQuery) { return this.photos.publicList(id, query); }
  @Post('publish') publish(@Req() req: { actor: Actor }, @Body() body: PublishResultPhotos) { return this.photos.publish(req.actor, body); }
  @Get('manage') list(@Req() req: { actor: Actor }, @Query() query: ResultPhotoQuery) { return this.photos.list(req.actor, query); }
  @Get(':id') get(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string) { return this.photos.get(req.actor, id); }
  @Patch(':id/consent') capture(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Body() body: CaptureResultConsent) { return this.photos.capture(req.actor, id, body); }
  @Post(':id/withdraw') withdraw(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Body() body: ResultPhotoVersion) { return this.photos.withdraw(req.actor, id, body); }
  @Delete(':id') remove(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Body() body: ResultPhotoVersion) { return this.photos.withdraw(req.actor, id, body, true); }
}
@Module({ controllers: [ResultPhotosController], providers: [ResultPhotosService] })
export class ResultPhotosModule {}
