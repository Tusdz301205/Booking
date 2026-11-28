import StableSurface from '../ui/StableSurface';
import React, {useEffect, useRef, useState} from 'react';
import {ArrowDown, ArrowUp, X} from 'lucide-react';
import {servicesApi, variantsApi} from '../../api/apiClient';
import {useCatalogResource} from '../../hooks/useCatalogResource';
import {formatCatalogPrice} from './ServiceEditor';
import {Button, ErrorState, Field, Input, Select, Skeleton} from '../ui';

export default function ComboMemberRow({businessId, branchId, member, index, count, busy, canEdit, onChange, onMove, onRemove, onMetadata}) {
  const [page, setPage] = useState(1), metadata = useRef(onMetadata);metadata.current = onMetadata;
  const resource = useCatalogResource({businessId, branchId, serviceId: member.serviceId, disabled: busy, resourceKey: String(page), read: async () => {
    const [service, variants] = await Promise.all([servicesApi.getById(member.serviceId), variantsApi.list(member.serviceId, {page})]);
    return {service, variants};
  }});
  const locked = busy || !resource.ready, editable = () => canEdit() && resource.canEdit();
  useEffect(() => {
    if (resource.ready) {
      const variant = resource.value.variants.items.find(item => item.id === member.variantId);
      metadata.current(resource.value.service, variant ?? null, !member.variantId || Boolean(variant));
    }
    else metadata.current(null, null, false);
  }, [resource.value, resource.ready, member.variantId]);
  const name = resource.value?.service?.name ?? member.service?.name ?? 'Dịch vụ cần kiểm tra', choices = resource.value?.variants.items ?? [], selected = member.variant, variantTotal = resource.value?.variants.total ?? 0;
  return <StableSurface as="li" className="bb-combo-member"><div className="bb-combo-member__main"><span className="bb-combo-member__order" aria-label={`Thứ tự ${index + 1}`}>{index + 1}</span>
    <div className="min-w-0 flex-1"><strong className="block truncate">{name}</strong><span className="text-xs text-[var(--bb-muted)]">{member.variantId && selected ? selected.name : 'Giá và thời lượng cơ sở'} · {formatCatalogPrice((member.variantId ? selected : resource.value?.service ?? member.service)?.price)} · {(member.variantId ? selected : resource.value?.service ?? member.service)?.durationMinutes ?? '—'} phút</span></div>
    <Field label="Số lượt" className="bb-combo-member__quantity"><Input aria-label={`Số lượt ${name}`} type="number" min="1" max="100" step="1" disabled={locked} value={member.quantity} onChange={event => {if (editable()) onChange({quantity: event.target.value});}}/></Field>
    <div className="bb-combo-member__actions">{count > 1&&<><Button size="sm" variant="ghost" title="Đưa lên" disabled={busy || index === 0} aria-label={`Đưa ${name} lên`} onClick={() => {if (canEdit()) onMove(-1);}}><ArrowUp size={15}/></Button><Button size="sm" variant="ghost" title="Đưa xuống" disabled={busy || index === count - 1} aria-label={`Đưa ${name} xuống`} onClick={() => {if (canEdit()) onMove(1);}}><ArrowDown size={15}/></Button></>}<Button size="sm" variant="ghost" title="Gỡ khỏi combo" disabled={busy} aria-label={`Gỡ ${name}`} onClick={() => {if (canEdit()) onRemove();}}><X size={15}/></Button></div></div>
    <div className="bb-combo-member__option">{resource.error ? <ErrorState message={resource.error} onRetry={resource.reload}/> : resource.loading ? <Skeleton rows={1}/> : variantTotal > 0 || member.variantId ? <><Field label="Lựa chọn giá và thời lượng"><Select aria-label={`Lựa chọn giá và thời lượng ${name}`} disabled={locked} value={member.variantId ?? ''} onChange={event => {if (!editable()) return;const option = choices.find(item => item.id === event.target.value);if (!event.target.value) onChange({variantId: '', variant: null});else if (option) onChange({variantId: option.id, variant: option});}}><option value="">Dùng giá và thời lượng cơ sở</option>{member.variantId && selected && !choices.some(item => item.id === member.variantId) && <option value={member.variantId}>{selected.name} · đang dùng</option>}{choices.map(item => <option key={item.id} value={item.id}>{item.name}{!item.active ? ' · Tạm ngưng' : ''}</option>)}</Select></Field>{variantTotal > (resource.value?.variants.limit ?? 20)&&<div className="bb-combo-member__pagination"><span>{variantTotal} lựa chọn · Trang {page}</span><Button size="sm" variant="ghost" disabled={locked || page <= 1} onClick={() => {if (editable() && page > 1) setPage(p => p - 1);}}>Trang trước</Button><Button size="sm" variant="ghost" disabled={locked || page * resource.value.variants.limit >= variantTotal} onClick={() => {if (editable() && page * resource.value.variants.limit < variantTotal) setPage(p => p + 1);}}>Trang sau</Button></div>}</>:<p className="bb-combo-member__base-note">Dịch vụ này không có lựa chọn khác. Combo sẽ dùng giá và thời lượng cơ sở.</p>}</div>
    {resource.ready && member.variantId && !choices.some(item => item.id === member.variantId) && <p role="status" className="text-sm text-[var(--bb-muted)]">Lựa chọn đang dùng chưa được xác minh. Mở trang chứa lựa chọn để kiểm tra, hoặc chuyển về giá cơ sở trước khi lưu.</p>}
  </StableSurface>;
}
