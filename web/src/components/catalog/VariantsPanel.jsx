import StableSurface from '../ui/StableSurface';
import React, {useState} from 'react';
import {Clock3, Pause, Pencil, Play, Plus, Trash2} from 'lucide-react';
import {variantsApi} from '../../api/apiClient';
import {useCatalogResource} from '../../hooks/useCatalogResource';
import {formatCatalogPrice} from './ServiceEditor';
import {Badge, Button, Dialog, EmptyState, ErrorState, Field, Input, Select, Skeleton} from '../ui';

export function variantPayload(form) {
  const code = form.code.trim(), name = form.name.trim(), price = form.price.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(code)) throw new Error('Mã lựa chọn từ 1 đến 64 ký tự, dùng chữ không dấu, số, gạch ngang hoặc gạch dưới.');
  if (!name || name.length > 160) throw new Error('Tên lựa chọn từ 1 đến 160 ký tự.');
  if (!/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/.test(price)) throw new Error('Giá từ 0 đến 999999999999.99, tối đa hai chữ số thập phân, dùng dấu chấm.');
  if (!/^\d+$/.test(form.durationMinutes) || Number(form.durationMinutes) < 1 || Number(form.durationMinutes) > 2147483647) throw new Error('Thời lượng là số nguyên từ 1 đến 2147483647 phút.');
  if (typeof form.active !== 'boolean') throw new Error('Chọn trạng thái lựa chọn.');
  return {code, name, price, durationMinutes: Number(form.durationMinutes), active: form.active};
}

