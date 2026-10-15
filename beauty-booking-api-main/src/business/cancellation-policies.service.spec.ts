import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { BusinessController } from './business.controller';
import { CancellationPoliciesService } from './cancellation-policies.service';
import {
  MAX_CANCELLATION_POLICY_HOURS,
  MAX_CANCELLATION_POLICY_NOTES_LENGTH,
  UpdateCancellationPolicyDto,
} from './dto/cancellation-policy.dto';

const policyPipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
  transformOptions: { enableImplicitConversion: true },
});

const validateBody = (body: unknown) => policyPipe.transform(body, {
  type: 'body',
  metatype: UpdateCancellationPolicyDto,
});

function setup() {
  let business = {
    id: 'business-1', updatedAt: new Date('2025-01-01'),
    cancellationPolicyId: 'policy-1',
    cancellationPolicyFreeCancelHours: 2,
    cancellationPolicyRescheduleAllowedHours: 1,
    cancellationPolicyNotes: null,
    cancellationPolicyLateCancelFeePercent: 50,
    cancellationPolicyNoShowFeePercent: 100,
    cancellationPolicyUpdatedBy: 'historical-owner',
    cancellationPolicyCreatedAt: new Date('2025-02-01'),
    cancellationPolicyUpdatedAt: new Date('2025-03-01'),
  };
  const prisma = {
    business: {
      findUniqueOrThrow: jest.fn().mockImplementation(async () => ({ ...business })),
      updateMany: jest.fn().mockImplementation(async ({ data }) => {
        if (business.cancellationPolicyId) return { count: 0 };
        business = { ...business, ...data };
        return { count: 1 };
      }),
      update: jest.fn().mockImplementation(async ({ data }) => (business = { ...business, ...data })),
    },
    $transaction: jest.fn().mockImplementation(async (run) => run(prisma)),
    auditLog: { create: jest.fn().mockResolvedValue({}) },
  };
  return { prisma, service: new CancellationPoliciesService(prisma as any) };
}

async function expectRejectedWithoutPersistence(body: unknown) {
  await expect(validateBody(body)).rejects.toBeInstanceOf(BadRequestException);
  const { service, prisma } = setup();
  await expect(service.update('business-1', 'owner-1', body as any))
    .rejects.toBeInstanceOf(BadRequestException);
  expect(prisma.business.findUniqueOrThrow).not.toHaveBeenCalled();
  expect(prisma.business.update).not.toHaveBeenCalled();
  expect(prisma.auditLog.create).not.toHaveBeenCalled();
}

describe('Cancellation policy validation', () => {
  it('uses the validated DTO on the API endpoint', () => {
    const parameterTypes = Reflect.getMetadata('design:paramtypes', BusinessController.prototype, 'updatePolicy');
    expect(parameterTypes[1]).toBe(UpdateCancellationPolicyDto);
  });

  describe.each(['freeCancelHours', 'rescheduleAllowedHours'])('%s', (field) => {
    test.each([
      -1,
      0.5,
      '2',
      '',
      NaN,
      Infinity,
      -Infinity,
      MAX_CANCELLATION_POLICY_HOURS + 1,
      null,
      true,
      [],
      { increment: 1 },
    ])('rejects invalid hours %j without database writes', async (value) => {
      await expectRejectedWithoutPersistence({ [field]: value });
    });

    test.each(field === 'freeCancelHours' ? [4] : [0, 1, MAX_CANCELLATION_POLICY_HOURS])('accepts supported integer hours %i', async (value) => {
      const body = await validateBody({ [field]: value });
      const { service, prisma } = setup();
      await service.update('business-1', 'owner-1', body);
      expect(prisma.business.update).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: 'business-1' },
        data: expect.objectContaining({ [field === 'freeCancelHours' ? 'cancellationPolicyFreeCancelHours' : 'cancellationPolicyRescheduleAllowedHours']: value }),
      }));
    });
  });

  test.each([
    { id: 'other-policy' },
    { businessId: 'other-business' },
    { business: { connect: { id: 'other-business' } } },
    { updatedBy: 'other-owner' },
    { createdAt: '2026-01-01T00:00:00Z' },
    { updatedAt: '2026-01-01T00:00:00Z' },
    { lateCancelFeePercent: 10 },
    { noShowFeePercent: 10 },
    { unknownSetting: true },
  ])('rejects protected, retired, or unknown fields: %j', async (extra) => {
    await expectRejectedWithoutPersistence({ freeCancelHours: 4, ...extra });
  });

  test.each([
    10,
    false,
    [],
    { set: 'replacement' },
    'a'.repeat(MAX_CANCELLATION_POLICY_NOTES_LENGTH + 1),
    'before\u0000after',
  ])('rejects malformed notes case %#', async (notes) => {
    await expectRejectedWithoutPersistence({ notes });
  });

  test.each([null, '', 'Liên hệ salon để đổi lịch.\nCảm ơn!', 'a'.repeat(MAX_CANCELLATION_POLICY_NOTES_LENGTH)])(
    'accepts and preserves safe notes case %#',
    async (notes) => {
      const body = await validateBody({ notes });
      const { service, prisma } = setup();
      await service.update('business-1', 'owner-1', body);
      expect(prisma.business.update).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ cancellationPolicyNotes: notes }),
      }));
    },
  );

  test.each([null, undefined, [], 'policy', 1, true])('rejects non-object input at the service boundary: %j', async (body) => {
    const { service, prisma } = setup();
    await expect(service.update('business-1', 'owner-1', body as any))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.business.findUniqueOrThrow).not.toHaveBeenCalled();
    expect(prisma.business.update).not.toHaveBeenCalled();
  });

  it('keeps omitted fields unchanged, retains legacy fee data privately, and audits the actor', async () => {
    const { service, prisma } = setup();
    const after = await service.update('business-1', 'owner-1', { freeCancelHours: 4 });
    expect(after).toEqual({
      id: 'policy-1', businessId: 'business-1', freeCancelHours: 4,
      rescheduleAllowedHours: 1, notes: null,
      updatedBy: 'historical-owner', createdAt: new Date('2025-02-01'), updatedAt: expect.any(Date),
    });
    expect(prisma.business.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'business-1' },
      data: { cancellationPolicyFreeCancelHours: 4, cancellationPolicyUpdatedAt: expect.any(Date), updatedAt: new Date('2025-01-01') },
    }));
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: 'owner-1', entityId: 'policy-1', action: 'POLICY_OVERRIDE' }),
    });
    expect(await service.getOrCreate('business-1')).not.toHaveProperty('lateCancelFeePercent');
    expect(await service.getOrCreate('business-1')).not.toHaveProperty('noShowFeePercent');
  });

  test.each([0, 1, 2, 3, 5, 24, MAX_CANCELLATION_POLICY_HOURS])('cannot override the fixed 4-hour cutoff with %i', async (value) => {
    await expectRejectedWithoutPersistence({ freeCancelHours: value });
  });

  it('projects the fixed cutoff without rewriting historical policy rows', async () => {
    const { service, prisma } = setup();
    expect(await service.getOrCreate('business-1')).toMatchObject({ freeCancelHours: 4 });
    expect(prisma.business.update).not.toHaveBeenCalled();
    expect(prisma.business.updateMany).not.toHaveBeenCalled();
  });
});


