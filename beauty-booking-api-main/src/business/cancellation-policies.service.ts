import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { auditLog } from '../common/utils/audit';
import { withSerializableTransaction } from '../common/utils/serializable-transaction';
import { UpdateCancellationPolicyDto } from './dto/cancellation-policy.dto';
import { CUSTOMER_CANCELLATION_HOURS } from '../bookings/customer-cancellation-policy';

const EDITABLE_POLICY_FIELDS = new Set(['freeCancelHours', 'rescheduleAllowedHours', 'notes']);

const policySelect = {
  id: true,
  updatedAt: true,
  cancellationPolicyId: true,
  cancellationPolicyFreeCancelHours: true,
  cancellationPolicyLateCancelFeePercent: true,
  cancellationPolicyNoShowFeePercent: true,
  cancellationPolicyRescheduleAllowedHours: true,
  cancellationPolicyNotes: true,
  cancellationPolicyUpdatedBy: true,
  cancellationPolicyCreatedAt: true,
  cancellationPolicyUpdatedAt: true,
} as const;

type PolicyBusiness = Prisma.BusinessGetPayload<{ select: typeof policySelect }>;

@Injectable()
export class CancellationPoliciesService {
  constructor(private readonly prisma: PrismaService) {}

  private storedPolicy(business: PolicyBusiness) {
    if (business.cancellationPolicyId === null) return null;
    return {
      id: business.cancellationPolicyId,
      businessId: business.id,
      freeCancelHours: business.cancellationPolicyFreeCancelHours,
      lateCancelFeePercent: business.cancellationPolicyLateCancelFeePercent,
      noShowFeePercent: business.cancellationPolicyNoShowFeePercent,
      rescheduleAllowedHours: business.cancellationPolicyRescheduleAllowedHours,
      notes: business.cancellationPolicyNotes,
      updatedBy: business.cancellationPolicyUpdatedBy,
      createdAt: business.cancellationPolicyCreatedAt,
      updatedAt: business.cancellationPolicyUpdatedAt,
    };
  }

  private activePolicy(business: PolicyBusiness) {
    const policy = this.storedPolicy(business)!;
    const { lateCancelFeePercent: _lateFee, noShowFeePercent: _noShowFee, ...active } = policy;
    return { ...active, freeCancelHours: CUSTOMER_CANCELLATION_HOURS };
  }

  private async initialize(tx: Prisma.TransactionClient, business: PolicyBusiness, freeCancelHours: number) {
    if (business.cancellationPolicyId !== null) return business;
    const now = new Date();
    await tx.business.updateMany({
      where: { id: business.id, cancellationPolicyId: null },
      data: {
        cancellationPolicyId: randomUUID(),
        cancellationPolicyFreeCancelHours: freeCancelHours,
        cancellationPolicyLateCancelFeePercent: 0,
        cancellationPolicyNoShowFeePercent: 0,
        cancellationPolicyRescheduleAllowedHours: 1,
        cancellationPolicyNotes: null,
        cancellationPolicyUpdatedBy: null,
        cancellationPolicyCreatedAt: now,
        cancellationPolicyUpdatedAt: now,
        updatedAt: business.updatedAt,
      },
    });
    return tx.business.findUniqueOrThrow({ where: { id: business.id }, select: policySelect });
  }

  private validateUpdate(params: UpdateCancellationPolicyDto) {
    if (!params || typeof params !== 'object' || Array.isArray(params)) {
      throw new BadRequestException('Chính sách hủy/đổi lịch phải là một đối tượng');
    }
    if (Object.keys(params).some((key) => !EDITABLE_POLICY_FIELDS.has(key))) {
      throw new BadRequestException('Chính sách hủy/đổi lịch chứa trường không được phép cập nhật');
    }

    const validated = plainToInstance(UpdateCancellationPolicyDto, params);
    const errors = validateSync(validated, { whitelist: true, forbidNonWhitelisted: true });
    if (errors.length) {
      throw new BadRequestException(errors.flatMap((error) => Object.values(error.constraints ?? {})));
    }

    // Never pass client objects or Prisma mutation operators into an upsert.
    return {
      ...(validated.freeCancelHours !== undefined ? { freeCancelHours: validated.freeCancelHours } : {}),
      ...(validated.rescheduleAllowedHours !== undefined ? { rescheduleAllowedHours: validated.rescheduleAllowedHours } : {}),
      ...(validated.notes !== undefined ? { notes: validated.notes } : {}),
    };
  }

  /**
   * Lấy policy của salon. Tạo mặc định nếu chưa có.
   */
  async getOrCreate(businessId: string) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const business = await tx.business.findUniqueOrThrow({ where: { id: businessId }, select: policySelect });
      const after = await this.initialize(tx, business, CUSTOMER_CANCELLATION_HOURS);
      return this.activePolicy(after);
    });
  }

  /** Cập nhật policy — chỉ OWNER mới được. */
  async update(businessId: string, updatedBy: string, params: UpdateCancellationPolicyDto) {
    const data = this.validateUpdate(params);
    const { before, after } = await withSerializableTransaction(this.prisma, async (tx) => {
      const business = await tx.business.findUniqueOrThrow({ where: { id: businessId }, select: policySelect });
      const before = this.storedPolicy(business);
      // The former upsert's create branch used the legacy schema default of 2.
      const initialized = await this.initialize(tx, business, data.freeCancelHours ?? 2);
      const after = Object.keys(data).length === 0 ? initialized : await tx.business.update({
        where: { id: businessId },
        data: {
          ...(data.freeCancelHours !== undefined ? { cancellationPolicyFreeCancelHours: data.freeCancelHours } : {}),
          ...(data.rescheduleAllowedHours !== undefined ? { cancellationPolicyRescheduleAllowedHours: data.rescheduleAllowedHours } : {}),
          ...(data.notes !== undefined ? { cancellationPolicyNotes: data.notes } : {}),
          cancellationPolicyUpdatedAt: before ? new Date() : initialized.cancellationPolicyUpdatedAt,
          updatedAt: business.updatedAt,
        },
        select: policySelect,
      });
      return { before, after };
    });
    await auditLog(this.prisma, {
      userId: updatedBy,
      action: 'POLICY_OVERRIDE' as any,
      entityType: 'CancellationPolicy',
      entityId: after.cancellationPolicyId,
      oldData: before,
      newData: this.storedPolicy(after),
      reason: 'Cập nhật chính sách huỷ/đổi lịch',
    });
    return this.activePolicy(after);
  }
}
