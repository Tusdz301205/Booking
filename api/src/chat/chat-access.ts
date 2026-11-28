import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { Actor } from '../common/tenant-scope.js';
import { requireMediaSession } from '../media/media-access.js';
export type ChatScope = 'customer' | 'branch';
export function chatScope(value: string): ChatScope {
  if (value !== 'customer' && value !== 'branch') throw new BadRequestException('Invalid chat scope');
  return value;
}
export async function chatBranches(tx: Prisma.TransactionClient, actor: Actor) {
  const now = new Date();
  const grants = await tx.userRole.findMany({ where: { userId: actor.userId, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }], role: { code: { in: ['BUSINESS_OWNER', 'RECEPTIONIST'] } } }, include: { role: true } });
  return grants.flatMap<Prisma.BranchWhereInput>(g => g.role.code === 'BUSINESS_OWNER' && g.businessId && !g.branchId
    ? [{ businessId: g.businessId, business: { owner: { userId: actor.userId, deletedAt: null } } }]
    : g.role.code === 'RECEPTIONIST' && g.businessId && g.branchId ? [{ id: g.branchId, businessId: g.businessId }] : []) as Prisma.BranchWhereInput[];
}
export async function chatWhere(tx: Prisma.TransactionClient, actor: Actor, scope: ChatScope): Promise<Prisma.ChatConversationWhereInput> {
  await requireMediaSession(tx, actor);
  if (scope === 'customer') {
    if (!actor.customerId || !await tx.customerProfile.findFirst({ where: { id: actor.customerId, userId: actor.userId, deletedAt: null } }) || !await tx.userRole.findFirst({ where: { userId: actor.userId, businessId: null, branchId: null, role: { code: 'CUSTOMER' }, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] } })) throw new ForbiddenException('Customer access required');
    return { customerId: actor.customerId };
  }
  const branches = await chatBranches(tx, actor);
  if (!branches.length) throw new ForbiddenException('Branch chat access required');
  return { branch: { deletedAt: null, business: { deletedAt: null }, OR: branches } };
}
export async function chatAccess(tx: Prisma.TransactionClient, actor: Actor, scope: ChatScope, id: string, lock = false) {
  if (lock) {
    // Authorization grants cannot be revoked halfway through an accepted command.
    await tx.$queryRaw`SELECT id FROM user_roles WHERE user_id=${actor.userId}::uuid ORDER BY id FOR SHARE`;
  }
  const where = await chatWhere(tx, actor, scope);
  const conversation = await tx.chatConversation.findFirst({ where: { AND: [{ id }, where] }, include: { branch: { select: { id: true, name: true, businessId: true, deletedAt: true, business: { select: { ownerId: true, deletedAt: true } } } }, customer: { select: { userId: true, deletedAt: true, user: { select: { fullName: true, isActive: true, deletedAt: true } } } } } });
  if (!conversation) throw new NotFoundException('Conversation not found');
  if (lock) {
    // Parent locks follow the booking writer's business -> branch order. A
    // concurrent soft-delete/profile change aborts the stale Serializable view.
    await tx.$queryRaw`SELECT id FROM businesses WHERE id=${conversation.branch.businessId}::uuid FOR SHARE`;
    await tx.$queryRaw`SELECT id FROM branches WHERE id=${conversation.branchId}::uuid FOR SHARE`;
    await tx.$queryRaw`SELECT id FROM business_owner_profiles WHERE id=${conversation.branch.business.ownerId}::uuid FOR SHARE`;
    await tx.$queryRaw`SELECT id FROM customer_profiles WHERE id=${conversation.customerId}::uuid FOR SHARE`;
    await tx.$queryRaw`SELECT id FROM chat_conversations WHERE id=${id}::uuid FOR UPDATE`;
  }
  return conversation;
}
