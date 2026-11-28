import React, {useEffect, useState} from 'react';
import {CalendarCheck,Clock3,CalendarDays,RefreshCw,Users,Info,CheckCircle2} from 'lucide-react';
import {branchScheduleApi} from '../../api/apiClient';
import {useBranchSchedule} from '../../hooks/useBranchSchedule';
import {Button, EmptyState, ErrorState, Field, Input, Select, Skeleton} from '../ui';
import '../../styles/booking-policy.css';

const groups=[
 {title:'Tiếp nhận & xác nhận',description:'Chọn cách duyệt và thời gian giữ chỗ cho lịch đang chờ.',Icon:CalendarCheck,fields:['pendingHoldMinutes']},
 {title:'Khoảng thời gian được đặt',description:'Giúp chi nhánh có đủ thời gian chuẩn bị và chủ động kế hoạch.',Icon:CalendarDays,fields:['leadTimeMinutes','bookingHorizonDays']},
 {title:'Hủy & đổi lịch',description:'Quy định thời hạn trước giờ hẹn để khách thay đổi kế hoạch.',Icon:RefreshCw,fields:['cancellationHours','rescheduleHours']},
 {title:'Đón khách & sắp xếp nhân viên',description:'Thiết lập thời điểm nhận khách và khoảng nghỉ giữa các cuộc hẹn.',Icon:Clock3,fields:['earlyCheckInMinutes','noShowGraceMinutes','defaultBufferMinutes']},
 {title:'Giới hạn lịch của mỗi khách',description:'Tránh một khách giữ quá nhiều lịch trong cùng doanh nghiệp.',Icon:Users,fields:['maxFutureBookings','maxPendingBookings']},
];
const help={
 pendingHoldMinutes:'Hết thời gian chờ mà chưa được duyệt, lịch hết hạn và khung giờ được mở lại.',
 leadTimeMinutes:'Tính từ lúc đặt đến giờ hẹn. Ví dụ: đặt trước 60 phút, lúc 09:00 chỉ nhận lịch từ 10:00.',
 bookingHorizonDays:'Số ngày khách được đặt trước, tính từ hiện tại. Ví dụ: 90 ngày tương đương khoảng 3 tháng.',
 cancellationHours:'Hủy trước mốc này được hoàn cọc theo chính sách; hủy muộn có thể mất cọc.',
 rescheduleHours:'Yêu cầu đổi phải gửi trước mốc này và giờ mới phải còn trống.',
 earlyCheckInMinutes:'Ví dụ: lịch 14:00, cho phép sớm 30 phút thì check-in từ 13:30. Đặt 0 để không nhận sớm.',
 noShowGraceMinutes:'Ví dụ: lịch 14:00, chờ 15 phút thì từ 14:15 mới được ghi nhận khách vắng mặt.',
 defaultBufferMinutes:'Ví dụ: kết thúc lúc 15:00, nghỉ 10 phút thì nhận lịch tiếp từ 15:10. Đặt 0 để xếp liền nhau.',
 maxFutureBookings:'Giới hạn mỗi khách trên toàn doanh nghiệp, không phải số lịch phục vụ mỗi ngày.',
 maxPendingBookings:'Giới hạn lịch chờ duyệt của mỗi khách trên toàn doanh nghiệp; không vượt tổng lịch chưa kết thúc.',
};
const shortLabels={pendingHoldMinutes:'Thời gian giữ lịch chờ',leadTimeMinutes:'Đặt trước ít nhất',bookingHorizonDays:'Đặt trước tối đa',cancellationHours:'Hủy đúng hạn trước',rescheduleHours:'Yêu cầu đổi lịch trước',earlyCheckInMinutes:'Check-in sớm tối đa',noShowGraceMinutes:'Chờ khách đến muộn',defaultBufferMinutes:'Nghỉ giữa hai lịch',maxFutureBookings:'Lịch chưa kết thúc tối đa',maxPendingBookings:'Lịch chờ xác nhận tối đa'};
const units={pendingHoldMinutes:'phút',leadTimeMinutes:'phút',bookingHorizonDays:'ngày',cancellationHours:'giờ',rescheduleHours:'giờ',earlyCheckInMinutes:'phút',noShowGraceMinutes:'phút',defaultBufferMinutes:'phút',maxFutureBookings:'lịch / khách',maxPendingBookings:'lịch / khách'};

