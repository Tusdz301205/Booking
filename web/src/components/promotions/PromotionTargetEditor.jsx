import React, {useRef, useState} from 'react';
import {Button, Dialog} from '../ui';
import PromotionTargets from './PromotionTargets';
import {promotionTargets} from './promotionPayload';

export default function PromotionTargetEditor({businessId, promotion, scopeName, busy = false, canEdit, error, onClose, onSave}) {
  const [value, setValue] = useState(() => ({targetMode: promotion.targets.targetMode, serviceIds: [...promotion.targets.serviceIds], comboIds: [...promotion.targets.comboIds]})), [validation, setValidation] = useState(''), pending = useRef(busy);pending.current = busy;
  const editable = () => !pending.current && canEdit(), close = () => {if (editable()) onClose();};
  const save = event => {event.preventDefault();if (!editable()) return;try {const body = promotionTargets(value);setValidation('');void onSave(body);} catch (problem) {setValidation(problem.message);}};
  return <Dialog open onClose={close} title="Dịch vụ áp dụng" description={promotion.name} footer={<><Button variant="secondary" disabled={busy} onClick={close}>Hủy</Button><Button type="submit" form="campaign-targets-form" disabled={busy} loading={busy}>Lưu lựa chọn</Button></>}><form id="campaign-targets-form" onSubmit={save} className="grid gap-4 sm:grid-cols-2">{scopeName&&<p className="text-sm text-[var(--bb-muted)] sm:col-span-2">{scopeName}</p>}<PromotionTargets businessId={businessId} branchId={promotion.branchId} value={value} busy={busy} canEdit={editable} onChange={next => {if (editable()) setValue(next);}}/>{validation && <p role="alert" className="text-sm text-[var(--bb-danger)] sm:col-span-2">{validation}</p>}{error && <p role="alert" className="text-sm text-[var(--bb-danger)] sm:col-span-2">{error}</p>}</form></Dialog>;
}
