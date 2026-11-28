import StableSurface from '../ui/StableSurface';
import React, {useEffect,useRef,useState} from 'react';
import {branchesApi} from '../../api/apiClient';
import {useOwnerResource} from '../../hooks/useOwnerResource';
import {Button, ErrorState, Field, Select, Skeleton} from '../ui';

export default function BranchCatalogPicker({businessId, selected, onChange, disabled = false, permission = 'catalog.manage', allowAll = false, autoSelectSingle = !allowAll, label = 'Chi nhánh'}) {
  const [page, setPage] = useState(1);
  const resource = useOwnerResource({businessId, permission, disabled, resourceKey: String(page), read: () => branchesApi.list(businessId, page, 20)});
  const auto=useRef(null);
  useEffect(()=>{const item=resource.value?.items?.[0];if(autoSelectSingle&&resource.ready&&resource.canEdit()&&!disabled&&!selected&&page===1&&resource.value.total===1&&resource.value.items.length===1&&item?.businessId===businessId&&auto.current!==resource.key){auto.current=resource.key;onChange(item);}},[resource.ready,resource.key,selected?.id,page,disabled,businessId,autoSelectSingle]);
  if (!resource.allowed) return null;
  if (resource.error) return <StableSurface><ErrorState message={resource.error} onRetry={resource.reload}/></StableSurface>;
  if (resource.loading) return <StableSurface><Skeleton rows={2}/></StableSurface>;
  const locked = disabled || resource.busy || !resource.ready, items = resource.value.items;
  if(autoSelectSingle&&resource.value.total===1&&items.length===1&&items[0].businessId===businessId)return <StableSurface as="div" className="bb-scope-fixed"><span>{label}</span><strong>{items[0].name}</strong></StableSurface>;
  return <StableSurface as="div" className="bb-scope-picker"><Field label={label}><Select disabled={locked} value={selected?.id ?? ''} onChange={event => {
    if (!resource.canEdit()) return;
    if (allowAll && event.target.value === '') {onChange(null); return;}
    const branch = items.find(item => item.id === event.target.value);
    if (branch?.businessId === businessId) onChange(branch);
  }}><option value="">{allowAll?'Tất cả chi nhánh':'Chọn chi nhánh'}</option>{selected && !items.some(item => item.id === selected.id) && <option value={selected.id}>{selected.name}</option>}{items.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></Field>
  {(resource.value.total>resource.value.limit||page>1)&&<><p className="mb-2 text-xs text-[var(--bb-muted)]">{resource.value.total} chi nhánh · Trang {page}</p><div className="flex gap-2"><Button size="sm" variant="ghost" disabled={locked || page <= 1} onClick={() => {if (resource.canEdit() && page > 1) setPage(p => p - 1);}}>Chi nhánh trước</Button><Button size="sm" variant="ghost" disabled={locked || page * resource.value.limit >= resource.value.total} onClick={() => {if (resource.canEdit() && page * resource.value.limit < resource.value.total) setPage(p => p + 1);}}>Chi nhánh sau</Button></div></>}</StableSurface>;
}
