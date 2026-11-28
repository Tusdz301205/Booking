import React,{useEffect,useRef,useState} from 'react';
import {useLocation,useNavigate} from 'react-router-dom';
import {authApi} from '../../api/apiClient';
import {useAuthStore} from '../../store/authStore';
import {sessionReturnPath} from '../../utils/registrationIntent';
import {sameSessionIdentity} from '../../utils/sessionGeneration';

let sdkPromise;
function loadGoogle() {
  if(window.google?.accounts?.id)return Promise.resolve(window.google.accounts.id);
  if(!sdkPromise)sdkPromise=new Promise((resolve,reject)=>{
    const script=document.createElement('script');script.src='https://accounts.google.com/gsi/client';script.async=true;
    const timer=setTimeout(()=>{script.remove();reject(new Error('Không tải được đăng nhập Google.'));},15000);
    script.onload=()=>{clearTimeout(timer);window.google?.accounts?.id?resolve(window.google.accounts.id):reject(new Error('Không tải được đăng nhập Google.'));};
    script.onerror=()=>{clearTimeout(timer);script.remove();reject(new Error('Không tải được đăng nhập Google.'));};document.head.append(script);
  }).catch(error=>{sdkPromise=null;throw error;});
  return sdkPromise;
}

export default function GoogleSignIn({accountType='CUSTOMER',disabled=false,onBusyChange,consentRequired=false}) {
  const host=useRef(null),current=useRef({disabled,onBusyChange}),life=useRef(null),navigate=useNavigate(),location=useLocation();
  const [state,setState]=useState('loading'),[error,setError]=useState(''),[retry,setRetry]=useState(0);
  current.current={disabled,onBusyChange,location};
  useEffect(()=>{
    const owner={active:true,busy:false};life.current=owner;
    setState('loading');setError('');
    const start=async()=>{
      try {
        const config=await authApi.googleConfig();if(!owner.active)return;
        if(!config.enabled){setState('unavailable');return;}
        const google=await loadGoogle();if(!owner.active||!host.current)return;
        google.initialize({client_id:config.clientId,nonce:config.nonce,auto_select:false,callback:async response=>{
          if(!owner.active||owner.busy||current.current.disabled||!response.credential)return;
          owner.busy=true;current.current.onBusyChange?.(true);setError('');
          try {
            const user=await useAuthStore.getState().googleLogin(response.credential,accountType);
            if(owner.active&&sameSessionIdentity(user,useAuthStore.getState().user))navigate(sessionReturnPath(user,current.current.location),{replace:true});
          } catch(problem) {if(owner.active&&problem.code!=='STALE_SESSION')setError(problem.status===409?'Email này đã có tài khoản. Vui lòng đăng nhập bằng mật khẩu hoặc dùng Quên mật khẩu để khôi phục.':problem.status===401?'Không xác minh được tài khoản Google. Tải lại trang và thử lại.':problem.message||'Chưa thể đăng nhập Google. Vui lòng thử lại.');}
          finally {owner.busy=false;if(owner.active)current.current.onBusyChange?.(false);}
        }});
        host.current.replaceChildren();
        google.renderButton(host.current,{type:'standard',theme:'outline',size:'large',text:'continue_with',shape:'rectangular',locale:'vi',width:Math.min(host.current.parentElement.clientWidth||320,400)});
        setState('ready');
      } catch(problem) {if(owner.active){setState('error');setError(problem.message||'Không tải được đăng nhập Google.');}}
    };
    void start();return()=>{owner.active=false;};
  },[accountType,retry]);
  return <div className="bb-auth-google">
    <div className="bb-auth-divider"><span>hoặc</span></div>
    <div className="bb-auth-google__button" aria-disabled={disabled||state!=='ready'}>
      <div ref={host} className={state==='ready'?'':'hidden'} style={{pointerEvents:disabled?'none':undefined}} inert={disabled?'':undefined}/>
      {state!=='ready'&&<button type="button" disabled className="bb-auth-google__fallback">{state==='loading'?'Đang tải Google…':'Tiếp tục với Google'}</button>}
    </div>
    {state==='unavailable'&&<p className="bb-auth-google__hint">Đăng nhập Google hiện chưa được bật.</p>}
    {consentRequired&&<p className="bb-auth-google__hint">Đồng ý điều khoản ở trên để tiếp tục với Google.</p>}
    {error&&<div className="bb-auth-alert" role="alert">{error} <button type="button" disabled={disabled} onClick={()=>setRetry(value=>value+1)}>Thử lại</button></div>}
  </div>;
}
