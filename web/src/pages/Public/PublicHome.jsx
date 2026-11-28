import EditorialHome from '../../components/public/EditorialHome';
import ServiceDiscoveryLayout from '../../components/public/ServiceDiscoveryLayout';
import '../../styles/public-refresh.css';
import '../../styles/service-discovery-cards.css';
import ServiceCardReviews from '../../components/public/ServiceCardReviews';
import {BRAND} from '../../config/brand';
import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Star,
  CalendarCheck,
  ChevronDown,
  Clock3,

  MapPin,
  Search,
  Sparkles,

  X,
} from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import {publicCatalogApi} from '../../api/publicCatalogApi';
import {usePublicResource} from '../../hooks/usePublicResource';
import {publicExploreQuery,publicExploreSearch,publicItem,publicPage,publicPageEnvelope,publicPrice,publicTarget} from '../../utils/publicCatalog';
import PublicLookupPicker,{publicCategoryPage} from '../../components/public/PublicLookupPicker';
import SaveServiceButton from '../../components/public/SaveServiceButton';
import { PublicShell } from '../../components/layout/PublicShell';
import { HomeMedia } from '../../components/public/HomeMedia';
import { MarketplaceRail } from '../../components/public/MarketplaceRail';
import { Select } from '../../components/ui';
import { getBranchFallbackMedia, getHomeMedia, getServiceFallbackMedia, homeMediaRatios } from '../../config/homeMedia';



const filterKeys = ['serviceQuery', 'categoryId', 'districtId', 'wardId', 'minPrice', 'maxPrice', 'sort'];
const emptyFilters = Object.freeze({
  serviceQuery: '',
  categoryId: '',
  districtId: '',
  wardId: '',
  minPrice: '',
  maxPrice: '',

  sort: 'name',
});

function readFilters(searchParams) {
  return filterKeys.reduce((result, key) => ({ ...result, [key]: searchParams.get(key) || (key==='sort'?'name':'') }), {});
}

function formatMoney(value) {
  return `${Number(value).toLocaleString('vi-VN')}₫`;
}

