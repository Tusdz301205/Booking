export type SelfBookingPolicyScope = Readonly<{ branchId: string; businessId: string }>;
export type SelfBookingPolicy = SelfBookingPolicyScope & Readonly<{
  businessName: string; windowDays: 90; lateCancellations: number; noShows: number; score: number;
  warningLevel: 'NORMAL' | 'WARNING_LEVEL_1' | 'WARNING_LEVEL_2';
  acknowledgmentRequired: boolean; selfBookingAllowed: boolean;
  restriction: Readonly<{ active: boolean; startsAt: string; endsAt: string }> | null;
}>;
