import type { CustomerBookingIntent } from '../navigation/customerTypes';
import { catalogId, invalidCatalog, record } from './catalogContract';

export function bookingSelectionIntent(value: unknown): CustomerBookingIntent {
  try {
    const row = record(value), own = (key: string) => Object.prototype.hasOwnProperty.call(row, key);
    if (!own('branchId')) invalidCatalog(400);
    const branchId = catalogId(row.branchId, 400);
    if (own('comboId')) {
      if (Object.keys(row).some(key => !['branchId', 'comboId'].includes(key))) invalidCatalog(400);
      return Object.freeze({ branchId, comboId: catalogId(row.comboId, 400) });
    }
    if (Object.keys(row).some(key => !['branchId', 'serviceIds', 'initialStaffId'].includes(key)) || !own('serviceIds')
      || !Array.isArray(row.serviceIds) || row.serviceIds.length < 1 || row.serviceIds.length > 100) invalidCatalog(400);
    const serviceIds = Object.freeze(Array.from(row.serviceIds, value => catalogId(value, 400)));
    if (new Set(serviceIds).size !== serviceIds.length) invalidCatalog(400);
    return Object.freeze({ branchId, serviceIds, ...(row.initialStaffId === undefined ? {} : { initialStaffId: catalogId(row.initialStaffId, 400) }) });
  } catch { return invalidCatalog(400); }
}