function SectionHeading({ kicker, title, description, action }) {
  return (
    <div className="bb-home-section-heading">
      <div>
        <p className="bb-home-kicker">{kicker}</p>
        <h2>{title}</h2>
        {description ? <p>{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function HomeSearch({initialValues,compact=false}) {
  const navigate=useNavigate(),[draft,setDraft]=useState(()=>({...emptyFilters,...initialValues})),[error,setError]=useState(''),life=useRef(false),rendered=useRef(draft);rendered.current=draft;
  useEffect(()=>{life.current=true;return()=>{life.current=false;};},[]);
  const current=()=>life.current&&rendered.current===draft,setField=(key,value)=>{if(current())setDraft({...draft,[key]:value});};
  const setArea=value=>{if(current()){const [kind,id]=value.split(':');setDraft({...draft,districtId:kind==='district'?id:'',wardId:kind==='ward'?id:''});}};
  const submit=event=>{event.preventDefault();if(!current())return;try{const params=new URLSearchParams();for(const key of filterKeys){const value=String(draft[key]??'').trim();if(value)params.set(key,value);}const query=publicExploreQuery(params);setError('');navigate('/explore?'+publicExploreSearch({...query,page:1}));}catch(failure){setError(failure.message);}};
  return <form className={`bb-home-search ${compact?'bb-home-search--compact':''}`} onSubmit={submit} aria-label="Tìm dịch vụ làm đẹp"><div className="bb-home-search__lead">
    <div className="bb-home-field bb-home-field--search"><label htmlFor={compact?'explore-salon-search':'home-salon-search'}>Bạn muốn làm dịch vụ gì?</label><div className="bb-home-field__control"><Search size={18} aria-hidden="true"/><input id={compact?'explore-salon-search':'home-salon-search'} value={draft.serviceQuery} onChange={event=>setField('serviceQuery',event.target.value)} placeholder="Ví dụ: chăm sóc da, sơn gel, cắt tóc" autoComplete="off"/>{draft.serviceQuery?<button type="button" aria-label="Xóa tên dịch vụ" onClick={()=>setField('serviceQuery','')}><X size={16}/></button>:null}</div></div>
    <div className="bb-home-field"><label htmlFor={compact?'explore-category':'home-category'}>Nhóm nhu cầu</label><div className="bb-home-field__control"><Sparkles size={18} aria-hidden="true"/><PublicLookupPicker kind="category" id={compact?'explore-category':'home-category'} value={draft.categoryId} onChange={value=>setField('categoryId',value)}/></div></div>
    <div className="bb-home-field"><label htmlFor={compact?'explore-area':'home-area'}>Khu vực</label><div className="bb-home-field__control"><MapPin size={18} aria-hidden="true"/><PublicLookupPicker kind="area" id={compact?'explore-area':'home-area'} value={draft.wardId?'ward:'+draft.wardId:draft.districtId?'district:'+draft.districtId:''} onChange={setArea}/></div></div>
    <button className="bb-home-search__submit" type="submit"><Search size={18} aria-hidden="true"/><span>Tìm kiếm</span></button>
  </div><details className="bb-home-search__advanced"><summary>Bộ lọc chi tiết <ChevronDown size={15} aria-hidden="true"/></summary><div className="bb-home-search__advanced-grid">
    <label><span>Giá từ</span><input type="number" min="0" step="0.01" inputMode="decimal" value={draft.minPrice} onChange={event=>setField('minPrice',event.target.value)} placeholder="0"/></label><label><span>Giá đến</span><input type="number" min="0" step="0.01" inputMode="decimal" value={draft.maxPrice} onChange={event=>setField('maxPrice',event.target.value)} placeholder="2.000.000"/></label>
    <label><span>Sắp xếp</span><Select aria-label="Sắp xếp kết quả" value={draft.sort} onChange={event=>setField('sort',event.target.value)}><option value="name">Theo tên</option><option value="price-asc">Giá thấp đến cao</option><option value="price-desc">Giá cao đến thấp</option></Select></label><button type="button" className="bb-home-search__reset" onClick={()=>{if(current()){setDraft({...emptyFilters});setError('');if(compact)navigate('/explore');}}}>Xóa bộ lọc</button>
  </div></details>{error&&<p role="alert" className="mt-3 text-sm text-[var(--bb-danger)]">{error}</p>}</form>;
}
function LoadingTiles({ count = 4, className = '' }) {
  return (
    <div className={className} aria-busy="true" aria-label="Đang tải dữ liệu">
      {Array.from({ length: count }, (_, index) => (
        <div className="bb-home-skeleton" key={index} aria-hidden="true">
          <span /><span /><span />
        </div>
      ))}
    </div>
  );
}

function InlineState({ title, description, onRetry }) {
  return (
    <div className="bb-home-inline-state" role={onRetry ? 'alert' : 'status'}>
      <Sparkles size={22} aria-hidden="true" />
      <h3>{title}</h3>
      <p>{description}</p>
      {onRetry ? <button type="button" onClick={onRetry}>Thử tải lại</button> : null}
    </div>
  );
}

export function CategorySection({ categories, loading, error, retry }) {
  return (
    <section id="services" className="bb-home-section bb-home-categories">
      <SectionHeading
        kicker="Tìm theo nhu cầu"
        title="Hôm nay, bạn muốn chăm sóc điều gì?"

        action={<Link className="bb-home-text-link" to="/explore">Xem tất cả <ArrowRight size={16} /></Link>}
      />
      {loading ? <LoadingTiles count={4} className="bb-home-category-grid" /> : error ? (
        <InlineState title="Chưa tải được nhóm dịch vụ" description={error} onRetry={retry} />
      ) : categories.length ? (
        <MarketplaceRail label="Nhóm dịch vụ làm đẹp" className="bb-home-category-grid">
          {categories.slice(0, 8).map((category, index) => {
            const categoryMedia = typeof category.coverUrl === 'string' && /^\/api\/v1\/media\/public\/[0-9a-f-]{36}$/i.test(category.coverUrl) ? {src: category.coverUrl} : null;
            return (
            <Link className="bb-home-category" key={category.id} to={`/explore?categoryId=${encodeURIComponent(category.id)}`}>
              <HomeMedia
                src={categoryMedia}
                alt={`Ảnh đại diện danh mục ${category.name}`}
                ratio={homeMediaRatios.category}
                label={category.name}
                placeholderText="Chưa có ảnh đại diện"
              />
              <span className="bb-home-category__meta">0{index + 1}</span>
              <h3>{category.name}</h3>
              <small className="gm-category-business">{category.businessName}</small>
              <span className="bb-home-category__action">Khám phá <ArrowRight size={15} aria-hidden="true" /></span>
            </Link>
          );})}
        </MarketplaceRail>
      ) : (
        <InlineState title="Chưa có nhóm dịch vụ" description="Danh mục sẽ hiển thị khi có nhóm dịch vụ công khai." />
      )}
    </section>
  );
}

function EstablishmentCard({ branch }) {
  const title = branch.name;
  const branchName = branch.businessName && branch.businessName !== title ? branch.businessName : '';
  const address = branch.address || branch.district || '';
  const categories = Array.isArray(branch.categories) ? branch.categories.slice(0, 3) : [];
  const detailPath = `/explore/branches/${branch.id}`;

  return (
    <article className="bb-home-establishment-card">
      <Link className="bb-home-establishment-card__link" to={detailPath} aria-label={`Xem cơ sở ${title}`}>
        <div className="bb-home-establishment-card__media">
          <HomeMedia
            src={branch.coverImage || null}
            fallbackSrc={getBranchFallbackMedia(branch)||getServiceFallbackMedia({name:branch.name})||getHomeMedia('business','hero')}
            fallbackAlt={'Ảnh minh họa nhóm dịch vụ tại ' + (branch.name || branch.business?.name || 'cơ sở làm đẹp')}
            alt={`Hình ảnh cơ sở ${title}`}
            ratio={homeMediaRatios.salon}
            label={title}
          />

        </div>

        <div className="bb-home-establishment-card__body">
          <div className="bb-home-establishment-card__heading">
            <span>
              <strong>{title}</strong>
              {branchName ? <small>{branchName}</small> : null}
            </span>
            <ArrowRight size={18} aria-hidden="true" />
          </div>

          <p className="bb-home-establishment-card__address">
            <MapPin size={15} aria-hidden="true" />
            {address || 'Địa chỉ đang được cập nhật'}
          </p>

          {branch.reviewMetrics?.reviewCount>0&&<p className="bb-home-establishment-card__rating"><Star size={13} fill="currentColor"/>{Number(branch.reviewMetrics.overallRatingAverage).toLocaleString('vi-VN',{maximumFractionDigits:1})}<span>· {branch.reviewMetrics.reviewCount} đánh giá doanh nghiệp</span></p>}
          {categories.length ? (
            <div className="bb-home-establishment-card__categories">
              {categories.map((category) => <span key={category.id}>{category.name}</span>)}
            </div>
          ) : null}

          <div className="bb-home-establishment-card__facts">
            {Number(branch.minPrice) > 0 ? <span>Giá từ <strong>{formatMoney(branch.minPrice)}</strong></span> : null}
            {Number(branch.services) > 0 ? <span>{branch.services} dịch vụ</span> : null}
            {branch.workingHours?.summary ? <span>{branch.workingHours.summary}</span> : null}
          </div>
        </div>
      </Link>
    </article>
  );
}

function EstablishmentSection({ branches, loading, error, retry }) {
  return (
    <section id="salons" className="bb-home-section bb-home-establishments">
      <SectionHeading
        kicker="Cơ sở đang công khai"
        title="Những địa chỉ cho lần hẹn tới."

        action={<Link className="bb-home-text-link" to="/explore">Xem tất cả dịch vụ <ArrowRight size={16} /></Link>}
      />
      {loading ? (
        <LoadingTiles count={4} className="bb-home-establishment-grid" />
      ) : error ? (
        <InlineState title="Chưa tải được danh sách cơ sở." description="Vui lòng thử lại sau ít phút." onRetry={retry} />
      ) : branches.length ? (
        <div className="bb-home-establishment-grid">
          {branches.map((branch) => <EstablishmentCard key={branch.id} branch={branch} />)}
        </div>
      ) : (
        <InlineState title="Chưa có cơ sở phù hợp để hiển thị." description="Các cơ sở đủ điều kiện nhận lịch sẽ xuất hiện tại đây." />
      )}
    </section>
  );
}

function SalonCard({ branch: service, returnTo }) {
  const title = service.name;
  const branchName = service.branchName || 'Chi nhánh';
  const businessName = service.businessName || '';
  const category = service.categoryName || 'Dịch vụ làm đẹp';
  const address = service.address || [service.districtName, service.provinceName].filter(Boolean).join(', ');
  const serviceImage = service.imageUrl || null;
  const fallbackMedia = getServiceFallbackMedia(service);
  const detailState = returnTo ? { returnTo } : undefined;

  return (
    <article className="bb-home-salon-card bb-service-discovery-card">
      <div className="bb-service-discovery-card__visual">
      <Link className="bb-home-salon-card__media-link" to={`/explore/services/${service.id}`} state={detailState} aria-label={`Xem ${title}`}>
        <HomeMedia
          src={serviceImage}
          fallbackSrc={fallbackMedia}
          alt={`Hình ảnh dịch vụ ${title}`}
          fallbackAlt={`Minh họa dịch vụ ${title}`}
          ratio={homeMediaRatios.salon}
          label={title}
        />
      </Link>
      <span className="bb-service-discovery-card__duration"><Clock3 size={13}/>{service.durationMinutes} phút</span>
      <div className="bb-service-discovery-card__save"><SaveServiceButton serviceId={service.id} className="bb-service-discovery-card__save-button"/></div>
      </div>
      <div className="bb-home-salon-card__body">
        <div className="bb-home-salon-card__eyebrow">
          <span>{category}</span>
        </div>
        <h3><Link to={`/explore/services/${service.id}`} state={detailState}>{title}</Link></h3>
        <p className="bb-home-salon-card__business">{branchName}{businessName&&!branchName.toLocaleLowerCase('vi').includes(businessName.toLocaleLowerCase('vi')) ? ` · ${businessName}` : ''}</p>
        <p className="bb-home-salon-card__address"><MapPin size={15} aria-hidden="true" />{address || 'Địa chỉ đang được cập nhật'}</p>
        <ServiceCardReviews serviceId={service.id} detailState={detailState}/>
        <div className="bb-service-discovery-card__price"><span>Giá dịch vụ</span><strong>{formatMoney(service.price)}</strong></div>
        <div className="bb-home-salon-card__actions">
          <Link className="bb-card-action" to={`/explore/services/${service.id}`} state={detailState}>Xem chi tiết</Link>
          <Link className="bb-card-action bb-card-action--primary" to={`/customer/book?serviceId=${service.id}`}><CalendarCheck size={16} aria-hidden="true" />Đặt dịch vụ</Link>
        </div>
      </div>
    </article>
  );
}

function SalonSection({ branches, loading, error, retry, exploreMode = false, kicker, title, description, returnTo }) {
  return (
    <section id={exploreMode ? 'results' : undefined} className={`bb-home-section bb-home-salons ${exploreMode ? 'bb-home-salons--explore' : ''}`}>
      <SectionHeading
        kicker={kicker || (exploreMode ? 'Kết quả theo dịch vụ' : `Dịch vụ đang nhận lịch trên ${BRAND.name}`)}
        title={title || (exploreMode ? 'Dịch vụ dành cho bạn' : 'Bắt đầu từ điều bạn muốn làm')}
        description={description || (exploreMode
          ? (loading ? 'Đang tìm dịch vụ…' : `${branches.length} kết quả`)
          : undefined)}
        action={!exploreMode ? <Link className="bb-home-text-link" to="/explore">Xem tất cả dịch vụ <ArrowRight size={16} /></Link> : null}
      />
      {loading ? <LoadingTiles count={exploreMode ? 6 : 3} className="bb-home-salon-grid" /> : error ? (
        <InlineState title="Chưa tải được danh sách cơ sở" description={error} onRetry={retry} />
      ) : branches.length ? (
        exploreMode
          ? <div className="bb-home-salon-grid">{branches.map((branch) => <SalonCard branch={branch} returnTo={returnTo} key={branch.id} />)}</div>
          : <MarketplaceRail label={title || 'Cơ sở được đề xuất'} className="bb-home-salon-grid">{branches.map((branch) => <SalonCard branch={branch} key={branch.id} />)}</MarketplaceRail>
      ) : (
        <div className="bb-home-empty-results">
          <p className="bb-home-kicker">Không có kết quả</p>
          <h3>Thử mở rộng lựa chọn của bạn</h3>
          <p>Bỏ bớt điều kiện về khu vực, mức giá hoặc nhóm dịch vụ để xem thêm lựa chọn.</p>
          <Link className="bb-home-button bb-home-button--secondary" to="/explore">Xóa toàn bộ bộ lọc</Link>
        </div>
      )}
    </section>
  );
}

export function publicCover(page) {
  const value=page.items[0]?.contentUrl;if(value==null)return null;
  if(!/^\/api\/v1\/media\/public\/[0-9a-f-]{36}$/i.test(value))throw new Error('Ảnh công khai trả về không hợp lệ.');return value;
}
export async function publicServicePage(query) {
  const bounds=publicPage(query.page,query.limit);if(bounds.limit>12)throw new Error('Mỗi trang khám phá tối đa 12 dịch vụ.');
  const page=publicPageEnvelope(await publicCatalogApi.services({...query,...bounds}),bounds),branches=new Map(),businesses=new Map();
  for(const row of page.items){publicTarget(row.id);publicTarget(row.branchId);publicTarget(row.categoryId);publicPrice(row.price);}
  if(page.items.every(row=>row.branch?.business&&Object.hasOwn(row,'imageUrl'))){
    return {...page,items:page.items.map(row=>{const branch=publicItem(row.branch,row.branchId),business=publicItem(branch.business,branch.businessId);if(row.category)publicItem(row.category,row.categoryId);return {...row,branchName:branch.name,businessName:business.name,categoryName:row.category?.name,address:branch.address,districtName:branch.ward?.name||branch.district?.name,provinceName:'TP.HCM',imageUrl:publicCover({items:row.imageUrl?[{contentUrl:row.imageUrl}]:[]})};})};
  }
  await Promise.all([...new Set(page.items.map(row=>row.branchId))].map(async id=>branches.set(id,publicItem(await publicCatalogApi.branch(id),id))));
  await Promise.all([...new Set([...branches.values()].map(row=>publicTarget(row.businessId)))].map(async id=>businesses.set(id,publicItem(await publicCatalogApi.business(id),id))));
  const items=await Promise.all(page.items.map(async row=>{const branch=branches.get(row.branchId),gallery=publicPageEnvelope(await publicCatalogApi.gallery('service',row.id,{page:1,limit:1}),{page:1,limit:1});return {...row,branchName:branch.name,businessName:businesses.get(branch.businessId).name,address:branch.address,districtName:branch.ward?.name||branch.district?.name,provinceName:'TP.HCM',imageUrl:publicCover(gallery)};}));
  return {...page,items};
}
export async function publicEstablishments() {
  const query={page:1,limit:4},page=publicPageEnvelope(await publicCatalogApi.businesses(query),query);
  const items=await Promise.all(page.items.map(async business=>{publicTarget(business.id);const branches=publicPageEnvelope(await publicCatalogApi.branches(business.id,{page:1,limit:1}),{page:1,limit:1}),branch=branches.items[0];if(!branch||branch.businessId!==business.id)throw new Error('Cơ sở công khai trả về không khớp.');publicTarget(branch.id);const gallery=Object.hasOwn(branch,'coverUrl')?{items:branch.coverUrl?[{contentUrl:branch.coverUrl}]:[]}:publicPageEnvelope(await publicCatalogApi.gallery('branch',branch.id,{page:1,limit:1}),{page:1,limit:1});let reviewMetrics=null;try{const review=await publicCatalogApi.reviews('business',business.id,{page:1,limit:1}),m=review?.metrics;if(Number.isSafeInteger(m?.reviewCount)&&m.reviewCount>0&&Number.isFinite(m.overallRatingAverage)&&m.overallRatingAverage>=1&&m.overallRatingAverage<=5)reviewMetrics=m;}catch{}return {...branch,district:branch.ward?.name||branch.district?.name,businessName:business.name,coverImage:publicCover(gallery),reviewMetrics};}));return {...page,items};
}
export default function PublicHome({exploreMode=false}) {
  const [searchParams,setSearchParams]=useSearchParams(),queryKey=searchParams.toString();let query,error='';
  try{query=exploreMode?{...publicExploreQuery(searchParams),limit:12}:{page:1,limit:6,sort:'name'};}catch(failure){error=failure.message;}
  const services=usePublicResource({resourceKey:JSON.stringify(['services',exploreMode,query,error]),disabled:Boolean(error),read:()=>publicServicePage(query)}),categoryResource=usePublicResource({resourceKey:'homepage-category-cards',disabled:exploreMode,read:()=>publicCategoryPage({page:1,limit:8})}),establishmentResource=usePublicResource({resourceKey:'homepage-establishments',disabled:exploreMode,read:publicEstablishments});
  const branches=services.ready?services.value.items:[],branchesLoading=services.loading,branchesError=error||services.error,loadBranches=services.reload,categories=categoryResource.ready?categoryResource.value.items:[],categoriesLoading=categoryResource.loading,categoriesError=categoryResource.error,loadCategories=categoryResource.reload,establishments=establishmentResource.ready?establishmentResource.value.items:[],establishmentsLoading=establishmentResource.loading,establishmentsError=establishmentResource.error,loadEstablishments=establishmentResource.reload;
  if(exploreMode)return <PublicShell compact luxury>
    <ServiceDiscoveryLayout search={<HomeSearch key={queryKey} initialValues={readFilters(searchParams)} compact/>}>
      <SalonSection branches={branches} loading={branchesLoading} error={branchesError} retry={loadBranches} exploreMode description={services.ready?`${services.value.total} dịch vụ phù hợp · Trang ${query.page}`:undefined} returnTo={'/explore'+(queryKey?'?'+queryKey:'')}/>
      {services.ready&&<nav className="bb-explore-load-more" aria-label="Phân trang dịch vụ"><span>Trang {query.page}</span><button type="button" className="bb-home-button bb-home-button--secondary" disabled={query.page<=1} onClick={()=>{if(services.isCurrent()&&query.page>1)setSearchParams(publicExploreSearch({...query,page:query.page-1}));}}>Trang dịch vụ trước</button><button type="button" className="bb-home-button bb-home-button--secondary" disabled={query.page>=100000||query.page*12>=services.value.total} onClick={()=>{if(services.isCurrent()&&query.page<100000&&query.page*12<services.value.total)setSearchParams(publicExploreSearch({...query,page:query.page+1}));}}>Trang dịch vụ sau</button></nav>}
    </ServiceDiscoveryLayout>
  </PublicShell>;
  return <PublicShell compact luxury><EditorialHome search={<HomeSearch initialValues={emptyFilters}/>} categories={<CategorySection categories={categories} loading={categoriesLoading} error={categoriesError} retry={loadCategories}/>} establishments={<EstablishmentSection branches={establishments} loading={establishmentsLoading} error={establishmentsError} retry={loadEstablishments}/>} services={<SalonSection branches={branches} loading={branchesLoading} error={branchesError} retry={loadBranches}/>} serviceRows={branches}/></PublicShell>;
}
