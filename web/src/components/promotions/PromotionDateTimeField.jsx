import React from 'react';
import {Field, Input} from '../ui';

export default function PromotionDateTimeField({label,value,disabled,onChange}) {
  const [date='',time='']=value.split('T');
  // Retain existing seconds/milliseconds until the user explicitly changes time.
  const update=(nextDate,nextTime)=>onChange({target:{value:nextDate||nextTime?`${nextDate}T${nextTime}`:''}});
  return <fieldset className="min-w-0 rounded-xl border border-[var(--bb-border)] p-3 sm:p-4" disabled={disabled}>
    <legend className="px-1 text-sm font-semibold">{label} <span className="text-[var(--bb-danger)]" aria-hidden="true">*</span></legend>
    <div className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
      <Field label={`Ngày ${label.toLowerCase()}`}><Input type="date" className="min-w-0 max-w-full" required disabled={disabled} value={date} onChange={event=>update(event.target.value,time)}/></Field>
      <Field label={`Giờ ${label.toLowerCase()}`}><Input type="time" step="60" className="min-w-0 max-w-full" required disabled={disabled} value={time.slice(0,5)} onChange={event=>update(date,event.target.value)}/></Field>
    </div>
  </fieldset>;
}
