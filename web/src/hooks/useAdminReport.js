import {adminReportsApi} from '../api/apiClient';
import {adminReportFilters,ADMIN_GROUP_KINDS,sameAdminReportFilters} from '../utils/adminReport';
import {useAdminResource} from './useAdminResource';

export function useAdminReport({mode='overview',kind='categories',...input}) {
  let filters,error='';
  try{filters=adminReportFilters(input,mode);if(mode==='groups'&&!ADMIN_GROUP_KINDS.includes(kind))throw new Error('Nhóm báo cáo không hợp lệ.');}catch(failure){error=failure.message;}
  const resource=useAdminResource({permission:error?null:'reports.admin',target:null,resourceKey:JSON.stringify([mode,kind,filters,error]),read:async()=>{
    const value=mode==='groups'?await adminReportsApi.groups(kind,filters):await adminReportsApi[mode](filters);
    if(!sameAdminReportFilters(value?.filters,filters))throw new Error('Báo cáo không khớp bộ lọc đang chọn.');
    if(mode==='groups'&&value.groupBy!==kind)throw new Error('Báo cáo không khớp cách nhóm đang chọn.');
    if(mode!=='overview'&&(!Array.isArray(value.items)||value.page!==filters.page||value.limit!==filters.limit||!Number.isSafeInteger(value.total)||value.total<0))throw new Error('Phân trang báo cáo không hợp lệ.');
    return value;
  }});
  return {...resource,error:error||resource.error,canEdit:()=>false,mutate:()=>Promise.resolve(false)};
}
