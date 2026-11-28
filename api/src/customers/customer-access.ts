import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { Actor } from '../common/tenant-scope.js';
export async function lockSelf(tx: Prisma.TransactionClient, actor: Actor) {
  await tx.$queryRaw`SELECT id FROM users WHERE id=${actor.userId}::uuid FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM user_sessions WHERE id=${actor.sessionId}::uuid FOR SHARE`;
  const now = new Date();
  if (!await tx.userSession.findFirst({ where: { id: actor.sessionId, userId: actor.userId, revokedAt: null, expiresAt: { gt: now }, user: { isActive: true, deletedAt: null } }, select: { id: true } })) throw new UnauthorizedException('Invalid session');
}
export async function lockCustomer(tx: Prisma.TransactionClient, actor: Actor) {
  if (!actor.customerId) throw new ForbiddenException('Customer profile required');
  await lockSelf(tx, actor);
  // A lock forces stale Serializable grant deletion to abort/retry, and keeps
  // authorization stable while the command commits its audit/outbox aggregate.
  await tx.$queryRaw`SELECT g.id FROM user_roles g JOIN roles r ON r.id=g.role_id
    WHERE g.user_id=${actor.userId}::uuid AND r.code='CUSTOMER'
    AND g.business_id IS NULL AND g.branch_id IS NULL
    ORDER BY g.id FOR SHARE OF g`;
  await tx.$queryRaw`SELECT id FROM customer_profiles WHERE id=${actor.customerId}::uuid AND user_id=${actor.userId}::uuid FOR UPDATE`;
  const now = new Date();
  if (!await tx.userSession.findFirst({ where: { id: actor.sessionId, userId: actor.userId, revokedAt: null, expiresAt: { gt: now }, user: { isActive: true, deletedAt: null } }, select: { id: true } })) throw new UnauthorizedException('Invalid session');
  if (!await tx.userRole.findFirst({ where: { userId: actor.userId, businessId: null, branchId: null, role: { code: 'CUSTOMER' }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] } })) throw new ForbiddenException('Customer access required');
  if (!await tx.customerProfile.findFirst({ where: { id: actor.customerId, userId: actor.userId, deletedAt: null }, select: { id: true } })) throw new ForbiddenException('Customer profile required');
  return actor.customerId;
}
