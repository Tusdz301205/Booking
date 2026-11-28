import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { lockSelf } from '../customers/customer-access.js';
import { classifyBookingDatabaseFailure } from '../bookings/booking-db-errors.js';
import { chatAccess, chatWhere, ChatScope } from './chat-access.js';
import { ChatListQuery, ChatMessagesQuery, SendChatBody } from './chat.dto.js';
import { MEDIA_STORAGE, R2MediaStorage } from '../media/media-storage.js';
import { inspectMediaContent } from '../media/media-content.js';
const messageSelect = { id: true, conversationId: true, sequence: true, body: true, fromBranch: true, senderId: true, clientMessageId: true, createdAt: true,
  sender: { select: { fullName: true } }, attachment: { select: { id: true, mimeType: true, sizeBytes: true } },
  booking: { select: { id: true, bookingCode: true, startAt: true, status: true } } } as const;
@Injectable()
export class ChatService {
  constructor(private readonly prisma: PrismaService, @Inject(MEDIA_STORAGE) private readonly storage: R2MediaStorage) {}
  private async write<T>(actor: Actor, work: (tx: Prisma.TransactionClient) => Promise<T>, onUncertainCommit?: () => void): Promise<T> {
    for (let attempt = 0; attempt < 4; attempt++) {
      let callbackCompleted = false;
      try { return await this.prisma.client.$transaction(async tx => { await lockSelf(tx, actor); const result = await work(tx); callbackCompleted = true; return result; }, { isolationLevel: 'Serializable', maxWait: 5000, timeout: 15000 }); }
      catch (error) {
        const retry = classifyBookingDatabaseFailure(error) === 'RETRY_TRANSACTION';
        if (!retry && callbackCompleted) onUncertainCommit?.();
        if (!retry || attempt === 3) throw error;
      }
    }
    throw new ConflictException('Chat changed concurrently; retry');
  }
  private read<T>(work: (tx: Prisma.TransactionClient) => Promise<T>) { return this.prisma.client.$transaction(work, { isolationLevel: 'RepeatableRead', timeout: 15000 }); }
  open(actor: Actor, scope: ChatScope, bookingId: string) {
    return this.write(actor, async tx => {
      const where = await chatWhere(tx, actor, scope);
      const booking = await tx.booking.findFirst({ where: { id: bookingId, ...(scope === 'customer' ? { customerId: actor.customerId! } : { branch: where.branch }) }, select: { customerId: true, branchId: true } });
      if (!booking) throw new NotFoundException('Booking not found');
      const row = await tx.chatConversation.upsert({ where: { customerId_branchId: booking }, create: booking, update: {} });
      await chatAccess(tx, actor, scope, row.id, true); return { id: row.id };
    });
  }
  list(actor: Actor, scope: ChatScope, query: ChatListQuery) {
    return this.read(async tx => {
      const permission = await chatWhere(tx, actor, scope);
      const where: Prisma.ChatConversationWhereInput = { AND: [permission, ...(query.branchId ? [{ branchId: query.branchId }] : []), ...(query.businessId ? [{ branch: { businessId: query.businessId } }] : [])] };
      const total = await tx.chatConversation.count({ where });
      const rows = await tx.chatConversation.findMany({ where, orderBy: [{ lastMessageAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }], skip: (query.page - 1) * query.limit, take: query.limit,
        include: { branch: { select: { name: true, businessId: true } }, customer: { select: { user: { select: { fullName: true } } } }, messages: { orderBy: { sequence: 'desc' }, take: 1, select: messageSelect } } });
      const unread = rows.length ? await tx.chatMessage.groupBy({
        by: ['conversationId'],
        where: { fromBranch: scope === 'customer', OR: rows.map(row => ({ conversationId: row.id, sequence: { gt: scope === 'customer' ? row.customerReadSequence : row.branchReadSequence } })) },
        _count: { _all: true },
      }) : [];
      const unreadCounts = new Map(unread.map(row => [row.conversationId, row._count._all]));
      const items = rows.map(row => ({ id: row.id, branchId: row.branchId, businessId: row.branch.businessId, branchName: row.branch.name, customerName: row.customer.user.fullName,
        title: scope === 'customer' ? row.branch.name : row.customer.user.fullName, lastMessage: row.messages[0] ?? null, lastMessageAt: row.lastMessageAt,
        unreadCount: unreadCounts.get(row.id) ?? 0 }));
      return { items, total, page: query.page, limit: query.limit };
    });
  }
  messages(actor: Actor, scope: ChatScope, id: string, query: ChatMessagesQuery) {
    if (query.after !== undefined && query.before !== undefined) throw new BadRequestException('Choose one message cursor');
    return this.read(async tx => {
      const row = await chatAccess(tx, actor, scope, id);
      const items = await tx.chatMessage.findMany({ where: { conversationId: id, ...(query.after !== undefined ? { sequence: { gt: query.after } } : query.before ? { sequence: { lt: query.before } } : {}) }, orderBy: { sequence: query.after !== undefined ? 'asc' : 'desc' }, take: 51, select: messageSelect });
      const more = items.length > 50; if (more) items.pop(); if (query.after === undefined) items.reverse();
      return { id, title: scope === 'customer' ? row.branch.name : row.customer.user.fullName, branchName: row.branch.name, branchId: row.branchId, businessId: row.branch.businessId,
        canSend: !row.branch.deletedAt && !row.branch.business.deletedAt && !row.customer.deletedAt && row.customer.user.isActive && !row.customer.user.deletedAt,
        lastSequence: row.lastSequence, peerReadSequence: scope === 'customer' ? row.branchReadSequence : row.customerReadSequence, items, hasMore: more };
    });
  }
  send(actor: Actor, scope: ChatScope, id: string, body: SendChatBody) {
    const text = body.body?.trim() || null;
    if (!text && !body.attachmentId && !body.bookingId) throw new BadRequestException('Empty message');
    return this.write(actor, async tx => {
      const conversation = await chatAccess(tx, actor, scope, id, true);
      const duplicate = await tx.chatMessage.findUnique({ where: { conversationId_senderId_clientMessageId: { conversationId: id, senderId: actor.userId, clientMessageId: body.clientMessageId } }, select: messageSelect });
      if (duplicate) {
        if (duplicate.body !== text || duplicate.attachment?.id !== body.attachmentId || duplicate.booking?.id !== body.bookingId || duplicate.fromBranch !== (scope === 'branch')) throw new ConflictException('Message key already used');
        return duplicate;
      }
      if (conversation.branch.deletedAt || conversation.branch.business.deletedAt || conversation.customer.deletedAt || !conversation.customer.user.isActive || conversation.customer.user.deletedAt) throw new ConflictException('Conversation is read-only');
      if (body.bookingId && !await tx.booking.findFirst({ where: { id: body.bookingId, customerId: conversation.customerId, branchId: conversation.branchId } })) throw new BadRequestException('Booking does not belong to this conversation');
      if (body.attachmentId && !await tx.chatAttachment.findFirst({ where: { id: body.attachmentId, conversationId: id, uploaderId: actor.userId, message: null } })) throw new BadRequestException('Image does not belong to this message');
      const sequence = conversation.lastSequence + 1;
      const message = await tx.chatMessage.create({ data: { conversationId: id, senderId: actor.userId, fromBranch: scope === 'branch', clientMessageId: body.clientMessageId, sequence, body: text, attachmentId: body.attachmentId, bookingId: body.bookingId }, select: messageSelect });
      await tx.chatConversation.update({ where: { id }, data: { lastSequence: sequence, lastMessageAt: new Date() } });
      const recipients = scope === 'branch' ? [conversation.customer.userId] : await this.branchRecipients(tx, conversation.branchId, conversation.branch.businessId);
      for (const userId of [...new Set(recipients)].filter(userId => userId !== actor.userId)) await tx.notificationOutbox.create({ data: { eventType: 'CHAT_MESSAGE', aggregateId: id, userId, dedupeKey: `chat:${message.id}:${userId}`, payload: {} } });
      return message;
    });
  }
  private async branchRecipients(tx: Prisma.TransactionClient, branchId: string, businessId: string) {
    const rows = await tx.userRole.findMany({ where: { businessId, user: { isActive: true, deletedAt: null }, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }], AND: [{ OR: [{ branchId, role: { code: 'RECEPTIONIST' } }, { branchId: null, role: { code: 'BUSINESS_OWNER' }, business: { owner: { deletedAt: null } } }] }] }, select: { userId: true, role: { select: { code: true } }, business: { select: { owner: { select: { userId: true } } } } } });
    return rows.filter(g => g.role.code === 'RECEPTIONIST' || g.business?.owner.userId === g.userId).map(g => g.userId);
  }
  markRead(actor: Actor, scope: ChatScope, id: string, sequence: number) {
    return this.write(actor, async tx => {
      const row = await chatAccess(tx, actor, scope, id, true);
      if (sequence > row.lastSequence) throw new BadRequestException('Invalid read position');
      const field = scope === 'customer' ? 'customerReadSequence' : 'branchReadSequence';
      if (sequence > row[field]) await tx.chatConversation.update({ where: { id }, data: { [field]: sequence } });
      return { sequence: Math.max(sequence, row[field]) };
    });
  }
  async upload(actor: Actor, scope: ChatScope, id: string, file?: { buffer: Buffer; mimetype: string }) {
    if (!file) throw new BadRequestException('Image required');
    await this.read(tx => chatAccess(tx, actor, scope, id));
    const metadata = inspectMediaContent(file.buffer, file.mimetype, 'PROMOTIONAL');
    const storageKey = await this.storage.put(file.buffer, metadata.mimeType);
    let uncertainCommit = false;
    try {
      return await this.write(actor, async tx => {
        const row = await chatAccess(tx, actor, scope, id, true);
        if (row.branch.deletedAt || row.branch.business.deletedAt || row.customer.deletedAt || !row.customer.user.isActive || row.customer.user.deletedAt) throw new ConflictException('Conversation is read-only');
        if (await tx.chatAttachment.count({ where: { conversationId: id, uploaderId: actor.userId, message: null } }) >= 10) throw new BadRequestException('Too many unused image uploads');
        return tx.chatAttachment.create({ data: { conversationId: id, uploaderId: actor.userId, storageKey, mimeType: metadata.mimeType, sizeBytes: metadata.sizeBytes, sha256: metadata.sha256 }, select: { id: true, mimeType: true, sizeBytes: true } });
      }, () => { uncertainCommit = true; });
    } catch (error) {
      let existing;
      try { existing = await this.prisma.client.chatAttachment.findUnique({ where: { storageKey }, select: { id: true, mimeType: true, sizeBytes: true } }); }
      catch { throw error; }
      if (existing) { await this.read(tx => chatAccess(tx, actor, scope, id)); return existing; }
      // An absence read cannot disprove a COMMIT still in flight. Retain
      // private bytes unless callback failure or rollback proves no commit.
      if (uncertainCommit) throw error;
      await this.storage.discardUncommitted(storageKey, metadata.mimeType); throw error;
    }
  }
  async content(actor: Actor, scope: ChatScope, id: string, attachmentId: string) {
    const file = await this.read(async tx => {
      await chatAccess(tx, actor, scope, id);
      const row = await tx.chatAttachment.findFirst({ where: { id: attachmentId, conversationId: id, OR: [{ message: { isNot: null } }, { uploaderId: actor.userId }] } });
      if (!row) throw new NotFoundException('Image not found'); return row;
    });
    const bytes = await this.storage.get(file.storageKey, file); await this.read(tx => chatAccess(tx, actor, scope, id)); return { bytes, mimeType: file.mimeType };
  }
}
