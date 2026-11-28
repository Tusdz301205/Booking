import React from 'react';
import {Card} from '../ui';
import {reportDay} from '../../utils/ownerReport';
import OwnerFinanceSummary from './OwnerFinanceSummary';

export const REPORT_STATUSES={PENDING:'Chờ xác nhận',CONFIRMED:'Đã xác nhận',CHECKED_IN:'Khách đã đến',COMPLETED:'Hoàn thành',CANCELLED:'Đã hủy',REJECTED:'Đã từ chối',NO_SHOW:'Không đến',EXPIRED:'Hết hạn giữ chỗ'};
const DAY=86400000,dayKey=time=>new Date(time).toISOString().slice(0,10);
export const reportAverage=value=>value==null?'Chưa có':Number(value).toLocaleString('vi-VN',{maximumFractionDigits:2});
// SQL returns occupied HCMC calendar buckets. Missing buckets mean zero, even
// when a week/month starts before the first selected date in the cohort.
export function reportTrend(report) {
  const {from,to,period}=report.filters,start=Date.parse(from),end=Date.parse(to);
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end-start>366*DAY||!['day','week','month'].includes(period))throw new Error('Khoảng biểu đồ không hợp lệ.');
  const first=reportDay(dayKey(start+7*3600000)),last=reportDay(dayKey(end-1+7*3600000)),date=new Date(first);
  if(period==='week')date.setUTCDate(date.getUTCDate()-(date.getUTCDay()+6)%7);
  if(period==='month')date.setUTCDate(1);
  const rows=new Map(report.trend.map(row=>[row.bucket,row])),result=[];
  while(+date<=last){const bucket=dayKey(+date);result.push(rows.get(bucket)??{bucket,bookingCount:0,completedCount:0,noShowCount:0});if(period==='month')date.setUTCMonth(date.getUTCMonth()+1);else date.setUTCDate(date.getUTCDate()+(period==='week'?7:1));}
  return result;
}
export function ReportChartCard({title,meta,children,className=''}) {
  return <Card className={'min-w-0 overflow-hidden '+className}><header className="flex min-h-16 items-center justify-between gap-3 border-b border-[var(--bb-border)] px-5 py-3"><div><h3 className="font-bold">{title}</h3>{meta&&<p className="mt-1 text-xs text-[var(--bb-muted)]">{meta}</p>}</div></header><div className="min-h-[280px] p-4">{children}</div></Card>;
}
export default function OwnerReportSummary({report}) {
 const {totals,byStatus,ratings}=report;
 return <>
  <OwnerFinanceSummary report={report}/>
  <section className="finance-activity" aria-label="Hoạt động trong kỳ">
   <div className="finance-activity__heading"><h2>Hoạt động trong kỳ</h2><span>Theo ngày hẹn</span></div>
   <dl className="finance-activity__grid">{[
    ['Tổng lịch hẹn',totals.bookingCount],['Đã hoàn thành',byStatus.COMPLETED],['Chờ xác nhận',byStatus.PENDING],['Đánh giá',ratings.overallRatingAverage==null?'Chưa có':reportAverage(ratings.overallRatingAverage)+'/5'],
   ].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{typeof value==='number'?value.toLocaleString('vi-VN'):value}</dd></div>)}</dl>
   <details className="owner-finance__help finance-status"><summary>Xem trạng thái lịch hẹn</summary><div className="finance-status-list">{Object.entries(REPORT_STATUSES).map(([status,label])=><span key={status} data-status={status}><span>{label}</span><strong>{byStatus[status]}</strong></span>)}</div></details>
  </section>
 </>;
}
