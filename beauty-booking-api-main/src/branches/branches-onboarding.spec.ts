import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { BranchesService } from './branches.service';
import { onboardingCreateData, bookingPolicyCreateData } from './branch-settings.mapper';
import { SaveBranchOnboardingDto } from './dto/branch.dto';

const onboardingPipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
  transformOptions: { enableImplicitConversion: true },
});

const validateBody = (body: unknown) => onboardingPipe.transform(body, {
  type: 'body',
  metatype: SaveBranchOnboardingDto,
});

function setup() {
  const row = { id: 'branch-1', updatedAt: new Date('2020-01-01T00:00:00Z'), ...onboardingCreateData(), ...bookingPolicyCreateData() };
  let parentWriteCount = 0;
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([]),
    branch: {
      findFirst: jest.fn().mockResolvedValue({ id: 'branch-1', businessId: 'business-1' }),
      findUniqueOrThrow: jest.fn().mockResolvedValue(row),
      update: jest.fn().mockImplementation(({ data }) => {
        const values = Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined));
        // Simulate Prisma @updatedAt: each write changes the parent unless explicitly preserved.
        if (values.updatedAt === undefined) values.updatedAt = new Date(Date.UTC(2026, 9, 15, 12, 0, ++parentWriteCount));
        return Promise.resolve(Object.assign(row, values));
      }),
    },
    branchWorkingHour: { deleteMany: jest.fn(), createMany: jest.fn() },
  };
  const prisma = {
    branch: { update: jest.fn() },
    $transaction: jest.fn((callback) => callback(tx)),
  };
  return {
    service: new BranchesService(prisma as any, {} as any, {} as any),
    prisma,
    tx,
  };
}

