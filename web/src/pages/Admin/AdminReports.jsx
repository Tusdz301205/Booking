import '../../styles/workspace-refresh.css';
import React,{useEffect,useRef} from 'react';
import {Link,useSearchParams} from 'react-router-dom';
import {useAuthStore} from '../../store/authStore';
import {roleAt} from '../../utils/authScope';
import {captureSessionGeneration,isSessionGenerationCurrent} from '../../utils/sessionGeneration';
import {reportMonth} from '../../utils/ownerReport';
import {ADMIN_BOOKING_STATUSES,adminReportFilters} from '../../utils/adminReport';
import {useAdminReport} from '../../hooks/useAdminReport';
import AdminReportFilters from '../../components/reports/AdminReportFilters';
import AdminReportSummary from '../../components/reports/AdminReportSummary';
import AdminBookingGroups from '../../components/reports/AdminBookingGroups';
import AdminBookingList from '../../components/reports/AdminBookingList';
import AdminCatalogReport from '../../components/reports/AdminCatalogReport';
import AdminCatalogBusinesses from '../../components/reports/AdminCatalogBusinesses';
import {Button,Card,EmptyState,ErrorState,Page,PageHeader,Skeleton} from '../../components/ui';

const KEYS=['fromDay','toDay','period','status','businessId','branchId','categoryId','categoryName','customerId'],UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function adminReportRoute(search,now) {
  const params=new URLSearchParams(search),value={...reportMonth(now),period:'day',status:''};
  for(const key of params.keys())if(![...KEYS,'view'].includes(key)||params.getAll(key).length!==1)throw new Error('Đường dẫn báo cáo không hợp lệ.');
  for(const key of KEYS)if(params.has(key))value[key]=params.get(key);
  const view=params.get('view')??'bookings';
  if(!['bookings','catalog','categories','businesses','customers'].includes(view)||!['day','week','month'].includes(value.period)||value.status!==''&&!ADMIN_BOOKING_STATUSES.includes(value.status))throw new Error('Bộ lọc trên đường dẫn không hợp lệ.');
  for(const key of ['businessId','branchId','categoryId','customerId'])if(value[key]!=null&&!UUID.test(value[key]))throw new Error('Phạm vi trên đường dẫn không hợp lệ.');
  adminReportFilters(value,'catalog');
  if(params.has('categoryName')&&!value.categoryName)throw new Error('Tên nhóm dịch vụ trên đường dẫn không hợp lệ.');
  return {filters:value,view};
}
export function adminReportSearch(filters,view='bookings') {const params=new URLSearchParams();if(view!=='bookings')params.set('view',view);for(const key of KEYS)if(filters[key]!=null&&(filters[key]!==''||['fromDay','toDay'].includes(key)))params.set(key,filters[key]);return params;}
function permitted() {const s=useAuthStore.getState(),context=s.activeContext();return s.user?.workspace==='PLATFORM'&&s.user?.sessionType==='admin'&&roleAt(s.user,'PLATFORM_ADMIN')&&context.tenantId==null&&context.branchId==null&&s.can('reports.admin');}
export function AdminSummaryPanel({filters}) {
  const report=useAdminReport({...filters,mode:'overview'});
  return report.error?<Card><ErrorState message={report.error} onRetry={report.reload}/></Card>:!report.allowed?<Card><EmptyState title="Không có quyền xem báo cáo nền tảng"/></Card>:!report.ready?<Skeleton rows={8}/>:<AdminReportSummary report={report.value}/>;
}
export function AdminReportWorkspace({filters,view,appointments=false,overview=false,onNavigate,footer}) {
  const user=useAuthStore(s=>s.user),revision=useAuthStore(s=>s.contextRevision??0),lease=captureSessionGeneration(),life=useRef(false),rendered=useRef(null);
  if(rendered.current?.filters!==filters||rendered.current?.view!==view)rendered.current={filters,view};const scope=rendered.current;
  useEffect(()=>{life.current=true;return()=>{life.current=false;};},[]);
  const current=()=>{const s=useAuthStore.getState();return life.current&&rendered.current===scope&&isSessionGenerationCurrent(lease)&&s.user?.id===user?.id&&s.user?.sessionId===user?.sessionId&&(s.contextRevision??0)===revision&&permitted();},navigate=(next,nextView=view)=>{if(current())onNavigate(next,nextView);};
  return <Page className="max-w-[1500px]"><PageHeader eyebrow={overview?'Không gian quản trị':'Analytics'} title={overview?`Xin chào${user?.fullName?`, ${user.fullName}`:''}`:appointments?'Lịch hẹn nền tảng':'Báo cáo nền tảng'}/>
    {!appointments&&!overview&&<nav className="bb-segmented" aria-label="Loại báo cáo">
      {[['catalog','Cơ sở theo nhóm dịch vụ'],['categories','Lịch theo nhóm dịch vụ'],['businesses','Lịch theo cơ sở'],['customers','Lịch theo khách hàng']].map(([mode,label])=><button key={mode} type="button" aria-pressed={view===mode||(view==='bookings'&&mode==='categories')} onClick={()=>navigate({fromDay:filters.fromDay,toDay:filters.toDay,period:filters.period,status:filters.status},mode)}>{label}</button>)}
      {useAuthStore.getState().can('admin.accounts')&&<Link to="/admin/users">Danh sách người dùng</Link>}
    </nav>}
    {!overview&&<AdminReportFilters value={filters} catalog={view==='catalog'} isCurrent={current} onChange={next=>navigate(next)}/>}
    {view==='catalog'?<><AdminCatalogReport filters={filters} isCurrent={current} onSelect={next=>navigate(next)}/><AdminCatalogBusinesses filters={filters} isCurrent={current} onSelect={next=>navigate(next)}/></>:<>{!appointments&&<>{overview&&<AdminSummaryPanel filters={filters}/>}<AdminBookingGroups key={view} filters={filters} fixedKind={overview?undefined:view==='bookings'?'categories':view} isCurrent={current} onSelect={next=>navigate(next)}/></>}<AdminBookingList filters={filters} isCurrent={current}/></>}
    {footer}
  </Page>;
}
export default function AdminReports({appointments=false,overview=false,footer}) {
  const [search,setSearch]=useSearchParams(),user=useAuthStore(s=>s.user),revision=useAuthStore(s=>s.contextRevision??0),lease=captureSessionGeneration(),life=useRef(false),signature=JSON.stringify([user?.id,user?.sessionId,revision,search.toString(),appointments,overview]),rendered=useRef(signature);rendered.current=signature;
  useEffect(()=>{life.current=true;return()=>{life.current=false;};},[]);
  const current=()=>{const s=useAuthStore.getState();return life.current&&rendered.current===signature&&isSessionGenerationCurrent(lease)&&s.user?.id===user?.id&&s.user?.sessionId===user?.sessionId&&(s.contextRevision??0)===revision&&permitted();};let query,error='';
  try{query=adminReportRoute(search);if(appointments&&query.view!=='bookings')throw new Error('Trang lịch hẹn chỉ hỗ trợ bộ lọc lịch đã đặt.');}catch(failure){error=failure.message;}
  if(!permitted())return <Page><EmptyState title="Không có quyền xem báo cáo nền tảng"/></Page>;
  if(error)return <Page><Card><ErrorState message={error}/><div className="px-5 pb-5"><Button variant="secondary" onClick={()=>{if(current())setSearch({});}}>Xóa bộ lọc đường dẫn</Button></div></Card></Page>;
  return <AdminReportWorkspace key={signature} {...query} appointments={appointments} overview={overview} footer={footer} onNavigate={(filters,view)=>{if(current())setSearch(adminReportSearch(filters,view));}}/>;
}
