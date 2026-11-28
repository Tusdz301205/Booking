import {reportDay} from './ownerReport';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const ADMIN_BOOKING_STATUSES=Object.freeze(['PENDING','CONFIRMED','CHECKED_IN','COMPLETED','CANCELLED','REJECTED','NO_SHOW','EXPIRED']);
export const ADMIN_GROUP_KINDS=Object.freeze(['categories','businesses','branches','customers']);
export const ADMIN_REPORT_MODES=Object.freeze(['overview','groups','bookings','catalog','catalogBusinesses']);
export function adminReportFilters({businessId,branchId,categoryId,categoryName,customerId,status,fromDay,toDay,period='day',page=1,limit=20},mode='overview') {
  if(!ADMIN_REPORT_MODES.includes(mode))throw new Error('Loại báo cáo không hợp lệ.');
  if(!Number.isInteger(page)||page<1||page>100000||!Number.isInteger(limit)||limit<1||limit>100)throw new Error('Phân trang báo cáo không hợp lệ.');
  const filters={};
  for(const [key,value]of Object.entries({businessId,branchId,categoryId})){if(value==null||value==='')continue;if(!UUID.test(value))throw new Error('Phạm vi báo cáo không hợp lệ.');filters[key]=value;}
  // Category groups use exact historical labels across tenant-owned IDs.
  if(categoryName!=null&&categoryName!==''){if(typeof categoryName!=='string'||categoryName.length>160||! /\S/.test(categoryName))throw new Error('Tên nhóm dịch vụ không hợp lệ.');filters.categoryName=categoryName;}
  if(['catalog','catalogBusinesses'].includes(mode))return {...filters,page,limit};
  if(customerId!=null&&customerId!==''){if(!UUID.test(customerId))throw new Error('Mã hồ sơ khách đặt không hợp lệ.');filters.customerId=customerId;}
  if(status!=null&&status!==''){if(!ADMIN_BOOKING_STATUSES.includes(status))throw new Error('Trạng thái lịch không hợp lệ.');filters.status=status;}
  if(!['day','week','month'].includes(period))throw new Error('Chọn nhóm ngày, tuần hoặc tháng.');
  const start=reportDay(fromDay),last=reportDay(toDay),exclusive=last+86400000;
  if(last<start||exclusive-start>366*86400000)throw new Error('Khoảng báo cáo phải từ 1 đến 366 ngày.');
  const next=new Date(exclusive).toISOString().slice(0,10);reportDay(next);
  return {...filters,from:fromDay+'T00:00:00+07:00',to:next+'T00:00:00+07:00',period,page,limit};
}
export function sameAdminReportFilters(actual,expected) {return Boolean(actual&&typeof actual==='object'&&!Array.isArray(actual)&&JSON.stringify(Object.keys(actual).sort())===JSON.stringify(Object.keys(expected).sort())&&Object.keys(expected).every(key=>actual[key]===expected[key]));}
