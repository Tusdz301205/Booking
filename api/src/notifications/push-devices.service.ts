import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { lockCustomer } from '../customers/customer-access.js';
import { RegisterPushDevice } from './dto/push.dto.js';
import { pushEnabled } from './push-policy.js';

@Injectable()
export class PushDevicesService {
  constructor(private readonly prisma: PrismaService) {}
  register(actor: Actor, input: RegisterPushDevice) {
    return this.prisma.client.$transaction(async tx => {
      await lockCustomer(tx, actor);
      const tokenHash = createHash('sha256').update(input.token).digest('hex');
      // One installation has one current account/token. Jobs also carry their
      // original session ID, so reassigning a device cannot replay old pushes.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${input.installationId},0))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${tokenHash},0))`;
      await tx.pushDevice.updateMany({ where: { installationId: input.installationId, active: true, tokenHash: { not: tokenHash } }, data: { active: false } });
      const device = await tx.pushDevice.upsert({ where: { tokenHash },
        create: { ...input, tokenHash, userId: actor.userId, sessionId: actor.sessionId },
        update: { ...input, active: true, registeredAt: new Date(), userId: actor.userId, sessionId: actor.sessionId },
        select: { id: true } });
      await lockCustomer(tx, actor);
      return { id: device.id, enabled: pushEnabled() };
    }, { timeout: 15000 });
  }
  remove(actor: Actor, installationId: string) {
    return this.prisma.client.$transaction(async tx => {
      await lockCustomer(tx, actor);
      await tx.pushDevice.updateMany({ where: { installationId, userId: actor.userId, sessionId: actor.sessionId }, data: { active: false } });
      await lockCustomer(tx, actor);
      return { success: true };
    });
  }
}
