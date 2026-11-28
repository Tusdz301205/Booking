import type { BrowseStackParamList, CustomerBookingIntent } from '../../../mobile/src/navigation/customerTypes';
const service: CustomerBookingIntent = { branchId: 'TEST ONLY', serviceIds: ['TEST ONLY'], initialStaffId: 'TEST ONLY' };
const combo: BrowseStackParamList['Booking'] = { branchId: 'TEST ONLY', comboId: 'TEST ONLY' };
// @ts-expect-error a combo recipe cannot be silently replaced or mixed with individual Services
const mixed: CustomerBookingIntent = { branchId: 'TEST ONLY', serviceIds: ['TEST ONLY'], comboId: 'TEST ONLY' };
// @ts-expect-error either an actual Combo or Service selection is required
const absent: CustomerBookingIntent = { branchId: 'TEST ONLY' };
// @ts-expect-error the selected resource cannot establish its own Branch through navigation metadata
const noBranch: CustomerBookingIntent = { comboId: 'TEST ONLY' };
// @ts-expect-error prices are never navigation authority
const price: CustomerBookingIntent = { branchId: 'TEST ONLY', comboId: 'TEST ONLY', price: '0' };
// @ts-expect-error a Service/Staff qualification does not prove qualification for all Combo members
const comboStaff: CustomerBookingIntent = { branchId: 'TEST ONLY', comboId: 'TEST ONLY', initialStaffId: 'TEST ONLY' };
// @ts-expect-error names are not navigation authority
const name: CustomerBookingIntent = { branchId: 'TEST ONLY', serviceIds: ['TEST ONLY'], shopName: 'TEST ONLY' };
void [service, combo, mixed, absent, noBranch, price, comboStaff, name];
