import React,{useState} from 'react';
import {ArrowDownLeft,ArrowUpRight,Wallet,Clock3,BarChart3,Info} from 'lucide-react';
import {Bar,BarChart,CartesianGrid,ResponsiveContainer,Tooltip,XAxis,YAxis,Legend} from 'recharts';
import {Card} from '../ui';
import './owner-finance.css';
const money=value=>BigInt(value??0).toLocaleString('vi-VN')+' đ';
const identity=row=>[row.fundingSource,row.walletScope,row.environment].join(':');
const shortMoney=value=>value>=1000000000?(value/1000000000).toLocaleString('vi-VN')+' tỷ':value>=1000000?(value/1000000).toLocaleString('vi-VN')+' tr':value>=1000?(value/1000).toLocaleString('vi-VN')+'k':value;
function Trend({report,row}) {
 const events=(report.financeTrend??[]).filter(item=>identity(item)===identity(row));
 const data=events.map(item=>({...item,depositActivityVnd:Number(item.depositActivityVnd),storeReceivedVnd:Number(item.storeReceivedVnd),refundedVnd:Number(item.refundedVnd)}));
 return <Card className="finance-chart"><header><div><h3>Tiền ghi nhận theo thời gian</h3><p>Theo {({day:'ngày',week:'tuần',month:'tháng'})[report.filters?.period]??'ngày'} · Đơn vị: đồng</p></div><BarChart3 size={22}/></header>
  {data.length?<div className="finance-chart__canvas"><ResponsiveContainer width="100%" height={300}><BarChart data={data} margin={{top:15,right:8,left:8,bottom:5}} barGap={4}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="bucket" tickFormatter={value=>value.slice(5).split('-').reverse().join('/')} minTickGap={24} tick={{fontSize:12}}/><YAxis tickFormatter={shortMoney} width={65} tick={{fontSize:12}}/><Tooltip formatter={value=>Number(value).toLocaleString('vi-VN')+' đ'} labelFormatter={value=>value.split('-').reverse().join('/')} cursor={{fill:'var(--bb-brand-soft)'}}/><Legend wrapperStyle={{fontSize:12,paddingTop:12}}/><Bar isAnimationActive={false} dataKey="storeReceivedVnd" name="Thu tại cửa hàng" fill="#487566" radius={[4,4,0,0]} maxBarSize={28}/><Bar isAnimationActive={false} dataKey="depositActivityVnd" name="Tiền cọc" fill="#a78361" radius={[4,4,0,0]} maxBarSize={28}/><Bar isAnimationActive={false} dataKey="refundedVnd" name="Hoàn cọc" fill="#c99189" radius={[4,4,0,0]} maxBarSize={28}/></BarChart></ResponsiveContainer></div>:<div className="finance-chart__empty">{Array.isArray(report.financeTrend)?'Chưa có khoản thu hoặc hoàn cọc trong kỳ.':'Chưa có dữ liệu biểu đồ tiền.'}</div>}
 </Card>;
}
export default function OwnerFinanceSummary({report}) {
 const [selected,setSelected]=useState(null);
 if(!Array.isArray(report.finance))return <Card className="owner-finance__group">Chưa có dữ liệu thanh toán.</Card>;
 const rows=report.finance,row=rows.find(item=>identity(item)===selected)??rows[0];
 return <section className="owner-finance" aria-label="Tổng quan tài chính">
  <header className="finance-heading"><div><span className="finance-eyebrow">TỔNG QUAN TÀI CHÍNH</span><h2>Khoản thu trong kỳ</h2><p>Theo ngày ghi nhận thanh toán.</p></div>{rows.length>1&&<select aria-label="Nguồn thanh toán" value={identity(row)} onChange={event=>setSelected(event.target.value)}>{rows.map((item,i)=><option key={identity(item)} value={identity(item)}>Nguồn {i+1} · {item.fundingSource==='SIMULATED_WALLET'?'Ví khách hàng':'Chuyển khoản'}</option>)}</select>}</header>
  {!row?<Card className="owner-finance__group">Chưa có dữ liệu thanh toán trong khoảng đã chọn.</Card>:<>
   <div className="finance-primary">
    {[
     ['Đã thu tại cửa hàng',row.storeReceivedVnd,'Lịch hoàn thành và đã xác nhận thu',ArrowDownLeft,'received'],
     ['Tiền cọc ghi nhận',row.depositActivityVnd,row.fundingSource==='SIMULATED_WALLET'?'Phân bổ từ ví khách hàng':'Đã ghi nhận thanh toán cọc',Wallet,'deposit'],
     ['Đã hoàn cọc',row.refundedVnd,'Khoản hoàn đã được xác nhận',ArrowUpRight,'refund'],
    ].map(([label,value,note,Icon,tone])=><Card className={'finance-kpi finance-kpi--'+tone} key={label}><div className="finance-kpi__label"><span>{label}</span><Icon size={20}/></div><strong>{money(value)}</strong><p>{note}</p></Card>)}
   </div>
   <div className="finance-analysis"><Trend report={report} row={row}/><Card className="finance-pending"><span className="finance-pending__icon"><Clock3 size={23}/></span><h3>Chưa xác nhận thu</h3><strong>{money(row.unconfirmedStoreVnd)}</strong><p>{row.unconfirmedStoreCount} lịch hoàn thành còn khoản trả tại cửa hàng chưa được xác nhận.</p><div className="finance-pending__instruction">Mở chi tiết lịch hẹn → Thanh toán để ghi nhận khi đã nhận tiền.</div></Card></div>
   <Card className="finance-secondary"><div><span>Giá trị dịch vụ hoàn thành</span><strong>{money(row.completedServiceVnd)}</strong><small>Giá trị dịch vụ, chưa đồng nghĩa đã thu đủ.</small></div><div><span>Cọc đang giữ</span><strong>{money(row.heldDepositVnd)}</strong><small>Theo các lịch hẹn trong kỳ.</small></div></Card>
  </>}
  {report.financeCoverage?.untrackedCompletedCount>0&&<aside className="owner-finance__notice"><span className="finance-notice__icon"><Info size={19} aria-hidden="true"/></span><div><strong>{report.financeCoverage.untrackedCompletedCount} lịch chưa có thông tin thanh toán</strong><p>Chưa tính vào khoản đã thu.</p></div><div className="finance-notice__amount"><small>Giá trị dự kiến</small><strong>{Number(report.financeCoverage.untrackedCompletedVnd).toLocaleString('vi-VN')} đ</strong></div></aside>}
  <details className="owner-finance__help finance-explainer"><summary><span>Cách tính các khoản tiền<small>Phân biệt khoản thu và giá trị dịch vụ</small></span></summary><div className="finance-explainer__grid"><div><h4>Khoản thu trong kỳ</h4><p>Tiền cọc, thu tại cửa hàng và hoàn cọc tính theo ngày ghi nhận thanh toán.</p></div><div><h4>Giá trị theo lịch hẹn</h4><p>Giá trị dịch vụ hoàn thành và cọc đang giữ tính theo ngày hẹn trong kỳ.</p></div><div><h4>Xác nhận đã thu</h4><p>Chỉ tính thu tại cửa hàng khi lịch đã hoàn thành và salon đã xác nhận nhận tiền. Cọc từ ví chưa đồng nghĩa đã chuyển cho salon.</p></div></div></details>
 </section>;
}
