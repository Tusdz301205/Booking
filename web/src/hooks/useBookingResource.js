import {useOwnerResource} from './useOwnerResource';
import {useAuthStore} from '../store/authStore';

const ACTIONS = ['booking.confirm', 'booking.reject', 'booking.checkin', 'booking.noShow', 'booking.complete', 'booking.cancel'];
export function useBookingResource({businessId, branchId, bookingId, resourceKey, read, disabled}) {
  const resource = useOwnerResource({permission: 'booking.read', requiredBranch: true, businessId, branchId, bookingId, resourceKey, read, disabled});
  return {...resource, mutate: (operation, message, permission) => {
    if (!ACTIONS.includes(permission) || !resource.canEdit() || !useAuthStore.getState().can(permission, {businessId, branchId})) return Promise.resolve(false);
    return resource.mutate(operation, message);
  }};
}
