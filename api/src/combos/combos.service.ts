import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { Prisma } from '../generated/prisma/client.js';
import { lockCatalogBranch, PUBLIC_SERVICE } from '../services/services.service.js';
import { mutationTransaction, requireMutationAuthority } from '../common/mutation-authority.js';
import { ComboQuery, CreateCombo, PatchCombo } from './dto/combos.dto.js';
const publicCombo: Prisma.ComboWhereInput = { deletedAt: null, active: true,
  branch: { deletedAt: null, status: 'APPROVED', business: { deletedAt: null, status: 'APPROVED' }, OR: [{ district: { province: { code: 'HCM' } } }, { ward: { province: { code: 'HCM' } } }] },
  combo_service_combo: { some: {}, every: { service: PUBLIC_SERVICE, OR: [{ variantId: null }, { variant: { active: true, deletedAt: null } }] } } };
export { publicCombo as PUBLIC_COMBO };
const select = { id: true, branchId: true, name: true, description: true, price: true, active: true, updatedAt: true,
  combo_service_combo: { take: 100, orderBy: { sortOrder: 'asc' as const }, select: { serviceId: true, variantId: true, quantity: true, sortOrder: true,
    service: { select: { name: true, price: true, durationMinutes: true } }, variant: { select: { name: true, price: true, durationMinutes: true } } } } } satisfies Prisma.ComboSelect;
type SelectedCombo = Prisma.ComboGetPayload<{ select: typeof select }>;
const project = (item: SelectedCombo) => {
  const { combo_service_combo: members, ...combo } = item;
  return { ...combo, members, totalUnits: members.reduce((n, m) => n + m.quantity, 0),
    durationMinutes: members.reduce((n, m) => n + m.quantity * (m.variant?.durationMinutes ?? m.service.durationMinutes), 0) };
};
@Injectable()
export class CombosService {
  constructor(private readonly prisma: PrismaService) {}
  async list(query: ComboQuery, privateBranchId?: string) {
    const where: Prisma.ComboWhereInput = { AND: [privateBranchId ? { branchId: privateBranchId, deletedAt: null } : publicCombo,
      { ...(query.branchId ? { branchId: query.branchId } : {}), ...(query.search ? { name: { contains: query.search, mode: 'insensitive' } } : {}) }] };
    const [items, total] = await this.prisma.client.$transaction([
      this.prisma.client.combo.findMany({ where, select, orderBy: [{ name: 'asc' }, { id: 'asc' }], skip: (query.page - 1) * query.limit, take: query.limit }),
      this.prisma.client.combo.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return { items: items.map(project), total, page: query.page, limit: query.limit };
  }
  async get(id: string, privateRead = false) {
    const item = await this.prisma.client.$transaction(tx => tx.combo.findFirst({ where: { AND: [{ id }, privateRead ? { deletedAt: null } : publicCombo] }, select }), { isolationLevel: 'RepeatableRead' });
    if (!item) throw new NotFoundException('Combo not found');
    return project(item);
  }
  async write(actor: Actor, input: CreateCombo | PatchCombo, branchId?: string, id?: string, remove = false) {
    const { members, ...metadata } = input;
    if (members && (new Set(members.map(m => m.serviceId)).size !== members.length || new Set(members.map(m => m.sortOrder)).size !== members.length
      || members.some(m => m.sortOrder >= members.length) || members.reduce((n, m) => n + m.quantity, 0) > 100)) throw new BadRequestException('Use distinct services, contiguous order from zero and at most 100 units');
    return mutationTransaction(this.prisma.client, async tx => {
      const initial = id ? await tx.combo.findUnique({ where: { id }, select: { branchId: true } }) : null;
      const targetBranch = initial?.branchId ?? branchId;
      if (!targetBranch) throw new NotFoundException('Combo not found');
      const branch = await lockCatalogBranch(tx, actor, targetBranch);
      if (id) {
        await tx.$queryRaw`SELECT id FROM combos WHERE id=${id}::uuid FOR UPDATE`;
        if (!await tx.combo.findFirst({ where: { id, deletedAt: null } })) throw new NotFoundException('Combo not found');
      }
      if (members) {
        const services = await tx.service.findMany({ where: { id: { in: members.map(m => m.serviceId) }, branchId: branch.id, deletedAt: null, category: { deletedAt: null } }, select: { id: true } });
        if (services.length !== members.length) throw new BadRequestException('Combo services must be available in the same branch');
        for (const member of members) if (member.variantId && !await tx.serviceVariant.findFirst({ where: { id: member.variantId, serviceId: member.serviceId, deletedAt: null } })) throw new BadRequestException('Variant must belong to the member service');
      }
      const combo = id ? await tx.combo.update({ where: { id }, data: remove ? { deletedAt: new Date(), active: false } : metadata })
        : await tx.combo.create({ data: { ...metadata as Omit<CreateCombo, 'members'>, branchId: branch.id } });
      if (members) {
        await tx.comboService.deleteMany({ where: { comboId: combo.id } });
        await tx.comboService.createMany({ data: members.map(m => ({ ...m, comboId: combo.id })) });
      }
      await tx.auditLog.create({ data: { actorId: actor.userId, businessId: branch.businessId, branchId: branch.id,
        action: remove ? 'COMBO_DELETE' : id ? 'COMBO_UPDATE' : 'COMBO_CREATE', entityType: 'Combo', entityId: combo.id } });
      const result = project(await tx.combo.findUniqueOrThrow({ where: { id: combo.id }, select }));
      await requireMutationAuthority(tx, actor, 'BUSINESS_OWNER', branch.businessId);
      return result;
    });
  }
}
