import React,{useState} from 'react';
import {useAdminReport} from '../../hooks/useAdminReport';
import {Button,Card,EmptyState,ErrorState,Skeleton} from '../ui';
import {AdminReportPager} from './AdminBookingGroups';

const STATUS={DRAFT:'Chưa gửi duyệt',PENDING:'Chờ duyệt',APPROVED:'Đã duyệt',REJECTED:'Bị từ chối',SUSPENDED:'Tạm ngừng'};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export default function AdminCatalogBusinesses({filters,onSelect,isCurrent=()=>true}) {
  const scope=JSON.stringify([filters.businessId,filters.branchId,filters.categoryId,filters.categoryName]),[stored,setStored]=useState({scope,page:1}),query=stored.scope===scope?stored:{scope,page:1};if(stored.scope!==scope)setStored(query);
  const report=useAdminReport({...filters,mode:'catalogBusinesses',page:query.page,limit:20}),current=()=>report.ready&&report.isCurrent()&&isCurrent(),select=row=>{if(current()&&report.value.items.includes(row)&&UUID.test(row.id??''))onSelect?.({...filters,businessId:row.id});};
  return <section className="space-y-4" aria-label="Doanh nghiệp thuộc danh mục hiện tại"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-bold">Doanh nghiệp thuộc danh mục hiện tại</h2><Button variant="secondary" disabled={!report.ready} onClick={()=>{if(current())void report.reload();}}>Tải lại cơ sở hiện tại</Button></div>
    <p className="text-xs leading-5 text-[var(--bb-muted)]">Mỗi doanh nghiệp một dòng. Số chi nhánh và dịch vụ chỉ tính phần khớp danh mục hiện tại được chọn; không phải số lịch đã đặt.</p>
    {report.error?<Card><ErrorState message={report.error} onRetry={report.reload}/></Card>:!report.allowed?<Card><EmptyState title="Không có quyền xem báo cáo nền tảng"/></Card>:!report.ready?<Skeleton rows={5}/>:<>
      {!report.value.items.length?<Card><EmptyState title="Không có doanh nghiệp thuộc danh mục hiện tại này"/></Card>:<Card className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b border-[var(--bb-border)]"><th className="px-5 py-3">Doanh nghiệp</th><th className="px-5 py-3 text-right">Chi nhánh khớp bộ lọc</th><th className="px-5 py-3 text-right">Dịch vụ</th><th className="px-5 py-3">Trạng thái cơ sở</th><th className="px-5 py-3">Phạm vi</th></tr></thead><tbody>{report.value.items.map(row=><tr key={row.id} className="border-b border-[var(--bb-border)] last:border-0"><th scope="row" className="max-w-md break-words px-5 py-3 font-semibold">{row.name}</th><td className="px-5 py-3 text-right tabular-nums">{row.branchCount}</td><td className="px-5 py-3 text-right tabular-nums">{row.serviceCount}</td><td className="px-5 py-3">{STATUS[row.status]??'Chưa có trạng thái'}</td><td className="px-5 py-3"><Button size="sm" variant="secondary" onClick={()=>select(row)}>Lọc theo doanh nghiệp này</Button></td></tr>)}</tbody></table></Card>}
      <AdminReportPager page={query.page} total={report.value.total} limit={report.value.limit} locked={!report.ready} current={current} onPage={page=>setStored({...query,page})} label="doanh nghiệp hiện tại"/>
    </>}
  </section>;
}
