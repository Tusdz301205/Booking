import { catalogApi } from './catalog';
import { combosApi } from './combos';
import type { CustomerBookingIntent } from '../navigation/customerTypes';
import type { PublicBookingSelection } from '../types/bookingSelection';
import type { PublicService } from '../types/catalog';
import { bookingSelectionIntent } from '../utils/bookingSelectionContract';
import { invalidCatalog } from '../utils/catalogContract';
import { ApiError } from '../utils/requestError';

export const bookingSelectionApi = Object.freeze({
  resolve: async (input: CustomerBookingIntent, options: Readonly<{ signal?: AbortSignal; isCurrent?: () => boolean }> = {}): Promise<PublicBookingSelection> => {
    const intent = bookingSelectionIntent(input), signal = options.signal, isCurrent = options.isCurrent, captured = Object.freeze({ signal });
    // Render authority can be revoked before React runs passive abort cleanup.
    // Check it at every dependency, not only around the whole composition.
    const current = () => { if (signal?.aborted || isCurrent !== undefined && !isCurrent()) throw new ApiError('Lượt chọn dịch vụ đặt lịch đã dừng.', 0); };
    async function read<T>(load: () => Promise<T>): Promise<T> {
      current(); let value: T;
      try { value = await load(); } catch (reason) { current(); throw reason; }
      current(); return value;
    }
    const sameBranch = (id: string) => { if (id !== intent.branchId) throw new ApiError('Lựa chọn không còn thuộc chi nhánh này. Vui lòng chọn lại.', 409); };
    const branch = await read(() => catalogApi.branch(intent.branchId, captured));
    if (branch.timezone !== 'Asia/Ho_Chi_Minh') invalidCatalog();
    const business = await read(() => catalogApi.business(branch.businessId, captured));
    if (intent.comboId !== undefined) {
      const combo = await read(() => combosApi.detail(intent.comboId, captured)); sameBranch(combo.branchId);
      current();
      return Object.freeze({ kind: 'combo', intent, branch, business, combo });
    }
    const services: PublicService[] = [];
    // Read only explicitly selected IDs. A missing first-page row is not proof
    // that a selected Service disappeared; this never scans every catalog page.
    for (const id of intent.serviceIds) { const service = await read(() => catalogApi.service(id, captured)); sameBranch(service.branchId); services.push(service); }
    const requestedStaff = intent.initialStaffId === undefined ? null : await read(() => catalogApi.staffMember(intent.initialStaffId!, captured));
    if (requestedStaff) sameBranch(requestedStaff.branchId);
    // These reads have separate server snapshots. Same-Branch public Staff is
    // an intent, not proof of qualification, available capacity or a price hold.
    current();
    return Object.freeze({ kind: 'services', intent, branch, business, services: Object.freeze(services), requestedStaff });
  },
});
