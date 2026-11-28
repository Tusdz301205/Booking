import { ConflictException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Prisma } from '../generated/prisma/client.js';
import type { Actor } from '../common/tenant-scope.js';

type Identity = { keyHash: string; requestFingerprint: string };
const closedId = (keyHash: string) => {
  const h = createHash('sha256').update('glowme:closed-booking-command:v1:' + keyHash).digest('hex');
  return `${h.slice(0,8)}-${h.slice(8,12)}-5${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`;
};
export async function requireOpenBookingCommand(tx: Prisma.TransactionClient, identity: Identity) {
  if (await tx.auditLog.findUnique({ where: { id: closedId(identity.keyHash) }, select: { id: true } })) throw new ConflictException({
    code: 'BOOKING_COMMAND_CLOSED', message: 'This request was resolved without a booking; review before sending a new request',
  });
}
/** Caller owns the live Customer/User lock and writes the User MVCC fence.
 * A deterministic audit identity is durable closure for a command, not merely
 * a momentary GET saying no booking was found. A delayed POST cannot commit.
 */
export async function closeBookingCommand(tx: Prisma.TransactionClient, actor: Actor, identity: Identity, offerId: string) {
  const id = closedId(identity.keyHash), prior = await tx.auditLog.findUnique({ where: { id } });
  if (prior) {
    const metadata = prior.metadata as { requestFingerprint?: string } | null;
    if (prior.actorId !== actor.userId || prior.entityId !== offerId || metadata?.requestFingerprint !== identity.requestFingerprint) throw new ConflictException('Idempotency-Key payload differs');
    return;
  }
  await tx.auditLog.create({ data: { id, actorId: actor.userId, action: 'WAITLIST_COMMAND_RESOLVED_NOT_BOOKED', entityType: 'WaitlistAcceptCommand', entityId: offerId,
    metadata: { keyHash: identity.keyHash, requestFingerprint: identity.requestFingerprint } } });
}