function PolicyNumber({unit,...props}){return <div className="bb-booking-policy__number"><Input {...props}/><span aria-hidden="true">{unit}</span></div>;}

export const policyFields = [
  ['pendingHoldMinutes', 'Giữ lịch chờ (phút)', 1],
  ['leadTimeMinutes', 'Đặt trước ít nhất (phút)', 15],
  ['bookingHorizonDays', 'Cho phép đặt trước tối đa (ngày)', 1],
  ['cancellationHours', 'Hủy trước (giờ)', 1],
  ['rescheduleHours', 'Đổi lịch trước (giờ)', 1],
  ['earlyCheckInMinutes', 'Cho phép check-in sớm (phút)', 0],
  ['noShowGraceMinutes', 'Chờ trước khi ghi nhận vắng mặt (phút)', 5],
  ['defaultBufferMinutes', 'Thời gian nghỉ giữa hai lịch (phút)', 0],
  ['maxFutureBookings', 'Tối đa lịch sắp tới mỗi khách trong doanh nghiệp', 1],
  ['maxPendingBookings', 'Tối đa lịch chờ mỗi khách trong doanh nghiệp', 1],
];
export function policyDraft(value) {
  const policy = value?.policy;
  return {...Object.fromEntries(policyFields.map(([key]) => [key, typeof policy?.[key] === 'number' ? String(policy[key]) : ''])), confirmationMode: policy?.confirmationMode ?? ''};
}
export function policyPayload(form) {
  const body = {};
  for (const [key, label, min] of policyFields) {
    const text = String(form[key] ?? '').trim(), value = Number(text);
    if (!/^\d+$/.test(text) || !Number.isInteger(value) || value < min || value > 2147483647) throw new Error(`${label}: nhập số nguyên từ ${min} đến 2147483647.`);
    body[key] = value;
  }
  if(body.maxPendingBookings>body.maxFutureBookings)throw new Error('Số lịch chờ xác nhận không được vượt tổng số lịch chưa kết thúc của mỗi khách.');
  if (!['MANUAL', 'AUTO'].includes(form.confirmationMode)) throw new Error('Chọn cách xác nhận lịch hẹn.');
  const horizonMs=body.bookingHorizonDays*86400000,latest=Date.now()+horizonMs;
  if(!Number.isSafeInteger(horizonMs)||!Number.isSafeInteger(latest)||!Number.isFinite(+new Date(latest)))throw new Error('Số ngày đặt trước vượt phạm vi ngày hệ thống hỗ trợ.');
  return {...body, confirmationMode: form.confirmationMode};
}
export default function BookingPolicyPanel({businessId, branchId, disabled = false}) {
  const editor = useBranchSchedule({businessId, branchId, disabled, read: () => branchScheduleApi.getPolicy(branchId)});
  const [draft, setDraft] = useState({source: null, fields: {}}), [validation, setValidation] = useState('');
  useEffect(() => {setDraft({source: editor.value, fields: policyDraft(editor.value)}); setValidation('');}, [editor.value]);
  const ready = editor.ready && draft.source === editor.value, locked = disabled || editor.busy || !ready;
  const change = key => event => {if (!locked && editor.canEdit()) setDraft(s => key==='pendingHoldMinutes'&&s.fields.confirmationMode==='AUTO'?s:({...s, fields: {...s.fields, [key]: event.target.value}}));};
  const save = async event => {
    event.preventDefault(); if (locked || !editor.canEdit()) return;
    let body; try {body = policyPayload(draft.fields); setValidation('');} catch (error) {setValidation(error.message); return;}
    await editor.mutate(() => branchScheduleApi.savePolicy(branchId, body), 'Đã lưu quy tắc nhận lịch');
  };
  return <section className="bb-booking-policy"><header className="bb-booking-policy__intro"><div><span>THIẾT LẬP NHẬN LỊCH</span><h2>Quy tắc đặt lịch</h2><p>Điều chỉnh cách khách đặt lịch và cách chi nhánh tiếp nhận cuộc hẹn.</p></div><span className="bb-booking-policy__scope"><CalendarDays size={16}/>Theo chi nhánh</span></header><div className="bb-booking-policy__notice"><Info size={19}/><p>Áp dụng cho chi nhánh đang chọn. Các lịch đã tạo được giữ nguyên. Lịch định kỳ phải đáp ứng quy tắc ở từng lần hẹn.</p></div><div>
    {!editor.allowed ? <EmptyState title="Bạn không có quyền cấu hình chi nhánh"/> : editor.error ? <ErrorState message={editor.error} onRetry={editor.reload}/> : editor.loading || !ready ? <Skeleton rows={5}/> : <form onSubmit={save} className="bb-booking-policy__form">
      {!editor.value.configured && <p role="status" className="text-sm text-[var(--bb-muted)]">Đang dùng quy tắc mặc định; chi nhánh chưa lưu cấu hình riêng.</p>}
      {editor.lastMutation?.existingBookingsPreserved && <p role="status" className="bb-booking-policy__saved"><CheckCircle2 size={17}/>Đã lưu quy tắc. Các lịch hẹn hiện có được giữ nguyên.</p>}
      <div className="bb-booking-policy__grid">{groups.map(({title,Icon,fields},index)=><section key={title} className={"bb-booking-policy__group"+(index===4?" bb-booking-policy__group--wide":"")}>
        <header><span className="bb-booking-policy__icon"><Icon size={19}/></span><div><h3>{title}</h3></div></header>
        <div className="bb-booking-policy__fields">
          {index===0&&<Field className="bb-booking-policy__row" label="Xác nhận lịch hẹn" hint={draft.fields.confirmationMode==='AUTO'?'Lịch hợp lệ được xác nhận ngay, không chờ duyệt.':'Chi nhánh cần duyệt trước khi hết thời gian chờ.'}><Select disabled={locked} value={draft.fields.confirmationMode} onChange={change('confirmationMode')}><option value="MANUAL">Duyệt thủ công</option><option value="AUTO">Tự động xác nhận</option></Select></Field>}
          {fields.map(key=>{const min=policyFields.find(field=>field[0]===key)[2],inactive=key==='pendingHoldMinutes'&&draft.fields.confirmationMode==='AUTO';return <Field className="bb-booking-policy__row" key={key} label={shortLabels[key]} hint={inactive?'Không áp dụng khi tự động xác nhận. Chọn duyệt thủ công để chỉnh thời gian chờ.':<><span>{help[key]}</span><span className="bb-booking-policy__constraint">{min>0?'Tối thiểu '+min+' '+units[key]+'.':key==='earlyCheckInMinutes'?'0 = không check-in sớm.':'0 = không chèn khoảng nghỉ.'}</span></>} required={!inactive}><PolicyNumber unit={units[key]} type="number" required={!inactive} aria-label={shortLabels[key]} step="1" min={min} max={2147483647} disabled={locked||inactive} value={draft.fields[key]} onChange={change(key)}/></Field>;})}
        </div>
        {index===4&&<p className="bb-booking-policy__group-note"><Info size={15}/>Tính chung các chi nhánh cùng doanh nghiệp. Số lịch chờ phải nhỏ hơn hoặc bằng tổng lịch chưa kết thúc.</p>}
      </section>)}</div>
      {(validation || editor.mutationError) && <p role="alert" className="text-sm text-[var(--bb-danger)]">{validation || editor.mutationError}</p>}
      <div className="bb-booking-policy__footer"><p>Kiểm tra các mốc thời gian trước khi lưu.</p><Button variant="secondary" disabled={locked} onClick={editor.reload}>Tải lại quy tắc</Button><Button type="submit" loading={editor.busy} disabled={locked}>Lưu quy tắc nhận lịch</Button></div>
    </form>}
  </div></section>;
}
