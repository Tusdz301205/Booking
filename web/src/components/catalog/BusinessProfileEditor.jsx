import React, {useState} from 'react';
import {Button, Field, Input, Textarea} from '../ui';

export function businessProfileBody(form) {
  const name = form.name.trim(), serviceFocus = form.serviceFocus.trim(), description = form.description.trim(), contactEmail = form.contactEmail.trim(), contactPhone = form.contactPhone.trim();
  if (name.length < 2 || name.length > 120) throw new Error('Tên doanh nghiệp cần từ 2 đến 120 ký tự.');
  if (serviceFocus.length > 120) throw new Error('Loại hình dịch vụ tối đa 120 ký tự.');
  if (description.length > 5000) throw new Error('Phần giới thiệu tối đa 5.000 ký tự.');
  if (contactEmail && (contactEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail))) throw new Error('Nhập email liên hệ hợp lệ.');
  if (contactPhone && !/^[+0-9 ()-]{8,20}$/.test(contactPhone)) throw new Error('Nhập số điện thoại liên hệ hợp lệ (8–20 ký tự).');
  return {name, serviceFocus: serviceFocus || null, description, contactEmail: contactEmail || null, contactPhone: contactPhone || null};
}

export default function BusinessProfileEditor({business, busy, canEdit, error, onSave, onClose}) {
  const [form, setForm] = useState(() => Object.fromEntries(['name','serviceFocus','description','contactEmail','contactPhone'].map(field => [field, business[field] || ''])));
  const [validation, setValidation] = useState('');
  const change = field => event => {if (!busy && canEdit()) setForm(value => ({...value, [field]: event.target.value}));};
  const submit = event => {
    event.preventDefault();if (busy || !canEdit()) return;
    try {const body = businessProfileBody(form);setValidation('');void onSave(body);} catch (failure) {setValidation(failure.message);}
  };
  return <form onSubmit={submit} noValidate className="grid min-w-0 gap-4 sm:grid-cols-2">
    <Field label="Tên thương hiệu" required className="sm:col-span-2"><Input autoFocus disabled={busy} required minLength={2} maxLength={120} value={form.name} onChange={change('name')}/></Field>
    <Field label="Loại hình dịch vụ" className="sm:col-span-2"><Input disabled={busy} maxLength={120} placeholder="Ví dụ: Salon tóc, Nail, Spa..." value={form.serviceFocus} onChange={change('serviceFocus')}/></Field>
    <Field label="Email liên hệ"><Input disabled={busy} type="email" maxLength={254} value={form.contactEmail} onChange={change('contactEmail')}/></Field>
    <Field label="Số điện thoại liên hệ"><Input disabled={busy} type="tel" maxLength={20} value={form.contactPhone} onChange={change('contactPhone')}/></Field>
    <Field label="Giới thiệu" className="sm:col-span-2"><Textarea disabled={busy} maxLength={5000} value={form.description} onChange={change('description')}/></Field>
    {(validation || error) && <p role="alert" className="text-sm text-[var(--bb-danger)] sm:col-span-2">{validation || error}</p>}
    <div className="flex justify-end gap-2 sm:col-span-2"><Button variant="secondary" disabled={busy} onClick={() => {if (!busy) onClose();}}>Đóng</Button><Button type="submit" loading={busy}>Lưu thay đổi</Button></div>
  </form>;
}
