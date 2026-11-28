import StableSurface from '../ui/StableSurface';
import React, {useEffect,useRef,useState} from 'react';
import {branchesApi} from '../../api/apiClient';
import {useAuthStore} from '../../store/authStore';
import {activeScopes} from '../../utils/authScope';
import {useBookingResource} from '../../hooks/useBookingResource';
import BranchCatalogPicker from '../catalog/BranchCatalogPicker';
import {Button, ErrorState, Field, Select, Skeleton} from '../ui';

export function ReceptionistBranches({businessId, selected, onChange, disabled = false}) {
  const user = useAuthStore(s => s.user), ids = [...new Set(activeScopes(user).filter(item => item.code === 'RECEPTIONIST' && item.businessId === businessId).map(item => item.branchId))].sort(), signature = JSON.stringify(ids);
  const [query, setQuery] = useState({signature: null, page: 1}), page = query.signature === signature ? query.page : 1, setPage = next => setQuery({signature, page: next(page)}), branchId = ids[(page - 1) * 20];
  const resource = useBookingResource({businessId, branchId, disabled, resourceKey: signature + page, read: async () => {
    const pageIds = ids.slice((page - 1) * 20, page * 20), items = await Promise.all(pageIds.map(id => branchesApi.getById(id)));
    if (items.some((item, index) => item.businessId !== businessId || item.id !== pageIds[index] || !useAuthStore.getState().can('booking.read', {businessId, branchId: item.id}))) throw new Error('Chi nhánh không thuộc phạm vi được phân quyền.');
    return {items, total: ids.length};
  }});
  const auto=useRef(null);
  useEffect(()=>{const item=resource.value?.items?.[0];if(resource.ready&&resource.canEdit()&&!disabled&&!selected&&ids.length===1&&item?.businessId===businessId&&auto.current!==resource.key){auto.current=resource.key;onChange(item);}},[resource.ready,resource.key,selected?.id,disabled,businessId,signature]);
  if (!resource.allowed) return <p className="text-sm text-[var(--bb-muted)]">Không có chi nhánh được phân quyền trong doanh nghiệp này.</p>;
  if (resource.error) return <StableSurface><ErrorState message={resource.error} onRetry={resource.reload}/></StableSurface>;
  if (resource.loading) return <StableSurface><Skeleton rows={2}/></StableSurface>;
  const locked = disabled || !resource.ready;
  if(ids.length===1&&resource.value.items[0])return <StableSurface as="div" className="bb-scope-fixed"><span>Chi nhánh</span><strong>{resource.value.items[0].name}</strong></StableSurface>;
  return <StableSurface as="div" className="bb-scope-picker"><Field label="Chi nhánh"><Select disabled={locked} value={selected?.id ?? ''} onChange={event => {if (!resource.canEdit()) return;const item = resource.value.items.find(item => item.id === event.target.value);if (item?.businessId === businessId && useAuthStore.getState().can('booking.read', {businessId, branchId: item.id})) onChange(item);}}><option value="">Chọn chi nhánh</option>{selected && ids.includes(selected.id) && !resource.value.items.some(item => item.id === selected.id) && <option value={selected.id}>{selected.name}</option>}{resource.value.items.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></Field>{ids.length>20&&<><p className="mb-2 text-xs text-[var(--bb-muted)]">{ids.length} chi nhánh được phân quyền · Trang {page}</p><div className="flex gap-2"><Button size="sm" variant="ghost" disabled={locked || page <= 1} onClick={() => {if (resource.canEdit() && page > 1) setPage(p => p - 1);}}>Chi nhánh trước</Button><Button size="sm" variant="ghost" disabled={locked || page * 20 >= ids.length} onClick={() => {if (resource.canEdit() && page * 20 < ids.length) setPage(p => p + 1);}}>Chi nhánh sau</Button></div></>}</StableSurface>;
}
export default function BookingBranchPicker(props) {
  const user = useAuthStore(s => s.user), owner = activeScopes(user).some(item => item.code === 'BUSINESS_OWNER' && item.businessId === props.businessId);
  return owner ? <BranchCatalogPicker {...props} permission="booking.read"/> : <ReceptionistBranches {...props}/>;
}
