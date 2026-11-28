import React, {useRef, useState} from 'react';
import {Search, Check} from 'lucide-react';
import '../../styles/promotion-targets.css';
import {branchesApi, combosApi, servicesApi} from '../../api/apiClient';
import {usePromotionResource} from '../../hooks/usePromotionResource';
import BranchCatalogPicker from '../catalog/BranchCatalogPicker';
import {Button, ErrorState, Input, Skeleton} from '../ui';

export function TargetCandidates({businessId, branchId, kind, value, busy, canEdit, onToggle}) {
  const service = kind === 'service', label = service ? 'dịch vụ' : 'combo', key = service ? 'serviceIds' : 'comboIds';
  const [query, setQuery] = useState({page: 1, search: ''}), [search, setSearch] = useState('');
  const resource = usePromotionResource({businessId, branchId, disabled: busy, resourceKey: JSON.stringify([kind, query]), read: () => (service ? servicesApi : combosApi).list(branchId, query)});
  const locked = busy || !resource.ready, editable = () => canEdit() && resource.canEdit(), count = value.serviceIds.length + value.comboIds.length;
  const filter = () => {if (!editable()) return;const text = search.trim();if (query.page === 1 && query.search === text) void resource.reload();else setQuery({page: 1, search: text});};
  return <fieldset className="bb-target-candidates"><legend>{service ? 'Chọn dịch vụ' : 'Chọn combo'}</legend>
    <div className="bb-target-candidates__search"><div><Search size={16} aria-hidden="true"/><Input aria-label={`Tìm ${label} áp dụng`} placeholder={`Nhập tên ${label}…`} maxLength={160} disabled={locked} value={search} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();filter();}}} onChange={event => {if (editable()) setSearch(event.target.value);}}/></div><Button size="sm" variant="secondary" disabled={locked} onClick={filter}>Tìm kiếm</Button></div>
    {resource.error ? <ErrorState message={resource.error} onRetry={resource.reload}/> : resource.loading ? <Skeleton rows={2}/> : <><div className="bb-target-candidates__list">{resource.value.items.length ? resource.value.items.map(item => <label key={item.id} className={'bb-target-candidate'+(value[key].includes(item.id)?' is-selected':'')}><input type="checkbox" disabled={locked || !value[key].includes(item.id) && count >= 100} checked={value[key].includes(item.id)} onChange={() => {if (editable() && item.branchId === branchId) onToggle(key, item);}}/><span>{item.name}</span>{value[key].includes(item.id)&&<small><Check size={13} aria-hidden="true"/>Đã chọn</small>}</label>) : <p className="bb-target-empty">Không có {label} phù hợp. Thử tìm với tên khác.</p>}</div><div className="bb-target-candidates__pagination"><span>{resource.value.total} {label} · Trang {query.page}</span>{resource.value.total>resource.value.limit&&<div><Button size="sm" variant="ghost" disabled={locked || query.page <= 1} onClick={() => {if (editable() && query.page > 1) setQuery(s => ({...s, page: s.page - 1}));}}>{service ? 'Dịch vụ trước' : 'Combo trước'}</Button><Button size="sm" variant="ghost" disabled={locked || query.page * resource.value.limit >= resource.value.total} onClick={() => {if (editable() && query.page * resource.value.limit < resource.value.total) setQuery(s => ({...s, page: s.page + 1}));}}>{service ? 'Dịch vụ sau' : 'Combo sau'}</Button></div>}</div></>}
  </fieldset>;
}

// Resolve saved selections independently of the current catalog page. Names are only
// exposed after both the target identity and its owning branch have been checked.
export function PromotionSelectedTargets({businessId, branchId, value, busy=false, canEdit, onRemove}) {
  const targets=['serviceIds','comboIds'].flatMap(key=>value[key].map(id=>({key,id}))), selectionKey=JSON.stringify(targets);
  const run=useRef(0);
  const resource=usePromotionResource({businessId,branchId,disabled:busy,resourceKey:selectionKey,read:async()=>{
    const token=++run.current,current=()=>token===run.current&&resource.isCurrent(),branches=new Map(),items=[];
    const ownsBranch=async id=>{
      if(!current())return false;
      if(!branches.has(id))branches.set(id,branchesApi.getById(id));
      const row=await branches.get(id);
      return current()&&row.id===id&&row.businessId===businessId;
    };
    // Keep reads bounded, and stop dependent requests as soon as ownership changes.
    for(let offset=0;offset<targets.length;offset+=6){
      if(!current())return {items:[]};
      const batch=await Promise.all(targets.slice(offset,offset+6).map(async target=>{
        if(!current())return null;
        try{
          const row=await(target.key==='serviceIds'?servicesApi:combosApi).getById(target.id);
          if(!current())return null;
          if(row.id!==target.id||!row.branchId||branchId&&row.branchId!==branchId||typeof row.name!=='string'||!row.name.trim())return {...target,status:'unavailable'};
          const owned=await ownsBranch(row.branchId);
          if(!current())return null;
          return owned?{...target,name:row.name,status:'resolved'}:{...target,status:'unavailable'};
        }catch(error){
          if(!current())return null;
          return {...target,status:[403,404].includes(error.status)?'unavailable':'retry'};
        }
      }));
      if(!current())return {items:[]};
      items.push(...batch.filter(Boolean));
    }
    return {items};
  }});
  if(!targets.length)return <p className="text-sm text-[var(--bb-muted)]">Chưa chọn dịch vụ hoặc combo.</p>;
  return <div className="space-y-2"><ul className="flex max-h-40 flex-wrap gap-2 overflow-y-auto">{targets.map((target,index)=>{
    const row=resource.ready?resource.value.items.find(item=>item.key===target.key&&item.id===target.id):null,label=target.key==='serviceIds'?'Dịch vụ':'Combo',name=row?.name||(resource.loading?'Đang tải tên…':row?.status==='unavailable'?'Không còn khả dụng':'Chưa tải được tên');
    return <li key={target.key+target.id} className="flex min-w-0 items-center gap-2 rounded-lg border border-[var(--bb-border)] px-3 py-2 text-sm"><span className="break-words">{label} · {name}</span>{onRemove&&<Button size="sm" variant="ghost" disabled={busy||!resource.ready} aria-label={`Gỡ ${label.toLowerCase()} ${row?.name||index+1}`} onClick={()=>{if(!busy&&canEdit?.()&&resource.canEdit())onRemove(target.key,target.id);}}>Gỡ</Button>}</li>;
  })}</ul>{(resource.error||resource.ready&&resource.value.items.some(item=>item.status==='retry'))&&<p role="status" className="text-xs text-[var(--bb-muted)]">Chưa tải được tên dịch vụ. <Button size="sm" variant="ghost" disabled={busy} onClick={resource.reload}>Tải lại tên</Button></p>}</div>;
}

