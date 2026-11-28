import { addressKit, type AddressFields, addressFields, bindAddressWard } from '../locations/addresskit.js';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { isUUID } from 'class-validator';
import { lockSelf } from '../customers/customer-access.js';
import { requireMediaSession } from '../media/media-access.js';
import { classifyBookingDatabaseFailure } from '../bookings/booking-db-errors.js';
import { snapshotBranchLocation } from './branch-location.js';

type Snapshot = ReturnType<typeof snapshotBranchLocation>;
type Request = Prisma.BranchChangeRequestGetPayload<{}>;
type Status = 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';
export interface BranchChangeInput extends AddressFields { address: string; wardId?: string | null; districtId?: string | null; registrationType: NonNullable<Snapshot['registrationType']>; mediaId: string; reason?: string }
export interface BranchChangeDecision { expectedVersion: number; decision: 'APPROVE' | 'REJECT'; note?: string }
const branchInclude = { business: { include: { owner: { select: { userId: true, deletedAt: true } } } } } as const;
type Branch = Prisma.BranchGetPayload<{ include: typeof branchInclude }>;
const canonicalId = (value: string | null | undefined) => value?.toLowerCase() ?? null;
const same = (a: Snapshot, b: Snapshot) => addressFields.every(k=>(a[k]??null)===(b[k]??null)) && a.address === b.address && canonicalId(a.wardId) === canonicalId(b.wardId) && canonicalId(a.districtId) === canonicalId(b.districtId) && a.registrationType === b.registrationType;
const relocated = (a: Snapshot, b: Snapshot) => addressFields.some(k=>(a[k]??null)!==(b[k]??null)) || a.address !== b.address || canonicalId(a.wardId) !== canonicalId(b.wardId) || canonicalId(a.districtId) !== canonicalId(b.districtId);
function pendingConstraint(error: unknown) {
  const queue: unknown[] = [error], seen = new Set<object>(); let unique = false, index = false, model = false, field = false;
  for (let n = 0; queue.length && n < 32; n++) {
    const value = queue.shift(); if (!value || typeof value !== 'object' || seen.has(value)) continue;
    seen.add(value); const row = value as Record<string, unknown>;
    if ([row.code, row.originalCode].some(code => code === 'P2002' || code === '23505')) unique = true;
    if ([row.target, row.index, row.constraint].includes('branch_change_requests_one_pending_per_branch')) index = true;
    if (row.modelName === 'BranchChangeRequest' || row.table === 'branch_change_requests') model = true;
    if ([row.target, row.fields].some(fields => Array.isArray(fields) && fields.length === 1 && ['branchId', 'branch_id'].includes(fields[0]))) field = true;
    for (const key of ['meta', 'cause', 'driverAdapterError', 'constraint']) if (row[key] && typeof row[key] === 'object') queue.push(row[key]);
  }
  return unique && (index || model && field);
}

// These snapshots are server-produced and persisted only through validated
// commands. Revalidate their shape before applying: never spread arbitrary JSON.
function readSnapshot(value: Prisma.JsonValue): Snapshot {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ConflictException('Branch change snapshot is unavailable');
  const row = value as Record<string, unknown>;
  if (typeof row.address !== 'string' || row.address.trim().length < 3 || row.address.length > 500
    || ![null, 'BUSINESS_LOCATION', 'ENTERPRISE_BRANCH', 'EXISTING_REGISTERED_ADDRESS'].includes(row.registrationType as string | null)
    || !(row.wardId === null || typeof row.wardId === 'string' && isUUID(row.wardId)) || !(row.districtId === null || typeof row.districtId === 'string' && isUUID(row.districtId))) throw new ConflictException('Branch change snapshot is unavailable');
  return { ...Object.fromEntries(addressFields.filter(k=>typeof row[k]==='string').map(k=>[k,row[k]])) as AddressFields, address: row.address, wardId: canonicalId(row.wardId as string | null), districtId: canonicalId(row.districtId as string | null), registrationType: row.registrationType as Snapshot['registrationType'] };
}

@Injectable()
export class BranchChangesService {
  constructor(private readonly prisma: PrismaService) {}

