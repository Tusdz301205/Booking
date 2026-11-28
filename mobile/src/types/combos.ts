import type { SearchQuery } from './catalog';

export type ComboQuery = SearchQuery & Readonly<{ branchId?: string }>;
export type ComboMemberService = Readonly<{ name: string; price: string; durationMinutes: number }>;
export type PublicComboMember = Readonly<{
  serviceId: string; variantId: string | null; quantity: number; sortOrder: number;
  service: ComboMemberService; variant: ComboMemberService | null;
}>;
export type PublicCombo = Readonly<{
  id: string; branchId: string; name: string; description: string | null;
  price: string; active: true; updatedAt: string; members: readonly PublicComboMember[];
  totalUnits: number; durationMinutes: number;
}>;
