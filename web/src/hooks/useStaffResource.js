import {useOwnerResource} from './useOwnerResource';

export function useStaffResource(options) {
  return useOwnerResource({...options, permission: 'staff.manage'});
}
