import React, {useState} from 'react';
import {Button, Dialog, Field, Input, Select, Textarea} from '../ui';

export function staffPayload(form) {
  const name = form.name.trim(), bio = form.bio.trim();
  if (!name || name.length > 160) throw new Error('Họ tên từ 1 đến 160 ký tự.');
  if (bio.length > 4000) throw new Error('Giới thiệu tối đa 4000 ký tự.');
  if (!['ACTIVE', 'INACTIVE'].includes(form.status) || typeof form.isBookable !== 'boolean' || typeof form.publicVisible !== 'boolean') throw new Error('Chọn trạng thái và hình thức nhận lịch, hiển thị.');
  return {name, bio, status: form.status, isBookable: form.isBookable, publicVisible: form.publicVisible};
}
export default function StaffEditor({staff, branchName, busy, canEdit, error, onSave, onClose}) {
  const [form, setForm] = useState(() => ({name: staff?.name ?? '', bio: staff?.bio ?? '', status: staff?.status ?? 'ACTIVE', isBookable: staff?.isBookable ?? false, publicVisible: staff?.publicVisible ?? false})), [validation, setValidation] = useState('');
  const change = field => event => {if (canEdit()) setForm(s => ({...s, [field]: event.target.value}));};
  const save = event => {event.preventDefault();if (!canEdit()) return;try {const body = staffPayload(form);setValidation('');void onSave(body);} catch (problem) {setValidation(problem.message);}};
  return <Dialog open onClose={() => {if (canEdit()) onClose();}} title={staff ? 'Sửa hồ sơ nhân viên' : 'Thêm nhân viên'} description={branchName} footer={<><Button variant="secondary" disabled={busy} onClick={() => {if (canEdit()) onClose();}}>Hủy</Button><Button type="submit" form="staff-profile-form" loading={busy} disabled={busy}>Lưu hồ sơ</Button></>}>
    <form id="staff-profile-form" onSubmit={save} className="grid gap-4"><Field label="Họ tên" required><Input autoFocus required maxLength={160} disabled={busy} value={form.name} onChange={change('name')}/></Field><Field label="Giới thiệu"><Textarea maxLength={4000} disabled={busy} value={form.bio} onChange={change('bio')}/></Field>
      <div className="grid gap-3 rounded-xl border border-[var(--bb-border)] p-4 sm:grid-cols-2"><label className="flex cursor-pointer items-start gap-3 text-sm"><input className="mt-1" type="checkbox" disabled={busy} checked={form.isBookable} onChange={event => {if (canEdit()) setForm(s => ({...s, isBookable: event.target.checked}));}}/><span><strong className="block">Cho phép nhận lịch</strong><small className="mt-1 block leading-5 text-[var(--bb-muted)]">Chỉ bật khi người này trực tiếp thực hiện dịch vụ.</small></span></label><label className="flex cursor-pointer items-start gap-3 text-sm"><input className="mt-1" type="checkbox" disabled={busy || !form.isBookable} checked={form.publicVisible} onChange={event => {if (canEdit() && form.isBookable) setForm(s => ({...s, publicVisible: event.target.checked}));}}/><span><strong className="block">Hiện trên trang công khai</strong><small className="mt-1 block leading-5 text-[var(--bb-muted)]">Chỉ xuất hiện khi đang hoạt động và cho phép nhận lịch.</small></span></label></div>
      <Field label="Trạng thái"><Select disabled={busy} value={form.status} onChange={change('status')}><option value="ACTIVE">Hoạt động</option><option value="INACTIVE">Đã ngừng làm việc</option></Select></Field>
      {validation && <p role="alert" className="text-sm text-[var(--bb-danger)]">{validation}</p>}{error && <p role="alert" className="text-sm text-[var(--bb-danger)]">{error}</p>}
    </form>
  </Dialog>;
}
