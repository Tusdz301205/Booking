import StableSurface from '../ui/StableSurface';
import React,{useEffect,useRef,useState} from 'react';
import {locationsApi} from '../../api/apiClient';
import {Button,Field,Input,Select} from '../ui';

export default function DistrictPicker({value='',onChange,disabled=false}){
 const [search,setSearch]=useState(''),[state,setState]=useState({loading:true,error:'',items:[],total:0,page:1,query:''}),life=useRef({active:false,sequence:0});
 const load=async(page=1,query=state.query)=>{
  const owner=life.current;if(!owner.active)return;const sequence=++owner.sequence;setState(s=>({...s,loading:true,error:'',page,query}));
  try{const result=await locationsApi.districts(page,query);if(life.current!==owner||!owner.active||owner.sequence!==sequence)return;setState({loading:false,error:'',...result,query});}
  catch(error){if(life.current===owner&&owner.active&&owner.sequence===sequence)setState(s=>({...s,loading:false,error:error.message}));}
 };
 useEffect(()=>{const owner={active:true,sequence:0};life.current=owner;void load();return()=>{owner.active=false;};},[]);
 const change=event=>{const id=event.target.value;if(!disabled&&!state.loading&&!state.error&&(id===''||state.items.some(item=>item.id===id)))onChange(id);};
 return <StableSurface as="div" className="sm:col-span-2 space-y-3"><div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"><Field label="Tìm quận/huyện" hint="Khu vực thuộc TP. Hồ Chí Minh."><Input maxLength={120} value={search} disabled={disabled||state.loading} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();if(!disabled&&!state.loading)void load(1,search);}}} onChange={event=>setSearch(event.target.value)}/></Field><Button variant="secondary" disabled={disabled||state.loading} onClick={()=>load(1,search)}>Tìm khu vực</Button></div>
 <Field label="Quận/huyện" hint="Chọn khu vực trước khi gửi hồ sơ xét duyệt." error={state.error}><Select value={value} disabled={disabled||state.loading||Boolean(state.error)} onChange={change}><option value="">Chưa chọn quận/huyện</option>{value&&!state.items.some(item=>item.id===value)&&<option value={value}>Quận/huyện đã lưu</option>}{state.items.map(item=><option key={item.id} value={item.id}>TP. Hồ Chí Minh · {item.name}</option>)}</Select></Field>
 {state.loading?<p role="status" className="text-xs text-[var(--bb-muted)]">Đang tải khu vực…</p>:state.error?<Button variant="secondary" disabled={disabled} onClick={()=>load(state.page)}>Thử lại khu vực</Button>:<div className="flex flex-wrap items-center gap-3"><span className="text-xs text-[var(--bb-muted)]">{state.total} khu vực · Trang {state.page}</span><Button size="sm" variant="secondary" disabled={disabled||state.page<=1} onClick={()=>load(state.page-1)}>Khu vực trước</Button><Button size="sm" variant="secondary" disabled={disabled||state.page*20>=state.total} onClick={()=>load(state.page+1)}>Khu vực sau</Button></div>}
 </StableSurface>;
}
