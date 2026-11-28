import type { Prisma } from '../generated/prisma/client.js';

// A deleted draft is disposable onboarding history, not a revoked tenant grant.
// Keep the existing restriction after hiding a reviewed/operating business.
export async function canStartOwnerOnboarding(tx: Prisma.TransactionClient, userId: string, ownerId: string) {
  const owner = await tx.businessOwnerProfile.findFirst({ where: { id: ownerId, userId, deletedAt: null }, select: { id: true } });
  if (!owner) return false;
  return await tx.business.count({ where: { ownerId, OR: [{ deletedAt: null }, { status: { notIn: ['DRAFT', 'REJECTED'] } }] } }) === 0;
}
