import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { Prisma } from '../generated/prisma/client.js';
import { lockCatalogBranch, PUBLIC_SERVICE } from '../services/services.service.js';
import { mutationTransaction, requireMutationAuthority } from '../common/mutation-authority.js';
export interface StaffInput { name?: string; bio?: string | null; status?: 'ACTIVE' | 'INACTIVE'; isBookable?: boolean; publicVisible?: boolean }
export interface StaffQuery { page: number; limit: number; search?: string; branchId?: string; serviceId?: string }
export const PUBLIC_STAFF: Prisma.StaffProfileWhereInput = { deletedAt: null, status: 'ACTIVE', isBookable: true, publicVisible: true,
  branch: { deletedAt: null, status: 'APPROVED', business: { deletedAt: null, status: 'APPROVED' }, OR: [{ district: { province: { code: 'HCM' } } }, { ward: { province: { code: 'HCM' } } }] } };
const publicSelect = { id: true, branchId: true, name: true, bio: true, isBookable: true } as const;
export async function lockStaff(tx: Prisma.TransactionClient, actor: Actor, id: string) {
  const initial = await tx.staffProfile.findUnique({ where: { id }, select: { branchId: true } });
  if (!initial) throw new NotFoundException('Staff resource not found');
  const branch = await lockCatalogBranch(tx, actor, initial.branchId);
  await tx.$queryRaw`SELECT id FROM staff_profiles WHERE id=${id}::uuid FOR UPDATE`;
  const staff = await tx.staffProfile.findFirst({ where: { id, branchId: branch.id, deletedAt: null } });
  if (!staff) throw new NotFoundException('Staff resource not found');
  return { staff, branch };
}
@Injectable()
export class StaffService {
  constructor(private readonly prisma: PrismaService) {}
  async list(query: StaffQuery, privateBranchId?: string) {
    const where: Prisma.StaffProfileWhereInput = { AND: [privateBranchId ? { branchId: privateBranchId, deletedAt: null } : PUBLIC_STAFF,
      { ...(query.branchId ? { branchId: query.branchId } : {}), ...(query.search ? { name: { contains: query.search, mode: 'insensitive' } } : {}),
        ...(query.serviceId ? { staff_service_staff: { some: { serviceId: query.serviceId, active: true, service: privateBranchId ? { deletedAt: null } : PUBLIC_SERVICE } } } : {}) }] };
    const [items, total] = await this.prisma.client.$transaction([
      this.prisma.client.staffProfile.findMany({ where, ...(privateBranchId ? {} : { select: publicSelect }), orderBy: [{ name: 'asc' }, { id: 'asc' }], skip: (query.page - 1) * query.limit, take: query.limit }),
      this.prisma.client.staffProfile.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return { items, total, page: query.page, limit: query.limit };
  }
  async get(id: string, privateRead = false) {
    const staff = await this.prisma.client.staffProfile.findFirst({ where: { AND: [{ id }, privateRead ? { deletedAt: null } : PUBLIC_STAFF] }, ...(privateRead ? {} : { select: publicSelect }) });
    if (!staff) throw new NotFoundException('Staff resource not found');
    return staff;
  }
  async write(actor: Actor, input: StaffInput, branchId?: string, id?: string, remove = false) {
    return mutationTransaction(this.prisma.client, async tx => {
      const locked = id ? await lockStaff(tx, actor, id) : null;
      const branch = locked?.branch ?? await lockCatalogBranch(tx, actor, branchId!);
      const disables = remove || input.isBookable === false || input.status === 'INACTIVE';
      const where: Prisma.BookingServiceWhereInput = { staffId: id ?? '00000000-0000-0000-0000-000000000000', booking: { status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] } } };
      const total = id && disables ? await tx.bookingService.count({ where }) : 0;
      if (remove && total) throw new ConflictException('Resolve active bookings before removing staff resource');
      const items = total ? await tx.bookingService.findMany({ where, select: { bookingId: true, startAt: true, endAt: true }, orderBy: [{ startAt: 'asc' }, { id: 'asc' }], take: 100 }) : [];
      const staff = id ? await tx.staffProfile.update({ where: { id }, data: remove ? { deletedAt: new Date(), isBookable: false, publicVisible: false } : input })
        : await tx.staffProfile.create({ data: { ...input, name: input.name!, branchId: branch.id } });
      await tx.auditLog.create({ data: { actorId: actor.userId, businessId: branch.businessId, branchId: branch.id,
        action: remove ? 'STAFF_DELETE' : id ? 'STAFF_UPDATE' : 'STAFF_CREATE', entityType: 'StaffProfile', entityId: staff.id } });
      await requireMutationAuthority(tx, actor, 'BUSINESS_OWNER', branch.businessId);
      return { ...staff, conflicts: { total, items, truncated: total > items.length } };
    });
  }
}
