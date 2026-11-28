import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';

import { authApi } from '../api/auth';
import AuthField from '../components/AuthField';
import AuthScreenLayout from '../components/AuthScreenLayout';
import { editorial } from '../components/editorialArt';
import { space } from '../theme';
import { AppButton, Notice } from '../ui';
import type { AuthStackParamList } from '../navigation/authTypes';
import { captureApiSession, isApiSessionCurrent } from '../api/client';

type Props = NativeStackScreenProps<AuthStackParamList, 'ForgotPassword'>;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function ForgotPasswordScreen({ navigation }: Props) {
  const [email, setEmail] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [isLoading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lifecycle = useRef({ active: true, busy: false }), renderedLease = captureApiSession();
  useEffect(() => { const life = { active: true, busy: false }; lifecycle.current = life; return () => { life.active = false; }; }, []);
  const blocked = () => !lifecycle.current.active || lifecycle.current.busy || !isApiSessionCurrent(renderedLease);
  const validEmail = email.trim().length <= 254 && EMAIL_PATTERN.test(email.trim());

  const submit = async () => {
    if (blocked()) return;
    setSubmitted(true);
    setError(null);
    if (!validEmail) return;
    const life = lifecycle.current, lease = captureApiSession(); life.busy = true;
    const current = () => lifecycle.current === life && life.active && isApiSessionCurrent(lease);
    setLoading(true);
    try {
      const normalizedEmail = email.trim().toLowerCase();
      const result = await authApi.requestRecoveryCode(normalizedEmail, lease);
      if (current()) { const now = Date.now(); navigation.navigate('ResetPassword', { requestId: result.requestId, email: normalizedEmail, expiresAt: now + result.expiresIn * 1000, resendAt: now + result.resendAfter * 1000 }); }
    } catch (reason) {
      if (current()) setError(reason instanceof Error ? reason.message : 'Không thể gửi yêu cầu. Vui lòng thử lại.');
    } finally {
      if (lifecycle.current === life && life.active) { life.busy = false; setLoading(false); }
    }
  };

  return (
    <AuthScreenLayout image={editorial.authRecovery} title="Quên mật khẩu" subtitle="Nhập email đã đăng ký để nhận mã xác nhận gồm 6 chữ số. Mã có hiệu lực trong 10 phút." onBack={() => { if (!blocked()) navigation.canGoBack() ? navigation.goBack() : navigation.replace('Login'); }}>
      <AuthField label="Email" icon="mail-outline" value={email} editable={!isLoading} maxLength={254} onChangeText={value => { if (!blocked()) setEmail(value); }} placeholder="email@example.com" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress" returnKeyType="send" onSubmitEditing={() => void submit()} error={submitted && !validEmail ? 'Vui lòng nhập email hợp lệ.' : undefined} />
      {!!error && <Notice tone="error" message={error} style={styles.notice} />}
      <AppButton label="Gửi mã xác nhận" loading={isLoading} onPress={() => void submit()} />
    </AuthScreenLayout>
  );
}

const styles = StyleSheet.create({ notice: { marginBottom: space.lg } });
