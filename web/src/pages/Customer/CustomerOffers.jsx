import {useState} from 'react';
import {Link} from 'react-router-dom';
import {TicketPercent} from 'lucide-react';
import {CustomerShell} from '../../components/layout/CustomerShell';
import {PageHeader} from '../../components/ui';
import {publicCatalogApi} from '../../api/publicCatalogApi';
import {usePublicResource} from '../../hooks/usePublicResource';
import {publicPageEnvelope,publicTarget} from '../../utils/publicCatalog';
import '../../styles/customer-offers.css';

const LIMIT=10,MAX_PAGE=100000;
const canPage=(resource,page)=>resource.ready&&resource.isCurrent()&&Number.isInteger(page)&&page>=1&&page<=Math.min(MAX_PAGE,Math.max(1,Math.ceil(resource.value.total/LIMIT)));
const validId=id=>{try{return publicTarget(id);}catch{return null;}};
const date=value=>new Date(value).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',dateStyle:'short',timeStyle:'short'});

// Verify provenance before publishing candidate cards or constructing target links.
export function offersEnvelope(value,query,businessId,branchId){
  publicPageEnvelope(value,query);
  const now=Date.parse(value.serverNow);
  if(value.pricing!=='CANDIDATES_ONLY'||!Number.isFinite(now))throw Error('Thông tin ưu đãi không hợp lệ.');
  for(const item of value.items){
    if(!validId(item.id)||item.businessId!==businessId||(item.branchId!==null&&item.branchId!==branchId)||item.autoApply!==true||
      !['FIXED','PERCENT'].includes(item.type)||!/^\d{1,12}\.\d{2}$/.test(item.value)||Number(item.value)<=0||(item.type==='PERCENT'&&Number(item.value)>100)||
      !item.name||!['ALL','SELECTED'].includes(item.targetMode)||!(Date.parse(item.startsAt)<=now&&now<Date.parse(item.endsAt))||
      !Array.isArray(item.serviceTargets)||!Array.isArray(item.comboTargets)||
      [...item.serviceTargets,...item.comboTargets].some(target=>!validId(target.id)||!target.name)||
      (item.targetMode==='ALL'&&(item.serviceTargets.length||item.comboTargets.length))||
      (item.targetMode==='SELECTED'&&!item.serviceTargets.length&&!item.comboTargets.length))throw Error('Ưu đãi trả về không khớp chi nhánh đang xem.');
  }
  return value;
}

function Pager({label,page,total,onPage}){
  return <nav className="bb-offers-pager" aria-label={'Phân trang '+label}><button type="button" disabled={page<=1} onClick={()=>onPage(Math.min(page-1,Math.max(1,Math.ceil(total/LIMIT))))}>Trang trước</button><span>Trang {page} · {total} kết quả</span><button type="button" disabled={page>=MAX_PAGE||page*LIMIT>=total} onClick={()=>onPage(page+1)}>Trang sau</button></nav>;
}
function ResourceStatus({resource,empty}){
  return resource.loading?<p role="status">Đang tải…</p>:resource.error?<div role="alert"><p>{resource.error}</p><button type="button" onClick={resource.reload}>Thử lại</button></div>:resource.ready&&!resource.value.items.length?<p>{empty}</p>:null;
}
export function OfferCard({item}){
  const amount=item.type==='PERCENT'?`${Number(item.value)}%`:new Intl.NumberFormat('vi-VN',{style:'currency',currency:'VND'}).format(Number(item.value));
  const target=item.serviceTargets[0],combo=item.comboTargets[0];
  const destination=target?'/explore/services/'+target.id:combo?'/customer/book?comboId='+combo.id:'/explore/branches/'+item.discoveryBranch.id;
  return <article className="bb-offer-ticket"><div className="bb-offer-ticket__top"><span className="bb-offer-ticket__icon"><TicketPercent size={21} aria-hidden="true"/></span><span className="bb-offer-ticket__badge">Tự động áp dụng</span></div><p className="bb-offer-ticket__amount">Giảm {amount}</p><h2>{item.name}</h2><p className="bb-offer-ticket__salon">{item.branch?.name||item.business.name}</p><p>Hạn dùng: {date(item.endsAt)}</p><details><summary>Điều kiện áp dụng</summary><p>{item.branch?'Áp dụng tại '+item.branch.name:'Áp dụng tại các chi nhánh đủ điều kiện của '+item.business.name}.</p>{item.targetMode==='ALL'?<p>Dịch vụ và combo đủ điều kiện tại cơ sở.</p>:<ul>{item.serviceTargets.map(t=><li key={t.id}><Link to={'/explore/services/'+t.id}>{t.name}</Link></li>)}{item.comboTargets.map(t=><li key={t.id}><Link to={'/customer/book?comboId='+t.id}>{t.name} · Combo</Link></li>)}</ul>}<p>Ưu đãi được tự động kiểm tra khi đặt lịch; các chương trình không cộng dồn.</p></details><Link className="bb-offer-ticket__cta" to={destination}>Xem dịch vụ áp dụng</Link></article>;
}
export function feedEnvelope(value,query){
  publicPageEnvelope(value,query);
  for(const item of value.items){
    if(!validId(item.discoveryBranch?.id)||item.discoveryBranch.businessId!==item.businessId||!item.discoveryBranch.name||!validId(item.businessId)||item.business?.id!==item.businessId||!item.business.name||
      (item.branchId!==null&&(!validId(item.branchId)||item.branch?.id!==item.branchId||item.branch.businessId!==item.businessId||!item.branch.name))||
      (item.branchId===null&&item.branch!==null))throw Error('Thông tin nơi áp dụng ưu đãi không hợp lệ.');
    offersEnvelope({...value,items:[item]},query,item.businessId,item.branchId);
  }
  if(value.pricing!=='CANDIDATES_ONLY'||!Number.isFinite(Date.parse(value.serverNow)))throw Error('Thông tin ưu đãi không hợp lệ.');
  return value;
}
export default function CustomerOffers(){
  const [page,setPage]=useState(1);
  const offers=usePublicResource({resourceKey:['offers-feed',page],read:async()=>feedEnvelope(await publicCatalogApi.promotionFeed({page,limit:LIMIT}),{page,limit:LIMIT})});
  return <CustomerShell><section className="bb-offers"><PageHeader eyebrow="Dành cho bạn" title="Ưu đãi dành cho bạn" description="Chọn dịch vụ bạn thích. Ưu đãi phù hợp sẽ tự động được áp dụng khi đặt lịch."/><ResourceStatus resource={offers} empty="Chưa có ưu đãi nào lúc này. Bạn quay lại sau nhé."/>{offers.ready&&<><div className="bb-offers-grid">{offers.value.items.map(item=><OfferCard key={item.id} item={item}/>)}</div>{(offers.value.total>LIMIT||page>1)&&<Pager label="ưu đãi" page={page} total={offers.value.total} onPage={next=>{if(canPage(offers,next))setPage(next);}}/>}</>}</section></CustomerShell>;
}
