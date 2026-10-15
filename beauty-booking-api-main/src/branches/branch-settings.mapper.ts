import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';

// Component IDs preserve optional relation presence independently of defaults.
export interface OnboardingSettings {
  branchId: string;
  id: string;
  currentStep: number;
  completedSteps: Prisma.JsonValue;
  draftData: Prisma.JsonValue | null;
  createdAt: Date;
  updatedAt: Date;
}

export function onboardingCreateData(input: Partial<Omit<OnboardingSettings, 'id' | 'branchId' | 'createdAt' | 'updatedAt'>> = {}, now = new Date()) {
  return {
    onboardingId: randomUUID(),
    onboardingCurrentStep: input.currentStep ?? 1,
    onboardingCompletedSteps: (input.completedSteps ?? []) as Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput,
    onboardingDraftData: (input.draftData ?? Prisma.DbNull) as Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput,
    onboardingCreatedAt: now,
    onboardingUpdatedAt: now,
  };
}

export function onboardingFromBranch(branch: object): OnboardingSettings | null {
  const row = branch as Record<string, unknown>;
  if (row.onboardingId == null) return null;
  return {
    branchId: row.id as string,
    id: row.onboardingId as OnboardingSettings['id'],
    currentStep: row.onboardingCurrentStep as OnboardingSettings['currentStep'],
    completedSteps: row.onboardingCompletedSteps as OnboardingSettings['completedSteps'],
    draftData: row.onboardingDraftData as OnboardingSettings['draftData'],
    createdAt: row.onboardingCreatedAt as OnboardingSettings['createdAt'],
    updatedAt: row.onboardingUpdatedAt as OnboardingSettings['updatedAt'],
  };
}

