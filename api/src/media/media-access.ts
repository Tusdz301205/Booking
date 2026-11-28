import { BadRequestException, ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { Prisma } from '../generated/prisma/client.js';
import { Actor } from '../common/tenant-scope.js';
import { lockSelf } from '../customers/customer-access.js';
import { PUBLIC_SERVICE } from '../services/services.service.js';
import { PUBLIC_COMBO } from '../combos/combos.service.js';
import { PUBLIC_STAFF } from '../staff/staff.service.js';
import type { UploadPurpose } from './media-content.js';
import { PUBLIC_CATEGORY_COVER } from '../services/category-cover.js';
const publicBranch: Prisma.BranchWhereInput = { deletedAt: null, status: 'APPROVED', OR: [{ district: { province: { code: 'HCM' } } }, { ward: { province: { code: 'HCM' } } }], business: { deletedAt: null, status: 'APPROVED' } };
const mediaSelect = { id: true, purpose: true, businessId: true, branchId: true, uploaderId: true, storageKey: true, mimeType: true, sizeBytes: true, sha256: true, visibility: true } as const;
export async function requireMediaSession(tx: Prisma.TransactionClient, actor: Actor, now = new Date()) {
  if (!await tx.userSession.findFirst({ where: { id: actor.sessionId, userId: actor.userId, revokedAt: null, expiresAt: { gt: now }, user: { isActive: true, deletedAt: null } }, select: { id: true } })) throw new UnauthorizedException('Invalid session');
}
export async function requireMediaOwner(tx: Prisma.TransactionClient, actor: Actor, businessId: string, branchId: string | null, now = new Date()) {
  if (!isUUID(businessId) || branchId !== null && !isUUID(branchId)) throw new BadRequestException('Invalid media scope');
  await requireMediaSession(tx, actor, now);
  if (!await tx.business.findFirst({ where: { id: businessId, deletedAt: null, owner: { userId: actor.userId, deletedAt: null } }, select: { id: true } }) || branchId && !await tx.branch.findFirst({ where: { id: branchId, businessId, deletedAt: null }, select: { id: true } })) throw new NotFoundException('Media scope not found');
  if (!await tx.userRole.findFirst({ where: { userId: actor.userId, businessId, branchId: null, role: { code: 'BUSINESS_OWNER' }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, select: { id: true } })) throw new ForbiddenException('Owner access required');
}
// Upload/update commands own the outer transaction and keep the same actor-first
// ordering as profile/catalogue commands. Recheck time after any lock wait.
export async function lockMediaUpload(tx: Prisma.TransactionClient, actor: Actor, purpose: UploadPurpose, businessId: string | null, branchId: string | null) {
  await lockSelf(tx, actor);
  if (purpose === 'AVATAR') {
    if (businessId !== null || branchId !== null) throw new BadRequestException('Avatar has personal scope');
    return;
  }
  if (!businessId || !isUUID(businessId) || branchId !== null && !isUUID(branchId)) throw new BadRequestException('Tenant media requires a valid business scope');
  await tx.$executeRaw`UPDATE businesses SET updated_at=updated_at WHERE id=${businessId}::uuid`;
  if (branchId) await tx.$queryRaw`SELECT id FROM branches WHERE id=${branchId}::uuid FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM business_owner_profiles WHERE user_id=${actor.userId}::uuid FOR SHARE`;
  await tx.$queryRaw`SELECT g.id FROM user_roles g JOIN roles r ON r.id=g.role_id WHERE g.user_id=${actor.userId}::uuid AND g.business_id=${businessId}::uuid AND g.branch_id IS NULL AND r.code='BUSINESS_OWNER' ORDER BY g.id FOR SHARE OF g`;
  await requireMediaOwner(tx, actor, businessId, branchId, new Date());
}
export async function requirePrivateMedia(tx: Prisma.TransactionClient, actor: Actor, id: string) {
  await requireMediaSession(tx, actor);
  const media = await tx.mediaFile.findFirst({ where: { id, deletedAt: null }, select: mediaSelect });
  if (!media) throw new NotFoundException('Media not found');
  if(media.purpose==='REVIEW_PHOTO'){
    if(media.uploaderId===actor.userId)return media;
    if(!media.businessId||!await tx.reviewPhoto.findFirst({where:{mediaId:id,reviewId:{not:null}},select:{id:true}}))throw new NotFoundException('Media not found');
    await requireMediaOwner(tx,actor,media.businessId,media.branchId);return media;
  }
  if (media.purpose === 'AVATAR') {
    if (media.uploaderId !== actor.userId || media.businessId || media.branchId) throw new NotFoundException('Media not found');
    return media;
  }
  const now = new Date();
  // Reviewers may open only evidence and the logo currently linked to a live
  // review target, never arbitrary uploads from that business.
  if ((media.purpose === 'LEGAL_DOCUMENT' || media.purpose === 'PROMOTIONAL') && await tx.userRole.findFirst({ where: { userId: actor.userId, businessId: null, branchId: null, role: { code: 'PLATFORM_ADMIN' }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, select: { id: true } })) {
    if (media.purpose === 'LEGAL_DOCUMENT' && (await tx.businessDocument.findFirst({ where: { mediaId: id, business: { deletedAt: null } }, select: { id: true } }) || await tx.branchDocument.findFirst({ where: { mediaId: id, branch: { deletedAt: null, business: { deletedAt: null } } }, select: { id: true } }))) return media;
    if (media.purpose === 'LEGAL_DOCUMENT' && media.visibility === 'PRIVATE' && media.mimeType === 'application/pdf' && media.branchId && await tx.branchChangeRequest.findFirst({ where: { OR: [{ mediaId: id }, { previousMediaId: id }], branchId: media.branchId, branch: { businessId: media.businessId!, deletedAt: null, business: { deletedAt: null } } }, select: { id: true } })) return media;
    if (media.purpose === 'PROMOTIONAL' && !media.branchId && await tx.business.findFirst({ where: { id: media.businessId!, logoMediaId: id, deletedAt: null }, select: { id: true } })) return media;
  }
  if (!media.businessId) throw new NotFoundException('Media not found');
  await requireMediaOwner(tx, actor, media.businessId, media.branchId, now);
  return media;
}
export function resultConsentWhere(tx: Prisma.TransactionClient, businessId: string, now = new Date()): Prisma.ServiceImageWhereInput {
  const proof: Prisma.MediaFileWhereInput = { purpose: 'CONSENT_PROOF', visibility: 'PRIVATE', deletedAt: null, businessId };
  return { imageType: 'RESULT', deletedAt: null, visibility: 'PUBLIC', revokedAt: null,
    consentCapturedAt: { not: null, lte: tx.serviceImage.fields.publishedAt }, consentSource: { not: '' }, consentVersion: { not: '' }, consentCapturedById: { not: null }, publishedById: { not: null }, publishedAt: { not: null, lte: now },
    AND: [{ OR: [{ consentSubjectId: { not: null } }, { consentSubjectReference: { not: '' }, proofMediaId: { not: null }, proofMedia: proof }] }, { OR: [{ proofMediaId: null }, { proofMedia: proof }] }] };
}
export async function requirePublicMedia(tx: Prisma.TransactionClient, id: string, now = new Date()) {
  const media = await tx.mediaFile.findFirst({ where: { id, deletedAt: null, visibility: 'PUBLIC' }, select: mediaSelect });
  if (!media || media.purpose === 'LEGAL_DOCUMENT' || media.purpose === 'CONSENT_PROOF') throw new NotFoundException('Media not found');
  let eligible = false;
  if (media.purpose === 'AVATAR') {
    eligible = Boolean(await tx.user.findFirst({ where: { avatarMediaId: id, id: media.uploaderId, isActive: true, deletedAt: null }, select: { id: true } }));
  } else if (media.purpose === 'PROMOTIONAL') {
    const business: Prisma.BusinessWhereInput = { id: media.businessId!, deletedAt: null, status: 'APPROVED', branch_business: { some: publicBranch } };
    eligible = Boolean(await tx.business.findFirst({ where: { ...business, logoMediaId: id }, select: { id: true } }))
      || Boolean(await tx.businessImage.findFirst({ where: { mediaId: id, active: true, business }, select: { id: true } }))
      || Boolean(await tx.branchImage.findFirst({ where: { mediaId: id, active: true, branch: publicBranch }, select: { id: true } }))
      || Boolean(await tx.serviceImage.findFirst({ where: { mediaId: id, imageType: 'PROMOTIONAL', deletedAt: null, visibility: 'PUBLIC', service: PUBLIC_SERVICE }, select: { id: true } }))
      || Boolean(await tx.comboImage.findFirst({ where: { mediaId: id, active: true, combo: PUBLIC_COMBO }, select: { id: true } }))
      || Boolean(await tx.staffImage.findFirst({ where: { mediaId: id, active: true, staff: PUBLIC_STAFF }, select: { id: true } }))
      || Boolean(await tx.mediaFile.findFirst({ where: { AND: [{ id }, PUBLIC_CATEGORY_COVER] }, select: { id: true } }));
  } else if (media.purpose === 'RESULT' && media.businessId) {
    const consent = resultConsentWhere(tx, media.businessId, now);
    eligible = Boolean(await tx.serviceImage.findFirst({ where: { AND: [{ mediaId: id, service: PUBLIC_SERVICE }, consent] }, select: { id: true } }))
      && !await tx.serviceImage.findFirst({ where: { mediaId: id, NOT: consent }, select: { id: true } });
  }
  if(media.purpose==='REVIEW_PHOTO')eligible=Boolean(await tx.reviewPhoto.findFirst({where:{mediaId:id,review:{visibility:'PUBLIC',booking:{status:'COMPLETED',branch:publicBranch}}},select:{id:true}}));
  if (!eligible) throw new NotFoundException('Media not found');
  return media;
}
