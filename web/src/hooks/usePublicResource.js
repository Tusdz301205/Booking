import {useEffect,useRef,useState} from 'react';

// Only use with anonymous publicCatalogApi reads. No private resource or mutation.
export function usePublicResource({resourceKey,read,disabled=false}) {
  const allowed=!disabled&&typeof read==='function',key=JSON.stringify([resourceKey,allowed]),rendered=useRef(null),life=useRef(null),reader=useRef(read);reader.current=read;
  if(rendered.current?.key!==key)rendered.current={key};const token=rendered.current;
  const [state,setState]=useState({token:null,loading:true,value:null,error:''}),current=owner=>Boolean(allowed&&owner&&owner.active&&life.current===owner&&owner.token===token&&rendered.current===token);
  const load=async()=>{
    const owner=life.current;if(!current(owner))return;const sequence=++owner.sequence;setState({token,loading:true,value:null,error:''});
    try{const value=await reader.current();if(current(owner)&&owner.sequence===sequence)setState({token,loading:false,value,error:''});}
    catch(error){if(current(owner)&&owner.sequence===sequence)setState({token,loading:false,value:null,error:error?.message||'Không thể tải nội dung công khai.'});}
  };
  useEffect(()=>{const owner={token,active:true,sequence:0};life.current=owner;void load();return()=>{owner.active=false;};},[token]);
  const matching=allowed&&state.token===token;
  return {allowed,ready:matching&&!state.loading&&!state.error,loading:allowed&&(!matching||state.loading),value:matching?state.value:null,error:matching?state.error:'',isCurrent:()=>current(life.current),reload:()=>load()};
}
