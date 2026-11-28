import { isUUID } from 'class-validator';
import type { Prisma } from '../generated/prisma/client.js';

const types = ['BRANCH_CHANGE_SUBMITTED', 'BRANCH_CHANGE_REVIEWED', 'BRANCH_CHANGE_WITHDRAWN'];
export const isBranchChangeNotification = (eventType: string) => types.includes(eventType);
export type BranchChangeTarget = { kind: 'BRANCH'; id: string };

// Derive navigation only from the request's actual branch/recipient relation.
// Do not load arbitrary outbox payload, private notes, snapshots or PDFs.
export async function branchChangeNotificationTargets(tx: Prisma.TransactionClient, events: { eventType: string; aggregateId: string }[], userId: string) {
  const ids = [...new Set(events.filter(event => isBranchChangeNotification(event.eventType) && isUUID(event.aggregateId)).map(event => event.aggregateId))];
  const targets = new Map<string, BranchChangeTarget>();
  if (!ids.length) return targets;
  const requests = await tx.branchChangeRequest.findMany({
    where: { id: { in: ids }, branch: { business: { owner: { userId } } } },
    select: { id: true, branchId: true },
  });
  for (const request of requests) if (isUUID(request.id) && isUUID(request.branchId)) targets.set(request.id, { kind: 'BRANCH', id: request.branchId });
  return targets;
}
