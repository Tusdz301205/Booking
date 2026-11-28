import {PushDevicesService} from './push-devices.service.js';
import {FcmService} from './fcm.service.js';
import {PushWorker} from './push.worker.js';
import {RegisterPushDevice} from './dto/push.dto.js';
import { BadRequestException, Body, Controller, Delete, Get, Module, Post, Param, ParseUUIDPipe, Patch, Query, Req } from '@nestjs/common';
import { Actor } from '../common/tenant-scope.js';
import { RequirePermission } from '../common/permissions.js';
import { NotificationsQuery } from './dto/notifications.dto.js';
import { NotificationsService } from './notifications.service.js';
import { OutboxService } from './outbox.service.js';
import { OutboxWorker } from './outbox.worker.js';
import { OutboxRecoveryController } from './outbox-recovery.controller.js';
import { OutboxRecoveryService } from './outbox-recovery.service.js';
function empty(body: unknown) { if (body !== undefined && (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length)) throw new BadRequestException('Notification read command has no editable fields'); }
@Controller('notifications') @RequirePermission('notification.self')
class NotificationsController {
  constructor(private readonly notifications: NotificationsService, private readonly devices: PushDevicesService) {}
  @Post('push/devices') register(@Req() req: {actor:Actor}, @Body() body:RegisterPushDevice) { return this.devices.register(req.actor,body); }
  @Delete('push/devices/:installationId') remove(@Req() req:{actor:Actor}, @Param('installationId',ParseUUIDPipe) id:string) { return this.devices.remove(req.actor,id); }
  @Get() list(@Req() req: { actor: Actor }, @Query() query: NotificationsQuery) { return this.notifications.list(req.actor, query); }
  @Get('unread-count') count(@Req() req: { actor: Actor }) { return this.notifications.count(req.actor); }
  @Patch('read-all') readAll(@Req() req: { actor: Actor }, @Body() body: unknown) { empty(body); return this.notifications.read(req.actor); }
  @Patch(':id/read') read(@Req() req: { actor: Actor }, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) { empty(body); return this.notifications.read(req.actor, id); }
}
@Module({ controllers: [NotificationsController, OutboxRecoveryController], providers: [PushDevicesService,FcmService,PushWorker,NotificationsService, OutboxService, OutboxWorker, OutboxRecoveryService], exports: [PushWorker,OutboxService, OutboxWorker] })
export class NotificationsModule {}
