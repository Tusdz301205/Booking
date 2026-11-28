import type { CustomerBookingIntent } from '../navigation/customerTypes';
import type { PublicBranch, PublicBusiness, PublicService, PublicStaff } from './catalog';
import type { PublicCombo } from './combos';

type Venue = Readonly<{ branch: PublicBranch; business: PublicBusiness }>;
export type PublicBookingSelection = Venue & Readonly<
  { kind: 'services'; intent: Extract<CustomerBookingIntent, { serviceIds: readonly string[] }>; services: readonly PublicService[]; requestedStaff: PublicStaff | null }
  | { kind: 'combo'; intent: Extract<CustomerBookingIntent, { comboId: string }>; combo: PublicCombo }
>;
