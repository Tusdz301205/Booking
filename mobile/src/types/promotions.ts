import type { PageQuery, PublicPage } from './catalog';

export type PublicPromotionQuery = PageQuery;
export type PublicPromotionTarget = Readonly<{ id: string; name: string }>;
export type PublicPromotion = Readonly<{
  id: string; businessId: string; branchId: string | null; name: string;
  type: 'FIXED' | 'PERCENT'; value: string; startsAt: string; endsAt: string;
  code?: string | null; autoApply: boolean; targetMode: 'ALL' | 'SELECTED';
  serviceTargets: readonly PublicPromotionTarget[]; comboTargets: readonly PublicPromotionTarget[];
}>;
// Candidates are current at serverNow, not a guaranteed discount or quote.
export type PublicPromotionPage = PublicPage<PublicPromotion> & Readonly<{
  serverNow: string; pricing: 'CANDIDATES_ONLY';
}>;
export type PublicPromotionScope = Readonly<{
  kind: 'branch' | 'service' | 'combo'; id: string; branchId: string; businessId: string;
  serviceIds: readonly string[];
}>;