describe('Branch onboarding settings safety', () => {
  test.each([
    { bookingPolicy: { branchId: 'another-branch' } },
    { bookingPolicy: { branch: { connect: { id: 'another-branch' } } } },
    { bookingPolicy: { confirmedAt: '2026-01-01T00:00:00Z' } },
    { bookingPolicy: { leadTimeMinutes: { increment: 1 } } },
    { branch: { businessId: 'another-business' } },
    { branch: { status: 'ACTIVE', reviewStatus: 'APPROVED' } },
  ])('rejects protected fields and nested database operations: %j', async (payload) => {
    const body = { currentStep: 8, ...payload };
    await expect(validateBody(body)).rejects.toBeInstanceOf(BadRequestException);

    const { service, prisma } = setup();
    await expect(service.saveOnboarding('branch-1', body as any))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.branch.update).not.toHaveBeenCalled();
  });

  test.each([
    { leadTimeMinutes: -1 },
    { bookingHorizonDays: 0 },
    { cancellationHours: 0.5 },
    { rescheduleHours: null },
    { defaultBufferMinutes: 2147483648 },
    { maxOverbookedSlots: 6 },
    { allowWalkIn: 'false' },
    { allowCounterBooking: 'true' },
    { overbookingEnabled: 1 },
  ])('rejects malformed policy values before persisting a branch change: %j', async (bookingPolicy) => {
    const body = { currentStep: 8, branch: { name: 'Valid branch' }, bookingPolicy };
    await expect(validateBody(body)).rejects.toBeInstanceOf(BadRequestException);
    const { service, prisma } = setup();
    await expect(service.saveOnboarding('branch-1', body as any))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  test.each([
    [{ dayOfWeek: 1, openTime: '24:00', closeTime: '25:00' }],
    [{ dayOfWeek: 1, openTime: '09:00', closeTime: '08:00' }],
    [{ dayOfWeek: 1, openTime: '09:00', closeTime: '09:00' }],
    [
      { dayOfWeek: 1, openTime: '09:00', closeTime: '18:00' },
      { dayOfWeek: 1, openTime: '10:00', closeTime: '18:00' },
    ],
  ])('rejects invalid or duplicate opening hours before any write: %j', async (...workingHours) => {
    const { service, prisma } = setup();
    await expect(service.saveOnboarding('branch-1', {
      currentStep: 4,
      branch: { name: 'Valid branch' },
      workingHours,
    })).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  test('accepts current frontend fields and writes only the authorized branch inside one transaction', async () => {
    const bookingPolicy = {
      leadTimeMinutes: 120,
      bookingHorizonDays: 90,
      cancellationHours: 24,
      rescheduleHours: 12,
      noShowHandling: 'Liên hệ khách khi khách không đến.',
      earlyCheckInMinutes: 0,
      gracePeriodMinutes: 10,
      allowWalkIn: false,
      allowCounterBooking: false,
      defaultBufferMinutes: 0,
      overbookingEnabled: true,
      maxOverbookedSlots: 2,
    };
    const body = await validateBody({
      currentStep: 8,
      completedSteps: [1, 2, 3, 4, 8],
      branch: {
        name: 'Chi nhánh mới',
        serviceMode: 'AT_LOCATION',
        serviceAreas: [],
        excludedServiceAreas: [],
        serviceRadiusKm: 10,
        travelFee: 0,
        timezone: 'Asia/Ho_Chi_Minh',
        bookingConfirmationMode: 'MANUAL_CONFIRMATION',
        staffAssignmentMode: 'AUTO_ASSIGN_IF_ANY_STAFF',
        pendingHoldMinutes: 30,
      },
      draftData: { wizardVersion: 2, serviceAreas: '', excludedServiceAreas: '' },
      workingHours: [{ dayOfWeek: 0, openTime: '09:00', closeTime: '18:00', isClosed: false }],
      bookingPolicy,
    });
    const { service, prisma, tx } = setup();
    await service.saveOnboarding('branch-1', body);

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.branch.update).not.toHaveBeenCalled();
    expect(tx.branch.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'branch-1' } }));
    expect(tx.branch.update).toHaveBeenCalledWith({
      where: { id: 'branch-1' },
      data: {
        updatedAt: expect.any(Date),
        ...Object.fromEntries(Object.entries(bookingPolicy).map(([key, value]) => [`bookingPolicy${key[0].toUpperCase()}${key.slice(1)}`, value])),
        bookingPolicyConfirmedAt: expect.any(Date), bookingPolicyUpdatedAt: expect.any(Date),
      },
    });
    expect(tx.branchWorkingHour.createMany).toHaveBeenCalledWith({
      data: [{
        branchId: 'branch-1', dayOfWeek: 0,
        openTime: new Date('1970-01-01T09:00:00Z'),
        closeTime: new Date('1970-01-01T18:00:00Z'),
        isClosed: false,
      }],
    });
  });

  test('partial saves preserve component identity, timestamps and unspecified values', async () => {
    const { service, tx } = setup();
    const original = await tx.branch.findUniqueOrThrow();
    original.bookingPolicyDepositPolicy = { percent: 20 } as any;
    original.bookingPolicyNoShowHandling = 'Retain';
    original.onboardingDraftData = { keep: true } as any;
    original.onboardingCompletedSteps = [1, 2];
    const snapshot = { ...original };
    const result = await service.saveOnboarding('branch-1', { currentStep: 5, bookingPolicy: { allowWalkIn: false } });
    expect(original).toMatchObject({
      onboardingId: snapshot.onboardingId, onboardingCreatedAt: snapshot.onboardingCreatedAt,
      bookingPolicyId: snapshot.bookingPolicyId, bookingPolicyCreatedAt: snapshot.bookingPolicyCreatedAt,
      bookingPolicyDepositPolicy: { percent: 20 }, bookingPolicyNoShowHandling: 'Retain',
      bookingPolicyAllowWalkIn: false, bookingPolicyBookingHorizonDays: 90,
      onboardingCompletedSteps: [1, 2], onboardingDraftData: { keep: true },
    });
    expect(result).toMatchObject({ id: snapshot.onboardingId, branchId: 'branch-1', currentStep: 5, completedSteps: [1, 2], draftData: { keep: true } });
    expect(Object.keys(result!)).not.toEqual(expect.arrayContaining(['onboardingId', 'bookingPolicyId']));
  });

  test('creates missing components using original defaults, then retains their identity', async () => {
    const { service, tx } = setup();
    tx.branch.findUniqueOrThrow.mockResolvedValue({ id: 'branch-1' } as any);
    const result = await service.saveOnboarding('branch-1', { currentStep: 2, bookingPolicy: { allowWalkIn: false } });
    expect(result).toMatchObject({ currentStep: 2, completedSteps: [], id: expect.any(String), createdAt: expect.any(Date), updatedAt: expect.any(Date) });
    expect(tx.branch.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ bookingPolicyId: expect.any(String), bookingPolicyAllowWalkIn: false, bookingPolicyAllowCounterBooking: true, bookingPolicyBookingHorizonDays: 90 }) }));
  });

  test('progress-only saves do not create a missing policy', async () => {
    const { service, tx } = setup();
    tx.branch.findUniqueOrThrow.mockResolvedValue({ id: 'branch-1' } as any);
    await service.saveOnboarding('branch-1', { currentStep: 3 });
    expect(tx.branch.update).toHaveBeenCalledTimes(1);
    expect(tx.branch.update.mock.calls[0][0].data).not.toHaveProperty('bookingPolicyId');
  });

  test('propagates a policy write failure from the shared onboarding transaction', async () => {
    const { service, prisma, tx } = setup();
    tx.branch.update.mockResolvedValueOnce({ id: 'branch-1' } as any).mockRejectedValueOnce(new Error('database unavailable'));

    await expect(service.saveOnboarding('branch-1', {
      currentStep: 8,
      branch: { name: 'Chi nhánh mới' },
      bookingPolicy: { allowWalkIn: false },
    })).rejects.toThrow('database unavailable');
    expect(prisma.branch.update).not.toHaveBeenCalled();
    expect(tx.branch.update).toHaveBeenCalledTimes(2);
  });

  test.each([false, true])('component-only saves preserve the original parent timestamp (missing components=%s)', async missing => {
    const { service, tx } = setup();
    const row = await tx.branch.findUniqueOrThrow();
    if (missing) {
      for (const key of Object.keys(row).filter(key => key.startsWith('onboarding') || key.startsWith('bookingPolicy'))) (row as any)[key] = null;
    }
    const parentUpdatedAt = row.updatedAt;
    const result = await service.saveOnboarding('branch-1', { currentStep: 5, bookingPolicy: { allowWalkIn: false } });
    expect(row.updatedAt).toEqual(parentUpdatedAt);
    expect(tx.branch.update).toHaveBeenCalledTimes(2);
    for (const [args] of tx.branch.update.mock.calls) expect(args.data.updatedAt).toEqual(parentUpdatedAt);
    expect(row.bookingPolicyUpdatedAt.getTime()).toBeGreaterThan(parentUpdatedAt.getTime());
    expect(result!.updatedAt.getTime()).toBeGreaterThan(parentUpdatedAt.getTime());
  });

  test('component writes retain the new parent timestamp returned by a branch edit', async () => {
    const { service, tx } = setup();
    const row = await tx.branch.findUniqueOrThrow();
    const originalUpdatedAt = row.updatedAt;
    await service.saveOnboarding('branch-1', { currentStep: 5, branch: { name: 'Updated branch' }, bookingPolicy: { allowWalkIn: false } });
    const expectedUpdatedAt = new Date('2026-10-15T12:00:01Z');
    expect(expectedUpdatedAt.getTime()).toBeGreaterThan(originalUpdatedAt.getTime());
    expect(row.updatedAt).toEqual(expectedUpdatedAt);
    expect(tx.branch.update).toHaveBeenCalledTimes(3);
    expect(tx.branch.update.mock.calls[0][0].data).not.toHaveProperty('updatedAt');
    expect(tx.branch.update.mock.calls[1][0].data.updatedAt).toEqual(expectedUpdatedAt);
    expect(tx.branch.update.mock.calls[2][0].data.updatedAt).toEqual(expectedUpdatedAt);
  });

});
