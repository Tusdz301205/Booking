import type { Prisma } from '../generated/prisma/client.js';
import { isUUID } from 'class-validator';
export async function waitlistNotificationTargets(tx: Prisma.TransactionClient, events: { eventType: string; aggregateId: string }[], userId: string) {
  const ids = events.filter(e => e.eventType === 'WAITLIST_OFFERED' && isUUID(e.aggregateId)).map(e => e.aggregateId);
  const map = new Map<string, { kind: 'WAITLIST'; id: string }>();
  if (!ids.length) return map;
  const offers = await tx.waitlistOffer.findMany({ where: { id: { in: ids }, entry: { customer: { userId } } }, select: { id: true, entryId: true } });
  for (const offer of offers) map.set(offer.id, { kind: 'WAITLIST', id: offer.entryId });
  return map;
}
