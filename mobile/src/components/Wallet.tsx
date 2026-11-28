import {readNativeBookingDraft,type NativeBookingDraft} from '../utils/bookingDraft';
import React,{useEffect,useRef,useState} from 'react';
import {AppState,ScrollView,StyleSheet,Text,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {useIsFocused,useNavigation,type NavigationProp} from '@react-navigation/native';
import {randomUUID} from 'expo-crypto';
import {apiRequest,captureApiSession,getApiSession,isApiSessionCurrent,subscribeApiSession} from '../api/client';
import {AppButton,TextField} from '../ui';
import {colors,radius,space,type as typography} from '../theme';
import type {RootTabParamList} from '../navigation/RootTabs';
import type {WalletDepositQuote} from '../utils/walletContract';
import {formatVnd as money} from '../utils/formatVnd';
import {parseWalletReply, type WalletReply} from '../utils/walletReply';
import {withRequestDeadline} from '../utils/requestDeadline';

export function useWallet(page = 1) {
 const focused = useIsFocused(), [epoch, setEpoch] = useState(0), [tick, setTick] = useState(0);
 const [record, setRecord] = useState<{owner: object; data?: WalletReply; error?: string}>();
 const [busy, setBusy] = useState(false), [error, setError] = useState('');
 type Owner = {active: boolean; sequence: number; lease: ReturnType<typeof captureApiSession>};
 const life = useRef<Owner | null>(null), flight = useRef<AbortController | null>(null);
 const attempt = useRef<{user: string; key: string; body: {amountVnd: string; provider: 'SEPAY_TEST'}} | null>(null);
 useEffect(() => subscribeApiSession(() => { setRecord(undefined); setEpoch(n => n + 1); }), []);
 const current = (owner = life.current) => Boolean(owner?.active && life.current === owner && focused && AppState.currentState === 'active' && isApiSessionCurrent(owner.lease));
 useEffect(() => {
  const owner: Owner = {active: true, sequence: 0, lease: captureApiSession()}; life.current = owner;
  flight.current = null; setBusy(false); setError('');
  let reader: AbortController | null = null;
  const stopRead = () => { owner.sequence++; reader?.abort(); reader = null; };
  const read = async () => {
   if (!current(owner) || reader || flight.current) return;
   const ticket = new AbortController(), sequence = ++owner.sequence; reader = ticket;
   try {
    const data = parseWalletReply(await withRequestDeadline(signal => apiRequest<unknown>('/wallet?page=' + page, {signal}, 'customer.booking'), ticket.signal));
    if (current(owner) && owner.sequence === sequence) setRecord({owner, data});
   } catch (reason) {
    if (current(owner) && owner.sequence === sequence && !ticket.signal.aborted) setRecord({owner, error: reason instanceof Error ? reason.message : 'Chưa tải được ví.'});
   } finally { if (reader === ticket) reader = null; }
  };
  void read();
  const timer = setInterval(() => void read(), 7000);
  const native = AppState.addEventListener('change', state => { stopRead(); setRecord(undefined); if (state === 'active') void read(); });
  return () => { owner.active = false; stopRead(); flight.current?.abort(); clearInterval(timer); native.remove(); };
 }, [page, focused, epoch, tick]);
 async function topUp(amountVnd: string, provider: 'SEPAY_TEST') {
  const owner = life.current, user = getApiSession()?.user.id;
  if (!owner || !current(owner) || flight.current || !user) return;
  let a = attempt.current; if (a?.user !== user) a = null;
  if (!a) { a = {user, key: 'wallet-' + randomUUID(), body: {amountVnd, provider}}; attempt.current = a; }
  const request = new AbortController(); flight.current = request; owner.sequence++; setBusy(true); setError('');
  try {
   await withRequestDeadline(signal => apiRequest('/wallet/topups', {method: 'POST', signal, headers: {'Idempotency-Key': a!.key}, body: JSON.stringify(a!.body)}, 'customer.booking'), request.signal);
   if (current(owner)) { attempt.current = null; setTick(n => n + 1); }
  } catch (reason) {
   if (current(owner)) {
    const status = (reason as {status?: number}).status;
    if (status && status >= 400 && status < 500 && ![408, 429].includes(status)) attempt.current = null;
    setError((attempt.current ? 'Chưa rõ kết quả. Bấm lại để kiểm tra cùng yêu cầu. ' : '') + (reason instanceof Error ? reason.message : 'Chưa xử lý được nạp tiền.'));
   }
  } finally { if (flight.current === request) { flight.current = null; if (current(owner)) setBusy(false); } }
 }
 const visible = current() && record?.owner === life.current;
 return {data: visible ? record?.data : undefined, error: current() ? error || (visible ? record?.error : undefined) : undefined,
  busy, uncertain: Boolean(attempt.current && attempt.current.user === getApiSession()?.user.id), topUp, reload: () => setTick(n => n + 1)};
}
export function WalletBudget({terms,count=1}:{terms:WalletDepositQuote;count?:number}){const wallet=useWallet(),navigation=useNavigation<NavigationProp<RootTabParamList>>(),total=(BigInt(terms.depositVnd)*BigInt(count)).toString();return <View style={styles.card}><Text style={styles.title}>Cọc bằng số dư ví · 30%</Text><Text style={styles.body}>Tổng cọc {count>1?count+' lịch':''}: {money(total)}</Text><Text style={styles.body}>Còn trả tại salon mỗi lần: {money(terms.remainingVnd)}</Text>{wallet.data&&<Text style={styles.meta}>Khả dụng trong ngăn đặt lịch: {money(wallet.data.wallet.availableVnd)}{BigInt(wallet.data.wallet.availableVnd)<BigInt(total)?' · Cần nạp thêm '+money((BigInt(total)-BigInt(wallet.data.wallet.availableVnd)).toString())+' trước khi đặt lịch':''}</Text>}<Text style={styles.meta}>Cọc sẽ được giữ khi tạo lịch thành công. Chuỗi định kỳ cần đủ cọc cho toàn bộ các lần; lỗi thì hoàn tác cả chuỗi. Hủy đúng hạn ({terms.cancellationHours} giờ) hoàn về ví, hủy sát giờ/no-show hợp lệ thuộc doanh nghiệp.</Text><AppButton label="Mở Ví GlowMe" variant="outline" onPress={()=>navigation.navigate('TaiKhoan',{screen:'Wallet'})}/></View>;}
export default function WalletScreen({navigation}:{navigation:{goBack():void}}){
 const tabs=useNavigation<NavigationProp<RootTabParamList>>(),[bookingDraft,setBookingDraft]=useState<NativeBookingDraft>();
 useEffect(()=>{let active=true;void readNativeBookingDraft().then(draft=>{if(active)setBookingDraft(draft);});return()=>{active=false;};},[]);
 const [page,setPage]=useState(1),f=useWallet(page),[amount,setAmount]=useState('20000'),d=f.data,available=d?.topUpAvailable;
 const limits=d?.topUpLimits,amountError=!/^[1-9][0-9]*$/.test(amount)?'Nhập số tiền VND nguyên lớn hơn 0.':limits&&(BigInt(amount)<BigInt(limits.minimum)||BigInt(amount)>BigInt(limits.maximum))?'Số tiền mỗi lần phải từ '+money(limits.minimum)+' đến '+money(limits.maximum)+'.':'';
 return <SafeAreaView style={styles.screen}><ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
  <AppButton label="Quay lại" variant="outline" onPress={()=>navigation.goBack()}/><Text style={styles.heading}>Ví GlowMe</Text>
  <Text style={styles.notice}>Số dư dùng đặt lịch và nhận hoàn cọc khi hủy đúng chính sách.</Text>
  {bookingDraft&&getApiSession()?.user.id===bookingDraft.owner&&getApiSession()?.sessionId===bookingDraft.sessionId&&<View style={styles.card}><Text style={styles.title}>Tiếp tục lịch hẹn đang chọn</Text><Text style={styles.meta}>Lựa chọn đã lưu. Giá và giờ trống sẽ được kiểm tra lại khi quay về.</Text><AppButton label="Tiếp tục đặt lịch" onPress={()=>tabs.navigate('DiaDiem',{screen:'Booking',params:bookingDraft.intent})}/></View>}
  {f.error&&<Text accessibilityRole="alert" style={styles.error}>{f.error}</Text>}{!d&&!f.error&&<Text>Đang tải ví…</Text>}
  {d&&<>
   <View style={styles.card}><Text style={styles.title}>Số dư khả dụng</Text><Text style={styles.heading}>{money(d.wallet.availableVnd)}</Text><Text style={styles.meta}>Cọc đang giữ: {money(d.wallet.heldVnd)}</Text></View>
   <TextField label="Số tiền nạp (VND)" value={amount} onChangeText={setAmount} keyboardType="numeric" editable={!f.busy&&!f.uncertain} maxLength={10}/>
   {d.topUpLimits&&<Text style={styles.meta}>Mỗi lần {money(d.topUpLimits.minimum)} – {money(d.topUpLimits.maximum)}.</Text>}
   <View style={styles.card}>
    <AppButton label={f.uncertain?'Kiểm tra lại yêu cầu nạp':'Tạo yêu cầu nạp'} disabled={f.busy||(!f.uncertain&&(!available||!!amountError))} onPress={()=>void f.topUp(amount,'SEPAY_TEST')}/>
    {available&&amountError&&<Text accessibilityRole="alert" style={styles.error}>{amountError}</Text>}
    {!available&&<Text style={styles.meta}>Nạp ví đang tạm khóa hoặc cấu hình chưa hợp lệ. Vui lòng thử lại sau.</Text>}
   </View>
   <Text style={styles.title}>Yêu cầu nạp gần nhất</Text>
   {d.topUps.map(t=><View key={t.id} style={styles.card}>
    <Text style={styles.body}>{money(t.amountVnd)} · {t.provider==='SEPAY_TEST'?'SePay Test Mode':'Nạp số dư trước đây'}</Text><Text style={styles.meta}>{({PENDING:'Đang chờ SePay xác nhận',SUCCESS:'Đã cập nhật số dư',FAILED:'Thất bại',EXPIRED:'Hết hạn — không chuyển thêm'} as Record<string,string>)[t.status]}</Text>
    {t.status==='PENDING'&&<>{t.provider==='SEPAY_TEST'&&<Text style={styles.meta}>SePay Test Mode · {t.receiverSnapshot?.bankCode} · {t.receiverSnapshot?.accountNumber}. Tạo giao dịch thử nghiệm đúng số tiền và mã bên dưới.</Text>}<Text selectable style={styles.meta}>{t.code} · Hạn {new Date(t.expiresAt).toLocaleString('vi-VN')}</Text><Text style={styles.meta}>{t.provider==='SEPAY_TEST'?'Đang chờ xác nhận từ SePay Test Mode; chưa cộng số dư.':'Yêu cầu thuộc dữ liệu trước đây, không còn nhận thanh toán.'}</Text></>}
    {!!t.receipts?.length&&<Text style={styles.error}>Có giao dịch cần admin đối soát; chưa được cộng cho những giao dịch đó. Không chuyển bù hoặc chuyển lại khi chưa kiểm tra.</Text>}
   </View>)}
   <Text style={styles.title}>Lịch sử ví</Text>{d.history.map(t=><View key={t.id} style={styles.card}><Text style={styles.body}>{({TOPUP:'Cấp số dư',HOLD:'Giữ cọc',REFUND:'Hoàn cọc',RELEASE:'Chuyển sang phải trả nội bộ'} as Record<string,string>)[t.kind]} · {money(t.amountVnd)}</Text><Text style={styles.meta}>{new Date(t.createdAt).toLocaleString('vi-VN')}</Text>{t.availableAfterVnd!=null&&<Text style={styles.meta}>Sau giao dịch: khả dụng {money(t.availableAfterVnd)} · đang giữ {money(t.heldAfterVnd!)}</Text>}</View>)}
   <View style={styles.card}><Text style={styles.meta}>Trang {page} · {d.total} giao dịch</Text><AppButton label="Trang trước" disabled={page===1||f.busy||f.uncertain} variant="outline" onPress={()=>setPage(n=>n-1)}/><AppButton label="Trang sau" disabled={page*20>=d.total||f.busy||f.uncertain} variant="outline" onPress={()=>setPage(n=>n+1)}/></View>
  </>}
  <AppButton label="Tải lại ví" variant="outline" disabled={f.busy} onPress={f.reload}/>
 </ScrollView></SafeAreaView>;
}
const styles=StyleSheet.create({screen:{flex:1,backgroundColor:colors.background},scroll:{padding:space.lg,gap:space.md,paddingBottom:space.xl},card:{backgroundColor:colors.surface,borderColor:colors.border,borderWidth:1,borderRadius:radius.lg,padding:space.lg,gap:space.md,marginVertical:space.sm},heading:{...typography.h2},title:{...typography.h3},body:{...typography.bodyStrong},meta:{...typography.secondary},notice:{...typography.secondary,color:colors.warning,backgroundColor:colors.warningSoft,padding:space.md,borderRadius:radius.md},error:{...typography.secondary,color:colors.error}});
