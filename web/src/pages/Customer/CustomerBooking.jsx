import {useEffect,useLayoutEffect,useState} from 'react';
import {Link,useSearchParams} from 'react-router-dom';
import {CustomerShell} from '../../components/layout/CustomerShell';
import {publicCatalogApi} from '../../api/publicCatalogApi';
import {publicItem,publicTarget} from '../../utils/publicCatalog';
import {DetailState} from '../../components/public/PublicDetailParts';
import {Card, EmptyState} from '../../components/ui';
import {useAuthStore} from '../../store/authStore';
import CustomerBookingForm from './CustomerBookingForm';
import CustomerRecurringForm from './CustomerRecurringForm';
import BookingModePicker from '../../components/booking/BookingModePicker';
import {ArrowLeft, Repeat2} from 'lucide-react';

export default function CustomerBooking(){
 const [locked,setLocked]=useState(false),[query]=useSearchParams(),user=useAuthStore(s=>s.user),serviceId=query.get('serviceId'),comboId=query.get('comboId'),recurring=query.get('repeat')==='1';
 const key=JSON.stringify([serviceId,comboId,user?.id,user?.sessionId]);
 useLayoutEffect(()=>{window.scrollTo({top:0,left:0,behavior:'instant'});},[key]);
 return <CustomerShell><div className="bb-booking-page py-6"><div className="bb-booking-page__navigation"><Link aria-disabled={locked} onClick={e=>{if(locked)e.preventDefault();}} to="/explore"><ArrowLeft size={16} aria-hidden="true"/>Quay lại tìm dịch vụ</Link><Link aria-disabled={locked} onClick={e=>{if(locked)e.preventDefault();}} to="/customer/recurring"><Repeat2 size={16} aria-hidden="true"/>Kế hoạch định kỳ của tôi</Link></div><Selection key={key} locked={locked} onLockChange={setLocked} serviceId={serviceId} comboId={comboId} recurring={recurring}/></div></CustomerShell>;
}
function Selection({serviceId,comboId,recurring,locked,onLockChange}){
 const [report,setReport]=useState({loading:true}),[reload,setReload]=useState(0);
 const validSelection=Boolean(serviceId)!==Boolean(comboId);
 useEffect(()=>{if(!validSelection)return;let active=true;setReport({loading:true});void(async()=>{
  try{
   const id=publicTarget(serviceId||comboId),kind=serviceId?'service':'combo',item=publicItem(await publicCatalogApi[kind](id),id);if(item.id!==id)throw new Error('Lựa chọn đã thay đổi. Vui lòng chọn lại.');
   if(!active)return;const branch=publicItem(await publicCatalogApi.branch(publicTarget(item.branchId)),item.branchId);
   if(branch.id!==item.branchId||branch.timezone!=='Asia/Ho_Chi_Minh')throw new Error('Thông tin chi nhánh chưa hợp lệ.');
   if(active)setReport({loading:false,value:{kind,item,branch}});
  }catch(error){if(active)setReport({loading:false,error:error.message});}
 })();return()=>{active=false;};},[serviceId,comboId,reload,validSelection]);
 if(!validSelection)return <Card><EmptyState title={serviceId&&comboId?'Chọn một dịch vụ hoặc combo':'Bạn muốn đặt dịch vụ nào?'} description="Tìm dịch vụ hoặc combo, sau đó chọn thời gian phù hợp để đặt lịch." action={<Link className="inline-flex rounded-full bg-[var(--bb-ink)] px-5 py-3 text-white" to="/explore">Tìm dịch vụ</Link>}/></Card>;
 return <DetailState loading={report.loading} error={report.error} retry={()=>setReload(x=>x+1)}>{report.value&&<><BookingModePicker serviceId={serviceId} comboId={comboId} recurring={recurring} locked={locked}/>{recurring?<><header className="mt-6"><h1 className="text-2xl font-bold">Đặt lịch định kỳ</h1><p className="mt-2 text-sm text-[var(--bb-muted)]">Chọn chu kỳ và kiểm tra các lần hẹn trước khi gửi yêu cầu. Kế hoạch không tự gia hạn.</p></header><CustomerRecurringForm onLockChange={onLockChange} key={JSON.stringify([report.value.kind,report.value.item.id,reload])} {...report.value}/></>:<CustomerBookingForm onLockChange={onLockChange} key={JSON.stringify([report.value.kind,report.value.item.id,reload])} {...report.value}/>}</>}</DetailState>;
}

