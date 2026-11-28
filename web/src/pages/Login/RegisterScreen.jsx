import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, ArrowLeft, Check, Store, Info, LogOut, UserRound } from 'lucide-react';
import {BrandLogo} from '../../components/brand/BrandLogo';
import '../../styles/business-registration-notice.css';
import {BRAND} from '../../config/brand';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { AuthField, AuthInput, AuthShell, PasswordControl } from '../../components/public/AuthShell';
import GoogleSignIn from '../../components/public/GoogleSignIn';
import { useAuthStore } from '../../store/authStore';

import { businessRegistrationTarget, registrationReturnPath, sessionReturnPath } from '../../utils/registrationIntent';
import {Button} from '../../components/ui';
import {authApi} from '../../api/apiClient.js';

import {captureSessionGeneration,isSessionGenerationCurrent} from '../../utils/sessionGeneration.js';
const fieldIds = ['fullName', 'email', 'password', 'confirmPassword', 'terms'];

function validate(form) {
  const errors = {};
  const name = form.fullName.trim();
  const email = form.email.trim();
  if (name.length < 2) errors.fullName = 'Nhập họ và tên có ít nhất 2 ký tự.';
  else if (name.length > 120) errors.fullName = 'Họ và tên không được vượt quá 120 ký tự.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) errors.email = 'Nhập email hợp lệ, tối đa 254 ký tự.';
  if (form.password.length < 10) {
    errors.password = 'Dùng từ 10 đến 128 ký tự.';
  } else if (form.password.length > 128) errors.password = 'Mật khẩu không được vượt quá 128 ký tự.';
  if (form.confirmPassword !== form.password) errors.confirmPassword = 'Mật khẩu nhập lại chưa khớp.';
  if (!form.terms) errors.terms = 'Bạn cần đồng ý điều khoản sử dụng và chính sách bảo mật để đăng ký.';
  return errors;
}

function passwordStrength(password) {
  const checks = [password.length >= 10, /[a-z]/.test(password), /[A-Z]/.test(password), /\d/.test(password)];
  const score = checks.filter(Boolean).length;
  return { score, label: ['Chưa nhập', 'Rất yếu', 'Yếu', 'Khá', 'Tốt'][score] };
}

