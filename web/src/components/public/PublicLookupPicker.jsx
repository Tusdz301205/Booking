import '../../styles/customer-refinement.css';
import {useEffect,useRef,useState} from 'react';
import {ChevronDown,Search,X} from 'lucide-react';
import {BRAND} from '../../config/brand';
import {publicCatalogApi} from '../../api/publicCatalogApi';
import {usePublicResource} from '../../hooks/usePublicResource';
import {publicItem,publicPageEnvelope,publicTarget} from '../../utils/publicCatalog';
export async function publicCategoryPage(query){
 const page=publicPageEnvelope(await publicCatalogApi.categories(query),query),businesses=new Map();
 if(page.items.every(row=>typeof row.businessName==='string')){for(const row of page.items)publicTarget(row.businessId);return page;}
 await Promise.all([...new Set(page.items.map(row=>publicTarget(row.businessId)))].map(async id=>businesses.set(id,publicItem(await publicCatalogApi.business(id),id))));
 return {...page,items:page.items.map(row=>({...row,businessName:businesses.get(row.businessId).name}))};
}
export async function publicAreaPage(query){
 const page=publicPageEnvelope(await publicCatalogApi.wards(query),query);
 return {...page,items:page.items.map(row=>({...row,id:'ward:'+row.id,areaTypeLabel:'Phường / Xã / Đặc khu'})),totalPages:Math.ceil(page.total/query.limit)};
}
export default function PublicLookupPicker({kind,value='',onChange,id}){
 const [draft,setDraft]=useState(''),[query,setQuery]=useState({search:'',page:1,limit:20}),[open,setOpen]=useState(false),[chosen,setChosen]=useState(null),lastPage=useRef(null),options=useRef(null),root=useRef(null),trigger=useRef(null),input=useRef(null),valid=['category','district','ward','area'].includes(kind),label=kind==='category'?'nhóm dịch vụ':kind==='ward'?'phường/xã':kind==='area'?'khu vực':'quận/huyện',allLabel=kind==='category'?'Tất cả dịch vụ':'Toàn TP.HCM';
 const resource=usePublicResource({resourceKey:JSON.stringify([kind,query]),disabled:!valid,read:()=>kind==='category'?publicCategoryPage(query):kind==='area'?publicAreaPage(query):publicCatalogApi[kind==='ward'?'wards':'districts'](query).then(page=>publicPageEnvelope(page,query))}),current=()=>resource.isCurrent(),ready=resource.ready,items=ready?resource.value.items:[],selected=items.find(row=>row.id===value),title=selected?.name||(chosen?.id===value?chosen.name:null)||(value?'Đang chọn '+label:allLabel),totalPages=ready?(resource.value.totalPages??Math.ceil(resource.value.total/20)):0;
 const pageScope=JSON.stringify([kind,query.search,query.limit]);
 if(ready)lastPage.current={scope:pageScope,value:resource.value};
 const display=ready?resource.value:resource.loading&&lastPage.current?.scope===pageScope?lastPage.current.value:null,displayItems=display?.items||[],displayPages=display?(display.totalPages??Math.ceil(display.total/query.limit)):0;
 useEffect(()=>{if(ready&&options.current)options.current.scrollTop=0;},[ready,query.page,query.search]);
 const close=()=>{setOpen(false);trigger.current?.focus({preventScroll:true});};
 useEffect(()=>{if(!open)return;input.current?.focus({preventScroll:true});const outside=e=>{if(root.current&&!root.current.contains(e.target))setOpen(false);};document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside);},[open]);
 const choose=next=>{if(!current()||!ready||(next!==''&&!items.some(row=>row.id===next)))return;const row=items.find(row=>row.id===next);setChosen(row?{id:row.id,name:row.name}:null);onChange(next);close();};
 const search=()=>{if(current())setQuery({...query,search:draft.trim(),page:1});};
 return <div className="bb-lookup" ref={root} onKeyDown={event=>{if(event.key==='Escape'&&open){event.preventDefault();event.stopPropagation();close();}}}>
 <button id={id} ref={trigger} type="button" className="bb-lookup-trigger" aria-label={kind==='category'?`Loại dịch vụ trên ${BRAND.name}`:'Khu vực TP.HCM'} aria-haspopup="dialog" aria-expanded={open} aria-controls={id? id+'-panel':undefined} onClick={()=>setOpen(x=>!x)}><span>{title}</span><ChevronDown size={16}/></button>
 {open&&<div className="bb-lookup-panel" id={id?id+'-panel':undefined} role="dialog" aria-label={'Chọn '+label}><div className="bb-lookup-panel-heading"><strong>Chọn {label}</strong><button type="button" aria-label={'Đóng chọn '+label} onClick={close}><X size={17}/></button></div><div className="bb-lookup-search"><input ref={input} aria-label={'Tìm '+label} placeholder={'Nhập tên '+label} value={draft} maxLength={120} onChange={event=>{if(current())setDraft(event.target.value);}} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();event.stopPropagation();search();}}}/><button type="button" aria-label={'Tìm '+label} onClick={search}><Search size={17}/></button></div>
 {resource.error?<div role="alert"><p>{resource.error}</p><button type="button" onClick={resource.reload}>Thử tải lại {label}</button></div>:!display?<div className="bb-lookup-options bb-lookup-options--loading" role="status">Đang tải {label}…</div>:<><div ref={options} role="group" aria-busy={resource.loading} aria-label={'Danh sách '+label} className="bb-lookup-options"><button type="button" aria-pressed={!value} data-value="" disabled={!ready} onClick={()=>choose('')}>{allLabel}</button>{displayItems.map(row=><button disabled={!ready} key={row.id} type="button" data-value={row.id} aria-pressed={value===row.id} onClick={()=>choose(row.id)}><strong>{row.name}</strong>{(row.businessName||row.areaTypeLabel)&&<small>{row.businessName||row.areaTypeLabel}</small>}</button>)}{!displayItems.length&&<p>Không tìm thấy {label} phù hợp.</p>}</div>{displayPages>1&&<div className="bb-lookup-pagination"><button type="button" disabled={!ready||query.page<=1} onClick={()=>{if(current()&&ready&&query.page>1)setQuery({...query,page:query.page-1});}}>Trước</button><span>Trang {query.page} · {display.total} kết quả</span><button type="button" disabled={!ready||query.page>=100000||query.page>=displayPages} onClick={()=>{if(current()&&ready&&query.page<100000&&query.page<totalPages)setQuery({...query,page:query.page+1});}}>Sau</button></div>}</>}
 </div>}</div>;
}
