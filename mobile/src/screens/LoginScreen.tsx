import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import AuthField from '../components/AuthField';
import AuthScreenLayout from '../components/AuthScreenLayout';
import { colors, space, type } from '../theme';
import { useAuth } from '../context/AuthContext';
import { AppButton, Notice } from '../ui';
import type { AuthStackParamList } from '../navigation/authTypes';
import { captureApiSession, isApiSessionCurrent } from '../api/client';

type Props = NativeStackScreenProps<AuthStackParamList, 'Login'>;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export default function LoginScreen({ navigation, route }: Props) {
  const { login, user, phase, isSubmitting, error, clearError, canRetry, retryRestore } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const lifecycle = useRef({ active: true, busy: false }), navigated = useRef(false);
  const entered = useRef(false), entryLease = useRef(captureApiSession());
  useEffect(() => { const life = { active: true, busy: false }; lifecycle.current = life; return () => { life.active = false; }; }, []);
  useEffect(() => { if (!entered.current) { entered.current = true; if (isApiSessionCurrent(entryLease.current)) clearError(); } }, []);
  const finish = () => {
    if (!lifecycle.current.active || navigated.current) return;
    navigated.current = true;
    if (route.params?.returnTo === 'previous' && navigation.canGoBack()) navigation.goBack();
    else navigation.replace('MainTabs', { screen: 'TaiKhoan' });
  };
  useEffect(() => { if (user?.workspace === 'CUSTOMER' && phase === 'AUTHENTICATED') finish(); }, [user?.id, user?.sessionId, phase]);
  const validEmail = email.trim().length <= 254 && EMAIL_PATTERN.test(email.trim());
  const normalizedPassword = password.trim();
  const validPassword = normalizedPassword.length >= 1 && normalizedPassword.length <= 128;
  const blocked = () => !lifecycle.current.active || lifecycle.current.busy || isSubmitting;
  const submit = async () => {
    if (blocked()) return;
    setSubmitted(true); clearError();
    if (!validEmail || !validPassword) return;
    const life = lifecycle.current; life.busy = true;
    try { await login(email, normalizedPassword); if (lifecycle.current === life && life.active) { setPassword(''); setEmail(''); } }
    catch { /* The current provider exposes normalized errors and recovery. */ }
    finally { if (lifecycle.current === life) life.busy = false; }
  };
  return (
    <AuthScreenLayout title="Chào mừng trở lại" onBack={() => { if (!blocked()) navigation.canGoBack() ? navigation.goBack() : navigation.replace('MainTabs'); }}>
      <AuthField label="Email" icon="mail-outline" value={email} onChangeText={value => { if (!blocked()) { setEmail(value); if (error) clearError(); } }} editable={!isSubmitting} maxLength={254} placeholder="email@example.com" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress" returnKeyType="next" error={submitted && !validEmail ? 'Vui lòng nhập email hợp lệ.' : undefined} />
      <AuthField label="Mật khẩu" icon="lock-closed-outline" password value={password} onChangeText={value => { if (!blocked()) { setPassword(value); if (error) clearError(); } }} onBlur={() => { if (!blocked()) setPassword(current => current.trim()); }} editable={!isSubmitting} maxLength={128} placeholder="Nhập mật khẩu" autoComplete="current-password" textContentType="password" returnKeyType="done" onSubmitEditing={() => void submit()} error={submitted && !validPassword ? 'Vui lòng nhập mật khẩu từ 1 đến 128 ký tự.' : undefined} />
      <Pressable accessibilityRole="link" disabled={isSubmitting} onPress={() => { if (!blocked()) navigation.navigate('ForgotPassword'); }} style={styles.forgot}><Text style={styles.forgotText}>Quên mật khẩu?</Text></Pressable>
      {!!error && <Notice tone="error" message={error} style={styles.notice} actionLabel={canRetry ? 'Thử lại' : undefined} onAction={canRetry ? () => { if (!blocked()) void retryRestore().catch(() => {}); } : undefined} />}
      <AppButton label="Đăng nhập" loading={isSubmitting} onPress={() => void submit()} />
      <View style={styles.switchRow}><Text style={styles.switchLabel}>Chưa có tài khoản?</Text><Pressable accessibilityRole="link" disabled={isSubmitting} onPress={() => { if (!blocked()) navigation.navigate('Register', route.params); }} style={styles.switchAction}><Text style={styles.switchActionText}>Đăng ký khách hàng</Text></Pressable></View>
    </AuthScreenLayout>
  );
}
const styles = StyleSheet.create({
  forgot: { alignSelf: 'flex-end', minHeight: 44, justifyContent: 'center', marginTop: -space.sm, marginBottom: space.md },
  forgotText: { ...type.secondaryStrong, color: colors.primary },
  notice: { marginBottom: space.lg },
  switchRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', flexWrap: 'wrap', gap: space.xs, marginTop: space.lg },
  switchLabel: { ...type.secondary },
  switchAction: { minHeight: 44, justifyContent: 'center' },
  switchActionText: { ...type.secondaryStrong, color: colors.primary },
});
