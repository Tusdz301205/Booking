import React,{useEffect,useRef,useState} from 'react';
import DatePicker from './DatePicker';

export default React.forwardRef(function DateTimePicker({value:controlledValue,defaultValue='',onChange,min,max,required,disabled,readOnly,name,form,step,id,className='',onInvalid,type,...aria},ref) {
  const [internalValue,setInternalValue]=useState(defaultValue),container=useRef(null);
  const value=controlledValue??internalValue;
  const [date='',time='']=value.split('T');
  const [draftDate,setDraftDate]=useState(''),[draftTime,setDraftTime]=useState('');
  useEffect(()=>{setDraftDate(date);setDraftTime(time);},[value]);
  const update=(nextDate,nextTime)=>{
    setDraftDate(nextDate);setDraftTime(nextTime);
    const next=nextDate&&nextTime?`${nextDate}T${nextTime}`:'';
    if(controlledValue===undefined)setInternalValue(next);
    const target={value:next,name};onChange?.({target,currentTarget:target});
  };
  return <span ref={container} className={`bb-date-time-control ${className}`}>
    <input ref={ref} className="bb-date-validation" type="datetime-local" value={value} min={min} max={max} step={step} required={required} disabled={disabled} readOnly={readOnly} name={name} form={form} tabIndex={-1} aria-hidden="true" onChange={event=>{const [nextDate='',nextTime='']=event.target.value.split('T');update(nextDate,nextTime);}} onInvalid={event=>{event.preventDefault();container.current?.querySelector('button')?.focus();onInvalid?.(event);}}/>
    <DatePicker {...aria} id={id} value={date||draftDate} min={min?.split('T')[0]} max={max?.split('T')[0]} required={required} disabled={disabled} readOnly={readOnly} onChange={event=>update(event.target.value,time||draftTime)}/>
    <input aria-label="Giờ" className="bb-date-time-clock" type="time" value={time||draftTime} step={step} required={required} disabled={disabled} readOnly={readOnly} min={date===min?.split('T')[0]?min.split('T')[1]:undefined} max={date===max?.split('T')[0]?max.split('T')[1]:undefined} onChange={event=>update(date||draftDate,event.target.value)}/>
  </span>;
});
