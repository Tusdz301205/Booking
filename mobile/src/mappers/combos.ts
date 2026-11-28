import type { PublicBranch, PublicPage } from '../types/catalog';
import type { PublicCombo } from '../types/combos';
import type { ComboCardView } from '../types/comboView';
import { publicCombo } from '../utils/comboContract';
import { catalogId, invalidCatalog, moneyCents, requiredText } from '../utils/catalogContract';
import { branchArea } from '../utils/catalogLocation';
import { formatCatalogPrice } from '../utils/catalogPrice';

// A sum of up to100 valid member prices can exceed a single Decimal(14,2).
// Keep that exact aggregate in BigInt; never round-trip through Number.
function formatCents(cents: bigint): string {
  const whole = (cents / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const fraction = (cents % 100n).toString().padStart(2, '0').replace(/0+$/, '');
  return `${whole}${fraction ? ',' + fraction : ''} đ`;
}
export function mapComboCard(input: PublicCombo, branch: PublicBranch): ComboCardView {
  const combo = publicCombo(input);
  if (catalogId(branch.id) !== combo.branchId) invalidCatalog();
  const retail = combo.members.reduce((sum, member) => sum + moneyCents((member.variant ?? member.service).price) * BigInt(member.quantity), 0n);
  const price = moneyCents(combo.price);
  return Object.freeze({ ...combo, title: combo.name, shopName: requiredText(branch.name), address: requiredText(branch.address),
    ...branchArea(branch), priceLabel: formatCatalogPrice(combo.price),
    ...(retail > price ? { comparisonPriceLabel: formatCents(retail), savingPercent: Number((retail - price) * 100n / retail) } : {}) });
}
export function mapComboPage(page: PublicPage<PublicCombo>, branches: readonly PublicBranch[]): PublicPage<ComboCardView> {
  const byId = new Map(branches.map(branch => [branch.id, branch]));
  if (byId.size !== branches.length) invalidCatalog();
  return Object.freeze({ total: page.total, page: page.page, limit: page.limit, items: Object.freeze(page.items.map(combo => {
    const branch = byId.get(combo.branchId); if (!branch) invalidCatalog(); return mapComboCard(combo, branch);
  })) });
}
