import {reportsApi} from '../api/apiClient';
import {useAuthStore} from '../store/authStore';
import {roleAt} from '../utils/authScope';
import {ownerReportFilters} from '../utils/ownerReport';
import {useOwnerResource} from './useOwnerResource';

export function useOwnerReport({businessId,branchId='',fromDay,toDay,period='day',kind=null,page=1,limit=20}) {
  const user=useAuthStore(s=>s.user);let filters,error='';
  try {
    filters=ownerReportFilters({businessId,branchId,fromDay,toDay,period});
    if(kind!==null&&!['services','staff','combos'].includes(kind)||!Number.isInteger(page)||page<1||page>100000||!Number.isInteger(limit)||limit<1||limit>100)throw new Error('Phân trang hoặc loại thống kê không hợp lệ.');
  } catch(failure) {error=failure.message;}
  const owner=roleAt(user,'BUSINESS_OWNER',businessId),resource=useOwnerResource({businessId:owner&&!error?businessId:null,permission:'reports.owner',resourceKey:JSON.stringify([filters,kind,page,limit]),read:async()=>{
    // Reports include retained deleted branches. The report endpoint validates
    // their exact tenant binding; the ordinary private Branch GET excludes them.
    const value=kind===null?await reportsApi.owner(filters):await reportsApi.ownerTop(kind,{...filters,page,limit});
    if(kind===null){const scope=value?.filters;if(scope?.businessId!==businessId||(scope.branchId??null)!==(branchId||null)||scope.from!==new Date(filters.from).toISOString()||scope.to!==new Date(filters.to).toISOString()||scope.period!==period)throw new Error('Báo cáo không khớp phạm vi và khoảng ngày đang chọn.');}
    else if(value?.page!==page||value.limit!==limit||!Array.isArray(value.items)||!Number.isSafeInteger(value.total)||value.total<0)throw new Error('Phân trang thống kê không hợp lệ.');
    return value;
  }});
  return {...resource,error:error||resource.error,mutate:()=>Promise.resolve(false),canEdit:()=>false};
}
