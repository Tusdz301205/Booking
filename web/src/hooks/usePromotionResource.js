import {useOwnerResource} from './useOwnerResource';

export function usePromotionResource(options) {
  return useOwnerResource({...options, permission: 'promotion.manage'});
}
