import { publicRequest } from './client';
import { catalogId, integer, invalidCatalog, record } from '../utils/catalogContract';
import { ApiError } from '../utils/requestError';

const minimums = Object.freeze({ leadTimeMinutes: 0, bookingHorizonDays: 1, pendingHoldMinutes: 1, cancellationHours: 0,
  rescheduleHours: 0, earlyCheckInMinutes: 0, noShowGraceMinutes: 0, defaultBufferMinutes: 0, maxFutureBookings: 1, maxPendingBookings: 1 });
export type BranchBookingRules = Readonly<{ branchId: string; configured: boolean;
  policy: Readonly<Record<keyof typeof minimums, number> & { confirmationMode: 'MANUAL' | 'AUTO' }> }>;

export function branchBookingRules(value: unknown, branchId: string): BranchBookingRules {
  const row = record(value), source = record(row.policy);
  if (typeof row.configured !== 'boolean' || source.confirmationMode !== 'MANUAL' && source.confirmationMode !== 'AUTO') invalidCatalog();
  const policy = {} as Record<keyof typeof minimums, number>;
  for (const key of Object.keys(minimums) as (keyof typeof minimums)[]) policy[key] = integer(source[key], minimums[key], 2147483647);
  return Object.freeze({ branchId: catalogId(branchId), configured: row.configured, policy: Object.freeze({ ...policy, confirmationMode: source.confirmationMode }) });
}
// The response has no Branch ID echo. Bind this public receipt to the requested
// URL only; cancellation still rechecks the live Branch rules on the server.
export const branchBookingRulesApi = Object.freeze({
  get: async (branchId: string, options: Readonly<{ signal?: AbortSignal }> = {}): Promise<BranchBookingRules> => {
    const id = catalogId(branchId, 400), signal = options.signal;
    const current = () => { if (signal?.aborted) throw new ApiError('Đã dừng tải quy định đặt lịch.', 0); };
    current(); let response: unknown;
    try { response = await publicRequest<unknown>(`/branches/${id}/booking-policy`, { method: 'GET', signal }); }
    catch (error) { current(); throw error; }
    current(); return branchBookingRules(response, id);
  },
});
