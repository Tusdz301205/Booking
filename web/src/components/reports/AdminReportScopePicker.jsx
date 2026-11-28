import StableSurface from '../ui/StableSurface';
import React,{useState} from 'react';
import {Search} from 'lucide-react';
import {adminReportsApi} from '../../api/apiClient';
import {useAdminResource} from '../../hooks/useAdminResource';
import {Button,Field,Input,Select} from '../ui';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export default function AdminReportScopePicker({kind,label,value='',businessId,onChange,isCurrent=()=>true}) {
  const scope=JSON.stringify([kind,value,businessId]);
  const [stored,setStored]=useState({scope,search:'',draft:'',page:1}),[searchOpen,setSearchOpen]=useState(false);
  const query=stored.scope===scope?stored:{scope,search:'',draft:'',page:1};
  if(stored.scope!==scope)setStored(query);
  const resource=useAdminResource({permission:'reports.admin',resourceKey:JSON.stringify([scope,query.search,query.page]),read:async()=>{
    const result=await adminReportsApi.options(kind,{search:query.search,page:query.page,limit:20,...(value?{selectedId:value}:{}),...(businessId?{businessId}:{})});
    const valid=row=>row&&UUID.test(row.id)&&typeof row.name==='string'&&row.name.trim();
    if(result.kind!==kind||result.page!==query.page||result.limit!==20||!Number.isSafeInteger(result.total)||result.total<0||!Array.isArray(result.items)||result.items.length>20||!result.items.every(valid)||new Set(result.items.map(row=>row.id)).size!==result.items.length||result.selected!=null&&(!valid(result.selected)||result.selected.id!==value))throw new Error('Không tải được danh sách phù hợp.');
    return result;
  }});
  const current=()=>isCurrent()&&resource.isCurrent(),ready=()=>current()&&resource.ready;
  const items=resource.ready?resource.value.items:[],selected=resource.ready?resource.value.selected:null;
  const options=selected&&!items.some(row=>row.id===selected.id)?[selected,...items]:items;
  const suffix=kind==='customers'?'KH':kind==='branches'?'CN':'CS';
  const showExtendedSearch=searchOpen||resource.ready&&resource.value.total>resource.value.items.length;
  return <StableSurface as="div" className="min-w-0">
    <Field label={label}>
      <Select value={value} searchable searchPlaceholder={`Tìm ${label.toLowerCase()}`} disabled={!resource.ready} onChange={event=>{const id=event.target.value;if(ready()&&(id===''||options.some(row=>row.id===id)))onChange(id);}}>
        <option value="">Tất cả</option>
        {value&&!selected&&!items.some(row=>row.id===value)&&<option value={value}>{resource.loading?'Đang tải tên…':'Không tìm thấy mục đã chọn'}</option>}
        {options.map(row=><option key={row.id} value={row.id}>{row.name}{options.filter(other=>other.name===row.name).length>1?` · ${suffix}-${row.id.slice(-8).toUpperCase()}`:''}</option>)}
      </Select>
    </Field>
    {showExtendedSearch&&<button type="button" className="mt-1.5 inline-flex min-h-8 items-center gap-1.5 rounded-md px-1 text-xs font-semibold text-[var(--bb-muted)] hover:text-[var(--bb-ink)]" aria-expanded={searchOpen} onClick={()=>setSearchOpen(open=>!open)}><Search size={14} aria-hidden="true"/>{searchOpen?'Thu gọn tìm kiếm':'Tìm kiếm nâng cao'}</button>}
    {searchOpen&&<div className="mt-2 space-y-2"><form className="flex gap-2" onSubmit={event=>{event.preventDefault();if(current())setStored({...query,search:query.draft.trim(),page:1});}}>
      <Input aria-label={`Tìm thêm ${label.toLowerCase()}`} placeholder="Nhập tên cần tìm…" maxLength={120} value={query.draft} onChange={event=>{if(current())setStored({...query,draft:event.target.value});}}/>
      <Button type="submit" variant="secondary" size="sm" disabled={resource.loading}>Tìm</Button>
    </form>
    {resource.error?<p role="alert" className="text-sm text-red-700">{resource.error} <button type="button" onClick={()=>{if(current())void resource.reload();}}>Thử lại</button></p>:resource.ready&&resource.value.total===0?<p className="text-xs text-[var(--bb-muted)]">Không có kết quả phù hợp.</p>:null}
    {resource.ready&&(query.page>1||resource.value.total>20)&&<div className="flex items-center justify-between gap-2 text-xs">
      <Button size="sm" variant="secondary" disabled={query.page<=1} onClick={()=>{if(ready()&&query.page>1)setStored({...query,page:query.page-1});}}>Trước</Button>
      <span>Trang {query.page}</span>
      <Button size="sm" variant="secondary" disabled={query.page>=100000||query.page*20>=resource.value.total} onClick={()=>{if(ready()&&query.page<100000&&query.page*20<resource.value.total)setStored({...query,page:query.page+1});}}>Sau</Button>
    </div>}</div>}
  </StableSurface>;
}