export default function PromotionTargets({businessId, branchId, value, busy = false, canEdit, onChange}) {
  const [branch, setBranch] = useState(null), [kind,setKind]=useState('service'), live = useRef({value, busy, canEdit});live.current = {value, busy, canEdit};
  const editable = () => !live.current.busy && live.current.canEdit(), candidateBranchId = branchId || branch?.id;
  const scope=JSON.stringify([businessId,candidateBranchId]),scopeRef=useRef(scope);scopeRef.current=scope;
  const toggle = (key, item) => {
    if (!editable() || scopeRef.current!==scope || item.branchId !== candidateBranchId) return;
    const current = live.current.value, selected = current[key].includes(item.id);
    if (current.targetMode !== 'SELECTED' || !selected && current.serviceIds.length + current.comboIds.length >= 100) return;
    onChange({...current, [key]: selected ? current[key].filter(id => id !== item.id) : [...current[key], item.id]});
  };
  const count=value.serviceIds.length+value.comboIds.length;
  return <div className="bb-promotion-targets sm:col-span-2">
    <fieldset className="bb-target-mode"><legend>Phạm vi áp dụng</legend><div>{[['ALL','Tất cả dịch vụ và combo','Áp dụng cho toàn bộ danh mục trong phạm vi khuyến mãi.'],['SELECTED','Chọn dịch vụ và combo cụ thể','Chỉ áp dụng cho những mục bạn chọn bên dưới.']].map(([mode,label,description])=><label key={mode} className={value.targetMode===mode?'is-selected':''}><input type="radio" name="promotion-target-mode" value={mode} checked={value.targetMode===mode} disabled={busy} onChange={()=>{if(editable()&&scopeRef.current===scope&&live.current.value.targetMode!==mode)onChange({targetMode:mode,serviceIds:[],comboIds:[]});}}/><span><strong>{label}</strong><small>{description}</small></span></label>)}</div></fieldset>
    {value.targetMode === 'SELECTED' && <>
      {!branchId && <BranchCatalogPicker businessId={businessId} permission="promotion.manage" label="Chi nhánh có dịch vụ" selected={branch} disabled={busy} onChange={item => {if (editable() && scopeRef.current===scope && item.businessId === businessId) setBranch(item);}}/>}
      <div className="bb-target-selection"><header><strong>Đã chọn {count}/100</strong><span>{value.serviceIds.length} dịch vụ · {value.comboIds.length} combo</span></header>{count?<details><summary>Xem và gỡ mục đã chọn</summary><PromotionSelectedTargets businessId={businessId} branchId={branchId} value={value} busy={busy} canEdit={editable} onRemove={(key,id)=>{if(editable()&&scopeRef.current===scope)onChange({...live.current.value,[key]:live.current.value[key].filter(item=>item!==id)});}}/></details>:<p>Chọn ít nhất một dịch vụ hoặc combo trong danh sách bên dưới.</p>}</div>
      {candidateBranchId ? <><div role="group" aria-label="Loại dịch vụ áp dụng" className="bb-target-tabs">{[['service','Dịch vụ'],['combo','Combo']].map(([next,label])=><Button key={next} size="sm" variant="ghost" aria-pressed={kind===next} disabled={busy} onClick={()=>{if(editable()&&scopeRef.current===scope)setKind(next);}}>{label}</Button>)}</div><TargetCandidates key={candidateBranchId+kind} businessId={businessId} branchId={candidateBranchId} kind={kind} value={value} busy={busy} canEdit={editable} onToggle={toggle}/></> : <p className="text-sm text-[var(--bb-muted)]">Chọn chi nhánh để xem dịch vụ và combo.</p>}
    </>}
  </div>;
}
