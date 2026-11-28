import React,{useEffect,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {ArrowRight,Check,CheckCircle2,Mail,ShieldCheck} from 'lucide-react';
import {authApi} from '../../api/apiClient';
import {captureSessionGeneration,isSessionGenerationCurrent} from '../../utils/sessionGeneration';
import {AuthField,AuthInput,AuthShell,PasswordControl} from './AuthShell';

export default function RecoveryCodeForm() {
  const [email,setEmail]=useState(''),[requestId,setRequestId]=useState(null),[code,setCode]=useState('');
  const [password,setPassword]=useState(''),[confirmation,setConfirmation]=useState(''),[busy,setBusy]=useState(false),[done,setDone]=useState(false),[error,setError]=useState('');
  const [resendAt,setResendAt]=useState(0),[now,setNow]=useState(Date.now());
  const [resetToken,setResetToken]=useState(null);
  const codeRef=useRef(null),passwordRef=useRef(null);
  const life=useRef(null),lease=captureSessionGeneration();
  useEffect(()=>{const owner={active:true,busy:false};life.current=owner;return()=>{owner.active=false;};},[]);
  useEffect(()=>{if(!resendAt)return;const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer);},[resendAt]);
  useEffect(()=>{if(resetToken)passwordRef.current?.focus();else if(requestId)codeRef.current?.focus();},[requestId,resetToken]);
  const current=owner=>owner?.active&&life.current===owner&&isSessionGenerationCurrent(lease);
  const remaining=Math.max(0,Math.ceil((resendAt-now)/1000));
  const requestCode=async()=>{
    const owner=life.current;if(!current(owner)||owner.busy||(requestId&&remaining>0))return;
    owner.busy=true;setBusy(true);setError('');
    try {
      const result=await authApi.requestRecoveryCode(email.trim().toLowerCase());
      if(current(owner)){const started=Date.now();setRequestId(result.requestId);setResetToken(null);setCode('');setPassword('');setConfirmation('');setNow(started);setResendAt(started+(result.resendAfter||60)*1000);}
    }catch(problem){if(current(owner))setError(problem.status===503?'Chức năng gửi mã hiện chưa sẵn sàng. Vui lòng thử lại sau.':problem.message||'Chưa thể gửi mã. Kiểm tra kết nối rồi thử lại.');}
    finally{owner.busy=false;if(owner.active&&life.current===owner)setBusy(false);}
  };
  const submit=async event=>{
    event.preventDefault();if(!requestId){await requestCode();return;}
    const owner=life.current;if(!current(owner)||owner.busy)return;
    if(!resetToken&&!/^\d{6}$/.test(code)){setError('Nhập đủ 6 chữ số trong email.');return;}
    if(resetToken&&(password.length<10||password.length>128)){setError('Mật khẩu cần từ 10 đến 128 ký tự.');return;}
    if(resetToken&&password!==confirmation){setError('Mật khẩu nhập lại chưa khớp.');return;}
    owner.busy=true;setBusy(true);setError('');
    try {
      if(!resetToken){
        const result=await authApi.verifyRecoveryCode(requestId,code);
        if(!/^[a-f0-9]{64}$/.test(result?.token||''))throw new Error('Chưa xác nhận được mã. Vui lòng thử lại.');
        if(current(owner)){setResetToken(result.token);setCode('');}
      }else{
        await authApi.resetPassword(resetToken,password);
        if(current(owner)){setDone(true);setResetToken(null);setCode('');setPassword('');setConfirmation('');}
      }
    }
    catch(problem){if(current(owner)){
      if(problem.status===400&&resetToken){setResetToken(null);setRequestId(null);setPassword('');setConfirmation('');setError('Phiên đặt mật khẩu đã hết hạn. Vui lòng yêu cầu mã mới.');}
      else setError(problem.status===400?'Mã không hợp lệ hoặc đã hết hạn. Kiểm tra lại hoặc yêu cầu mã mới.':problem.message||'Không xử lý được yêu cầu. Vui lòng thử lại.');
    }}
    finally{owner.busy=false;if(owner.active&&life.current===owner)setBusy(false);}
  };
  const step=resetToken?2:requestId?1:0;
  return <AuthShell mode="recovery" eyebrow="Bảo mật tài khoản" title={done?'Đã đặt lại mật khẩu':resetToken?'Tạo mật khẩu mới':requestId?'Xác nhận email':'Quên mật khẩu?'} description={done?'Bạn có thể đăng nhập bằng mật khẩu mới.':resetToken?'Email đã được xác nhận. Chọn mật khẩu mới để bảo vệ tài khoản của bạn.':requestId?'Nhập mã 6 số trong email để tiếp tục. Mã có hiệu lực trong 10 phút.':'Nhập email đã đăng ký để nhận mã xác nhận.'}>
    {!done&&<ol className="bb-recovery-steps" aria-label="Các bước khôi phục mật khẩu">{['Email','Xác nhận mã','Mật khẩu mới'].map((label,index)=><li key={label} aria-current={step===index?'step':undefined} className={index<step?'is-complete':''}><span aria-hidden="true">{index<step?<Check size={13}/>:index+1}</span>{label}</li>)}</ol>}
    {done?<div className="bb-auth-result" role="status"><span className="bb-auth-result__icon"><CheckCircle2 size={36} aria-hidden="true"/></span><h2>Mật khẩu đã được thay đổi</h2><p>Các phiên đăng nhập cũ đã được thu hồi. Đăng nhập lại để tiếp tục.</p><Link className="bb-auth-submit" to="/login">Đăng nhập <ArrowRight size={16} aria-hidden="true"/></Link></div>:<form className="bb-auth-form" onSubmit={submit}>
      {!requestId?<AuthField id="recovery-email" label="Địa chỉ email" required><AuthInput type="email" inputMode="email" autoComplete="email" required maxLength={254} disabled={busy} value={email} onChange={event=>setEmail(event.target.value)}/></AuthField>:<>
        {resetToken?<div className="bb-recovery-verified"><ShieldCheck size={19} aria-hidden="true"/><span>Đã xác nhận <strong>{email.trim()}</strong></span></div>:<><div className="bb-auth-recovery-email"><Mail size={22} aria-hidden="true"/><div><p>Nếu email đã đăng ký, mã sẽ được gửi đến <strong>{email.trim()}</strong>. Bạn nhớ kiểm tra cả thư rác.</p><button type="button" disabled={busy} onClick={()=>{setRequestId(null);setResetToken(null);setCode('');setPassword('');setConfirmation('');setError('');}}>Đổi email</button></div></div>
        <AuthField id="recovery-code" label="Mã xác nhận" required hint="Nhập đủ 6 chữ số từ email."><AuthInput ref={codeRef} className="bb-auth-input bb-auth-otp" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" minLength={6} maxLength={6} required disabled={busy} value={code} onChange={event=>{setCode(event.target.value.replace(/\D/g,'').slice(0,6));setError('');}}/></AuthField></>}
        {resetToken&&<>
        <AuthField id="recovery-new-password" label="Mật khẩu mới" required hint="Từ 10 đến 128 ký tự."><PasswordControl ref={passwordRef} label="mật khẩu mới" autoComplete="new-password" minLength={10} maxLength={128} required disabled={busy} value={password} onChange={event=>setPassword(event.target.value)}/></AuthField>
        <AuthField id="recovery-confirm-password" label="Nhập lại mật khẩu mới" required><PasswordControl label="mật khẩu nhập lại" autoComplete="new-password" minLength={10} maxLength={128} required disabled={busy} value={confirmation} onChange={event=>setConfirmation(event.target.value)}/></AuthField>
        </>}
      </>}
      {error&&<div className="bb-auth-alert" role="alert">{error}</div>}
      <button type="submit" className="bb-auth-submit" disabled={busy} aria-busy={busy}><span>{busy?'Đang xử lý…':resetToken?'Lưu mật khẩu mới':requestId?'Xác nhận mã':'Gửi mã xác nhận'}</span><ArrowRight size={17} aria-hidden="true"/></button>
      {requestId&&!resetToken&&<div className="bb-auth-resend"><span>Chưa nhận được mã?</span><button type="button" disabled={busy||remaining>0} onClick={requestCode}>{remaining>0?`Gửi lại sau ${remaining}s`:'Gửi lại mã'}</button></div>}
    </form>}
    {!done&&<p className="bb-auth-guest"><Link to="/login">Quay lại đăng nhập</Link></p>}
  </AuthShell>;
}