export interface BookingPolicySettings {
  branchId: string;
  id: string;
  leadTimeMinutes: number;
  bookingHorizonDays: number;
  cancellationHours: number;
  rescheduleHours: number;
  noShowHandling: string | null;
  earlyCheckInMinutes: number;
  gracePeriodMinutes: number;
  allowWalkIn: boolean;
  allowCounterBooking: boolean;
  defaultBufferMinutes: number;
  overbookingEnabled: boolean;
  maxOverbookedSlots: number;
  depositPolicy: Prisma.JsonValue | null;
  confirmedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export function bookingPolicyCreateData(input: Partial<Omit<BookingPolicySettings, 'id' | 'branchId' | 'createdAt' | 'updatedAt'>> = {}, now = new Date()) {
  return {
    bookingPolicyId: randomUUID(),
    bookingPolicyLeadTimeMinutes: input.leadTimeMinutes ?? 0,
    bookingPolicyBookingHorizonDays: input.bookingHorizonDays ?? 90,
    bookingPolicyCancellationHours: input.cancellationHours ?? 24,
    bookingPolicyRescheduleHours: input.rescheduleHours ?? 12,
    bookingPolicyNoShowHandling: input.noShowHandling ?? null,
    bookingPolicyEarlyCheckInMinutes: input.earlyCheckInMinutes ?? 0,
    bookingPolicyGracePeriodMinutes: input.gracePeriodMinutes ?? 10,
    bookingPolicyAllowWalkIn: input.allowWalkIn ?? true,
    bookingPolicyAllowCounterBooking: input.allowCounterBooking ?? true,
    bookingPolicyDefaultBufferMinutes: input.defaultBufferMinutes ?? 0,
    bookingPolicyOverbookingEnabled: input.overbookingEnabled ?? false,
    bookingPolicyMaxOverbookedSlots: input.maxOverbookedSlots ?? 0,
    bookingPolicyDepositPolicy: (input.depositPolicy ?? Prisma.DbNull) as Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput,
    bookingPolicyConfirmedAt: input.confirmedAt ?? null,
    bookingPolicyCreatedAt: now,
    bookingPolicyUpdatedAt: now,
  };
}

export function bookingPolicyFromBranch(branch: object): BookingPolicySettings | null {
  const row = branch as Record<string, unknown>;
  if (row.bookingPolicyId == null) return null;
  return {
    branchId: row.id as string,
    id: row.bookingPolicyId as BookingPolicySettings['id'],
    leadTimeMinutes: row.bookingPolicyLeadTimeMinutes as BookingPolicySettings['leadTimeMinutes'],
    bookingHorizonDays: row.bookingPolicyBookingHorizonDays as BookingPolicySettings['bookingHorizonDays'],
    cancellationHours: row.bookingPolicyCancellationHours as BookingPolicySettings['cancellationHours'],
    rescheduleHours: row.bookingPolicyRescheduleHours as BookingPolicySettings['rescheduleHours'],
    noShowHandling: row.bookingPolicyNoShowHandling as BookingPolicySettings['noShowHandling'],
    earlyCheckInMinutes: row.bookingPolicyEarlyCheckInMinutes as BookingPolicySettings['earlyCheckInMinutes'],
    gracePeriodMinutes: row.bookingPolicyGracePeriodMinutes as BookingPolicySettings['gracePeriodMinutes'],
    allowWalkIn: row.bookingPolicyAllowWalkIn as BookingPolicySettings['allowWalkIn'],
    allowCounterBooking: row.bookingPolicyAllowCounterBooking as BookingPolicySettings['allowCounterBooking'],
    defaultBufferMinutes: row.bookingPolicyDefaultBufferMinutes as BookingPolicySettings['defaultBufferMinutes'],
    overbookingEnabled: row.bookingPolicyOverbookingEnabled as BookingPolicySettings['overbookingEnabled'],
    maxOverbookedSlots: row.bookingPolicyMaxOverbookedSlots as BookingPolicySettings['maxOverbookedSlots'],
    depositPolicy: row.bookingPolicyDepositPolicy as BookingPolicySettings['depositPolicy'],
    confirmedAt: row.bookingPolicyConfirmedAt as BookingPolicySettings['confirmedAt'],
    createdAt: row.bookingPolicyCreatedAt as BookingPolicySettings['createdAt'],
    updatedAt: row.bookingPolicyUpdatedAt as BookingPolicySettings['updatedAt'],
  };
}

const internalFieldNames = [
  'onboardingId',
  'onboardingCurrentStep',
  'onboardingCompletedSteps',
  'onboardingDraftData',
  'onboardingCreatedAt',
  'onboardingUpdatedAt',
  'bookingPolicyId',
  'bookingPolicyLeadTimeMinutes',
  'bookingPolicyBookingHorizonDays',
  'bookingPolicyCancellationHours',
  'bookingPolicyRescheduleHours',
  'bookingPolicyNoShowHandling',
  'bookingPolicyEarlyCheckInMinutes',
  'bookingPolicyGracePeriodMinutes',
  'bookingPolicyAllowWalkIn',
  'bookingPolicyAllowCounterBooking',
  'bookingPolicyDefaultBufferMinutes',
  'bookingPolicyOverbookingEnabled',
  'bookingPolicyMaxOverbookedSlots',
  'bookingPolicyDepositPolicy',
  'bookingPolicyConfirmedAt',
  'bookingPolicyCreatedAt',
  'bookingPolicyUpdatedAt',
] as const;
type InternalField = typeof internalFieldNames[number];
const internalFields = new Set<string>(internalFieldNames);

export const onboardingSummarySelect = { onboardingId: true, onboardingCurrentStep: true, onboardingCompletedSteps: true, onboardingUpdatedAt: true } as const;
export const bookingPolicySummarySelect = { bookingPolicyId: true, bookingPolicyAllowWalkIn: true, bookingPolicyAllowCounterBooking: true } as const;

export function mapBranchSettings<T extends object>(branch: T) {
  return Object.fromEntries(Object.entries(branch).filter(([key]) => !internalFields.has(key))) as Omit<T, InternalField>;
}

export function branchOnboardingSummary(branch: object) {
  const progress = onboardingFromBranch(branch);
  return progress ? { currentStep: progress.currentStep, completedSteps: progress.completedSteps, updatedAt: progress.updatedAt } : null;
}

export function branchSettingsSummary<T extends object>(branch: T) {
  const policy = bookingPolicyFromBranch(branch);
  return { ...mapBranchSettings(branch),
    onboardingProgress: branchOnboardingSummary(branch),
    bookingPolicy: policy ? { allowWalkIn: policy.allowWalkIn, allowCounterBooking: policy.allowCounterBooking } : null,
  };
}
