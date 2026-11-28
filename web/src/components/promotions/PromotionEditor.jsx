import '../../styles/editor-refinement.css';
import React, {useRef, useState} from 'react';
import {Button, Dialog, Field, Input, Select} from '../ui';
import {promotionLocal, promotionMetadata, promotionTargets} from './promotionPayload';
import PromotionTargets from './PromotionTargets';
import PromotionDateTimeField from './PromotionDateTimeField';

export default function PromotionEditor({businessId, branchId, promotion, scopeName, busy = false, canEdit, error, onClose, onSave, children}) {
  const [form, setForm] = useState(() => ({code: promotion?.code ?? '', name: promotion?.name ?? '', type: promotion?.type ?? 'FIXED', value: promotion?.value ?? '', startsAt: promotion ? promotionLocal(promotion.startsAt) : '', endsAt: promotion ? promotionLocal(promotion.endsAt) : '', active: promotion?.active ?? true, autoApply: promotion?.autoApply ?? true}));
  const [validation, setValidation] = useState(''), [targets, setTargets] = useState(() => promotion ? {targetMode:promotion.targets.targetMode,serviceIds:[...promotion.targets.serviceIds],comboIds:[...promotion.targets.comboIds]} : {targetMode: 'ALL', serviceIds: [], comboIds: []}), pending = useRef(busy);pending.current = busy;
  const editable = () => !pending.current && canEdit(), change = field => event => {if (editable()) setForm(s => ({...s, [field]: event.target.value}));};
  const save = event => {event.preventDefault();if (!editable()) return;try {const body = promotionMetadata(form), selection = promotionTargets(targets);setValidation('');void onSave(body, selection);} catch (problem) {setValidation(problem.message);}};
  const close = () => {if (editable()) onClose();};
  return <Dialog open onClose={close} title={promotion ? 'Chỉnh sửa khuyến mãi' : 'Tạo khuyến mãi'} description="Chọn mức giảm và thời gian áp dụng." footer={<><Button variant="secondary" disabled={busy} onClick={close}>Hủy</Button><Button type="submit" form="campaign-form" loading={busy} disabled={busy}>Lưu khuyến mãi</Button></>}>
    <form id="campaign-form" onSubmit={save} className="bb-promotion-form grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
      <Field className="sm:col-span-2" label="Tên" required><Input autoFocus required maxLength={160} disabled={busy} value={form.name} onChange={change('name')}/></Field>
      <p className="text-sm text-[var(--bb-muted)] sm:col-span-2">{scopeName}</p>
      <Field className="sm:col-span-2" label="Mã ưu đãi (không bắt buộc)"><Input placeholder="Ví dụ: GLOW20" maxLength={32} disabled={busy} value={form.code} onChange={event=>{if(editable())setForm(s=>({...s,code:event.target.value.toUpperCase()}));}}/><p className="mt-1 text-xs text-[var(--bb-muted)]">Khách có thể tìm và nhập mã khi đặt lịch. Mỗi mã dùng riêng trong doanh nghiệp; 3–32 ký tự chữ, số, - hoặc _. Tắt tự động áp dụng bên dưới nếu muốn khách phải chọn hoặc nhập mã.</p></Field>
      <Field label="Loại giảm"><Select disabled={busy} value={form.type} onChange={change('type')}><option value="PERCENT">Phần trăm (%)</option><option value="FIXED">Số tiền (VNĐ)</option></Select></Field>
      <Field label="Giá trị" required><Input required inputMode="decimal" disabled={busy} value={form.value} onChange={change('value')}/></Field>
      <section className="grid min-w-0 gap-3 sm:col-span-2" aria-label="Thời gian áp dụng khuyến mãi">
        <div><h3 className="text-sm font-bold">Thời gian áp dụng</h3><p className="mt-1 text-xs text-[var(--bb-muted)]">Giờ Việt Nam (UTC+7) · Thời điểm kết thúc phải sau bắt đầu.</p></div>
        <PromotionDateTimeField label="Bắt đầu" value={form.startsAt} disabled={busy} onChange={change('startsAt')}/>
        <PromotionDateTimeField label="Kết thúc" value={form.endsAt} disabled={busy} onChange={change('endsAt')}/>
      </section>
      <details className="bb-promotion-details rounded-lg border border-[var(--bb-border)] sm:col-span-2"><summary className="cursor-pointer text-sm font-semibold">Tùy chọn hiển thị</summary><div className="bb-promotion-options">
      <div className="bb-promotion-option"><span className="bb-promotion-option__label">Tự động áp dụng khuyến mãi</span><label className="bb-promotion-toggle"><input type="checkbox" disabled={busy} checked={form.autoApply} onChange={event => {if (editable()) setForm(s => ({...s, autoApply: event.target.checked}));}}/><span>Áp dụng khi khách đặt lịch</span></label></div>
      <Field label="Trạng thái"><Select disabled={busy} value={String(form.active)} onChange={event => {if (editable() && ['true', 'false'].includes(event.target.value)) setForm(s => ({...s, active: event.target.value === 'true'}));}}><option value="true">Hoạt động</option><option value="false">Tạm ngưng</option></Select></Field>
      </div></details>
      <PromotionTargets businessId={businessId} branchId={promotion ? promotion.branchId ?? undefined : branchId} value={targets} busy={busy} canEdit={editable} onChange={next => {if (editable()) setTargets(next);}}/>{children}
      {validation && <p role="alert" className="text-sm text-[var(--bb-danger)] sm:col-span-2">{validation}</p>}{error && <p role="alert" className="text-sm text-[var(--bb-danger)] sm:col-span-2">{error}</p>}
    </form>
  </Dialog>;
}
