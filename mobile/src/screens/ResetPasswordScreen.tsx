import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';

import { authApi } from '../api/auth';
import AuthField from '../components/AuthField';
import AuthResult from '../components/AuthResult';
import AuthScreenLayout from '../components/AuthScreenLayout';
import { editorial } from '../components/editorialArt';
import { space } from '../theme';
import { AppButton, Notice } from '../ui';
import type { AuthStackParamList } from '../navigation/authTypes';
import { captureApiSession, clearApiSession, isApiSessionCurrent } from '../api/client';
import { ApiError } from '../utils/requestError';

type Props = NativeStackScreenProps<AuthStackParamList, 'ResetPassword'>;

const validPassword = (value: string) => value.length >= 10 && value.length <= 128;
const validToken = (value: string) => /^[a-f0-9]{64}$/.test(value);
const validRequestId = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

export default function ResetPasswordScreen(props: Props) {
  return <ResetPasswordForm key={JSON.stringify([props.route.key, props.route.params?.token ?? null, props.route.params?.requestId ?? null])} {...props} />;
}
export function ResetPasswordForm({ navigation, route }: Props) {
  const [token, setToken] = useState(route.params?.token ?? '');
  const codeMode = route.params?.requestId !== undefined;
  const [challenge, setChallenge] = useState(() => ({ requestId: route.params?.requestId ?? '', expiresAt: route.params?.expiresAt ?? 0, resendAt: route.params?.resendAt ?? Date.now() + 60000 }));
  const [code, setCode] = useState('');
  const [now, setNow] = useState(Date.now);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [isLoading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [completed, setCompleted] = useState(false);
  const lifecycle = useRef({ active: true, busy: false }), renderedLease = captureApiSession();
  useEffect(() => { const life = { active: true, busy: false }; lifecycle.current = life; return () => { life.active = false; }; }, []);
  const blocked = () => !lifecycle.current.active || lifecycle.current.busy || !isApiSessionCurrent(renderedLease);
  const expired = codeMode && challenge.expiresAt > 0 && challenge.expiresAt <= now;
  const resendSeconds = Math.max(0, Math.ceil((challenge.resendAt - now) / 1000));
  useEffect(() => { if (!codeMode || completed) return; const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, [codeMode, completed]);

  const resend = async () => {
    if (blocked() || !codeMode || !route.params?.email || Date.now() < challenge.resendAt) return;
    const life = lifecycle.current, lease = captureApiSession(); life.busy = true;
    const current = () => lifecycle.current === life && life.active && isApiSessionCurrent(lease);
    setLoading(true); setError(null);
    try {
      const result = await authApi.requestRecoveryCode(route.params.email, lease);
      if (current()) { const stamp = Date.now(); setChallenge({ requestId: result.requestId, expiresAt: stamp + result.expiresIn * 1000, resendAt: stamp + result.resendAfter * 1000 }); setCode(''); setSubmitted(false); setNow(stamp); }
    } catch (reason) {
      if (current()) { setError(reason instanceof Error ? reason.message : 'Chưa gửi lại được mã. Vui lòng thử lại.'); if (reason instanceof ApiError && reason.status === 429 && reason.retryAfterMs) setChallenge(value => ({ ...value, resendAt: Date.now() + reason.retryAfterMs! })); }
    } finally { if (lifecycle.current === life && life.active) { life.busy = false; setLoading(false); } }
  };

  const submit = async () => {
    if (blocked()) return;
    setSubmitted(true);
    setError(null);
    if ((codeMode ? !validRequestId(challenge.requestId) || !/^\d{6}$/.test(code.trim()) || expired : !validToken(token.trim())) || !validPassword(password) || password !== confirmPassword) return;
    const life = lifecycle.current, lease = captureApiSession(); life.busy = true;
    const current = () => lifecycle.current === life && life.active && isApiSessionCurrent(lease);
    setLoading(true);
    try {
      if (codeMode) await authApi.resetWithCode(challenge.requestId, code.trim(), password, lease);
      else await authApi.resetPassword(token.trim(), password, lease);
      if (current()) { clearApiSession(lease); setCompleted(true); }
    } catch (reason) {
      if (current()) setError(codeMode && reason instanceof ApiError && reason.status === 400 ? 'Mã không hợp lệ hoặc đã hết hạn. Hãy kiểm tra mã hoặc yêu cầu mã mới.' : reason instanceof Error ? reason.message : 'Không thể đặt lại mật khẩu. Vui lòng thử lại.');
    } finally {
      if (lifecycle.current === life && life.active) { life.busy = false; setLoading(false); }
    }
  };

  return (
    <AuthScreenLayout image={editorial.authRecovery} title="Đặt lại mật khẩu" onBack={() => { if (!blocked()) navigation.canGoBack() ? navigation.goBack() : navigation.replace('Login'); }}>
      {completed ? (
        <AuthResult icon="checkmark" title="Đổi mật khẩu thành công" message="Các phiên cũ đã được thu hồi. Hãy đăng nhập lại bằng mật khẩu mới." actionLabel="Đăng nhập" onAction={() => { if (!blocked()) navigation.replace('Login'); }} />
      ) : (
        <>
          {codeMode ? <>
            <Notice tone="info" message={`Yêu cầu đã được tiếp nhận. Nếu tài khoản hợp lệ, mã xác nhận sẽ được gửi đến ${route.params?.email ?? 'email đã đăng ký'}. Kiểm tra cả thư rác. Mã chỉ dùng một lần.`} style={styles.notice} />
            <AuthField label="Mã xác nhận" icon="key-outline" value={code} editable={!isLoading} maxLength={6} onChangeText={value => { if (!blocked()) setCode(value.replace(/\D/g, '').slice(0, 6)); }} placeholder="Nhập 6 chữ số trong email" keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" error={expired ? 'Mã đã hết hạn. Vui lòng yêu cầu mã mới.' : submitted && (!validRequestId(challenge.requestId) || !/^\d{6}$/.test(code.trim())) ? 'Vui lòng nhập đúng mã gồm 6 chữ số.' : undefined} />
            <AppButton variant="ghost" compact label={resendSeconds > 0 ? `Gửi lại mã sau ${resendSeconds}s` : 'Gửi lại mã xác nhận'} disabled={isLoading || resendSeconds > 0 || !route.params?.email} onPress={() => void resend()} />
          </> : !validToken(route.params?.token ?? '') && (
            <AuthField label="Mã đặt lại mật khẩu" icon="key-outline" value={token} editable={!isLoading} maxLength={64} onChangeText={value => { if (!blocked()) setToken(value); }} placeholder="Dán mã từ email" autoCapitalize="none" autoCorrect={false} error={submitted && !validToken(token.trim()) ? 'Mã đặt lại mật khẩu không hợp lệ.' : undefined} />
          )}
          <AuthField label="Mật khẩu mới" icon="lock-closed-outline" password value={password} editable={!isLoading} maxLength={128} onChangeText={value => { if (!blocked()) setPassword(value); }} placeholder="Tối thiểu 10 ký tự" helper="Từ 10 đến 128 ký tự." autoComplete="new-password" textContentType="newPassword" error={submitted && !validPassword(password) ? 'Mật khẩu phải có từ 10 đến 128 ký tự.' : undefined} />
          <AuthField label="Xác nhận mật khẩu mới" icon="shield-checkmark-outline" password value={confirmPassword} editable={!isLoading} maxLength={128} onChangeText={value => { if (!blocked()) setConfirmPassword(value); }} placeholder="Nhập lại mật khẩu mới" autoComplete="new-password" textContentType="newPassword" returnKeyType="done" onSubmitEditing={() => void submit()} error={submitted && confirmPassword !== password ? 'Mật khẩu xác nhận không khớp.' : undefined} />
          {!!error && <Notice tone="error" message={error} style={styles.notice} />}
          <AppButton label="Đổi mật khẩu" loading={isLoading} onPress={() => void submit()} />
        </>
      )}
    </AuthScreenLayout>
  );
}

const styles = StyleSheet.create({ notice: { marginBottom: space.lg } });
