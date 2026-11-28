import { money } from './catalogContract';

/** Exact current base-price display only; the Backend still prices bookings. */
export function formatCatalogPrice(value: string): string {
  const [whole, fraction = ''] = money(value).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const cents = fraction.replace(/0+$/, '');
  return `${grouped}${cents ? ',' + cents : ''} đ`;
}
