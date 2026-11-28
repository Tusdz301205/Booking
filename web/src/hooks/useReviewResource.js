import {reviewsApi} from '../api/apiClient';
import {useAuthStore} from '../store/authStore';
import {roleAt} from '../utils/authScope';
import {useOwnerResource} from './useOwnerResource';

// Management reviews are an Owner read capability. The immutable permission
// catalog has no separate review-management code; branch.manage is Owner-only.
export function useReviewResource({businessId,branchId,page=1,rating='',visibility='',...options}) {
  const user=useAuthStore(s=>s.user),owner=roleAt(user,'BUSINESS_OWNER',businessId),queryValid=Number.isInteger(page)&&page>=1&&page<=100000&&['',1,2,3,4,5].includes(rating)&&['','PUBLIC','PRIVATE'].includes(visibility);
  const resource=useOwnerResource({...options,businessId:owner&&queryValid?businessId:null,branchId,requiredBranch:true,permission:'branch.manage',resourceKey:JSON.stringify([page,rating,visibility]),read:()=>reviewsApi.manage(branchId,{page,...(rating?{rating}:{}),...(visibility?{visibility}:{})})});
  return {...resource,mutate:()=>Promise.resolve(false)};
}
