import '../../styles/service-editor.css';
import React, {useEffect,useId,useRef,useState} from 'react';
import {Check, Folder, LoaderCircle, Plus, Search, X} from 'lucide-react';
import {categoriesApi} from '../../api/apiClient';
import {useCatalogResource} from '../../hooks/useCatalogResource';
import {Button, Dialog, Field, Input, Select, Textarea} from '../ui';

const MONEY = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/;
const normalizeCategoryValue=value=>String(value??'').normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('vi');
export function categorySlug(value) {
  return String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/Đ/g,'D').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,120).replace(/-+$/,'');
}
export function findExactCategory(items,value) {
  const normalized=normalizeCategoryValue(value),slug=categorySlug(value);
  if(!normalized)return null;
  return (items??[]).find(item=>normalizeCategoryValue(item?.name)===normalized||Boolean(slug)&&String(item?.slug??'').toLowerCase()===slug)??null;
}
export function formatPriceInput(value) {
  const canonical=String(value??'');
  if(!canonical)return '';
  const [whole,fraction]=canonical.split('.');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g,'.')+(fraction!==undefined?','+fraction:'');
}
export function parsePriceInput(value) {
  const cleaned=String(value??'').replace(/[^\d,.]/g,''),comma=cleaned.indexOf(',');
  // Displayed prices use dots for grouping and a comma for the decimal separator.
  const digits=(comma<0?cleaned:cleaned.slice(0,comma)).replace(/[.,]/g,'').slice(0,12);
  const whole=digits.length>1?digits.replace(/^0+(?=\d)/,''):digits;
  const fraction=comma<0?'':cleaned.slice(comma+1).replace(/\D/g,'').slice(0,2);
  return whole+(comma>=0?'.'+fraction:'');
}
export function formatCatalogPrice(value) {
  if (!MONEY.test(String(value))) return '—';
  const [whole, fraction] = String(value).split('.');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (fraction && Number(fraction) !== 0 ? ',' + fraction : '') + ' ₫';
}
export function servicePayload(form) {
  const name = form.name.trim(), description = form.description.trim(), price = form.price.trim();
  if (!name || name.length > 160) throw new Error('Tên dịch vụ từ 1 đến 160 ký tự.');
  if (description.length > 4000) throw new Error('Mô tả tối đa 4000 ký tự.');
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(form.categoryId)) throw new Error('Chọn danh mục dịch vụ.');
  if (!MONEY.test(price)) throw new Error('Giá từ 0 đến 999999999999.99, tối đa hai chữ số thập phân.');
  if (!/^\d+$/.test(form.durationMinutes) || Number(form.durationMinutes) < 1 || Number(form.durationMinutes) > 2147483647) throw new Error('Thời lượng là số nguyên từ 1 đến 2147483647 phút.');
  if (!['ACTIVE', 'INACTIVE'].includes(form.status) || typeof form.isBookable !== 'boolean') throw new Error('Chọn trạng thái dịch vụ và hình thức nhận lịch.');
  return {name, description, categoryId: form.categoryId, price, durationMinutes: Number(form.durationMinutes), status: form.status, isBookable: form.isBookable};
}