export default function VariantsPanel({businessId, branchId, serviceId, disabled = false, onBusyChange}) {
  const [page, setPage] = useState(1), [draft, setDraft] = useState(null), [removing, setRemoving] = useState(null), [validation, setValidation] = useState('');
  const resource = useCatalogResource({businessId, branchId, serviceId, disabled, resourceKey: String(page), read: () => variantsApi.list(serviceId, {page})});
  const form = draft?.key === resource.key ? draft : null, target = removing?.key === resource.key ? removing.item : null, locked = disabled || resource.busy || !resource.ready;
  const run = async (operation, message) => {if (!resource.canEdit()) return false;onBusyChange?.(true);try {return await resource.mutate(operation, message);} finally {onBusyChange?.(false);}};
  const edit = item => {if (resource.canEdit()) {resource.clearMutationError();setValidation('');setDraft({key: resource.key, id: item?.id, code: item?.code ?? '', name: item?.name ?? '', price: item?.price ?? '', durationMinutes: String(item?.durationMinutes ?? ''), active: item?.active ?? true});}};
  const save = async event => {
    event.preventDefault(); if (!form || !resource.canEdit()) return;
    let body;try {body = variantPayload(form);setValidation('');} catch (error) {setValidation(error.message);return;}
    if (await run(() => form.id ? variantsApi.update(serviceId, form.id, body) : variantsApi.create(serviceId, body), 'Đã lưu lựa chọn dịch vụ')) setDraft(null);
  };
  const remove = async () => {if (target && await run(() => variantsApi.remove(serviceId, target.id), 'Đã xóa lựa chọn; lịch sử đặt lịch được giữ nguyên')) setRemoving(null);};
  const change = field => event => {if (resource.canEdit()) setDraft(s => ({...s, [field]: event.target.value}));};
  return <StableSurface as="section" className="bb-service-variants"><div className="bb-service-variants__header"><div><h3>Lựa chọn dịch vụ {resource.ready&&<span>{resource.value.total}</span>}</h3><p>Thêm mức giá hoặc thời lượng cho từng nhu cầu.</p></div>{!form&&<Button size="sm" variant="secondary" disabled={locked} onClick={()=>edit(null)}><Plus size={14} aria-hidden="true"/>Thêm lựa chọn</Button>}</div>
    {!resource.allowed ? <EmptyState title="Bạn không có quyền quản lý lựa chọn"/> : resource.error ? <ErrorState message={resource.error} onRetry={resource.reload}/> : resource.loading ? <Skeleton rows={2}/> : <>
      {!form && <>{resource.value.items.length ? <ul className="bb-service-variants__list">{resource.value.items.map(item => <li key={item.id} className="bb-service-variants__item"><div className="bb-service-variants__name"><strong>{item.name}</strong>{!item.active&&<Badge>Tạm ngưng</Badge>}</div><div className="bb-service-variants__values"><strong>{formatCatalogPrice(item.price)}</strong><span><Clock3 size={14} aria-hidden="true"/>{item.durationMinutes} phút</span></div><div className="bb-service-variants__actions"><Button size="sm" variant="secondary" aria-label="Sửa lựa chọn" disabled={locked} onClick={() => edit(item)}><Pencil size={13} aria-hidden="true"/>Sửa</Button><Button size="sm" variant="secondary" aria-label={item.active?'Tạm ngưng lựa chọn':'Kích hoạt lựa chọn'} disabled={locked} onClick={() => {void run(() => variantsApi.update(serviceId, item.id, {active: !item.active}), 'Đã cập nhật lựa chọn');}}>{item.active?<Pause size={13} aria-hidden="true"/>:<Play size={13} aria-hidden="true"/>}{item.active?'Tạm ngưng':'Kích hoạt'}</Button><Button size="sm" variant="ghost" className="bb-service-variants__delete" aria-label="Xóa lựa chọn" disabled={locked} onClick={() => {if (resource.canEdit()) {resource.clearMutationError();setRemoving({key: resource.key, item});}}}><Trash2 size={13} aria-hidden="true"/>Xóa</Button></div></li>)}</ul> : <p className="bb-service-variants__empty">Chưa có lựa chọn riêng. Dịch vụ đang dùng giá và thời lượng cơ sở.</p>}</>}
      {form && <form onSubmit={save} noValidate className="bb-service-variants__form space-y-4"><h4>{form.id?'Chỉnh sửa lựa chọn':'Thêm lựa chọn mới'}</h4><fieldset disabled={locked} className="grid min-w-0 gap-3 sm:grid-cols-2">
        <Field label="Tên lựa chọn" required className="min-w-0 sm:col-span-2" hint="Ghi mốc khách tự xác định được: tóc chạm vai, móng nối 1–3 mm hoặc massage 60 phút. Tránh chỉ ghi dài/vừa/ngắn."><Input autoFocus required maxLength={160} disabled={locked} value={form.name} onChange={change('name')} placeholder="Ví dụ: Tóc chạm vai hoặc ngắn hơn"/></Field>
        <Field label="Mã lựa chọn" required className="min-w-0 sm:col-span-2" hint="Mỗi mã chỉ dùng cho một lựa chọn, kể cả khi đã xóa."><Input required maxLength={64} disabled={locked} value={form.code} onChange={change('code')} placeholder="Ví dụ: TOC-DAI"/></Field>
        <Field label="Giá (đ)" required className="min-w-0"><Input required inputMode="decimal" disabled={locked} value={form.price} onChange={change('price')}/></Field>
        <Field label="Thời lượng (phút)" required className="min-w-0"><Input required type="number" min="1" max="2147483647" step="1" disabled={locked} value={form.durationMinutes} onChange={change('durationMinutes')}/></Field>
        <Field label="Trạng thái lựa chọn" className="sm:col-span-2"><Select disabled={locked} value={String(form.active)} onChange={event => {if (resource.canEdit() && ['true', 'false'].includes(event.target.value)) setDraft(s => ({...s, active: event.target.value === 'true'}));}}><option value="true">Hoạt động</option><option value="false">Tạm ngưng</option></Select></Field>
      </fieldset>{validation && <p role="alert" className="text-sm text-[var(--bb-danger)]">{validation}</p>}<div className="flex flex-wrap gap-2"><Button type="submit" loading={resource.busy} disabled={locked}>Lưu lựa chọn</Button><Button variant="ghost" disabled={locked} onClick={() => {if (resource.canEdit()) {resource.clearMutationError();setDraft(null);setValidation('');}}}>Hủy lựa chọn</Button></div></form>}
      {resource.mutationError && <p role="alert" className="text-sm text-[var(--bb-danger)]">{resource.mutationError}</p>}
      {(resource.value.total>resource.value.limit||page>1)&&<div className="bb-service-variants__pagination"><span>Trang {page}</span><Button size="sm" variant="ghost" disabled={locked || Boolean(form) || page <= 1} onClick={() => {if (resource.canEdit() && !form && page > 1) setPage(p => p - 1);}}>Trang lựa chọn trước</Button><Button size="sm" variant="ghost" disabled={locked || Boolean(form) || page * resource.value.limit >= resource.value.total} onClick={() => {if (resource.canEdit() && !form && page * resource.value.limit < resource.value.total) setPage(p => p + 1);}}>Trang lựa chọn sau</Button></div>}
    </>}
    <Dialog open={Boolean(target) && resource.ready} onClose={() => {if (resource.canEdit()) setRemoving(null);}} title="Xóa lựa chọn dịch vụ?" description={resource.ready ? target?.name : ''} footer={<><Button variant="secondary" disabled={locked} onClick={() => {if (resource.canEdit()) setRemoving(null);}}>Giữ lại</Button><Button variant="danger" loading={resource.busy} disabled={locked} onClick={remove}>Xác nhận xóa lựa chọn</Button></>}><p className="text-sm leading-6 text-[var(--bb-muted)]">Lựa chọn sẽ ngừng nhận lịch mới. Lịch hẹn đã đặt và thông tin giá, thời lượng đã chốt được giữ nguyên.</p>{resource.mutationError && <p role="alert" className="mt-3 text-sm text-[var(--bb-danger)]">{resource.mutationError}</p>}</Dialog>
  </StableSurface>;
}
