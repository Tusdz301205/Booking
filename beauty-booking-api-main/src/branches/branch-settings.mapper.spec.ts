import { BusinessOnboardingService } from '../business/business-onboarding.service';
import { BranchStateService } from './branch-state.service';
import { Prisma } from '@prisma/client';
import { bookingPolicyCreateData, bookingPolicyFromBranch, branchSettingsSummary, mapBranchSettings, onboardingCreateData, onboardingFromBranch } from './branch-settings.mapper';
import { BranchesService } from './branches.service';

const now = new Date('2026-01-02T03:04:05Z');
function fixture() {
  return { id: 'branch', name: 'Branch',
    ...onboardingCreateData({ currentStep: 7, completedSteps: [1, 3], draftData: { secret: 'private' } }, now),
    ...bookingPolicyCreateData({ allowWalkIn: false, leadTimeMinutes: 0, depositPolicy: { percent: 25 }, overbookingEnabled: true, maxOverbookedSlots: 2 }, now),
  };
}

describe('merged branch settings contracts', () => {
  test('retains original policy defaults and false/zero values', () => {
    expect(bookingPolicyCreateData({}, now)).toMatchObject({
      bookingPolicyId: expect.any(String), bookingPolicyCreatedAt: now, bookingPolicyUpdatedAt: now,
      bookingPolicyLeadTimeMinutes: 0, bookingPolicyBookingHorizonDays: 90,
      bookingPolicyCancellationHours: 24, bookingPolicyRescheduleHours: 12,
      bookingPolicyNoShowHandling: null, bookingPolicyEarlyCheckInMinutes: 0,
      bookingPolicyGracePeriodMinutes: 10, bookingPolicyAllowWalkIn: true,
      bookingPolicyAllowCounterBooking: true, bookingPolicyDefaultBufferMinutes: 0,
      bookingPolicyOverbookingEnabled: false, bookingPolicyMaxOverbookedSlots: 0,
      bookingPolicyDepositPolicy: Prisma.DbNull, bookingPolicyConfirmedAt: null,
    });
    expect(onboardingCreateData({}, now)).toMatchObject({ onboardingCurrentStep: 1, onboardingCompletedSteps: [], onboardingDraftData: Prisma.DbNull });
    expect(bookingPolicyFromBranch(fixture())).toMatchObject({ allowWalkIn: false, leadTimeMinutes: 0 });
  });

  test('does not fabricate optional components for old branches', () => {
    expect(onboardingFromBranch({ id: 'old', onboardingId: null, onboardingCurrentStep: 1 })).toBeNull();
    expect(bookingPolicyFromBranch({ id: 'old', bookingPolicyId: null, bookingPolicyAllowWalkIn: true })).toBeNull();
    expect(branchSettingsSummary({ id: 'old' })).toEqual({ id: 'old', onboardingProgress: null, bookingPolicy: null });
  });

  test('restores complete nested objects including original identity, JSON and timestamps', () => {
    const row = fixture();
    expect(onboardingFromBranch(row)).toEqual({ id: row.onboardingId, branchId: row.id, currentStep: 7, completedSteps: [1, 3], draftData: { secret: 'private' }, createdAt: now, updatedAt: now });
    const policy = bookingPolicyFromBranch(row)!;
    expect(policy).toMatchObject({ id: row.bookingPolicyId, branchId: row.id, depositPolicy: { percent: 25 }, overbookingEnabled: true, maxOverbookedSlots: 2, createdAt: now, updatedAt: now });
    expect(Object.keys(policy)).toHaveLength(18);
    expect(mapBranchSettings(row)).toEqual({ id: 'branch', name: 'Branch' });
    expect(branchSettingsSummary(row)).toEqual({ id: 'branch', name: 'Branch', onboardingProgress: { currentStep: 7, completedSteps: [1, 3], updatedAt: now }, bookingPolicy: { allowWalkIn: false, allowCounterBooking: true } });
  });

  test('management detail restores full shapes without leaking scalar columns', async () => {
    const row = fixture();
    const service = new BranchesService({ branch: { findUnique: jest.fn().mockResolvedValue(row) } } as any, {} as any, {} as any);
    jest.spyOn(service, 'getReadiness').mockResolvedValue({ ready: false, reasons: [] });
    const detail = await service.findOne('branch');
    expect(detail).toEqual({ id: 'branch', name: 'Branch', onboardingProgress: onboardingFromBranch(row), bookingPolicy: bookingPolicyFromBranch(row), readiness: { ready: false, reasons: [] } });
  });
});


describe('branch settings response boundaries', () => {
  test('business onboarding keeps the original slim nested progress shape', async () => {
    const row = fixture();
    const findFirst = jest.fn().mockResolvedValue({ id: 'business', branches: [row, { id: 'old', onboardingId: null }], documents: [] });
    const service = new BusinessOnboardingService({ businessOwnerProfile: { findUnique: jest.fn().mockResolvedValue({ id: 'owner' }) }, business: { findFirst } } as any, {} as any);
    jest.spyOn(service, 'checklist').mockResolvedValue([]);
    const result = await service.findMine({ id: 'user' } as any);
    expect(result!.branches).toEqual([
      { id: 'branch', name: 'Branch', onboardingProgress: { currentStep: 7, completedSteps: [1, 3], updatedAt: now } },
      { id: 'old', onboardingProgress: null },
    ]);
    const select = findFirst.mock.calls[0][0].include.branches.select;
    expect(select.onboardingId).toBe(true);
    expect(select.onboardingProgress).toBeUndefined();
  });

  test('public presentation strips internal scalars even if a data source returns them', async () => {
    const row = { ...fixture(), services: [], staff: [] };
    const service = new BranchesService({ branch: { findFirst: jest.fn().mockResolvedValue(row) }, review: { aggregate: jest.fn().mockResolvedValue({ _avg: { overallRating: null }, _count: 0 }), findMany: jest.fn().mockResolvedValue([]) } } as any, {} as any, {} as any);
    const result = await service.findPublic('branch');
    expect(Object.keys(result!).filter(key => key.startsWith('onboarding') || key.startsWith('bookingPolicy'))).toEqual([]);
    expect(result).toMatchObject({ id: 'branch', name: 'Branch' });
  });

  test.each(['DRAFT', 'PUBLISH'] as const)('state %s response strips scalars while stored component metadata stays intact', async (action) => {
    const current = { ...fixture(), status: action === 'DRAFT' ? 'PENDING' : 'INACTIVE', reviewStatus: action === 'DRAFT' ? 'DRAFT' : 'APPROVED', operationalStatus: action === 'DRAFT' ? 'INACTIVE' : 'READY_TO_PUBLISH' };
    const prisma: any = {
      branch: { findFirst: jest.fn().mockResolvedValue(current), findUniqueOrThrow: jest.fn().mockResolvedValue(current), update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...current, ...data })) },
      branchStateTransition: { count: jest.fn().mockResolvedValue(0), create: jest.fn() }, auditLog: { create: jest.fn() }, $queryRaw: jest.fn(),
    };
    prisma.$transaction = jest.fn(callback => callback(prisma));
    const result = await new BranchStateService(prisma).transition('branch', action, 'user', 'Reason');
    expect(result).toMatchObject({ transitioned: true, branch: { id: 'branch' } });
    expect(Object.keys((result as any).branch).filter(key => key.startsWith('onboarding') || key.startsWith('bookingPolicy'))).toEqual([]);
    for (const [args] of prisma.branch.update.mock.calls) {
      expect(Object.keys(args.data).filter(key => key.startsWith('onboarding') || key.startsWith('bookingPolicy'))).toEqual([]);
    }
  });
});
