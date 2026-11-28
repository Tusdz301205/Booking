import React,{useState} from 'react';
import {CalendarDays,Clock3,SlidersHorizontal} from 'lucide-react';
import {useAuthStore} from '../../store/authStore';
import BranchWorkspace from '../../components/layout/BranchWorkspace';
import WeeklyHoursPanel from '../../components/schedule/WeeklyHoursPanel';
import BranchHolidaysPanel from '../../components/schedule/BranchHolidaysPanel';
import BookingPolicyPanel from '../../components/schedule/BookingPolicyPanel';
import {EmptyState,Page,PageHeader} from '../../components/ui';
import '../../styles/owner-hours.css';

const tabs=[['weekly','Lịch hoạt động',Clock3],['holidays','Ngày nghỉ & giờ đặc biệt',CalendarDays],['policy','Quy tắc đặt lịch',SlidersHorizontal]];
function HoursSettings({businessId,branch}){
  const [tab,setTab]=useState('weekly');
  return <>
    <PageHeader eyebrow="Thiết lập chi nhánh" title="Giờ hoạt động" description="Chọn ngày làm việc và khung giờ nhận lịch của chi nhánh. Giờ hiển thị theo Việt Nam (UTC+7)."/>
    <nav className="bb-hours-tabs" aria-label="Cấu hình giờ hoạt động">{tabs.map(([value,label,Icon])=><button type="button" key={value} aria-current={tab===value?'page':undefined} onClick={()=>setTab(value)}><Icon size={17} aria-hidden="true"/>{label}</button>)}</nav>
    {/* Keep drafts mounted when switching sections. Each editor saves independently. */}
    <div hidden={tab!=='weekly'}><WeeklyHoursPanel businessId={businessId} branchId={branch.id}/></div>
    <div hidden={tab!=='holidays'}><BranchHolidaysPanel businessId={businessId} branchId={branch.id}/></div>
    <div hidden={tab!=='policy'}><BookingPolicyPanel businessId={businessId} branchId={branch.id}/></div>
  </>;
}
export default function SalonHours(){
  const businessId=useAuthStore(s=>s.activeContext().tenantId);
  if(!businessId)return <Page><EmptyState title="Chọn doanh nghiệp để thiết lập giờ hoạt động"/></Page>;
  return <BranchWorkspace businessId={businessId} permission="branch.manage" title="Giờ hoạt động" eyebrow="Thiết lập chi nhánh">{branch=><HoursSettings businessId={businessId} branch={branch}/>}</BranchWorkspace>;
}
