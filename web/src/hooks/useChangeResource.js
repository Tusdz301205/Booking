import {useOwnerResource} from './useOwnerResource';

export function useChangeResource({businessId, branchId, requestId, bookingId, resourceKey, read, disabled}) {
  return useOwnerResource({permission: 'change.review', requiredBranch: true, businessId, branchId, requestId,
    bookingId: requestId ? undefined : bookingId, requestBookingId: requestId ? bookingId : undefined,
    resourceKey, disabled, read: (booking, request) => read(request ?? booking)});
}
