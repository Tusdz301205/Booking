import {WalletBudget} from './Wallet';
import type {WalletDepositQuote} from '../utils/walletContract';
import React,{useEffect,useRef,useState} from 'react';
import {AppState,StyleSheet,Text,View} from 'react-native';
import {useIsFocused} from '@react-navigation/native';
import {apiRequest,captureApiSession,isApiSessionCurrent,subscribeApiSession} from '../api/client';
import {AppButton} from '../ui';
import {colors,radius,space,type as typography} from '../theme';
import type {DepositQuote} from '../utils/depositContract';
import {formatVnd as money} from '../utils/formatVnd';
import {withRequestDeadline} from '../utils/requestDeadline';
const labels:Record<string,string>={AWAITING_PAYMENT:'Chờ thanh toán cọc',PAID:'Đã nhận cọc',APPLIED:'Đã sử dụng cọc',FORFEITED:'Mất cọc theo chính sách',EXPIRED:'Hết hạn thanh toán',VOIDED:'Đã đóng yêu cầu cọc',REFUND_DUE:'Chờ hoàn cọc',REFUNDED:'Đã xác nhận nhận lại tiền'};
type Refund={id:string;amountVnd:string;status:string;version:number;reference:string|null;destination:{bankCode:string;accountNumber:string;accountName:string}|null};
type Deposit={walletScope?:'DEMO'|'LIVE_LAB';fundingSource?:string;id:string;status:string;version:number;environment:string;bankCode:string;accountName:string;accountNumber:string;paymentCode:string;amountVnd:string;remainingVnd:string;expiresAt:string;qrUrl:string|null;canPay:boolean;cancellationHours:number;storeReceivedAt:string|null;refunds:Refund[]};
type Reply={deposit:Deposit|null;role:string};
export function DepositPreview({deposit,count=1}:{deposit?:DepositQuote|WalletDepositQuote;count?:number}){
 if(!deposit||!('fundingSource' in deposit))return null;
 return BigInt(deposit.depositVnd)===0n?<Text style={styles.meta}>Booking miễn phí · Không cần cọc hoặc số dư ví.</Text>:<WalletBudget terms={deposit} count={count}/>;
}
export default function BookingDeposit({bookingId}:{bookingId:string}){
 const focused=useIsFocused(),[epoch,setEpoch]=useState(0),[reload,setReload]=useState(0),[report,setReport]=useState<{epoch:number;id:string;value?:Reply;error?:string}>(),life=useRef<{active:boolean;sequence:number;epoch:number;id:string;lease:ReturnType<typeof captureApiSession>}|null>(null),flight=useRef<object|null>(null);
 useEffect(()=>subscribeApiSession(()=>{setReport(undefined);setEpoch(v=>v+1);}),[]);
 useEffect(() => {
  const owner = {active: true, sequence: 0, epoch, id: bookingId, lease: captureApiSession()}; life.current = owner;
  flight.current = null;
  let reader: AbortController | null = null;
  const current = () => owner.active && life.current === owner && focused && AppState.currentState === 'active' && isApiSessionCurrent(owner.lease);
  const stopRead = () => { owner.sequence++; reader?.abort(); reader = null; };
  const read = async () => {
   if (!current() || reader || flight.current) return;
   const ticket = new AbortController(), sequence = ++owner.sequence; reader = ticket;
   try {
    const value = await withRequestDeadline(signal => apiRequest<Reply>('/payments/bookings/' + bookingId + '/deposit', {signal}, 'customer.booking'), ticket.signal);
    if (current() && sequence === owner.sequence) setReport({id: bookingId, epoch, value});
   } catch (reason) {
    if (current() && sequence === owner.sequence && !ticket.signal.aborted) setReport({id: bookingId, epoch, error: reason instanceof Error ? reason.message : 'Chưa tải được cọc.'});
   } finally { if (reader === ticket) reader = null; }
  };
  void read();
  const timer = setInterval(() => void read(), 7000);
  const native = AppState.addEventListener('change', state => { stopRead(); if (state === 'active') void read(); else setReport(undefined); });
  return () => { owner.active = false; stopRead(); clearInterval(timer); native.remove(); };
 }, [bookingId, epoch, focused, reload]);
 const current=()=>{const o=life.current;return Boolean(o?.active&&o.id===bookingId&&o.epoch===epoch&&focused&&AppState.currentState==='active'&&isApiSessionCurrent(o.lease));};
 if(!focused||!current())return null;
 const value=report?.id===bookingId&&report.epoch===epoch?report.value:undefined,d=value?.deposit;
 if(report?.error&&report.id===bookingId&&report.epoch===epoch)return <View style={styles.card}><Text style={styles.meta}>Chưa tải được thông tin cọc.</Text><AppButton label="Kiểm tra lại cọc" variant="outline" onPress={()=>setReload(v=>v+1)}/></View>;
 if(!d)return null;
 if(d.fundingSource==='SIMULATED_WALLET')return <View style={styles.card}><Text style={styles.title}>{({HELD:'Đang giữ cọc trong số dư nội bộ',APPLIED:'Cọc đã chuyển sang phải trả doanh nghiệp',FORFEITED:'Mất cọc theo chính sách — thuộc doanh nghiệp',REFUNDED:'Đã hoàn cọc về số dư nội bộ'} as Record<string,string>)[d.status]||d.status}</Text><Text style={styles.body}>Cọc: {money(d.amountVnd)}</Text><Text style={styles.body}>Còn trả tại salon: {money(d.remainingVnd)}</Text><Text style={styles.meta}>{d.walletScope==='LIVE_LAB'?'Số dư ví nội bộ; không rút về ngân hàng, quyết toán salon chỉ mô phỏng.':'GlowMe đang quản lý khoản cọc này. Hủy đúng chính sách hoàn về ví; hoàn thành dịch vụ thì salon có thể yêu cầu quyết toán.'} {d.storeReceivedAt?'Cơ sở đã ghi nhận thu phần còn lại.':'Chưa ghi nhận thu phần còn lại tại cửa hàng.'}</Text></View>;
 return <View style={styles.card}><Text style={styles.title}>{labels[d.status]||'Thông tin cọc trước đây'}</Text><Text style={styles.body}>Tiền cọc: {money(d.amountVnd)}</Text><Text style={styles.body}>Còn trả tại cơ sở: {money(d.remainingVnd)}</Text><Text style={styles.meta}>Khoản cọc thuộc dữ liệu trước đây, chỉ hiển thị để tra cứu.</Text>{d.refunds.map(r=><Text key={r.id} style={styles.meta}>Hoàn cọc {money(r.amountVnd)} · {r.status}</Text>)}</View>;
}
const styles=StyleSheet.create({card:{padding:space.lg,gap:space.md,borderRadius:radius.lg,borderWidth:1,borderColor:colors.border,backgroundColor:colors.surface,marginVertical:space.sm},title:{...typography.h3},body:{...typography.bodyStrong},meta:{...typography.secondary},code:{...typography.bodyStrong,color:colors.primary},warning:{...typography.secondaryStrong,color:colors.warning,backgroundColor:colors.warningSoft,padding:space.md,borderRadius:radius.md},qr:{width:220,height:220,alignSelf:'center',maxWidth:'100%'},refund:{borderTopWidth:1,borderColor:colors.border,paddingTop:space.md,gap:space.md},error:{...typography.secondary,color:colors.error}});
