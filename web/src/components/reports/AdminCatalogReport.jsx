import React,{useState} from 'react';
import {Building2,Scissors} from 'lucide-react';
import {Bar,BarChart,CartesianGrid,ResponsiveContainer,Tooltip,XAxis,YAxis} from 'recharts';
import {useAdminReport} from '../../hooks/useAdminReport';
import {Button,Card,EmptyState,ErrorState,MetricCard,Skeleton} from '../ui';
import {ReportChartCard} from './OwnerReportSummary';
import {rankingLabel} from './OwnerRankings';
import {AdminReportPager} from './AdminBookingGroups';

export default function AdminCatalogReport({filters,onSelect,isCurrent=()=>true}) {
  const scope=JSON.stringify([filters.businessId,filters.branchId,filters.categoryId,filters.categoryName]),[stored,setStored]=useState({scope,page:1}),query=stored.scope===scope?stored:{scope,page:1};if(stored.scope!==scope)setStored(query);
  const report=useAdminReport({...filters,mode:'catalog',page:query.page,limit:5}),current=()=>report.ready&&report.isCurrent()&&isCurrent();
  const select=row=>{if(current()&&report.value.items.includes(row)&&typeof row.categoryName==='string'&&/\S/.test(row.categoryName)&&row.categoryName.length<=160)onSelect?.({...filters,categoryName:row.categoryName});};
  return <section className="space-y-4" aria-label="Cơ sở theo nhóm dịch vụ hiện tại"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-bold">Cơ sở theo nhóm dịch vụ hiện tại</h2><Button variant="secondary" disabled={!report.ready} onClick={()=>{if(current())void report.reload();}}>Tải lại danh mục hiện tại</Button></div>
    <p className="text-xs text-[var(--bb-muted)]">Bao gồm cơ sở chưa duyệt hoặc tạm ngừng, có dịch vụ trong nhóm. Một cơ sở có thể thuộc nhiều nhóm dịch vụ. Nail và Làm móng được thống kê chung.</p>
    {report.error?<Card><ErrorState message={report.error} onRetry={report.reload}/></Card>:!report.allowed?<Card><EmptyState title="Không có quyền xem báo cáo nền tảng"/></Card>:!report.ready?<Skeleton rows={5}/>:<>
      <div className="grid gap-3 sm:grid-cols-2"><MetricCard icon={Building2} label="Doanh nghiệp phân biệt khớp bộ lọc" value={report.value.businessCount} note="Mỗi doanh nghiệp một lần trên toàn bộ kết quả"/><MetricCard icon={Scissors} label="Tên nhóm dịch vụ hiện tại" value={report.value.total} note="Số tên nhóm phân biệt, không phải số danh mục nội bộ" tone="info"/></div>
      <ReportChartCard title="Số doanh nghiệp theo nhóm dịch vụ" meta={`Trang ${query.page} · Các nhóm có thể trùng doanh nghiệp`}>{!report.value.items.length?<EmptyState title="Chưa có nhóm dịch vụ hiện tại phù hợp"/>:<ResponsiveContainer width="100%" height={280}><BarChart data={report.value.items} layout="vertical"><CartesianGrid strokeDasharray="3 3" horizontal={false}/><XAxis type="number" allowDecimals={false}/><YAxis type="category" dataKey="categoryName" tickFormatter={rankingLabel} width={120} tick={{fontSize:12}}/><Tooltip/><Bar isAnimationActive={false} dataKey="businessCount" name="Doanh nghiệp" fill="var(--bb-brand-strong)" radius={[0,5,5,0]}/></BarChart></ResponsiveContainer>}</ReportChartCard>
      <Card className="overflow-x-auto"><table className="w-full text-left text-sm"><caption className="p-4 text-left font-bold">Nhóm dịch vụ hiện tại · Trang {query.page}</caption><thead><tr className="border-b border-[var(--bb-border)]"><th className="px-5 py-3">Tên nhóm</th><th className="px-5 py-3 text-right">Doanh nghiệp</th><th className="px-5 py-3 text-right">Chi nhánh</th><th className="px-5 py-3 text-right">Dịch vụ</th><th className="px-5 py-3">Danh sách</th></tr></thead><tbody>{report.value.items.map(row=><tr key={row.categoryName} className="border-b border-[var(--bb-border)] last:border-0"><th scope="row" className="max-w-md break-words px-5 py-3 font-semibold">{row.categoryName}</th><td className="px-5 py-3 text-right tabular-nums">{row.businessCount}</td><td className="px-5 py-3 text-right tabular-nums">{row.branchCount}</td><td className="px-5 py-3 text-right tabular-nums">{row.serviceCount}</td><td className="px-5 py-3"><Button size="sm" variant="secondary" onClick={()=>select(row)}>Xem cơ sở trong nhóm</Button></td></tr>)}</tbody></table></Card>
      <AdminReportPager page={query.page} total={report.value.total} limit={report.value.limit} locked={!report.ready} current={current} onPage={page=>setStored({...query,page})} label="nhóm hiện tại"/>
    </>}
  </section>;
}
