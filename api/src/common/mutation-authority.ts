import { ConflictException, ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { setTimeout as delay } from 'node:timers/promises';
import { Prisma, PrismaClient } from '../generated/prisma/client.js';
import { Actor } from './tenant-scope.js';

type MutationRole = 'BUSINESS_OWNER' | 'PLATFORM_ADMIN';

export async function requireAccountAuthority(tx: Prisma.TransactionClient, actor: Actor) {
  if (!await tx.userSession.findFirst({ where: {
    id: actor.sessionId, userId: actor.userId, revokedAt: null, expiresAt: { gt: new Date() },
    user: { isActive: true, deletedAt: null },
  }, select: { id: true } })) throw new UnauthorizedException('Invalid session');
}

async function lockAccountRows(tx: Prisma.TransactionClient, actor: Actor, relatedUserIds: string[] = []) {
  const users = [...new Set([actor.userId, ...relatedUserIds])].sort();
  await tx.$queryRaw(Prisma.sql`SELECT id FROM users WHERE id IN (${Prisma.join(users.map(id => Prisma.sql`${id}::uuid`))}) ORDER BY id FOR NO KEY UPDATE NOWAIT`);
  await tx.$queryRaw`SELECT id FROM user_sessions WHERE id=${actor.sessionId}::uuid FOR SHARE NOWAIT`;
}

export async function lockAccountAuthority(tx: Prisma.TransactionClient, actor: Actor, relatedUserIds: string[] = []) {
  await lockAccountRows(tx, actor, relatedUserIds);
  await requireAccountAuthority(tx, actor);
}

// Resource locks are already held by legacy catalog/review writers. Never WAIT
// for identity locks here: auth/booking writers take identity before resources.
// NOWAIT + whole-transaction retry releases the resource instead of forming a
// resource -> actor -> resource deadlock. NO KEY UPDATE permits audit/outbox FKs.
export async function lockMutationAuthority(
  tx: Prisma.TransactionClient, actor: Actor, role: MutationRole,
  businessId: string | null, relatedUserIds: string[] = [],
) {
  await lockAccountRows(tx, actor, relatedUserIds);
  await tx.$queryRaw`SELECT g.id FROM user_roles g JOIN roles r ON r.id=g.role_id
    WHERE g.user_id=${actor.userId}::uuid AND g.business_id IS NOT DISTINCT FROM ${businessId}::uuid
    AND g.branch_id IS NULL AND r.code::text=${role}
    ORDER BY g.id FOR SHARE OF g NOWAIT`;
  await requireMutationAuthority(tx, actor, role, businessId);
}

// Read again after any later resource/document wait and before returning from
// the transaction. Locks fence revoke/disable/delete until COMMIT; fresh dates
// additionally reject natural session/grant expiry while resource locks wait.
export async function requireMutationAuthority(
  tx: Prisma.TransactionClient, actor: Actor, role: MutationRole, businessId: string | null,
) {
  const session = await tx.userSession.findFirst({ where: {
    id: actor.sessionId, userId: actor.userId, revokedAt: null, expiresAt: { gt: new Date() },
    user: { isActive: true, deletedAt: null },
  }, select: { id: true } });
  if (!session) throw new UnauthorizedException('Invalid session');
  const grant = await tx.userRole.findFirst({ where: {
    userId: actor.userId, businessId, branchId: null, role: { code: role },
    OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
  }, select: { id: true } });
  if (!grant) {
    if (role === 'PLATFORM_ADMIN') throw new ForbiddenException('Reviewer authority is no longer valid');
    throw new NotFoundException('Catalog resource not found');
  }
}

export function mutationLockUnavailable(error: unknown): boolean {
  const queue: unknown[] = [error], seen = new Set<object>();
  for (let n = 0; queue.length && n < 32; n++) {
    const value = queue.shift();
    if (!value || typeof value !== 'object' || seen.has(value)) continue;
    seen.add(value);
    const node = value as Record<string, unknown>;
    if (node.code === '55P03' || node.originalCode === '55P03') return true;
    for (const key of ['meta', 'cause', 'driverAdapterError']) if (node[key] && typeof node[key] === 'object') queue.push(node[key]);
  }
  return false;
}

export async function mutationTransaction<T>(client: PrismaClient, work: (tx: Prisma.TransactionClient) => Promise<T>, attempts = 4): Promise<T> {
  if (!Number.isInteger(attempts) || attempts < 1 || attempts > 8) throw new Error('Invalid mutation retry limit');
  for (let attempt = 0; ; attempt++) {
    try {
      // Explicit READ COMMITTED is essential: post-wait checks must see authority
      // changes committed during the wait, not an old transaction snapshot.
      return await client.$transaction(work, { isolationLevel: 'ReadCommitted' });
    } catch (error) {
      if (!mutationLockUnavailable(error)) throw error;
      if (attempt >= attempts - 1) throw new ConflictException('Authority is being changed; retry the request');
      await delay(20 * (attempt + 1));
    }
  }
}
