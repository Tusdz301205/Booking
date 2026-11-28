const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY=86400000;
export function reportDay(value) {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))throw new Error('Chọn ngày hợp lệ theo định dạng năm-tháng-ngày.');
  const time=Date.parse(value+'T00:00:00Z');
  if(!Number.isFinite(time)||new Date(time).toISOString().slice(0,10)!==value)throw new Error('Ngày báo cáo không hợp lệ.');
  return time;
}
export function reportMonth(now=new Date()) {
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now),part=type=>today.find(p=>p.type===type).value;
  const fromDay=part('year')+'-'+part('month')+'-01',start=reportDay(fromDay),date=new Date(start),end=new Date(start);end.setUTCMonth(date.getUTCMonth()+1);
  return {fromDay,toDay:new Date(+end-DAY).toISOString().slice(0,10)};
}
export function ownerReportFilters({businessId,branchId='',fromDay,toDay,period='day'}) {
  if(!UUID.test(businessId??'')||branchId!==''&&branchId!=null&&!UUID.test(branchId))throw new Error('Phạm vi doanh nghiệp hoặc chi nhánh không hợp lệ.');
  if(!['day','week','month'].includes(period))throw new Error('Chọn nhóm ngày, tuần hoặc tháng.');
  const start=reportDay(fromDay),last=reportDay(toDay),exclusive=last+DAY;
  if(last<start||exclusive-start>366*DAY)throw new Error('Khoảng báo cáo phải từ 1 đến 366 ngày.');
  const next=new Date(exclusive).toISOString().slice(0,10);reportDay(next);
  return {businessId,...(branchId?{branchId}:{}),from:fromDay+'T00:00:00+07:00',to:next+'T00:00:00+07:00',period};
}
