import '../../styles/branch-detail-page.css';
import ServiceDetailReviews from '../../components/public/ServiceDetailReviews';
import {useParams} from 'react-router-dom';
import {PublicPromotionList} from './PublicDetails';
import {MapPin} from 'lucide-react';
import {publicCatalogApi} from '../../api/publicCatalogApi';
import {usePublicResource} from '../../hooks/usePublicResource';
import {publicItem,publicPageEnvelope,publicTarget} from '../../utils/publicCatalog';
import {PublicShell} from '../../components/layout/PublicShell';
import { DetailLink, BookingDock, ComboDirectory, DetailHero, DetailState, Gallery, PublicPagedSection, Section, ServiceDirectory, StaffDirectory, publicImageUrl } from '../../components/public/PublicDetailParts';

const DAYS=['Chủ nhật','Thứ 2','Thứ 3','Thứ 4','Thứ 5','Thứ 6','Thứ 7'];
export async function publicBranchIdentity(id) {
  const branch=publicItem(await publicCatalogApi.branch(publicTarget(id)),id),business=publicItem(await publicCatalogApi.business(publicTarget(branch.businessId)),branch.businessId),[hours,gallery]=await Promise.all([publicCatalogApi.branchHours(id),publicCatalogApi.gallery('branch',id,{page:1,limit:1})]);
  if(!hours||typeof hours.configured!=='boolean'||!Array.isArray(hours.days)||hours.configured&&(hours.days.length!==7||new Set(hours.days.map(row=>row.dayOfWeek)).size!==7)||hours.days.some(row=>!Number.isInteger(row.dayOfWeek)||row.dayOfWeek<0||row.dayOfWeek>6||typeof row.isOff!=='boolean'))throw new Error('Giờ mở cửa công khai không hợp lệ.');
  publicPageEnvelope(gallery,{page:1,limit:1});return {branch,business,hours,cover:gallery.items.length?publicImageUrl(gallery.items[0].contentUrl):null};
}
export default function PublicBranchDetail() {
  const {id}=useParams();let invalid='';try{publicTarget(id);}catch(failure){invalid=failure.message;}
  const resource=usePublicResource({resourceKey:JSON.stringify(['branch',id]),disabled:Boolean(invalid),read:()=>publicBranchIdentity(id)}),data=resource.ready?resource.value:null,address=data?(data.branch.address||[data.branch.district?.name,'TP.HCM'].filter(Boolean).join(', ')):'';
  return <PublicShell><DetailState loading={resource.loading} error={invalid||resource.error} retry={invalid?undefined:resource.reload}>{data&&<article className="bb-detail-document bb-detail-document--refined bb-service-detail-page bb-branch-detail-page"><DetailHero type="cơ sở" eyebrow="Cơ sở làm đẹp" title={data.branch.name} description={data.branch.description||data.business.description||'Thông tin giới thiệu đang được cơ sở cập nhật.'} media={data.cover} facts={[{label:'Thương hiệu',value:data.business.name},{label:'Địa chỉ',value:address}]}><DetailLink className="bb-home-button bb-home-button--primary" to="#detail-section-2">Chọn dịch vụ để đặt lịch</DetailLink><DetailLink className="bb-detail-action" to="#detail-section-1">Giờ hoạt động</DetailLink></DetailHero><BookingDock title={data.branch.name} meta={address} servicesAnchor="detail-section-2"/><nav className="bb-detail-section-nav" aria-label="Nội dung cơ sở"><DetailLink to="#detail-section-1">Tổng quan</DetailLink><DetailLink to="#detail-section-2">Dịch vụ</DetailLink><DetailLink to="#detail-section-3">Chuyên viên</DetailLink><DetailLink to="#detail-section-4">Combo</DetailLink><DetailLink to="#detail-section-7">Ưu đãi</DetailLink><DetailLink to="#detail-section-5">Hình ảnh</DetailLink><DetailLink to="#detail-section-6">Đánh giá</DetailLink></nav>
    <Section index={1} eyebrow="Thông tin ghé thăm" title="Một địa chỉ, mọi thông tin cần thiết" intro="Giờ hoạt động tại TP.HCM"><div className="bb-detail-address"><MapPin size={20}/><div><strong>{address}</strong><span>{data.business.name}</span></div></div><div className="bb-detail-hours">{data.hours.configured?data.hours.days.map(row=><div key={row.dayOfWeek}><strong>{DAYS[row.dayOfWeek]}</strong><span>{row.isOff?'Đóng cửa':`${row.openTime} – ${row.closeTime}`}</span></div>):<div className="bb-detail-empty"><p>Giờ mở cửa đang được cập nhật.</p></div>}</div></Section>
    <Section index={2} eyebrow="Danh mục" title="Dịch vụ đang nhận lịch"><PublicPagedSection resourceKey={'branch-services:'+id} label="dịch vụ" read={q=>publicCatalogApi.services({...q,branchId:id,sort:'name'})} render={page=><ServiceDirectory services={page.items}/>}/></Section>
    <Section index={3} eyebrow="Đội ngũ" title="Chọn người phù hợp" className="bb-detail-section--staff"><PublicPagedSection resourceKey={'branch-staff:'+id} label="chuyên viên" read={q=>publicCatalogApi.staff({...q,branchId:id})} render={page=><StaffDirectory staff={page.items}/>}/></Section>
    <Section index={4} eyebrow="Kết hợp dịch vụ" title="Combo đang nhận lịch"><PublicPagedSection resourceKey={'branch-combos:'+id} label="combo" read={q=>publicCatalogApi.combos({...q,branchId:id})} render={page=><ComboDirectory items={page.items}/>}/></Section>
    <Section index={7} eyebrow="Ưu đãi" title="Khuyến mãi tại cơ sở"><PublicPagedSection resourceKey={"branch-promotions:"+id} label="ưu đãi" read={q=>publicCatalogApi.promotions("branch",id,q)} render={page=><PublicPromotionList data={page}/>}/></Section>
    <Section index={5} eyebrow="Không gian" title="Hình ảnh do cơ sở cung cấp"><PublicPagedSection resourceKey={'branch-gallery:'+id} label="ảnh cơ sở" read={q=>publicCatalogApi.gallery('branch',id,q)} render={page=><Gallery images={page.items} label={'Hình ảnh '+data.branch.name}/>}/></Section>
    <Section index={6} eyebrow="Trải nghiệm thật" title="Đánh giá công khai của doanh nghiệp" intro="Gồm các chi nhánh của doanh nghiệp, từ những lịch đã hoàn thành."><PublicPagedSection resourceKey={'business-reviews:'+data.business.id} label="đánh giá" limit={5} read={q=>publicCatalogApi.reviews('business',data.business.id,q)} render={page=><ServiceDetailReviews data={page} overall/>}/></Section>
  </article>}</DetailState></PublicShell>;
}
