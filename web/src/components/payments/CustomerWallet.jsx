import {latestBookingDraft} from '../../utils/bookingDraft';
import StableSurface from '../ui/StableSurface';
import {useState} from 'react';
import {Link} from 'react-router-dom';
import {ArrowDownLeft,ArrowUpRight,ArrowRight,CalendarDays,Check,ChevronDown,ChevronLeft,ChevronRight,Clock3,History,Info,Lock,QrCode,RefreshCw,RotateCcw,ShieldCheck,Sparkles,Wallet} from 'lucide-react';
import {Dialog} from '../ui';
import {useAuthStore} from '../../store/authStore';
import {CustomerShell} from '../layout/CustomerShell';
import {useFinance,simMoney} from './finance';
import './customer-wallet.css';

const statusLabels={PENDING:'Chờ SePay xác nhận',SUCCESS:'Đã cập nhật số dư',FAILED:'Nạp tiền thất bại',EXPIRED:'Yêu cầu đã hết hạn'};
const transactionTypes={
 TOPUP:{label:'Nạp tiền vào ví',description:'Bổ sung số dư khả dụng',Icon:ArrowDownLeft,tone:'credit',sign:'+'},
 HOLD:{label:'Đặt cọc lịch hẹn',description:'Giữ cọc cho cuộc hẹn của bạn',Icon:Lock,tone:'debit',sign:'−'},
 REFUND:{label:'Hoàn cọc về ví',description:'Khoản cọc đã được hoàn lại',Icon:RotateCcw,tone:'credit',sign:'+'},
 RELEASE:{label:'Quyết toán tiền cọc',description:'Chuyển từ khoản cọc đang giữ',Icon:ArrowUpRight,tone:'neutral',sign:''},
};
const dateTime=value=>new Date(value).toLocaleString('vi-VN',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});

