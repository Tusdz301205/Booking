import {bookingReference} from '../../utils/humanReference';
import React,{useState} from 'react';
import {useAdminReport} from '../../hooks/useAdminReport';
import {Badge,Button,Card,EmptyState,ErrorState,Skeleton} from '../ui';
import {STATUS_TONES} from '../../utils/displayLabels';
import {REPORT_STATUSES} from './OwnerReportSummary';
import {AdminReportPager} from './AdminBookingGroups';

export function adminBookingTime(value) {return new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date(value));}
export default function AdminBookingList({filters,isCurrent=()=>true}) {
  const scope=JSON.stringify(filters),[stored,setStored]=useState({scope,page:1}),query=stored.scope===scope?stored:{scope,page:1};if(stored.scope!==scope)setStored(query);
  const report=useAdminReport({...filters,mode:'bookings',page:query.page,limit:20}),current=()=>report.ready&&report.isCurrent()&&isCurrent();
  return <section className="space-y-4" aria-label="Lịch hẹn"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-bold">Lịch hẹn</h2><Button variant="secondary" disabled={!report.ready} onClick={()=>{if(current())void report.reload();}}>Tải lại danh sách lịch</Button></div>
    <p className="text-xs text-[var(--bb-muted)]">Dịch vụ và nhóm được ghi nhận tại thời điểm đặt lịch.</p>
    {report.error?<Card><ErrorState message={report.error} onRetry={report.reload}/></Card>:!report.allowed?<Card><EmptyState title="Không có quyền xem báo cáo nền tảng"/></Card>:!report.ready?<Skeleton rows={6}/>:<>
      {!report.value.items.length?<Card><EmptyState title="Không có lịch hẹn khớp bộ lọc"/></Card>:<Card className="overflow-x-auto">
        <table className="bb-booking-report-table w-full min-w-[860px] text-left text-sm">
          <thead><tr>{['Mã lịch hẹn','Khách hàng','Doanh nghiệp / Chi nhánh','Dịch vụ đã đặt','Thời gian thực hiện','Trạng thái'].map(label=><th key={label} scope="col" className="px-4 py-3">{label}</th>)}</tr></thead>
          <tbody>{report.value.items.map(row=><tr key={row.id} className="border-b border-[var(--bb-border)] align-top last:border-0">
            <th scope="row" className="px-4 py-4 font-semibold">{bookingReference(row)}</th>
            <td className="px-4 py-4">{row.customerName||'Chưa có tên khách'}</td>
            <td className="px-4 py-4"><p className="font-semibold">{row.businessName||'Chưa có tên cơ sở'}</p><p className="mt-1 text-xs text-[var(--bb-muted)]">{row.branchName||'Chưa có tên chi nhánh'}</p></td>
            <td className="max-w-xs px-4 py-4"><p>{row.serviceNames?.join(', ')||'Chưa có thông tin dịch vụ'}</p><p className="mt-1 text-xs text-[var(--bb-muted)]">{row.categoryNames?.join(' · ')}{row.categoryNames?.length?' · ':''}{row.itemCount} lượt dịch vụ</p></td>
            <td className="whitespace-nowrap px-4 py-4">{adminBookingTime(row.startAt)}<p className="mt-1 text-xs text-[var(--bb-muted)]">đến {adminBookingTime(row.endAt)}</p></td>
            <td className="whitespace-nowrap px-4 py-4"><Badge tone={STATUS_TONES[row.status]}>{REPORT_STATUSES[row.status]??row.status}</Badge></td>
          </tr>)}</tbody>
        </table>
      </Card>}
      <AdminReportPager page={query.page} total={report.value.total} limit={report.value.limit} locked={!report.ready} current={current} onPage={page=>setStored({...query,page})} label="lịch hẹn"/>
    </>}
  </section>;
}
