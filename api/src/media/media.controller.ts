import { Body, Controller, Get, Header, Module, Param, ParseUUIDPipe, Post, Query, Req, Res, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { Actor } from '../common/tenant-scope.js';
import { Public, RequirePermission } from '../common/permissions.js';
import { UploadMediaBody } from './dto/media.dto.js';
import { MediaService, UploadFile } from './media.service.js';
import { GalleryModule } from './gallery.controller.js';
import { ResultPhotosModule } from './result-photos.controller.js';
import { R2MediaStorage, MEDIA_STORAGE } from './media-storage.js';
import { flatUploadFields } from '../common/upload-limits.js';
import { ThumbnailQuery } from './dto/thumbnail.dto.js';
type ImageResponse = { setHeader(name: string, value: string): void; removeHeader(name: string): void; status(code: number): unknown };
@Controller('media')
@RequirePermission('account.self')
@UseGuards(ThrottlerGuard)
@Throttle({ default: { ttl: 60000, limit: 20 } })
class MediaController {
  constructor(private readonly media: MediaService) {}
  @Post('upload')
  @UseInterceptors(FileInterceptor('file', { limits: { ...flatUploadFields, fileSize: 10 * 1024 * 1024, files: 1, fields: 3, fieldSize: 512, parts: 5 } }))
  upload(@Req() req: { actor: Actor }, @UploadedFile() file: UploadFile | undefined, @Body() body: UploadMediaBody) { return this.media.upload(req.actor, file, body); }
  @Get(':id') metadata(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string) { return this.media.metadata(req.actor, id); }
  @Public()
  @Get(['public/:id', 'public/:id/content'])
  @Header('Cross-Origin-Resource-Policy', 'cross-origin')
  @Throttle({ default: { ttl: 60000, limit: 120 } })
  async publicContent(@Param('id', ParseUUIDPipe) id: string, @Req() req: { headers: { 'if-none-match'?: string } }, @Res({ passthrough: true }) response: ImageResponse) {
    return this.publicReply(await this.media.publicContent(id, undefined, req.headers['if-none-match']), response);
  }
  @Public()
  @Get('public/:id/thumbnail')
  @Header('Cross-Origin-Resource-Policy', 'cross-origin')
  @Throttle({ default: { ttl: 60000, limit: 120 } })
  async thumbnail(@Param('id', ParseUUIDPipe) id: string, @Query() query: ThumbnailQuery, @Req() req: { headers: { 'if-none-match'?: string } }, @Res({ passthrough: true }) response: ImageResponse) {
    return this.publicReply(await this.media.publicContent(id, query.width, req.headers['if-none-match']), response);
  }
  @Get(':id/content')
  async privateContent(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string) { return this.stream(await this.media.content(id, req.actor)); }
  private publicReply(content: Awaited<ReturnType<MediaService['publicContent']>>, response: ImageResponse) {
    response.setHeader('Cache-Control', 'private, no-cache, max-age=0, must-revalidate');
    response.removeHeader('Pragma');
    response.setHeader('ETag', content.etag);
    if (content.notModified) { response.status(304); return; }
    return this.stream(content);
  }
  private stream(content: { bytes: Buffer; mimeType: string; disposition: string }) {
    return new StreamableFile(content.bytes, { type: content.mimeType, length: content.bytes.length, disposition: content.disposition });
  }
}
@Module({ imports: [GalleryModule, ResultPhotosModule], controllers: [MediaController], providers: [{ provide: MEDIA_STORAGE, useFactory: () => new R2MediaStorage() }, MediaService] })
export class MediaModule {}
