import { Body, Controller, Get, Header, Injectable, Module, Param, ParseUUIDPipe, Post, Query, Req, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { flatUploadFields } from '../common/upload-limits.js';
import { Throttle, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { RequirePermission } from '../common/permissions.js';
import { Actor } from '../common/tenant-scope.js';
import { MEDIA_STORAGE, R2MediaStorage } from '../media/media-storage.js';
import { chatScope } from './chat-access.js';
import { ChatService } from './chat.service.js';
import { ChatListQuery, ChatMessagesQuery, OpenChatBody, ReadChatBody, SendChatBody } from './chat.dto.js';
@Injectable()
class ChatThrottleGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, any>): Promise<string> { return req.actor?.userId ?? req.ip ?? 'anonymous'; }
}
@Controller('chat/:scope/conversations')
@RequirePermission('account.self')
@UseGuards(ChatThrottleGuard)
@Throttle({ default: { ttl: 60000, limit: 100 } })
export class ChatController {
  constructor(private readonly chat: ChatService) {}
  @Get() list(@Req() req: { actor: Actor }, @Param('scope') scope: string, @Query() query: ChatListQuery) { return this.chat.list(req.actor, chatScope(scope), query); }
  @Post() open(@Req() req: { actor: Actor }, @Param('scope') scope: string, @Body() body: OpenChatBody) { return this.chat.open(req.actor, chatScope(scope), body.bookingId); }
  @Get(':id/messages') messages(@Req() req: { actor: Actor }, @Param('scope') scope: string, @Param('id', ParseUUIDPipe) id: string, @Query() query: ChatMessagesQuery) { return this.chat.messages(req.actor, chatScope(scope), id, query); }
  @Post(':id/messages') @Throttle({ default: { ttl: 60000, limit: 30 } })
  send(@Req() req: { actor: Actor }, @Param('scope') scope: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: SendChatBody) { return this.chat.send(req.actor, chatScope(scope), id, body); }
  @Post(':id/read') read(@Req() req: { actor: Actor }, @Param('scope') scope: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: ReadChatBody) { return this.chat.markRead(req.actor, chatScope(scope), id, body.sequence); }
  @Post(':id/images') @Throttle({ default: { ttl: 60000, limit: 10 } })
  @UseInterceptors(FileInterceptor('file', { limits: { ...flatUploadFields, fileSize: 8 * 1024 * 1024, files: 1, fields: 0, parts: 2 } }))
  upload(@Req() req: { actor: Actor }, @Param('scope') scope: string, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() file?: { buffer: Buffer; mimetype: string }) { return this.chat.upload(req.actor, chatScope(scope), id, file); }
  @Get(':id/images/:imageId') @Header('Cache-Control', 'private, no-store') @Header('X-Content-Type-Options', 'nosniff')
  async image(@Req() req: { actor: Actor }, @Param('scope') scope: string, @Param('id', ParseUUIDPipe) id: string, @Param('imageId', ParseUUIDPipe) imageId: string) {
    const result = await this.chat.content(req.actor, chatScope(scope), id, imageId); return new StreamableFile(result.bytes, { type: result.mimeType, length: result.bytes.length });
  }
}
@Module({ imports: [ThrottlerModule.forRoot([{ ttl: 60000, limit: 100 }])], controllers: [ChatController], providers: [ChatService, { provide: MEDIA_STORAGE, useFactory: () => new R2MediaStorage() }] })
export class ChatModule {}