export default function ServiceEditor({businessId, branchName, service, busy, canEdit, error, onClose, onSave}) {
  const [form, setForm] = useState(() => ({name: service?.name ?? '', description: service?.description ?? '', categoryId: service?.categoryId ?? '', categoryName: '', price: service?.price ?? '', durationMinutes: String(service?.durationMinutes ?? ''), status: service?.status ?? 'ACTIVE', isBookable: service?.isBookable ?? true}));
  const [query, setQuery] = useState({page: 1, search: ''}), [search, setSearch] = useState(''), [validation, setValidation] = useState('');
  const [showCategoryResults,setShowCategoryResults]=useState(false);
  const [categoryError,setCategoryError]=useState(false);
  const categoryInput=useRef(null),categoryId=useId(),busyRef=useRef(busy);busyRef.current=busy;
  const previousCategories=useRef({scope:JSON.stringify([businessId,service?.id]),value:null});
  const categoryScope=JSON.stringify([businessId,service?.id]);
  if(previousCategories.current.scope!==categoryScope)previousCategories.current={scope:categoryScope,value:null};
  const categories = useCatalogResource({businessId, disabled: busy, resourceKey: JSON.stringify([query, service?.categoryId]), read: async () => {
    const [list, selected] = await Promise.all([categoriesApi.list(businessId, query), service?.categoryId ? categoriesApi.getById(businessId, service.categoryId) : Promise.resolve(null)]);
    if(!Array.isArray(list.items)||list.items.some(item=>item.businessId!==businessId)||selected&&selected.businessId!==businessId)throw new Error('Danh mục không thuộc doanh nghiệp đang chọn.');
    return {...list, selected};
  }});
  if(categories.ready)previousCategories.current.value={...categories.value,query};
  const displayedCategories=categories.ready?categories.value:previousCategories.current.value;
  const displayedQuery=categories.ready?query:previousCategories.current.value?.query??query;
  const editable = () => canEdit() && categories.canEdit(), locked = busy || categories.busy || !categories.ready;
  const saveDisabled = busy || categories.busy || !categories.allowed || !displayedCategories;
  const choices = displayedCategories?.items ?? [], chosen = !form.categoryId ? null : form.categoryName ? {id: form.categoryId, name: form.categoryName} : displayedCategories?.selected?.id===form.categoryId ? displayedCategories.selected : choices.find(item=>item.id===form.categoryId);
  const searchedCategoryName=query.search.trim().replace(/\s+/g,' ');
  const exactCategory=categories.ready&&query.page===1?findExactCategory(categories.value?.items,searchedCategoryName):null;
  const resultsMatchInput=categories.ready&&query.page===1&&search.trim()===query.search;
  const proposedCategoryName=search.trim().replace(/\s+/g,' '),proposedCategorySlug=categorySlug(proposedCategoryName);
  const canCreateCategory=showCategoryResults&&resultsMatchInput&&!choices.length&&!exactCategory&&Boolean(proposedCategoryName)&&proposedCategoryName.length<=120&&Boolean(proposedCategorySlug);
  useEffect(()=>{
    if(!showCategoryResults||!categories.ready||!exactCategory||form.categoryId===exactCategory.id||!categories.canEdit())return;
    setForm(value=>({...value,categoryId:exactCategory.id,categoryName:exactCategory.name}));
    setCategoryError(false);
    setShowCategoryResults(false);
  },[showCategoryResults,categories.ready,exactCategory?.id,form.categoryId]);
  const change = field => event => {if (canEdit()&&!busyRef.current) setForm(s => ({...s, [field]: event.target.value}));};
  const changePrice=event=>{if(canEdit()&&!busyRef.current)setForm(value=>({...value,price:parsePriceInput(event.target.value)}));};
  const clearCategory=()=>{if(editable())setForm(value=>({...value,categoryId:'',categoryName:''}));};
  const chooseCategory=(item,toggle=false)=>{if(editable()&&item?.businessId===businessId&&choices.some(row=>row.id===item.id)){setForm(value=>toggle&&value.categoryId===item.id?{...value,categoryId:'',categoryName:''}:{...value,categoryId:item.id,categoryName:item.name});setCategoryError(false);setShowCategoryResults(false);}};
  const searchCategories=event=>{event.preventDefault();if(!editable())return;const text=search.trim();setShowCategoryResults(true);if(query.page===1&&query.search===text)void categories.reload();else setQuery({page:1,search:text});};
  const createAndChooseCategory=async()=>{
    if(!canCreateCategory||!editable())return;
    let selected;
    const body={name:proposedCategoryName,slug:proposedCategorySlug};
    const ok=await categories.mutate(async()=>{
      try {selected=await categoriesApi.create(businessId,body);}
      catch(error){
        if(error?.status!==409)throw error;
        const result=await categoriesApi.list(businessId,{page:1,limit:20,search:body.name});
        selected=findExactCategory(result?.items,body.name);
        if(!selected)throw error;
      }
      if(!selected?.id||selected.businessId!==businessId)throw new Error('Danh mục vừa tạo không thuộc doanh nghiệp đang chọn.');
      return selected;
    },'Đã tạo và chọn danh mục');
    if(ok&&selected&&categories.isCurrent()){
      setForm(value=>({...value,categoryId:selected.id,categoryName:selected.name}));
      setCategoryError(false);
      setShowCategoryResults(false);
    }
  };
  const save = event => {event.preventDefault(); if (busyRef.current || saveDisabled || !canEdit() || !categories.isCurrent()) return;if(!form.categoryId){setCategoryError(true);categoryInput.current?.focus();return;}try {const body = servicePayload(form);setCategoryError(false); setValidation(''); void onSave(body);} catch (problem) {setValidation(problem.message);}};
  return <Dialog open className="bb-service-editor" title={service ? 'Chỉnh sửa dịch vụ' : 'Thêm dịch vụ'} description={branchName} size="lg" onClose={() => {if (!busyRef.current && canEdit()) onClose();}} footer={<><Button variant="secondary" disabled={busy} onClick={() => {if (!busyRef.current && canEdit()) onClose();}}>Hủy</Button><Button type="submit" form="branch-service-form" disabled={saveDisabled} loading={busy}>{service ? 'Lưu thay đổi' : 'Thêm dịch vụ'}</Button></>}>
    <form id="branch-service-form" onSubmit={save} className="bb-service-editor__form grid min-w-0 gap-4 sm:grid-cols-2">
      <Field label="Tên dịch vụ" required className="sm:col-span-2"><Input required maxLength={160} disabled={busy} value={form.name} onChange={change('name')} placeholder="Tên dịch vụ cung cấp tại chi nhánh"/></Field>
      <Field label="Mô tả" className="sm:col-span-2"><Textarea rows={3} maxLength={4000} disabled={busy} value={form.description} onChange={change('description')} placeholder="Giới thiệu ngắn về dịch vụ (không bắt buộc)"/></Field>
      <Field label="Giá cơ sở (VNĐ)" required hint="Dấu chấm phân tách hàng nghìn; dùng dấu phẩy cho phần thập phân (ví dụ: 150.000,50)."><Input required inputMode="decimal" disabled={busy} value={formatPriceInput(form.price)} onChange={changePrice} placeholder="Ví dụ: 150.000"/></Field>
      <Field label="Thời lượng cơ sở (phút)" required><Input required type="number" min="1" max="2147483647" step="1" disabled={busy} value={form.durationMinutes} onChange={change('durationMinutes')}/></Field>
      <section className="bb-service-editor__category sm:col-span-2">
        <label className="bb-service-editor__category-label" htmlFor={categoryId}>Danh mục dịch vụ <span aria-hidden="true">*</span></label>
        <div className="bb-category-search">
          <div className="bb-category-search__form">
            <Input ref={categoryInput} id={categoryId} aria-describedby={`${categoryId}-selection`} aria-invalid={categoryError} placeholder="Tìm tên hoặc mã danh mục…" maxLength={120} disabled={busy||!categories.allowed} value={search} onKeyDown={event=>{if(event.key==='Enter'&&!event.nativeEvent.isComposing)searchCategories(event);}} onChange={event => {if (canEdit()&&!busyRef.current) setSearch(event.target.value);}}/>
            <Button className="bb-category-search__submit" variant="secondary" type="button" onClick={searchCategories} disabled={busy||!categories.allowed} aria-disabled={locked} aria-busy={categories.loading}>
              {categories.loading?<LoaderCircle size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />:<Search size={16} aria-hidden="true" />}
              Tìm
            </Button>
            <Button className={!search&&!query.search&&!showCategoryResults?'invisible':''} aria-hidden={!search&&!query.search&&!showCategoryResults} aria-label="Xóa tìm kiếm" title="Xóa tìm kiếm" size="icon" variant="ghost" disabled={busy||!categories.allowed} aria-disabled={locked} onClick={()=>{if(editable()){setSearch('');setQuery({page:1,search:''});setShowCategoryResults(false);}}}><X size={17} aria-hidden="true" /></Button>
          </div>
          <section className="bb-category-search__results" aria-label="Kết quả tìm danh mục" aria-busy={categories.loading}>
            <div className="bb-category-search__heading">
              <p className="bb-category-search__summary">{displayedCategories?`${displayedCategories.total??0} danh mục${(displayedCategories.total??0)>(displayedCategories.limit??20)||displayedQuery.page>1?` · Trang ${displayedQuery.page}`:''}`:'Danh sách danh mục'}</p>
              <span role="status" className={categories.loading?'bb-category-search__progress':'bb-category-search__progress invisible'}>Đang tìm…</span>
            </div>
            {categories.error?<div className="bb-category-search__message"><p role="alert">{categories.error}</p><Button size="sm" variant="secondary" onClick={categories.reload}>Thử lại</Button></div>:choices.length||canCreateCategory?<div className="bb-category-search__items bb-scrollbar">
              {canCreateCategory&&<button type="button" disabled={locked} onClick={createAndChooseCategory} className="bb-category-search__option bb-category-search__create">
                <span className="bb-category-search__icon"><Plus size={18} aria-hidden="true" /></span>
                <span className="bb-category-search__name"><strong>Tạo danh mục “{proposedCategoryName}”</strong><span>Mã tự tạo: {proposedCategorySlug}</span></span>
                <span className="bb-category-search__check" aria-hidden="true">Tạo mới</span>
              </button>}
              {choices.map(item=><button key={item.id} type="button" aria-label={`${form.categoryId===item.id?'Bỏ chọn':'Chọn'} danh mục ${item.name}`} aria-pressed={form.categoryId===item.id} disabled={busy||!categories.allowed} aria-disabled={locked} onClick={()=>chooseCategory(item,true)} className="bb-category-search__option">
                <span className="bb-category-search__icon"><Folder size={18} aria-hidden="true" /></span>
                <span className="bb-category-search__name"><strong>{item.name}</strong><span>{item.slug}</span></span>
                <span className="bb-category-search__check" aria-hidden="true"><X size={13} strokeWidth={2.5} className={form.categoryId===item.id?'':'invisible'} />{form.categoryId===item.id?'Bỏ chọn':'Chọn'}</span>
              </button>)}
            </div>:<p className="bb-category-search__message">{displayedCategories?'Không tìm thấy danh mục phù hợp. Thử tên hoặc mã khác.':'Đang tải danh mục…'}</p>}
          </section>
        </div>
        <div className="bb-category-search__selection"><Check size={14} aria-hidden="true" className={chosen?'':'hidden'} /><p id={`${categoryId}-selection`} role={categoryError?'alert':'status'}>{categoryError?<span className="text-[var(--bb-danger)]">Vui lòng chọn danh mục cho dịch vụ.</span>:chosen?<>Danh mục đã chọn: <strong>{chosen.name}</strong></>:<span className="text-[var(--bb-muted)]">Chọn một danh mục cho dịch vụ.</span>}</p>{chosen&&<button type="button" className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded hover:bg-[var(--bb-brand-soft)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--bb-brand)]" aria-label="Bỏ chọn danh mục" title="Bỏ chọn danh mục" disabled={locked} onClick={clearCategory}><X size={14} aria-hidden="true" /></button>}</div>
        {categories.mutationError&&<p role="alert" className="mb-2 text-sm text-[var(--bb-danger)]">{categories.mutationError}</p>}
        {((displayedCategories?.total??0)>(displayedCategories?.limit??20)||query.page>1)&&<div className="flex gap-2"><Button size="sm" variant="ghost" disabled={locked || query.page <= 1} onClick={() => {if (editable() && query.page > 1) setQuery(s => ({...s, page: s.page - 1}));}}>Danh mục trước</Button><Button size="sm" variant="ghost" disabled={locked || query.page * (displayedCategories?.limit??20) >= (displayedCategories?.total??0)} onClick={() => {if (editable() && query.page * displayedCategories.limit < displayedCategories.total) setQuery(s => ({...s, page: s.page + 1}));}}>Danh mục sau</Button></div>}
      </section>
      <Field label="Trạng thái"><Select disabled={busy} value={form.status} onChange={change('status')}><option value="ACTIVE">Hoạt động</option><option value="INACTIVE">Tạm ngưng</option></Select></Field>
      <Field label="Nhận lịch mới"><Select disabled={busy} value={String(form.isBookable)} onChange={event => {if (canEdit()&&!busyRef.current && ['true', 'false'].includes(event.target.value)) setForm(s => ({...s, isBookable: event.target.value === 'true'}));}}><option value="true">Cho phép nhận lịch</option><option value="false">Ngừng nhận lịch mới</option></Select></Field>
      {validation && <p role="alert" className="text-sm text-[var(--bb-danger)] sm:col-span-2">{validation}</p>}{error && <p role="alert" className="text-sm text-[var(--bb-danger)] sm:col-span-2">{error}</p>}
    </form>
  </Dialog>;
}
