import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import RecoveryCodeForm from '../../components/public/RecoveryCodeForm';
import { authApi } from '../../api/apiClient';
import { AuthField, AuthShell, PasswordControl } from '../../components/public/AuthShell';
import {captureSessionGeneration,isSessionGenerationCurrent} from '../../utils/sessionGeneration.js';
function useRequestLife(key){const life=useRef({active:false,busy:false}),lease=captureSessionGeneration();useEffect(()=>{const owner={active:true,busy:false};life.current=owner;return()=>{owner.active=false;};},[key]);return{life,lease,current:owner=>life.current===owner&&owner.active&&isSessionGenerationCurrent(lease)};}

function ActionResult({ title, message }) {
  return (
    <div className="bb-auth-result" role="status">
      <CheckCircle2 size={32} aria-hidden="true" />
      <h2>{title}</h2>
      <p>{message}</p>
      <Link to="/login">Đăng nhập <ArrowRight size={16} /></Link>
    </div>
  );
}

function SubmitButton({ busy, children }) {
  return (
    <button className="bb-auth-submit" type="submit" disabled={busy} aria-busy={busy}>
      <span>{busy ? 'Đang xử lý…' : children}</span><ArrowRight size={17} aria-hidden="true" />
    </button>
  );
}

export function ForgotPassword() { return <RecoveryCodeForm/>; }

export function ResetPassword() {
  const [params] = useSearchParams();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const token = params.get('token');
  const {life,current}=useRequestLife(token);
  useEffect(()=>{setDone(false);setError('');setBusy(false);setPassword('');},[token]);
  const validToken=typeof token==='string'&&/^[a-f0-9]{64}$/.test(token);
  const validPassword = password.length >= 10 && password.length <= 128;
  const submit = async (event) => {
    event.preventDefault();
    const owner=life.current;if(owner.busy||!current(owner)||!validToken)return;
    if (!validPassword) {
      setError('Dùng từ 10 đến 128 ký tự.');
      return;
    }
    owner.busy=true;setBusy(true);
    setError('');
    try {
      await authApi.resetPassword(token, password);
      if(current(owner))setDone(true);
    } catch (requestError) {
      if(current(owner))setError(requestError.message || 'Liên kết không hợp lệ hoặc đã hết hạn. Yêu cầu một liên kết mới.');
    } finally {
      owner.busy=false;if(life.current===owner&&owner.active)setBusy(false);
    }
  };
  return (
    <AuthShell mode="recovery" eyebrow="Bảo mật tài khoản" title="Đặt lại mật khẩu" description="Mật khẩu mới sẽ thu hồi các phiên đăng nhập đang hoạt động.">
      {!validToken ? <div className="bb-auth-alert" role="alert">Liên kết đặt lại không hợp lệ. Hãy yêu cầu một liên kết mới.</div> : done ? (
        <ActionResult title="Mật khẩu đã được thay đổi" message="Đăng nhập lại bằng mật khẩu mới để tiếp tục." />
      ) : (
        <form onSubmit={submit} className="bb-auth-form">
          <AuthField id="reset-password" label="Mật khẩu mới" required error={error} hint="Từ 10 đến 128 ký tự.">
            <PasswordControl label="mật khẩu mới" autoComplete="new-password" maxLength={128} value={password} onChange={(event) => { setPassword(event.target.value); setError(''); }} />
          </AuthField>
          <SubmitButton busy={busy}>Đặt lại mật khẩu</SubmitButton>
        </form>
      )}
      <p className="bb-auth-guest"><Link to="/forgot-password">Yêu cầu liên kết mới</Link></p>
    </AuthShell>
  );
}

