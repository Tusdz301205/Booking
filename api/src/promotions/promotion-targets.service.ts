import { BadRequestException, ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { Actor } from '../common/tenant-scope.js';
import { Prisma } from '../generated/prisma/client.js';

export interface PromotionTargets { targetMode: 'ALL' | 'SELECTED'; serviceIds: string[]; comboIds: string[] }
const uuid = (value: unknown): value is string => typeof value === 'string' && isUUID(value);
export function normalizePromotionTargets(input: unknown): PromotionTargets {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new BadRequestException('Promotion targets are required');
  const data = input as Record<string, unknown>;
  if (Object.keys(data).some(key => !['targetMode', 'serviceIds', 'comboIds'].includes(key)) || typeof data.targetMode !== 'string' || !['ALL', 'SELECTED'].includes(data.targetMode)) throw new BadRequestException('Invalid promotion targets');
  const ids = (value: unknown): string[] => {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.length > 100 || !value.every(uuid)) throw new BadRequestException('Use at most 100 target UUIDs');
    const result = value.map(id => id.toLowerCase()).sort();
    if (new Set(result).size !== result.length) throw new BadRequestException('Duplicate promotion targets');
    return result;
  };
  const serviceIds = ids(data.serviceIds), comboIds = ids(data.comboIds), count = serviceIds.length + comboIds.length;
  if (count > 100 || (data.targetMode === 'ALL' ? count !== 0 : count === 0)) throw new BadRequestException('ALL has no explicit targets; SELECTED requires 1 to 100 targets');
  return { targetMode: data.targetMode as PromotionTargets['targetMode'], serviceIds, comboIds };
}

// Every caller owns the transaction. Business tuple writes share the catalogue
// fence used by booking creation and service/combo edits; no nested transaction.
export async function lockPromotionScope(tx: Prisma.TransactionClient, actor: Actor, businessId: string, branchId: string | null) {
  if (!uuid(businessId) || (branchId !== null && !uuid(branchId))) throw new BadRequestException('Invalid promotion scope');
  await tx.$queryRaw`SELECT id FROM users WHERE id=${actor.userId}::uuid FOR NO KEY UPDATE`;
  await tx.$queryRaw`SELECT id FROM user_sessions WHERE id=${actor.sessionId}::uuid FOR SHARE`;
  await tx.$executeRaw`UPDATE businesses SET updated_at=updated_at WHERE id=${businessId}::uuid`;
  if (branchId) await tx.$queryRaw`SELECT id FROM branches WHERE id=${branchId}::uuid FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM business_owner_profiles WHERE user_id=${actor.userId}::uuid FOR SHARE`;
  const business = await tx.business.findFirst({ where: { id: businessId, deletedAt: null, owner: { userId: actor.userId, deletedAt: null } }, select: { id: true } });
  if (!business || (branchId && !await tx.branch.findFirst({ where: { id: branchId, businessId, deletedAt: null }, select: { id: true } }))) throw new NotFoundException('Promotion scope not found');
  const grant = await tx.userRole.findFirst({ where: { userId: actor.userId, businessId, branchId: null, role: { code: 'BUSINESS_OWNER' } }, select: { id: true } });
  if (!grant) throw new ForbiddenException('Owner access required');
  await tx.$queryRaw`SELECT id FROM user_roles WHERE id=${grant.id}::uuid FOR SHARE`;
  await requirePromotionOwner(tx, actor, businessId, branchId, new Date());
}

export async function requirePromotionOwner(tx: Prisma.TransactionClient, actor: Actor, businessId: string, branchId: string | null, now: Date) {
  if (!uuid(businessId) || (branchId !== null && !uuid(branchId))) throw new BadRequestException('Invalid promotion scope');
  if (!await tx.userSession.findFirst({ where: { id: actor.sessionId, userId: actor.userId, revokedAt: null, expiresAt: { gt: now }, user: { isActive: true, deletedAt: null } }, select: { id: true } })) throw new UnauthorizedException('Invalid session');
  if (!await tx.business.findFirst({ where: { id: businessId, deletedAt: null, owner: { userId: actor.userId, deletedAt: null } }, select: { id: true } }) || (branchId && !await tx.branch.findFirst({ where: { id: branchId, businessId, deletedAt: null }, select: { id: true } }))) throw new NotFoundException('Promotion scope not found');
  if (!await tx.userRole.findFirst({ where: { userId: actor.userId, businessId, branchId: null, role: { code: 'BUSINESS_OWNER' }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, select: { id: true } })) throw new ForbiddenException('Owner access required');
}

export async function validatePromotionTargets(tx: Prisma.TransactionClient, businessId: string, branchId: string | null, input: unknown) {
  if (!uuid(businessId) || (branchId !== null && !uuid(branchId))) throw new BadRequestException('Invalid promotion scope');
  const targets = normalizePromotionTargets(input);
  const branch = { businessId, deletedAt: null, ...(branchId ? { id: branchId } : {}) };
  const services = targets.serviceIds.length ? await tx.service.count({ where: { id: { in: targets.serviceIds }, deletedAt: null, category: { deletedAt: null }, branch } }) : 0;
  const combos = targets.comboIds.length ? await tx.combo.count({ where: { id: { in: targets.comboIds }, deletedAt: null, branch } }) : 0;
  if (services !== targets.serviceIds.length || combos !== targets.comboIds.length) throw new BadRequestException('Targets must belong to the promotion business and optional branch');
  return targets;
}

export async function replacePromotionTargets(tx: Prisma.TransactionClient, promotionId: string, targets: PromotionTargets) {
  await tx.promotionService.deleteMany({ where: { promotionId } });
  await tx.promotionCombo.deleteMany({ where: { promotionId } });
  await tx.promotion.update({ where: { id: promotionId }, data: { targetMode: targets.targetMode } });
  if (targets.serviceIds.length) await tx.promotionService.createMany({ data: targets.serviceIds.map(serviceId => ({ promotionId, serviceId })) });
  if (targets.comboIds.length) await tx.promotionCombo.createMany({ data: targets.comboIds.map(comboId => ({ promotionId, comboId })) });
}
