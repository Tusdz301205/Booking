import type { CatalogArea } from './catalog';
import type { PublicCombo } from './combos';

export type ComboCardView = PublicCombo & CatalogArea & Readonly<{
  title: string; shopName: string;  address: string;
  priceLabel: string; comparisonPriceLabel?: string; savingPercent?: number;
}>;