export function RegisterScreen({accountType='BUSINESS_OWNER'}={}) {
  const navigate = useNavigate();
  const location = useLocation();
  const customer = accountType === 'CUSTOMER';
  const returnPath = registrationReturnPath(location);
  const { register, logout, isAuthenticated, user } = useAuthStore();
  const [form, setForm] = useState({ fullName: '', email: '', password: '', confirmPassword: '', terms: false });
  const [touched, setTouched] = useState({});
  const [serverFieldErrors, setServerFieldErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState(null);
  const [code, setCode] = useState('');
  const errors = useMemo(() => validate(form), [form]);
  const strength = useMemo(() => passwordStrength(form.password), [form.password]);

  const life=useRef({active:false,busy:false}),renderLease=captureSessionGeneration();
  useEffect(()=>{const owner={active:true,busy:false};life.current=owner;return()=>{owner.active=false;};},[]);
  if(isAuthenticated()){
    if(!customer&&user?.sessionType!=='salon')return <main className="bb-business-registration-notice"><Link className="bb-business-registration-notice__brand" to="/" aria-label="GlowMe — trang chủ"><BrandLogo size={38}/></Link><section className="bb-business-registration-notice__card" aria-labelledby="business-registration-title"><span className="bb-business-registration-notice__icon" aria-hidden="true"><Store size={29} strokeWidth={1.6}/></span><span className="bb-business-registration-notice__eyebrow">GLOWME BUSINESS</span><h1 id="business-registration-title">Đăng ký cơ sở của bạn</h1><p className="bb-business-registration-notice__intro">Chuyển sang tài khoản chủ cơ sở để bắt đầu.</p>
      <div className="bb-business-registration-notice__account"><span aria-hidden="true"><UserRound size={21}/></span><div><small>ĐANG ĐĂNG NHẬP · {user?.sessionType==='customer'?'KHÁCH HÀNG':'QUẢN TRỊ VIÊN'}</small><strong>{user?.fullName}</strong><p>{user?.email}</p></div></div>
      <div className="bb-business-registration-notice__info"><Info size={18} aria-hidden="true"/><p>Để tạo tài khoản chủ cơ sở, bạn cần đăng xuất tài khoản hiện tại. Sau đó, bạn có thể đăng ký mới hoặc đăng nhập bằng tài khoản cơ sở đã có.</p></div>
      {serverError&&<p role="alert" className="my-3 text-sm text-[var(--bb-danger)]">{serverError}</p>}
      <div className="bb-business-registration-notice__actions"><Button loading={loading} onClick={async()=>{if(life.current.busy)return;life.current.busy=true;setLoading(true);try{const current=await logout();if(current&&life.current.active&&!useAuthStore.getState().user)navigate('/register/business',{replace:true});}catch{setServerError('Chưa thể kết thúc phiên đăng nhập. Vui lòng thử lại.');}finally{life.current.busy=false;setLoading(false);}}}><LogOut size={17}/>Đăng xuất và đăng ký cơ sở<ArrowRight size={17}/></Button><Link to={sessionReturnPath(user,{})}>Giữ tài khoản hiện tại</Link></div>
    </section><Link className="bb-business-registration-notice__back" to="/for-business"><ArrowLeft size={15}/>Quay lại trang dành cho cơ sở</Link></main>;
    return <Navigate to={!customer?businessRegistrationTarget(user?.sessionType):sessionReturnPath(user,location)} replace />;
  }

  const update = (field) => (event) => {
    const value = field === 'terms' ? event.target.checked : event.target.value;
    setForm((current) => ({ ...current, [field]: value }));
    setServerFieldErrors((current) => ({ ...current, [field]: '' }));
    setServerError('');
  };
  const blur = (field) => () => setTouched((current) => ({ ...current, [field]: true }));
  const errorFor = (field) => touched[field] ? serverFieldErrors[field] || errors[field] : '';

  const submit = async (event) => {
    event.preventDefault();
    const owner=life.current;if(owner.busy||!owner.active||!isSessionGenerationCurrent(renderLease))return;
    setTouched(Object.fromEntries(fieldIds.map((field) => [field, true])));
    const currentErrors = validate(form);
    const firstInvalid = fieldIds.find((field) => currentErrors[field]);
    if (firstInvalid) {
      document.getElementById(`register-${firstInvalid}`)?.focus();
      return;
    }
    owner.busy=true;setLoading(true);
    setServerError('');
    try {
      const registered=await register({
        accountType: customer ? 'CUSTOMER' : 'BUSINESS_OWNER',
        fullName: form.fullName.trim(),
        email: form.email.trim().toLowerCase(),
        password: form.password,
      });
      if(life.current!==owner||!owner.active||useAuthStore.getState().user)return;
      setPending({...registered,email:form.email.trim().toLowerCase(),lease:captureSessionGeneration(),resendAt:Date.now()+registered.resendAfter*1000});setCode('');
    } catch (error) {
      if(life.current!==owner||!owner.active||error.code==='STALE_SESSION'||useAuthStore.getState().user)return;
      if (error.status === 409 && /email/i.test(error.message)) {
        setTouched((current) => ({ ...current, email: true }));
        setServerFieldErrors((current) => ({ ...current, email: 'Email này đã có tài khoản.' }));
        setServerError('Email này đã có tài khoản. Đăng nhập hoặc dùng chức năng quên mật khẩu.');
        document.getElementById('register-email')?.focus();
      } else {
        const field = error.status === 400 ? [
          [/email/i, 'email'],
          [/mật khẩu|password/i, 'password'], [/họ tên|fullName/i, 'fullName'],
        ].find(([pattern]) => pattern.test(error.message || ''))?.[1] : null;
        const message = !error.status ? 'Chưa thể kết nối. Kiểm tra kết nối mạng rồi thử lại.'
          : error.status === 429 ? 'Bạn đang thao tác quá nhanh. Đợi một lát rồi thử lại.'
            : field && /^(Email|Số điện thoại|Mật khẩu|Họ tên)/i.test(error.message) ? error.message
              : 'Chưa thể tạo tài khoản. Kiểm tra thông tin và thử lại sau.';
        if (field) {
          setServerFieldErrors((current) => ({ ...current, [field]: message }));
          document.getElementById(`register-${field}`)?.focus();
        }
        setServerError(message);
      }
    } finally {
      owner.busy=false;if(life.current===owner&&owner.active)setLoading(false);
    }
  };

  const verify = async event => {
    event.preventDefault();const owner=life.current;
    if(owner.busy||!owner.active||!pending||!isSessionGenerationCurrent(pending.lease)||!/^\d{6}$/.test(code))return;
    owner.busy=true;setLoading(true);setServerError('');
    try {
      const result=await authApi.verifyRegistration(pending.requestId,code,pending.lease);
      if(life.current!==owner||!owner.active||!isSessionGenerationCurrent(pending.lease))return;
      if(result?.success!==true)throw new Error('Chưa xác nhận được kết quả.');
      setForm(current=>({...current,password:'',confirmPassword:''}));
      toast.success('Email đã được xác minh. Bạn có thể đăng nhập.');
      navigate(customer?'/login':'/login?from=%2Fregister%2Fbusiness',{replace:true});
    } catch(error) {if(life.current===owner&&owner.active&&isSessionGenerationCurrent(pending.lease))setServerError(error.status===429?'Bạn đã thử quá nhiều lần. Vui lòng đợi hoặc gửi yêu cầu mới.':'Mã không đúng hoặc đã hết hạn. Hãy kiểm tra email và thử lại.');}
    finally {owner.busy=false;if(life.current===owner&&owner.active)setLoading(false);}
  };
  if(pending)return <AuthShell mode="register" audience={customer?'customer':'business'} eyebrow={BRAND.name} title="Xác minh email" description="Nếu email có thể đăng ký, bạn sẽ nhận được mã gồm 6 chữ số. Mã có hiệu lực 10 phút.">
    <p className="mb-5 text-sm">Kiểm tra hộp thư <strong>{pending.email}</strong>. Nếu email đã có tài khoản, hãy đăng nhập hoặc dùng chức năng quên mật khẩu.</p>
    <form className="bb-auth-form" onSubmit={verify}><AuthField id="registration-code" label="Mã xác minh" required><AuthInput inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} disabled={loading} onChange={e=>setCode(e.target.value.replace(/\D/g,''))}/></AuthField>
    {serverError&&<div className="bb-auth-alert" role="alert">{serverError}</div>}<button className="bb-auth-submit" type="submit" disabled={loading||!/^\d{6}$/.test(code)}>{loading?'Đang xác minh…':'Xác minh email'}</button></form>
    <button type="button" className="mt-5" disabled={loading} onClick={()=>{if(Date.now()<pending.resendAt){setServerError('Vui lòng đợi một phút trước khi gửi lại mã.');return;}setPending(null);setServerError('');setCode('');}}>Quay lại để gửi mã mới</button>
    <div className="bb-auth-alternate"><Link to="/login">Đăng nhập</Link><Link to="/forgot-password">Quên mật khẩu</Link></div>
  </AuthShell>;

  return (
    <AuthShell
      mode="register"
      audience={customer?'customer':'business'}
      eyebrow={customer ? BRAND.name : BRAND.business}
      title={customer ? "Tạo tài khoản khách hàng" : "Tạo tài khoản chủ doanh nghiệp"}
      description={customer ? `Đặt và theo dõi lịch hẹn của bạn trên Web hoặc ứng dụng ${BRAND.name}.` : "Chỉ cần thông tin tài khoản trước. Sau đó bạn có thể hoàn thiện hồ sơ cơ sở theo từng bước."}
    >
      <form className="bb-auth-form bb-auth-form--register" onSubmit={submit} noValidate>
        <AuthField id="register-fullName" label="Họ và tên" required error={errorFor('fullName')}>
          <AuthInput autoComplete="name" maxLength={120} value={form.fullName} onChange={update('fullName')} onBlur={blur('fullName')} />
        </AuthField>
        <AuthField id="register-email" label="Địa chỉ email" required error={errorFor('email')}>
          <AuthInput type="email" inputMode="email" autoComplete="email" maxLength={254} value={form.email} onChange={update('email')} onBlur={blur('email')} />
        </AuthField>
        <AuthField id="register-password" label="Mật khẩu" required error={errorFor('password')} hint="Từ 10 đến 128 ký tự.">
          <PasswordControl label="mật khẩu" autoComplete="new-password" maxLength={128} value={form.password} onChange={update('password')} onBlur={blur('password')} />
        </AuthField>
        <div className="bb-auth-strength" data-score={strength.score} aria-live="polite">
          <div aria-hidden="true">{[1, 2, 3, 4].map((step) => <span key={step} className={strength.score >= step ? 'is-filled' : ''} />)}</div>
          <p>Độ mạnh mật khẩu: <strong>{strength.label}</strong></p>
        </div>
        <AuthField id="register-confirmPassword" label="Nhập lại mật khẩu" required error={errorFor('confirmPassword')}>
          <PasswordControl label="mật khẩu nhập lại" autoComplete="new-password" maxLength={128} value={form.confirmPassword} onChange={update('confirmPassword')} onBlur={blur('confirmPassword')} />
        </AuthField>
        <div className={`bb-auth-consent ${errorFor('terms') ? 'has-error' : ''}`}>
          <input id="register-terms" type="checkbox" checked={form.terms} onChange={update('terms')} onBlur={blur('terms')} aria-invalid={Boolean(errorFor('terms'))} aria-describedby={errorFor('terms') ? 'register-terms-error' : undefined} />
          <label htmlFor="register-terms"><span aria-hidden="true"><Check size={14} /></span>Tôi đồng ý với điều khoản sử dụng và chính sách bảo mật của {BRAND.name}.</label>
          {errorFor('terms') ? <p id="register-terms-error" role="alert">{errorFor('terms')}</p> : null}
        </div>
        {serverError ? <div className="bb-auth-alert" role="alert">{serverError}</div> : null}
        <button className="bb-auth-submit" type="submit" disabled={loading} aria-busy={loading}>
          <span>{loading ? 'Đang tạo tài khoản…' : 'Tạo tài khoản'}</span><ArrowRight size={17} aria-hidden="true" />
        </button>
      </form>
      <GoogleSignIn accountType={accountType} disabled={loading||!form.terms} consentRequired={!form.terms} onBusyChange={setLoading}/>
      <div className="bb-auth-alternate">
        <p>Đã có tài khoản?</p><Link to={customer ? returnPath ? `/login?from=${encodeURIComponent(returnPath)}` : "/login" : "/login?from=%2Fregister%2Fbusiness"} state={{ from: customer ? returnPath : "/register/business" }}>Đăng nhập</Link>
      </div>
    </AuthShell>
  );
}

export default RegisterScreen;
