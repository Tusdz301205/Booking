import {useOwnerResource} from './useOwnerResource';

export function useCatalogResource(options) {
  return useOwnerResource({...options, permission: 'catalog.manage'});
}