  private async owner(tx: Prisma.TransactionClient, actor: Actor, branchId: string, now: Date) {
    await requireMediaSession(tx, actor, now);
    const branch = await tx.branch.findFirst({ where: { id: branchId, deletedAt: null, business: { deletedAt: null, owner: { userId: actor.userId, deletedAt: null } } }, include: branchInclude });
    if (!branch || !await tx.userRole.findFirst({ where: { userId: actor.userId, businessId: branch.businessId, branchId: null, role: { code: 'BUSINESS_OWNER' }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, select: { id: true } })) throw new NotFoundException('Branch not found');
    return branch;
  }
  private async admin(tx: Prisma.TransactionClient, actor: Actor, now: Date) {
    await requireMediaSession(tx, actor, now);
    if (!await tx.userRole.findFirst({ where: { userId: actor.userId, businessId: null, branchId: null, role: { code: 'PLATFORM_ADMIN' }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, select: { id: true } })) throw new ForbiddenException('Reviewer access required');
  }
  private async branch(tx: Prisma.TransactionClient, id: string) {
    const branch = await tx.branch.findFirst({ where: { id, deletedAt: null, business: { deletedAt: null } }, include: branchInclude });
    if (!branch) throw new NotFoundException('Branch not found');
    return branch;
  }
  private async lockBranch(tx: Prisma.TransactionClient, actor: Actor, id: string) {
    await lockSelf(tx, actor);
    const ref = await tx.branch.findUnique({ where: { id }, select: { businessId: true } });
    if (!ref) throw new NotFoundException('Branch not found');
    // The same MVCC fence and lock order as catalogue/booking commands prevent
    // a booking from slipping between the impact check and address activation.
    await tx.$executeRaw`UPDATE businesses SET updated_at=updated_at WHERE id=${ref.businessId}::uuid`;
    await tx.$queryRaw`SELECT id FROM branches WHERE id=${id}::uuid FOR UPDATE`;
    await tx.$queryRaw`SELECT g.id FROM user_roles g JOIN roles r ON r.id=g.role_id WHERE g.user_id=${actor.userId}::uuid AND r.code IN ('BUSINESS_OWNER','PLATFORM_ADMIN') ORDER BY g.id FOR SHARE OF g`;
  }
  private async evidence(tx: Prisma.TransactionClient, branch: Branch, mediaId: string) {
    await tx.$queryRaw`SELECT id FROM media_files WHERE id=${mediaId}::uuid FOR SHARE`;
    if (!await tx.mediaFile.findFirst({ where: { id: mediaId, purpose: 'LEGAL_DOCUMENT', visibility: 'PRIVATE', mimeType: 'application/pdf', deletedAt: null, businessId: branch.businessId, branchId: branch.id }, select: { id: true } })) throw new ConflictException('Private branch PDF evidence is required');
  }
  private async location(tx: Prisma.TransactionClient, snapshot: Snapshot) {
    if (!snapshot.registrationType || !snapshot.wardId && !snapshot.districtId) throw new BadRequestException('Registration type and HCMC location are required');
    if (snapshot.wardId && !await tx.ward.findFirst({ where: { id: snapshot.wardId, province: { code: 'HCM' } }, select: { id: true } })) throw new BadRequestException('Ward must belong to Ho Chi Minh City');
    if (snapshot.districtId && !await tx.district.findFirst({ where: { id: snapshot.districtId, province: { code: 'HCM' } }, select: { id: true } })) throw new BadRequestException('District must belong to Ho Chi Minh City');
  }
  private async impact(tx: Prisma.TransactionClient, request: Request, now: Date) {
    const changesLocation = relocated(readSnapshot(request.baseSnapshot), readSnapshot(request.proposedSnapshot));
    if (!changesLocation || request.status !== 'PENDING') return { changesLocation, activeBookings: 0, legacyBookingsRequiringSnapshot: 0, items: [], total: 0, truncated: false };
    const where: Prisma.BookingWhereInput = { branchId: request.branchId, OR: [{ status: 'CHECKED_IN' }, { status: 'CONFIRMED' }, { status: 'PENDING', pendingExpiresAt: { gt: now } }] };
    const activeBookings = await tx.booking.count({ where });
    const legacyBookingsRequiringSnapshot = await tx.booking.count({ where: { branchId: request.branchId, branchLocationSnapshot: { equals: Prisma.DbNull } } });
    const items = await tx.booking.findMany({ where, select: { id: true, bookingCode: true, status: true, startAt: true, endAt: true }, orderBy: [{ startAt: 'asc' }, { id: 'asc' }], take: 20 });
    return { changesLocation, activeBookings, legacyBookingsRequiringSnapshot, items, total: activeBookings, truncated: activeBookings > items.length };
  }
  private async project(tx: Prisma.TransactionClient, request: Request, branch: Branch, now: Date) {
    const labels = async (snapshot: Snapshot) => {
      const ward = snapshot.wardId ? await tx.ward.findFirst({ where: { id: snapshot.wardId }, include: { province: true } }) : null;
      const district = snapshot.districtId ? await tx.district.findFirst({ where: { id: snapshot.districtId }, include: { province: true } }) : null;
      return { wardName: snapshot.wardName ?? ward?.name ?? null, districtName: district?.name ?? null, provinceName: snapshot.provinceName ?? ward?.province?.name ?? district?.province?.name ?? null };
    };
    const base = readSnapshot(request.baseSnapshot), proposed = readSnapshot(request.proposedSnapshot), baseLocation = await labels(base), proposedLocation = await labels(proposed);
    return { ...request, baseSnapshot: { ...base, ...baseLocation }, proposedSnapshot: { ...proposed, ...proposedLocation }, branch: { id: branch.id, name: branch.name, address: branch.address, status: branch.status, wardId: branch.wardId, districtId: branch.districtId, registrationType: branch.registrationType, business: { id: branch.business.id, name: branch.business.name } }, baseLocation, proposedLocation, impact: await this.impact(tx, request, now) };
  }
  private async lockEvidence(tx: Prisma.TransactionClient, branch: Branch, mediaId: string) {
    const previous = await tx.branchDocument.findUnique({ where: { branchId_documentType: { branchId: branch.id, documentType: 'BRANCH_REGISTRATION' } } });
    for (const id of [...new Set([mediaId, ...(previous ? [previous.mediaId] : [])])].sort()) await tx.$queryRaw`SELECT id FROM media_files WHERE id=${id}::uuid FOR UPDATE`;
    if (previous) await tx.$queryRaw`SELECT id FROM branch_documents WHERE id=${previous.id}::uuid FOR UPDATE`;
    await this.evidence(tx, branch, mediaId);
    return previous;
  }
  private async applyEvidence(tx: Prisma.TransactionClient, actor: Actor, branch: Branch, request: Request, note: string | null, now: Date) {
    const previous = await this.lockEvidence(tx, branch, request.mediaId);
    if ((previous?.mediaId ?? null) !== request.previousMediaId) throw new ConflictException({ code: 'BRANCH_CHANGE_STALE_EVIDENCE', message: 'Approved evidence changed; submit a new request' });
    const data = { mediaId: request.mediaId, status: 'APPROVED' as const, submittedAt: request.submittedAt, reviewedById: actor.userId, reviewedAt: now, reviewNote: note };
    // Preserve the existing frozen media-identity trigger: replacement is an
    // explicit delete/insert of the current link, retaining its logical ID and
    // creation date. Private bytes and their ownership are never rewritten.
    if (previous) await tx.branchDocument.delete({ where: { id: previous.id } });
    const document = await tx.branchDocument.create({ data: { ...data, branchId: branch.id, documentType: 'BRANCH_REGISTRATION', ...(previous ? { id: previous.id, createdAt: previous.createdAt } : {}) } });
    await tx.auditLog.create({ data: { actorId: actor.userId, businessId: branch.businessId, branchId: branch.id, action: 'BRANCH_CHANGE_DOCUMENT_REPLACED', entityType: 'BranchDocument', entityId: document.id, metadata: { requestId: request.id, mediaId: request.mediaId, ...(previous ? { previousMediaId: previous.mediaId } : {}) } } });
  }
  private async emit(tx: Prisma.TransactionClient, actor: Actor, branch: Branch, request: Request, eventType: string) {
    await tx.auditLog.create({ data: { actorId: actor.userId, businessId: branch.businessId, branchId: branch.id, action: eventType, entityType: 'BranchChangeRequest', entityId: request.id, metadata: { version: request.version, status: request.status } } });
    await tx.notificationOutbox.create({ data: { eventType, aggregateId: request.id, userId: branch.business.owner.userId, dedupeKey: `branch-change:${request.id}:${request.version}:${eventType}:${branch.business.owner.userId}`, payload: { businessId: branch.businessId, branchId: branch.id, requestId: request.id, status: request.status } } });
  }
  private async write<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    for (let attempt = 0; attempt < 4; attempt++) {
      try { return await this.prisma.client.$transaction(work, { isolationLevel: 'Serializable', maxWait: 5000, timeout: 15000 }); }
      catch (error) {
        if (pendingConstraint(error)) throw new ConflictException({ code: 'BRANCH_CHANGE_PENDING', message: 'This branch already has a pending change request' });
        if (classifyBookingDatabaseFailure(error) !== 'RETRY_TRANSACTION') throw error;
        if (attempt === 3) throw new ConflictException('Branch change changed concurrently; reload and retry');
      }
    }
    throw new ConflictException('Branch change changed concurrently; reload and retry');
  }
  listOwner(actor: Actor, branchId: string, page: number, limit: number) {
    return this.prisma.client.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY'); const now = new Date(), branch = await this.owner(tx, actor, branchId, now);
      const where = { branchId }, total = await tx.branchChangeRequest.count({ where });
      const rows = await tx.branchChangeRequest.findMany({ where, orderBy: [{ submittedAt: 'desc' }, { id: 'asc' }], skip: (page - 1) * limit, take: limit });
      return { items: await Promise.all(rows.map(row => this.project(tx, row, branch, now))), total, page, limit };
    }, { isolationLevel: 'RepeatableRead', timeout: 15000 });
  }
  create(actor: Actor, branchId: string, input: BranchChangeInput) {
    return this.write(async tx => {
      await this.lockBranch(tx, actor, branchId); const now = new Date(), branch = await this.owner(tx, actor, branchId, now);
      if (branch.status !== 'APPROVED' || branch.business.status !== 'APPROVED') throw new ConflictException('Approved branch and business are required');
      if (await tx.branchChangeRequest.findFirst({ where: { branchId, status: 'PENDING' }, select: { id: true } })) throw new ConflictException({ code: 'BRANCH_CHANGE_PENDING', message: 'This branch already has a pending change request' });
      if(addressFields.some(k=>input[k]!==undefined)){ const a=await addressKit.resolve(input);input={...input,...a,address:await addressKit.format(a),wardId:await bindAddressWard(tx,a),districtId:null}; }
      const baseSnapshot = snapshotBranchLocation(branch), proposedSnapshot: Snapshot = { ...Object.fromEntries(addressFields.filter(k=>input[k]!=null).map(k=>[k,input[k]])), address: input.address.trim(), wardId: canonicalId(input.wardId), districtId: canonicalId(input.districtId), registrationType: input.registrationType };
      if (same(baseSnapshot, proposedSnapshot)) throw new BadRequestException('No reviewable branch information changed');
      await this.location(tx, proposedSnapshot); const previous = await this.lockEvidence(tx, branch, input.mediaId);
      const request = await tx.branchChangeRequest.create({ data: { branchId, requestedById: actor.userId, mediaId: input.mediaId, previousMediaId: previous?.mediaId ?? null, baseSnapshot, proposedSnapshot, reason: input.reason?.trim() || null } });
      await this.emit(tx, actor, branch, request, 'BRANCH_CHANGE_SUBMITTED'); await this.owner(tx, actor, branchId, new Date());
      return this.project(tx, request, branch, now);
    });
  }
  withdraw(actor: Actor, branchId: string, id: string, expectedVersion: number) {
    return this.write(async tx => {
      await this.lockBranch(tx, actor, branchId); const now = new Date(), branch = await this.owner(tx, actor, branchId, now);
      await tx.$queryRaw`SELECT id FROM branch_change_requests WHERE id=${id}::uuid FOR UPDATE`;
      const request = await tx.branchChangeRequest.findFirst({ where: { id, branchId } });
      if (!request) throw new NotFoundException('Branch change request not found');
      if (request.status !== 'PENDING' || request.version !== expectedVersion) throw new ConflictException('Branch change request changed; reload before withdrawing');
      const result = await tx.branchChangeRequest.update({ where: { id }, data: { status: 'WITHDRAWN', version: { increment: 1 } } });
      await this.emit(tx, actor, branch, result, 'BRANCH_CHANGE_WITHDRAWN'); await this.owner(tx, actor, branchId, new Date());
      return this.project(tx, result, branch, now);
    });
  }
  listAdmin(actor: Actor, status: Status, page: number, limit: number) {
    return this.prisma.client.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY'); await this.admin(tx, actor, new Date());
      const where = { status, branch: { deletedAt: null, business: { deletedAt: null } } }, total = await tx.branchChangeRequest.count({ where });
      const items = await tx.branchChangeRequest.findMany({ where, include: { branch: { select: { id: true, name: true, status: true, address: true, business: { select: { id: true, name: true } } } } }, orderBy: [{ submittedAt: 'asc' }, { id: 'asc' }], skip: (page - 1) * limit, take: limit });
      return { items, total, page, limit };
    }, { isolationLevel: 'RepeatableRead', timeout: 15000 });
  }
  detailAdmin(actor: Actor, id: string) {
    return this.prisma.client.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY'); const now = new Date(); await this.admin(tx, actor, now);
      const request = await tx.branchChangeRequest.findUnique({ where: { id } }); if (!request) throw new NotFoundException('Branch change request not found');
      return this.project(tx, request, await this.branch(tx, request.branchId), now);
    }, { isolationLevel: 'RepeatableRead', timeout: 15000 });
  }
  async review(actor: Actor, id: string, input: BranchChangeDecision) {
    const ref = await this.prisma.client.branchChangeRequest.findUnique({ where: { id }, select: { branchId: true } });
    if (!ref) throw new NotFoundException('Branch change request not found');
    const note = input.note?.trim() || null; if (input.decision === 'REJECT' && !note) throw new BadRequestException('Rejection reason is required');
    return this.write(async tx => {
      await this.lockBranch(tx, actor, ref.branchId); const now = new Date(); await this.admin(tx, actor, now);
      const branch = await this.branch(tx, ref.branchId); if (branch.business.owner.userId === actor.userId) throw new ForbiddenException('Reviewer cannot approve own business');
      await tx.$queryRaw`SELECT id FROM branch_change_requests WHERE id=${id}::uuid FOR UPDATE`;
      const request = await tx.branchChangeRequest.findFirst({ where: { id, branchId: branch.id } }); if (!request) throw new NotFoundException('Branch change request not found');
      if (request.status !== 'PENDING' || request.version !== input.expectedVersion) throw new ConflictException('Branch change request changed; reload before reviewing');
      let current = branch;
      if (input.decision === 'APPROVE') {
        if (branch.status !== 'APPROVED' || branch.business.status !== 'APPROVED') throw new ConflictException('Approved branch and business are required');
        const base = readSnapshot(request.baseSnapshot), proposed = readSnapshot(request.proposedSnapshot);
        if (!same(base, snapshotBranchLocation(branch))) throw new ConflictException({ code: 'BRANCH_CHANGE_STALE_BASE', message: 'Approved branch information changed; submit a new request' });
        await this.location(tx, proposed); await this.evidence(tx, branch, request.mediaId);
        const impact = await this.impact(tx, request, now);
        if (impact.activeBookings) throw new ConflictException({ code: 'BRANCH_CHANGE_ACTIVE_BOOKINGS', message: 'Resolve affected bookings before applying a location change', impact });
        if (impact.legacyBookingsRequiringSnapshot) throw new ConflictException({ code: 'BRANCH_CHANGE_LEGACY_SNAPSHOTS', message: 'Legacy booking locations must be preserved in a separately approved preparation before applying this address', impact });
        current = await tx.branch.update({ where: { id: branch.id }, data: { ...Object.fromEntries(addressFields.map(k=>[k,proposed[k]??null])), address: proposed.address, wardId: proposed.wardId, districtId: proposed.districtId, registrationType: proposed.registrationType }, include: branchInclude });
        await this.applyEvidence(tx, actor, branch, request, note, now);
      }
      const result = await tx.branchChangeRequest.update({ where: { id }, data: { status: input.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED', version: { increment: 1 }, reviewedById: actor.userId, reviewedAt: now, reviewNote: note, appliedAt: input.decision === 'APPROVE' ? now : null } });
      await this.emit(tx, actor, branch, result, 'BRANCH_CHANGE_REVIEWED'); await this.admin(tx, actor, new Date());
      return this.project(tx, result, current, now);
    });
  }
}
