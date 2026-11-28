import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { classifyBookingDatabaseFailure } from '../bookings/booking-db-errors.js';
import { lockMediaUpload, requireMediaOwner } from '../media/media-access.js';
import { GalleryQuery } from '../media/dto/gallery.dto.js';
import { AttachDocument, ReplaceDocument } from './dto/documents.dto.js';
type Kind = 'BUSINESS' | 'BRANCH';
const select = { id: true, documentType: true, mediaId: true, status: true, submittedAt: true, reviewedAt: true, reviewNote: true, createdAt: true, updatedAt: true } as const;
async function scope(tx: Prisma.TransactionClient, kind: Kind, id: string) {
  if (!isUUID(id)) throw new BadRequestException('Invalid document target');
  if (kind === 'BUSINESS') {
    const target = await tx.business.findFirst({ where: { id, deletedAt: null }, select: { id: true, status: true } });
    if (target) return { businessId: target.id, branchId: null, status: target.status };
  } else {
    const target = await tx.branch.findFirst({ where: { id, deletedAt: null, business: { deletedAt: null } }, select: { id: true, businessId: true, status: true } });
    if (target) return { businessId: target.businessId, branchId: target.id, status: target.status };
  }
  throw new NotFoundException('Document target not found');
}
function project<T extends { mediaId: string }>(document: T) { return { ...document, contentUrl: `/api/v1/media/${document.mediaId}/content` }; }
@Injectable()
export class DocumentsService {
  constructor(private readonly prisma: PrismaService) {}
  list(actor: Actor, kind: Kind, id: string, query: GalleryQuery) {
    return this.prisma.client.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY'); const target = await scope(tx, kind, id); await requireMediaOwner(tx, actor, target.businessId, target.branchId);
      const [items, total] = kind === 'BUSINESS' ? [await tx.businessDocument.findMany({ where: { businessId: id }, select, orderBy: [{ documentType: 'asc' }, { id: 'asc' }], skip: (query.page - 1) * query.limit, take: query.limit }), await tx.businessDocument.count({ where: { businessId: id } })]
        : [await tx.branchDocument.findMany({ where: { branchId: id, documentType: 'BRANCH_REGISTRATION' }, select, orderBy: [{ documentType: 'asc' }, { id: 'asc' }], skip: (query.page - 1) * query.limit, take: query.limit }), await tx.branchDocument.count({ where: { branchId: id, documentType: 'BRANCH_REGISTRATION' } })];
      return { items: items.map(project), total, page: query.page, limit: query.limit, targetKind: kind, targetId: id, businessId: target.businessId, branchId: target.branchId };
    }, { isolationLevel: 'RepeatableRead', timeout: 15000 });
  }
  async write(actor: Actor, kind: Kind, id: string, body: AttachDocument | ReplaceDocument, documentId?: string) {
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        return await this.prisma.client.$transaction(async tx => {
          const initial = await scope(tx, kind, id); await requireMediaOwner(tx, actor, initial.businessId, initial.branchId); await lockMediaUpload(tx, actor, 'LEGAL_DOCUMENT', initial.businessId, initial.branchId);
          const target = await scope(tx, kind, id);
          if (!['DRAFT', 'REJECTED'].includes(target.status)) throw new ConflictException('Documents can only change while the target is draft or rejected');
          const existing = documentId ? kind === 'BUSINESS' ? await tx.businessDocument.findFirst({ where: { id: documentId, businessId: id }, select }) : await tx.branchDocument.findFirst({ where: { id: documentId, branchId: id }, select }) : null;
          if (documentId && !existing) throw new NotFoundException('Document not found');
          for (const mediaId of [...new Set([body.mediaId, ...(existing ? [existing.mediaId] : [])].map(value => value.toLowerCase()))].sort()) await tx.$queryRaw`SELECT id FROM media_files WHERE id=${mediaId}::uuid FOR UPDATE`;
          if (!await tx.mediaFile.findFirst({ where: { id: body.mediaId, purpose: 'LEGAL_DOCUMENT', visibility: 'PRIVATE', deletedAt: null, businessId: target.businessId, branchId: target.branchId }, select: { id: true } })) throw new BadRequestException('Private legal evidence unavailable for this target');
          if (documentId) {
            if (kind === 'BUSINESS') await tx.$queryRaw`SELECT id FROM business_documents WHERE id=${documentId}::uuid FOR UPDATE`;
            else await tx.$queryRaw`SELECT id FROM branch_documents WHERE id=${documentId}::uuid FOR UPDATE`;
            if (+existing!.updatedAt !== +new Date((body as ReplaceDocument).expectedUpdatedAt)) throw new ConflictException('Document changed; reload before replacing');
          } else {
            const documentType = (body as AttachDocument).documentType;
            if (kind === 'BRANCH' && documentType !== 'BRANCH_REGISTRATION') throw new BadRequestException('Branch documents must use the branch registration type');
            if (kind === 'BUSINESS' ? await tx.businessDocument.findUnique({ where: { businessId_documentType: { businessId: id, documentType } }, select: { id: true } }) : await tx.branchDocument.findUnique({ where: { branchId_documentType: { branchId: id, documentType } }, select: { id: true } })) throw new ConflictException('Document type already exists; replace its latest evidence explicitly');
          }
          const data = { mediaId: body.mediaId, status: 'SUBMITTED' as const, submittedAt: new Date(), reviewedAt: null, reviewedById: null, reviewNote: null };
          // Frozen SQL forbids rewriting media identity on an existing link.
          // Replace the latest link explicitly inside this transaction, keeping
          // its logical ID/creation date and auditing the prior private media.
          if (documentId) {
            if (kind === 'BUSINESS') await tx.businessDocument.delete({ where: { id: documentId } });
            else await tx.branchDocument.delete({ where: { id: documentId } });
          }
          const identity = existing ? { id: existing.id, createdAt: existing.createdAt, documentType: existing.documentType } : { documentType: (body as AttachDocument).documentType };
          const document = kind === 'BUSINESS' ? await tx.businessDocument.create({ data: { ...data, ...identity, businessId: id }, select }) : await tx.branchDocument.create({ data: { ...data, ...identity, branchId: id }, select });
          await tx.auditLog.create({ data: { actorId: actor.userId, businessId: target.businessId, branchId: target.branchId, action: documentId ? 'DOCUMENT_REPLACE' : 'DOCUMENT_ATTACH', entityType: kind === 'BUSINESS' ? 'BusinessDocument' : 'BranchDocument', entityId: document.id, metadata: { mediaId: body.mediaId, ...(existing ? { previousMediaId: existing.mediaId } : {}) } } });
          await requireMediaOwner(tx, actor, target.businessId, target.branchId); return project(document);
        }, { isolationLevel: 'Serializable', maxWait: 5000, timeout: 15000 });
      } catch (error) { if (classifyBookingDatabaseFailure(error) !== 'RETRY_TRANSACTION') throw error; if (attempt === 3) throw new ConflictException('Document target changed concurrently; retry'); }
    }
    throw new ConflictException('Document target changed concurrently; retry');
  }
}
