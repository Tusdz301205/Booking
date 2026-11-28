import type {WalletDepositQuote} from '../utils/walletContract';
import type {DepositQuote} from '../utils/depositContract';
export type PriceSelection = Readonly<
  { serviceId: string; variantId?: string; quantity: number; staffId?: string; comboId?: never }
  | { comboId: string; quantity: number; staffId?: string; serviceId?: never; variantId?: never }
>;
export type PricePreviewInput = Readonly<{ branchId: string; selections: readonly PriceSelection[]; promotionCode?: string }>;
export type PricePreviewItem = Readonly<{
  selectionOrder: number; unitOrdinal: number; serviceId: string; variantId: string | null;
  categorySnapshotId: string; categoryNameSnapshot: string; serviceNameSnapshot: string; variantNameSnapshot: string | null;
  durationSnapshot: number; comboId?: string; comboNameSnapshot?: string;
  priceOriginalSnapshot: string; discountSnapshot: string; priceFinalSnapshot: string;
  promotionId?: string; promotionNameSnapshot?: string; promotionTypeSnapshot?: 'FIXED' | 'PERCENT'; promotionValueSnapshot?: string;
}>;
// Discounts include the difference from retail for fixed packages. They must
// not all be labelled as an extra promotion on top of the listed Combo price.
export type PublicPricePreview = Readonly<{
  bookingQuote?: string;
  items: readonly PricePreviewItem[]; totalOriginalAmount: string; totalDiscountAmount: string; totalEstimatedAmount: string;
  durationMinutes: number; serverNow: string; deposit?: DepositQuote; walletDeposit?: WalletDepositQuote;
}>;