describe('Merged policy component', () => {
  it('preserves nested identity and timestamps on reads without exposing parent scalars', async () => {
    const { service, prisma } = setup();
    const result = await service.getOrCreate('business-1');
    expect(result).toEqual({
      id: 'policy-1', businessId: 'business-1', freeCancelHours: 4,
      rescheduleAllowedHours: 1, notes: null, updatedBy: 'historical-owner',
      createdAt: new Date('2025-02-01'), updatedAt: new Date('2025-03-01'),
    });
    expect(prisma.business.updateMany).not.toHaveBeenCalled();
    expect(result).not.toHaveProperty('cancellationPolicyId');
  });

  it('initializes an absent component exactly once with its own identity and defaults', async () => {
    const { service, prisma } = setup();
    await prisma.business.update({ data: { cancellationPolicyId: null, cancellationPolicyCreatedAt: null, cancellationPolicyUpdatedAt: null } });
    const first = await service.getOrCreate('business-1');
    const second = await service.getOrCreate('business-1');
    expect(first).toEqual(second);
    expect(first).toMatchObject({ id: expect.any(String), businessId: 'business-1', freeCancelHours: 4, rescheduleAllowedHours: 1, createdAt: expect.any(Date), updatedAt: expect.any(Date) });
    expect(first.id).not.toBe('business-1');
    expect(prisma.business.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.business.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'business-1', cancellationPolicyId: null } }));
  });

  it('keeps historical fields in audit data while updating rescheduling independently', async () => {
    const { service, prisma } = setup();
    const result = await service.update('business-1', 'owner-1', { rescheduleAllowedHours: 0 });
    expect(result.rescheduleAllowedHours).toBe(0);
    expect(prisma.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      oldData: expect.objectContaining({ id: 'policy-1', freeCancelHours: 2, lateCancelFeePercent: 50, noShowFeePercent: 100, updatedAt: new Date('2025-03-01') }),
      newData: expect.objectContaining({ id: 'policy-1', rescheduleAllowedHours: 0, lateCancelFeePercent: 50, updatedBy: 'historical-owner' }),
    }) });
  });
});


describe('Policy component timestamp edge cases', () => {
  it('does not advance the component timestamp on an empty patch', async () => {
    const { service, prisma } = setup();
    const before = await service.getOrCreate('business-1');
    expect(await service.update('business-1', 'owner-1', {})).toEqual(before);
    expect(prisma.business.update).not.toHaveBeenCalled();
  });

  it('uses legacy create defaults and equal component timestamps on first update', async () => {
    const { service, prisma } = setup();
    await prisma.business.update({ data: { cancellationPolicyId: null } });
    const after = await service.update('business-1', 'owner-1', { notes: 'first policy' });
    expect(after).toMatchObject({ freeCancelHours: 4, rescheduleAllowedHours: 1, notes: 'first policy', updatedBy: null });
    expect(after.createdAt).toEqual(after.updatedAt);
    expect(prisma.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ oldData: null, newData: expect.objectContaining({ freeCancelHours: 2, lateCancelFeePercent: 0, noShowFeePercent: 0 }) }) });
  });
});
