import DatePicker from '../ui/DatePicker';
import React,{useEffect,useRef} from 'react';
import {ChevronDown,SlidersHorizontal} from 'lucide-react';
import {useAuthStore} from '../../store/authStore';
import {roleAt} from '../../utils/authScope';
import {captureSessionGeneration,isSessionGenerationCurrent} from '../../utils/sessionGeneration';
import {ADMIN_BOOKING_STATUSES} from '../../utils/adminReport';
import {REPORT_STATUSES} from './OwnerReportSummary';
import {Button,Card,Field,Select} from '../ui';
import AdminReportScopePicker from './AdminReportScopePicker';

const SCOPES={businessId:'Doanh nghiệp',branchId:'Chi nhánh',categoryId:'Danh mục',categoryName:'Tên nhóm dịch vụ',customerId:'Hồ sơ khách đặt'};
export default function AdminReportFilters({value,onChange,catalog=false,isCurrent=()=>true}) {
  const user=useAuthStore(s=>s.user),revision=useAuthStore(s=>s.contextRevision??0),lease=captureSessionGeneration(),life=useRef(false),rendered=useRef(null);
  if(rendered.current?.value!==value||rendered.current?.catalog!==catalog)rendered.current={value,catalog};
  const scope=rendered.current;
  useEffect(()=>{life.current=true;return()=>{life.current=false;};},[]);
  const current=()=>{const s=useAuthStore.getState(),context=s.activeContext();return life.current&&rendered.current===scope&&isCurrent()&&isSessionGenerationCurrent(lease)&&s.user?.id===user?.id&&s.user?.sessionId===user?.sessionId&&(s.contextRevision??0)===revision&&s.user?.workspace==='PLATFORM'&&s.user?.sessionType==='admin'&&context.tenantId==null&&context.branchId==null&&roleAt(s.user,'PLATFORM_ADMIN')&&s.can('reports.admin');};
  const change=patch=>{if(current())onChange({...value,...patch});};
  const activeScopeCount=['businessId','branchId','customerId'].filter(key=>value[key]).length;
  return <Card className="bb-admin-report-filters p-4 sm:p-5">
    {!catalog&&<div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Field label="Từ ngày"><DatePicker max={value.toDay || undefined} value={value.fromDay??''} onChange={event=>change({fromDay:event.target.value})}/></Field>
      <Field label="Đến ngày"><DatePicker min={value.fromDay} value={value.toDay??''} onChange={event=>change({toDay:event.target.value})}/></Field>
      <Field label="Nhóm thời gian"><Select value={value.period??'day'} onChange={event=>{if(['day','week','month'].includes(event.target.value))change({period:event.target.value});}}><option value="day">Theo ngày</option><option value="week">Theo tuần</option><option value="month">Theo tháng</option></Select></Field>
      <Field label="Trạng thái lịch"><Select value={value.status??''} onChange={event=>{if(event.target.value===''||ADMIN_BOOKING_STATUSES.includes(event.target.value))change({status:event.target.value});}}><option value="">Tất cả trạng thái</option>{ADMIN_BOOKING_STATUSES.map(status=><option key={status} value={status}>{REPORT_STATUSES[status]}</option>)}</Select></Field>
    </div>}
    <details open={Boolean(value.businessId||value.branchId||value.customerId)} className="bb-admin-report-advanced mt-4">
      <summary><span className="flex items-center gap-2"><SlidersHorizontal size={16} aria-hidden="true"/>Bộ lọc nâng cao{activeScopeCount>0&&<small>{activeScopeCount} đang chọn</small>}</span><ChevronDown size={17} aria-hidden="true"/></summary>
      <div className="grid gap-4 p-4 md:grid-cols-3">
        <AdminReportScopePicker kind="businesses" label="Cơ sở" value={value.businessId} isCurrent={current} onChange={businessId=>change({businessId,branchId:''})}/>
        <AdminReportScopePicker kind="branches" label="Chi nhánh" value={value.branchId} businessId={value.businessId||undefined} isCurrent={current} onChange={branchId=>change({branchId})}/>
        {!catalog&&<AdminReportScopePicker kind="customers" label="Khách hàng" value={value.customerId} isCurrent={current} onChange={customerId=>change({customerId})}/>}
      </div>
    </details>
    <div className="mt-3 flex flex-wrap gap-2" aria-label="Phạm vi báo cáo">{Object.entries(SCOPES).filter(([key])=>(!catalog||key!=='customerId')&&value[key]).map(([key,label])=><Button key={key} variant="secondary" className="max-w-full break-all text-left text-xs" aria-label={`Bỏ lọc ${label}`} onClick={()=>change({[key]:'',...(key==='businessId'?{branchId:''}:{})})}>{key==='categoryName'?value[key]:`Bỏ lọc ${label}`}{key==='categoryName'?' · Bỏ lọc':''}</Button>)}</div>
  </Card>;
}