function TopUpRequest({item:t,onViewQr}){
 const pending=t.status==='PENDING';
 const [qrError,setQrError]=useState(''),[downloading,setDownloading]=useState(false);
 const qr=t.provider==='SEPAY_TEST'&&pending&&new Date(t.expiresAt).getTime()>Date.now()?t.qrUrl:null;
 async function downloadQr(){
  if(!qr||downloading)return;setDownloading(true);setQrError('');
  try{
   const response=await fetch(qr,{credentials:'omit',signal:AbortSignal.timeout(15000)});
   if(!response.ok)throw Error();const blob=await response.blob();if(!blob.type.startsWith('image/'))throw Error();
   const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download='GlowMe-Test-'+t.code+'.png';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch{setQrError('Chưa tải được ảnh. Bạn có thể sao chép URL QR rồi dán vào SePay.');}finally{setDownloading(false);}
 }
 async function copyQr(){try{await navigator.clipboard.writeText(qr);setQrError('Đã sao chép URL QR. Dán vào ô VietQR trên SePay Test.');}catch{setQrError('Chưa sao chép được. Mở ảnh QR để lấy đường dẫn.');}}

 return <article className={'gm-wallet__request'+(pending?' gm-wallet__request--pending':'')}>
  <div className="gm-wallet__request-heading">
   <div className="gm-wallet__request-amount"><span className="gm-wallet__small-icon" aria-hidden="true">{t.status==='SUCCESS'?<Check size={18}/>:pending?<Clock3 size={18}/>:<Info size={18}/>}</span><strong>{simMoney(t.amountVnd)}</strong></div>
   <p className={'gm-wallet__status gm-wallet__status--'+t.status.toLowerCase()}>{statusLabels[t.status]||t.status}</p>
  </div>
  {pending&&onViewQr&&t.provider==='SEPAY_TEST'&&<button type="button" className="gm-wallet__view-qr" onClick={onViewQr}><QrCode size={16} aria-hidden="true"/> Xem yêu cầu nạp</button>}
  {pending&&(!onViewQr||t.provider!=='SEPAY_TEST')&&<div className="gm-wallet__payment-instructions">
   {t.provider==='SEPAY_TEST'?<p>Dùng số tiền và mã bên dưới để tạo giao dịch trong SePay Test Mode.</p>:<p>Yêu cầu thuộc dữ liệu trước đây, không còn nhận thanh toán.</p>}
   {qr&&<div className="gm-wallet__test-qr">
    <img className="gm-wallet__qr" src={qr} alt="VietQR cho yêu cầu nạp SePay Test" draggable onError={()=>setQrError('Chưa tải được ảnh QR. Bạn vẫn có thể sao chép URL để dán vào SePay.')}/>
    <p>Chỉ dùng trong SePay Test Mode, không quét bằng ứng dụng ngân hàng.</p>
    <div className="gm-wallet__test-qr-actions"><button type="button" className="gm-wallet__outline-button" disabled={downloading} onClick={downloadQr}>{downloading?'Đang tải…':'Tải ảnh QR'}</button><button type="button" className="gm-wallet__outline-button" onClick={copyQr}>Sao chép URL QR</button><a href={qr} target="_blank" rel="noreferrer">Mở ảnh QR</a></div>
    <p>Tải ảnh rồi kéo vào SePay → Mô phỏng giao dịch, hoặc dán URL QR vào ô VietQR.</p>
    {qrError&&<p role="status">{qrError}</p>}
   </div>}
   <div className="gm-wallet__receiver">
    {t.provider==='SEPAY_TEST'&&t.receiverSnapshot&&<><span className="gm-wallet__caption">Tài khoản nhận</span><strong>{t.receiverSnapshot.accountName}</strong><p>{t.receiverSnapshot.bankCode} · {t.receiverSnapshot.accountNumber}</p></>}
    <label className="gm-wallet__caption">Nội dung chuyển khoản<code>{t.code}</code></label>
    <p className="gm-wallet__expiry"><Clock3 size={14} aria-hidden="true"/> Hết hạn lúc {dateTime(t.expiresAt)}</p>
    <p className="gm-wallet__muted">{t.provider==='SEPAY_TEST'?'Số dư chỉ cập nhật sau khi SePay gửi xác nhận giao dịch thử nghiệm.':'Giao dịch trước đây chỉ được lưu để tra cứu.'}</p>
   </div>
  </div>}
  {!!t.receipts?.length&&<p role="alert" className="gm-wallet__warning">Có {t.receipts.length} giao dịch đang được đối soát, chưa cộng số dư. Vui lòng chờ kiểm tra trước khi chuyển thêm.</p>}
 </article>;
}

export function WalletContents(){
 const [page,setPage]=useState(1),[amount,setAmount]=useState(''),[qrSelection,setQrSelection]=useState(null);
 const identity=useAuthStore(s=>[s.user?.id,s.user?.sessionId,s.contextRevision??0].join(':'));
 const draftUser=useAuthStore(s=>s.user),bookingDraft=latestBookingDraft(draftUser);
 const f=useFinance('/wallet?page='+page),d=f.data,available=d?.topUpAvailable;
 const limits=d?.topUpLimits,amountError=amount===''?'':!/^[1-9][0-9]*$/.test(amount)?'Nhập số tiền VND nguyên lớn hơn 0.':limits&&(BigInt(amount)<BigInt(limits.minimum)||BigInt(amount)>BigInt(limits.maximum))?'Số tiền mỗi lần phải từ '+simMoney(limits.minimum)+' đến '+simMoney(limits.maximum)+'.':'';
 const presets=['50000','100000','200000'].filter(value=>!limits||BigInt(value)>=BigInt(limits.minimum)&&BigInt(value)<=BigInt(limits.maximum));
 const requests=d?.topUps??[],activeRequests=requests.filter(t=>t.status==='PENDING'||t.receipts?.length),pastRequests=requests.filter(t=>t.status!=='PENDING'&&!t.receipts?.length);
 const selected=qrSelection?.identity===identity&&d?(requests.find(t=>t.id===qrSelection.item.id)??qrSelection.item):null;
 const qrItem=selected?{...selected,qrUrl:selected.status==='PENDING'&&available&&new Date(selected.expiresAt).getTime()>Date.now()?selected.qrUrl:null}:null;
 async function createTopUp(){const result=await f.act('/wallet/topups',{amountVnd:amount,provider:'SEPAY_TEST'},{idempotent:true});if(result?.topUp?.id&&result.topUp.provider==='SEPAY_TEST')setQrSelection({identity,item:result.topUp});}
 return <StableSurface aria-busy={!d&&!f.error} as="section" className="gm-wallet" aria-labelledby="wallet-title">
  <header className="gm-wallet__page-header">
   <div><span className="gm-wallet__eyebrow">KHÔNG GIAN CÁ NHÂN</span><h1 id="wallet-title">Ví GlowMe<span>.</span></h1><p>Chuẩn bị cho những cuộc hẹn bạn yêu thích.</p></div>
   <div className="gm-wallet__page-actions"><button type="button" className="gm-wallet__icon-button" disabled={f.busy} onClick={f.reload} aria-label="Tải lại ví" title="Tải lại ví"><RefreshCw size={18}/></button><Link to="/customer/bookings" className="gm-wallet__outline-button"><CalendarDays size={17} aria-hidden="true"/> Lịch hẹn của tôi <ArrowUpRight size={16} aria-hidden="true"/></Link></div>
  </header>
  {bookingDraft&&<div className="gm-wallet__booking-note"><CalendarDays size={20}/><div><strong>Bạn có lịch hẹn đang chọn</strong><p>Lựa chọn đã được lưu. Giờ trống và giá sẽ được kiểm tra lại khi quay về.</p><Link className="gm-wallet__outline-button" to={bookingDraft.href}>Tiếp tục đặt lịch <ArrowRight size={16}/></Link></div></div>}
  {f.data&&!d&&<p role="alert" className="gm-wallet__warning">Máy chủ chưa cập nhật dữ liệu ví. Vui lòng tải lại sau khi cập nhật API.</p>}
  {!d&&!f.error&&!f.data&&<div className="gm-wallet__loading" role="status"><Wallet size={28} aria-hidden="true"/><p>Đang tải ví của bạn…</p></div>}
  {f.error&&<p role="alert" className="gm-wallet__warning">{f.error}</p>}
  {d&&<>
   <div className="gm-wallet__overview">
    <div className="gm-wallet__balance-column">
     <section className="gm-wallet__balance" aria-label="Số dư ví">
      <div className="gm-wallet__balance-top"><span><Wallet size={19} aria-hidden="true"/> GLOWME WALLET</span><span className="gm-wallet__balance-tag">Dành cho cuộc hẹn</span></div>
      <div className="gm-wallet__balance-main"><h2>Số dư khả dụng</h2><p className="gm-wallet__balance-value">{simMoney(d.wallet.availableVnd)}</p><p>Sẵn sàng cho một chút chăm sóc bản thân.</p></div>
      <dl className="gm-wallet__held"><div><dt><Lock size={16} aria-hidden="true"/> Cọc đang giữ</dt><dd>{simMoney(d.wallet.heldVnd)}</dd></div></dl>
      <Sparkles className="gm-wallet__balance-spark" size={110} strokeWidth={.6} aria-hidden="true"/>
     </section>
     <div className="gm-wallet__benefits"><div><ShieldCheck size={22} aria-hidden="true"/><p><strong>Xác nhận tự động</strong><span>Cập nhật số dư sau khi nạp</span></p></div><div><RotateCcw size={21} aria-hidden="true"/><p><strong>Hoàn cọc về ví</strong><span>Khi hủy đúng chính sách</span></p></div></div>
     <div className="gm-wallet__booking-note"><span className="gm-wallet__small-icon"><CalendarDays size={19} aria-hidden="true"/></span><p><strong>Giữ chỗ với 30% tiền cọc</strong><span>Phần còn lại thanh toán tại cơ sở khi sử dụng dịch vụ.</span></p></div>
    </div>
    <section className="gm-wallet__topup" aria-labelledby="wallet-topup-title">
     <div className="gm-wallet__section-heading"><div><span className="gm-wallet__eyebrow">NẠP TIỀN</span><h2 id="wallet-topup-title">Thêm một chút thảnh thơi</h2></div><span className="gm-wallet__small-icon"><QrCode size={22} aria-hidden="true"/></span></div>
     <p className="gm-wallet__muted">Tạo yêu cầu nạp, sau đó xác nhận giao dịch trên SePay Test Mode.</p>
     <fieldset disabled={f.busy||f.uncertain||!available} className="gm-wallet__amount-fields">
      <label htmlFor="wallet-amount">Số tiền muốn nạp<div className={'gm-wallet__amount-input'+(available&&amountError?' gm-wallet__amount-input--invalid':'')}><input id="wallet-amount" type="number" inputMode="numeric" placeholder="Ví dụ: 35000" min={limits?.minimum||1000} max={limits?.maximum||200000} step="1" value={amount} onChange={e=>setAmount(e.target.value)} onFocus={e=>e.target.select()} aria-invalid={Boolean(available&&amountError)} aria-describedby="wallet-amount-help"/><span>VND</span></div></label>
      <p className="gm-wallet__input-hint">Tự nhập số tiền hoặc chọn nhanh bên dưới.</p>
      <div className="gm-wallet__presets" aria-label="Chọn nhanh số tiền">{presets.map(value=><button key={value} type="button" aria-pressed={amount===value} onClick={()=>setAmount(value)}>{simMoney(value)}</button>)}</div>
     </fieldset>
     <p id="wallet-amount-help" className="gm-wallet__limit">{limits?'Từ '+simMoney(limits.minimum)+' đến '+simMoney(limits.maximum)+' mỗi lần nạp.':'Nhập số tiền muốn nạp.'}</p>
     {available&&amountError&&<p role="alert" className="gm-wallet__field-error">{amountError}</p>}
     <button type="button" className="gm-wallet__primary-button" disabled={f.busy||(!f.uncertain&&(!available||!amount||!!amountError))} onClick={createTopUp}><QrCode size={18} aria-hidden="true"/><span>{f.uncertain?'Kiểm tra lại yêu cầu nạp':f.busy?'Đang tạo yêu cầu…':'Tạo yêu cầu nạp'}</span><ArrowRight size={18} aria-hidden="true"/></button>
     {!available&&<p className="gm-wallet__warning">Nạp ví đang tạm khóa hoặc cấu hình chưa hợp lệ. Vui lòng thử lại sau.</p>}
     <details className="gm-wallet__usage"><summary><Info size={15} aria-hidden="true"/> Thông tin sử dụng ví <ChevronDown size={15} aria-hidden="true"/></summary><p>Mọi khách đã đăng nhập có thể tạo mã nạp riêng vào cùng tài khoản nhận tiền. Số dư dùng trong hệ thống; quyết toán salon vẫn mô phỏng, chưa hỗ trợ rút về ngân hàng.</p></details>
    </section>
   </div>

   {!!activeRequests.length&&<section className="gm-wallet__pending-section" aria-labelledby="wallet-pending-title"><div className="gm-wallet__section-heading"><h2 id="wallet-pending-title">Yêu cầu đang chờ</h2><span className="gm-wallet__count">{activeRequests.length}</span></div>{activeRequests.map(t=><TopUpRequest key={t.id} item={t} onViewQr={()=>setQrSelection({identity,item:t})}/>)}</section>}

   <section className="gm-wallet__activity" aria-labelledby="wallet-history-title">
    <div className="gm-wallet__activity-header"><div><span className="gm-wallet__eyebrow">DÒNG TIỀN CỦA BẠN</span><h2 id="wallet-history-title">Hoạt động ví</h2><p>Theo dõi tiền nạp, cọc đặt lịch và các khoản hoàn.</p></div><span className="gm-wallet__count"><History size={14} aria-hidden="true"/> {d.total} giao dịch</span></div>
    {!d.history.length?<div className="gm-wallet__empty"><span><History size={28} strokeWidth={1.4} aria-hidden="true"/></span><h3>Ví chưa có giao dịch</h3><p>Những lần nạp tiền và đặt cọc của bạn sẽ xuất hiện tại đây.</p></div>:<div className="gm-wallet__transactions" role="table" aria-label="Lịch sử giao dịch ví">
     <div className="gm-wallet__table-head" role="row"><span role="columnheader">Giao dịch</span><span role="columnheader">Thời gian</span><span role="columnheader">Số tiền</span><span role="columnheader">Số dư sau giao dịch</span></div>
     {d.history.map(t=>{const meta=transactionTypes[t.kind]??{label:'Điều chỉnh số dư',description:'Giao dịch trong ví',Icon:Wallet,tone:'neutral',sign:''},Icon=meta.Icon;return <div className="gm-wallet__transaction" role="row" key={t.id}>
      <div className="gm-wallet__transaction-name" role="cell"><span className={'gm-wallet__transaction-icon gm-wallet__transaction-icon--'+meta.tone}><Icon size={19} aria-hidden="true"/></span><div><strong>{meta.label}</strong><p>{meta.description}</p></div></div>
      <time role="cell" dateTime={t.createdAt}>{dateTime(t.createdAt)}</time>
      <strong role="cell" className={'gm-wallet__transaction-value gm-wallet__transaction-value--'+meta.tone}>{meta.sign}{simMoney(t.amountVnd)}</strong>
      <div role="cell" className="gm-wallet__transaction-balance">{t.availableAfterVnd!=null?<><strong>{simMoney(t.availableAfterVnd)}</strong><span>Đang giữ {simMoney(t.heldAfterVnd??0)}</span></>:<span>—</span>}</div>
     </div>;})}
    </div>}
    {d.total>20&&<nav className="gm-wallet__pagination" aria-label="Phân trang lịch sử ví"><span>Trang {page} · {d.total} giao dịch</span><div><button type="button" disabled={f.busy||f.uncertain||page===1} onClick={()=>setPage(p=>p-1)}><ChevronLeft size={16} aria-hidden="true"/> Trang trước</button><button type="button" disabled={f.busy||f.uncertain||page*20>=d.total} onClick={()=>setPage(p=>p+1)}>Trang sau <ChevronRight size={16} aria-hidden="true"/></button></div></nav>}
   </section>
   {!!pastRequests.length&&<details className="gm-wallet__past-requests"><summary><span><QrCode size={17} aria-hidden="true"/> Các yêu cầu nạp tiền <span className="gm-wallet__count">{pastRequests.length}</span></span><ChevronDown size={17} aria-hidden="true"/></summary><div>{pastRequests.map(t=><TopUpRequest key={t.id} item={t}/>)}</div></details>}
  </>}
  {qrItem&&<Dialog open onClose={()=>setQrSelection(null)} title={qrItem.status==='SUCCESS'?'Ví GlowMe':'Nạp qua SePay Test Mode'} description={qrItem.status==='SUCCESS'?undefined:'Xác nhận bằng giao dịch thử nghiệm trên SePay.'} className={'gm-wallet gm-wallet__qr-dialog'+(qrItem.status==='SUCCESS'?' gm-wallet__qr-dialog--success':'')} footer={<button type="button" autoFocus={qrItem.status==='SUCCESS'} className={qrItem.status==='SUCCESS'?'gm-wallet__receipt-done':'gm-wallet__outline-button'} onClick={()=>setQrSelection(null)}>{qrItem.status==='SUCCESS'?<>Hoàn tất <ArrowRight size={17} aria-hidden="true"/></>:'Đóng'}</button>}>
   {qrItem.status==='SUCCESS'?<div className="gm-wallet__receipt">
    <div className="gm-wallet__receipt-intro" role="status">
     <span className="gm-wallet__receipt-seal" aria-hidden="true"><Check size={34} strokeWidth={1.8}/></span>
     <h3>Nạp tiền thành công</h3>
     <p>Một chút thảnh thơi đã sẵn sàng trong ví.</p>
    </div>
    <div className="gm-wallet__receipt-amount"><span>Số tiền đã nạp</span><strong>+{simMoney(qrItem.amountVnd)}</strong><p><Check size={13} aria-hidden="true"/>Đã cập nhật số dư</p></div>
    <dl className="gm-wallet__receipt-details">
     <div><dt>Số dư khả dụng hiện tại</dt><dd className="gm-wallet__receipt-balance">{simMoney(d.wallet.availableVnd)}</dd></div>
     <div><dt>Phương thức</dt><dd>SePay Test Mode</dd></div>
     <div className="gm-wallet__receipt-reference"><dt>Mã nạp tiền</dt><dd><code>{qrItem.code}</code></dd></div>
    </dl>
    <p className="gm-wallet__receipt-note"><ShieldCheck size={15} aria-hidden="true"/>Đã ghi nhận trong hoạt động ví của bạn.</p>
   </div>:<TopUpRequest item={qrItem}/>}
   {qrItem.status==='PENDING'&&<p className="gm-wallet__qr-waiting" role="status"><Clock3 size={16} aria-hidden="true"/> Đang chờ SePay xác nhận…</p>}
  </Dialog>}
 </StableSurface>;
}
export default function CustomerWallet(){return <CustomerShell><WalletContents/></CustomerShell>;}
