import {useEffect,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {Star,MessageCircle} from 'lucide-react';
import {publicCatalogApi} from '../../api/publicCatalogApi';
import {usePublicResource} from '../../hooks/usePublicResource';

export default function ServiceCardReviews({serviceId,detailState}){
 const root=useRef(null),[visible,setVisible]=useState(false);
 useEffect(()=>{if(!window.IntersectionObserver){setVisible(true);return;}const observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting)){setVisible(true);observer.disconnect();}},{rootMargin:'150px'});if(root.current)observer.observe(root.current);return()=>observer.disconnect();},[serviceId]);
 const resource=usePublicResource({resourceKey:'service-card-reviews:'+serviceId,disabled:!visible,read:async()=>{
  const data=await publicCatalogApi.reviews('service',serviceId,{page:1,limit:1}),m=data?.metrics;
  if(!m||!Number.isSafeInteger(m.reviewCount)||m.reviewCount<0||!Number.isSafeInteger(m.ratedUnitCount)||m.ratedUnitCount<0||!Array.isArray(data.items)||(m.ratedUnitCount>0&&(!Number.isFinite(m.unitRatingAverage)||m.unitRatingAverage<1||m.unitRatingAverage>5)))throw new Error('Chưa tải được đánh giá.');
  return data;
 }});
 const data=resource.ready?resource.value:null,m=data?.metrics,latest=data?.items[0],comment=latest?.itemRatings?.find(item=>item.comment?.trim())?.comment;
 return <div ref={root} className="bb-service-review-preview">
  {resource.error?<button type="button" className="bb-service-review-preview__retry" onClick={resource.reload}><MessageCircle size={14}/>Tải lại đánh giá</button>:!data?<span className="bb-service-review-preview__loading" role="status">Đang tải đánh giá…</span>:m.ratedUnitCount>0?<><Link className="bb-service-review-preview__rating" to={`/explore/services/${serviceId}#detail-section-6`} state={detailState}><Star size={15} fill="currentColor"/><strong>{m.unitRatingAverage.toLocaleString('vi-VN',{minimumFractionDigits:1,maximumFractionDigits:1})}</strong><span>/ 5</span><span className="bb-service-review-preview__count">· {m.reviewCount} lượt đánh giá</span></Link>{comment&&<blockquote><p>“{comment}”</p><cite>{latest.customerName||'Khách hàng'}</cite></blockquote>}</>:<p className="bb-service-review-preview__empty"><Star size={14}/>Chưa có đánh giá dịch vụ</p>}
 </div>;
}
