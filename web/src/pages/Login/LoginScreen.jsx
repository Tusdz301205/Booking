import React, { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import {BRAND} from '../../config/brand';
import toast from 'react-hot-toast';
import { useAuthStore } from '../../store/authStore';
import { AuthField, AuthInput, AuthShell, PasswordControl } from '../../components/public/AuthShell';
import GoogleSignIn from '../../components/public/GoogleSignIn';

import { registrationReturnPath, sessionReturnPath } from '../../utils/registrationIntent.js';

export function LoginScreen({showExplore=true}={}) {
  const navigate = useNavigate();
  const location = useLocation();
  const { login, logout, isAuthenticated, user } = useAuthStore();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(typeof location.state?.logoutError==='string'?location.state.logoutError:'');
  const [fieldErrors, setFieldErrors] = useState({});
  useEffect(() => {
    if (typeof location.state?.logoutError === 'string') setError(location.state.logoutError);
  }, [location.key, location.state?.logoutError]);

  const requestedPath = registrationReturnPath(location);
  const requestedPage = requestedPath ? new URL(requestedPath, "https://beautybook.invalid").pathname.replace(/\/$/, "").toLowerCase() : "";
  const managementSignup = /^\/(?:salon|admin)(?:\/|$)/.test(requestedPage) || ["/register", "/register/business"].includes(requestedPage);
  const businessLogin = /^\/salon(?:\/|$)/.test(requestedPage) || ["/register", "/register/business"].includes(requestedPage);
  const requestedWorkspace = businessLogin ? 'SALON' : /^\/admin(?:\/|$)/.test(requestedPage) ? 'PLATFORM' : null;
  const matchesRequestedWorkspace = !requestedWorkspace || user?.sessionType === (requestedWorkspace === 'SALON' ? 'salon' : 'admin');
  if (isAuthenticated()&&matchesRequestedWorkspace&&['admin','salon','customer'].includes(user?.sessionType)) return <Navigate to={sessionReturnPath(user,location)} replace />;

  const submit = async (event) => {
    event.preventDefault();
    if (loading) return;
    const validation = {};
    const normalizedEmail = email.trim();
    if (!normalizedEmail) validation.email = 'Nhập địa chỉ email của bạn.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) validation.email = 'Nhập địa chỉ email hợp lệ.';
    if (!password) validation.password = 'Nhập mật khẩu của bạn.';
    else if (password.length < 6) validation.password = 'Mật khẩu cần ít nhất 6 ký tự.';
    setFieldErrors(validation);
    setError('');
    if (Object.keys(validation).length) {
      event.currentTarget?.elements.namedItem(validation.email ? 'login-email' : 'login-password')?.focus();
      return;
    }
    setLoading(true);
    try {
      // Business/admin entry must not fall back to an existing Customer grant.
      const loggedIn = requestedWorkspace
        ? await login(email.trim(), password, {workspace:requestedWorkspace})
        : await login(email.trim(), password);
      if(!['admin','salon','customer'].includes(loggedIn.sessionType)){await logout();throw new Error('Tài khoản không có không gian hợp lệ.');}
      if(requestedWorkspace&&loggedIn.sessionType!==(requestedWorkspace==='SALON'?'salon':'admin')){await logout();throw new Error('Tài khoản không có quyền truy cập không gian quản lý này.');}
      toast.success(`Chào mừng ${loggedIn.fullName || 'bạn'}`);
      navigate(sessionReturnPath(loggedIn,location), { replace: true });
    } catch (err) {
      setError(err.message || 'Không thể đăng nhập. Kiểm tra kết nối rồi thử lại.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      mode="login"
      audience={businessLogin?'business':'customer'}
      eyebrow={businessLogin ? BRAND.business : "Chào mừng trở lại"}
      title={businessLogin ? "Đăng nhập cơ sở" : `Đăng nhập ${BRAND.name}`}
      description={businessLogin ? "Quản lý lịch hẹn và cơ sở của bạn." : "Dùng tài khoản đã đăng ký hoặc thông tin được doanh nghiệp cấp."}
    >
      <form onSubmit={submit} className="bb-auth-form" noValidate>
        <AuthField id="login-email" label="Địa chỉ email" required error={fieldErrors.email}>
          <AuthInput type="email" inputMode="email" autoComplete="email" required value={email} onChange={(event) => {setEmail(event.target.value);setFieldErrors(errors => ({...errors, email: undefined}));}} />
        </AuthField>
        <AuthField id="login-password" label="Mật khẩu" required error={fieldErrors.password}>
          <PasswordControl label="mật khẩu" autoComplete="current-password" required minLength={6} value={password} onChange={(event) => {setPassword(event.target.value);setFieldErrors(errors => ({...errors, password: undefined}));}} />
        </AuthField>
        {error ? <div className="bb-auth-alert" role="alert">{error}</div> : null}
        <div className="bb-auth-form__between">
          <Link to="/forgot-password">Quên mật khẩu?</Link>
        </div>
        <button className="bb-auth-submit" type="submit" disabled={loading} aria-busy={loading}>
          <span>{loading ? 'Đang đăng nhập…' : 'Đăng nhập'}</span><ArrowRight size={17} aria-hidden="true" />
        </button>
      </form>
      <GoogleSignIn accountType={businessLogin?'BUSINESS_OWNER':'CUSTOMER'} disabled={loading} onBusyChange={setLoading}/>
      <div className="bb-auth-alternate">
        <p>{businessLogin ? 'Chưa có tài khoản chủ cơ sở?' : `Chưa có tài khoản ${BRAND.name}?`}</p>
        <Link to={requestedPage === "/register/business" ? requestedPath : requestedPath ? `${managementSignup ? "/register" : "/register/customer"}?from=${encodeURIComponent(requestedPath)}` : "/register/customer"} state={requestedPath ? { from: requestedPath } : undefined}>{businessLogin ? 'Đăng ký cơ sở' : 'Tạo tài khoản'}</Link>
      </div>
      {!managementSignup && <p className="bb-auth-guest"><Link to="/for-business">Dành cho chủ cơ sở</Link></p>}
      {showExplore?<p className="bb-auth-guest">Bạn có thể khám phá cơ sở trước khi đăng nhập. <Link to="/">Khám phá {BRAND.name}</Link></p>:null}
    </AuthShell>
  );
}

export default LoginScreen;
