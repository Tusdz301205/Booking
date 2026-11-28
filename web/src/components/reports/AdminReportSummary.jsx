import React from 'react';
import {Building2,CalendarCheck,MapPin,Scissors,Users} from 'lucide-react';
import {Bar,BarChart,CartesianGrid,Cell,Legend,Pie,PieChart,ResponsiveContainer,Tooltip,XAxis,YAxis} from 'recharts';
import {Badge,Card,EmptyState,MetricCard} from '../ui';
import {STATUS_TONES} from '../../utils/displayLabels';
import {REPORT_STATUSES,ReportChartCard,reportTrend} from './OwnerReportSummary';

const COLORS=['var(--bb-warning)','var(--bb-info)','var(--bb-brand)','var(--bb-success)','var(--bb-danger)','var(--bb-brand-strong)','var(--bb-muted)','var(--bb-info)'];
export default function AdminReportSummary({report}) {
  const {platform,totals,byStatus,filters}=report,rows=Object.entries(REPORT_STATUSES).map(([status,name],index)=>({status,name,count:byStatus[status],fill:COLORS[index]}));
  return <>
    <section aria-label="Dữ liệu nền tảng hiện tại"><h2 className="mb-3 text-lg font-bold">Nền tảng hiện tại</h2><p className="mb-3 text-xs leading-5 text-[var(--bb-muted)]">Toàn nền tảng, không gồm bản ghi đã xóa. Các số này độc lập với bộ lọc lịch hẹn bên dưới.</p>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard icon={Users} label="Tài khoản hiện tại" value={platform.users.total} note={`${platform.users.active} hoạt động · ${platform.users.inactive} tạm ngưng`} tone="info"/>
        <MetricCard icon={Building2} label="Doanh nghiệp hiện tại" value={platform.businesses.total} note={`${platform.businesses.byStatus.APPROVED} đã duyệt`}/>
        <MetricCard icon={MapPin} label="Chi nhánh hiện tại" value={platform.branches.total} note={`${platform.branches.byStatus.APPROVED} đã duyệt`}/>
        <MetricCard icon={Building2} label="Hồ sơ chờ duyệt" value={platform.businesses.byStatus.PENDING+platform.branches.byStatus.PENDING} note={`${platform.businesses.byStatus.PENDING} doanh nghiệp · ${platform.branches.byStatus.PENDING} chi nhánh`} tone="warning"/>
      </div>
    </section>
    <section aria-label="Lịch hẹn theo bộ lọc"><h2 className="mb-3 text-lg font-bold">Lịch hẹn theo bộ lọc</h2><p className="mb-3 text-xs leading-5 text-[var(--bb-muted)]">Tính theo giờ bắt đầu dự kiến tại TP.HCM, gồm lịch đã hủy và lịch sử đã ẩn khi khớp bộ lọc. Mỗi lịch đếm một lần; lượt dịch vụ đếm từng đơn vị đã đặt khớp nhóm dịch vụ.</p>
      <div className="grid gap-3 sm:grid-cols-2"><MetricCard icon={CalendarCheck} label="Lịch khớp bộ lọc" value={totals.bookingCount} note="Số lịch hẹn phân biệt" tone="info"/><MetricCard icon={Scissors} label="Lượt dịch vụ khớp bộ lọc" value={totals.itemCount} note="Gồm từng dịch vụ thành phần combo"/></div>
    </section>
    <Card className="p-5"><h2 className="font-bold">Trạng thái lịch hẹn</h2><div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">{rows.map(row=><div key={row.status} className="rounded-lg bg-[var(--bb-surface-subtle)] p-3 text-center"><Badge tone={STATUS_TONES[row.status]}>{row.name}</Badge><p className="mt-2 text-xl font-bold tabular-nums">{row.count.toLocaleString('vi-VN')}</p></div>)}</div></Card>
    <div className="grid gap-4 lg:grid-cols-2">
      <ReportChartCard title="Lịch hẹn theo thời gian" meta={`Theo ${{day:'ngày',week:'tuần (từ thứ Hai)',month:'tháng'}[filters.period]} · Giờ TP.HCM`}>{totals.bookingCount===0?<EmptyState title="Chưa có lịch khớp bộ lọc"/>:<ResponsiveContainer width="100%" height={280}><BarChart data={reportTrend(report)} barCategoryGap="20%"><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="bucket" tickFormatter={value=>value.slice(5)} minTickGap={24}/><YAxis allowDecimals={false}/><Tooltip cursor={{fill:'var(--bb-brand-soft)'}}/><Legend/><Bar isAnimationActive={false} dataKey="bookingCount" name="Lịch hẹn" fill="var(--bb-brand)" radius={[4,4,0,0]} maxBarSize={22}/></BarChart></ResponsiveContainer>}</ReportChartCard>
      <ReportChartCard title="Phân bố trạng thái" meta="Trạng thái hiện tại của các lịch khớp bộ lọc">{totals.bookingCount===0?<EmptyState title="Chưa có trạng thái để vẽ biểu đồ"/>:<ResponsiveContainer width="100%" height={280}><PieChart><Pie isAnimationActive={false} data={rows.filter(row=>row.count>0)} dataKey="count" nameKey="name" innerRadius={66} outerRadius={100} paddingAngle={2}>{rows.filter(row=>row.count>0).map(row=><Cell key={row.status} fill={row.fill}/>)}</Pie><Tooltip/><Legend/></PieChart></ResponsiveContainer>}</ReportChartCard>
    </div>
  </>;
}
