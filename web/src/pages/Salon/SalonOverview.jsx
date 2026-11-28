import DatePicker from '../../components/ui/DatePicker';
import React,{useRef,useState} from 'react';
import {Building2,CalendarDays,Store} from 'lucide-react';
import {branchesApi} from '../../api/apiClient';
import {useAuthStore} from '../../store/authStore';
import {roleAt} from '../../utils/authScope';
import {reportMonth} from '../../utils/ownerReport';
import {useOwnerReport} from '../../hooks/useOwnerReport';
import {useOwnerResource} from '../../hooks/useOwnerResource';
import OwnerReportSummary from '../../components/reports/OwnerReportSummary';
import OwnerRankings from '../../components/reports/OwnerRankings';
import {Button,Card,EmptyState,ErrorState,Page,PageHeader,Select,Skeleton,Field} from '../../components/ui';

async function reportBranches(businessId) {
  const first=await branchesApi.list(businessId,1,100);
  const pages=Math.ceil(first.total/100);
  const remaining=await Promise.all(Array.from({length:Math.max(0,pages-1)},(_,index)=>branchesApi.list(businessId,index+2,100)));
  const items=[...first.items,...remaining.flatMap(page=>page.items)];
  if(items.some(branch=>branch.businessId!==businessId))throw new Error('Danh sách chi nhánh không thuộc doanh nghiệp đang chọn.');
  return items.sort((left,right)=>left.name.localeCompare(right.name,'vi'));
}

export function OwnerReportWorkspace({businessId}) {
  const [branchId,setBranchId]=useState(''),[month,setMonth]=useState(()=>({...reportMonth(),period:'day'})),[showRankings,setShowRankings]=useState(false);
  const filtersRef=useRef(month);filtersRef.current=month;
  const branches=useOwnerResource({businessId,permission:'reports.owner',resourceKey:'report-branches',read:()=>reportBranches(businessId)});
  const query={businessId,branchId,...month},report=useOwnerReport(query);
  const changeFilter=field=>event=>{const value=event.target.value;if(filtersRef.current!==month||!branches.isCurrent()||field==='period'&&!['day','week','month'].includes(value))return;setMonth(current=>({...current,[field]:value}));};
  const selectedBranch=branches.ready?branches.value.find(branch=>branch.id===branchId):null;
  const scopeName=branchId?selectedBranch?.name||'Chi nhánh đã chọn':'Tất cả chi nhánh';
  const monthLabel=month.fromDay&&month.toDay?`${month.fromDay} – ${month.toDay}`:'Chọn khoảng ngày';
  return <Page className="max-w-[1500px]">
    <PageHeader eyebrow={branchId?'Báo cáo chi nhánh':'Toàn doanh nghiệp'} title="Thống kê dòng tiền" description="Theo dõi tiền cọc, khoản thu tại cửa hàng và các khoản cần xác nhận."/>
    <Card className="flex flex-wrap items-center gap-3 p-4">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--bb-brand-soft)] text-[var(--bb-brand-strong)]" aria-hidden="true">{branchId?<Store size={20}/>:<Building2 size={20}/>}</span>
      <div className="min-w-0 flex-1"><p className="text-sm font-bold">Phạm vi báo cáo</p><p className="mt-0.5 text-xs text-[var(--bb-muted)]">{branchId?'Đang xem riêng một chi nhánh':'Đang tổng hợp toàn doanh nghiệp'}</p></div>
      <span className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--bb-surface-subtle)] px-3 py-2 text-xs font-semibold text-[var(--bb-muted)]"><CalendarDays size={14} aria-hidden="true"/>{monthLabel}</span>
      <div className="w-full sm:w-72"><Select aria-label="Chọn chi nhánh thống kê" icon={branchId?<Store size={16}/>:<Building2 size={16}/>} value={branchId} loading={branches.loading} disabled={!branches.ready} searchable searchPlaceholder="Tìm tên chi nhánh..." onChange={event=>{const next=event.target.value;if(branches.ready&&branches.isCurrent()&&(next===''||branches.value.some(branch=>branch.id===next)))setBranchId(next);}}><option value="">Tất cả chi nhánh</option>{branches.ready&&branches.value.map(branch=><option key={branch.id} value={branch.id}>{branch.name}</option>)}</Select></div>
      {branchId&&<Button size="sm" variant="ghost" onClick={()=>{if(branches.ready&&branches.isCurrent())setBranchId('');}}>Xem tất cả</Button>}
      {branches.error&&<div role="alert" className="flex w-full flex-wrap items-center gap-2 text-sm text-[var(--bb-danger)]"><span>Không tải được danh sách chi nhánh: {branches.error}</span><Button size="sm" variant="secondary" onClick={branches.reload}>Thử lại</Button></div>}
    </Card>
    <Card className="grid gap-3 p-4 sm:grid-cols-3"><Field label="Từ ngày"><DatePicker max={month.toDay || undefined} value={month.fromDay} onChange={changeFilter('fromDay')}/></Field><Field label="Đến ngày"><DatePicker min={month.fromDay || undefined} value={month.toDay} onChange={changeFilter('toDay')}/></Field><Field label="Nhóm thời gian"><Select value={month.period} onChange={changeFilter('period')}><option value="day">Theo ngày</option><option value="week">Theo tuần</option><option value="month">Theo tháng</option></Select></Field></Card>
    <section className="space-y-5" aria-label={`Thống kê ${scopeName}`} aria-busy={report.loading}>
      {report.error?<Card><ErrorState message={report.error} onRetry={report.reload}/></Card>:!report.allowed?<Card><EmptyState title="Chọn doanh nghiệp thuộc quyền Chủ doanh nghiệp để xem báo cáo"/></Card>:!report.ready?<Skeleton rows={9}/>:<><OwnerReportSummary report={report.value}/><details className="finance-rankings" onToggle={event=>setShowRankings(event.currentTarget.open)}><summary>Xếp hạng dịch vụ & chuyên viên</summary>{showRankings&&<div className="mt-5"><OwnerRankings {...query}/></div>}</details></>}
    </section>
  </Page>;
}
export default function SalonOverview() {
  const user=useAuthStore(s=>s.user),revision=useAuthStore(s=>s.contextRevision??0),businessId=useAuthStore(s=>s.activeContext().tenantId);
  if(!businessId||!roleAt(user,'BUSINESS_OWNER',businessId)||!useAuthStore.getState().can('reports.owner',{businessId}))return <Page><EmptyState title="Chọn doanh nghiệp thuộc quyền Chủ doanh nghiệp để xem báo cáo"/></Page>;
  return <OwnerReportWorkspace key={JSON.stringify([user?.id,user?.sessionId,revision,businessId])} businessId={businessId}/>;
}
