/** Component identity distinguishes an absent preference from explicit opt-out. */
export const marketingSelect = {
  marketingId: true,
  marketingEmail: true,
  marketingSms: true,
  marketingPush: true,
  marketingPersonalizedPromotions: true,
  marketingCreatedAt: true,
  marketingUpdatedAt: true,
} as const;

interface MarketingScalars {
  marketingId: string | null;
  marketingEmail: boolean;
  marketingSms: boolean;
  marketingPush: boolean;
  marketingPersonalizedPromotions: boolean;
  marketingUpdatedAt: Date | null;
}

export function marketingResponse(profile: MarketingScalars | null) {
  if (profile === null || profile.marketingId === null) return null;
  return {
    emailMarketing: profile.marketingEmail,
    smsMarketing: profile.marketingSms,
    pushMarketing: profile.marketingPush,
    personalizedPromotions: profile.marketingPersonalizedPromotions,
    updatedAt: profile.marketingUpdatedAt,
  };
}
