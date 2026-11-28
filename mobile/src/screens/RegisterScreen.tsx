import { authApi } from '../api/auth';
import type { CustomerRegistration } from '../types/auth';
import { BRAND } from '../config/brand';
import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';

import AuthField from '../components/AuthField';
import AuthScreenLayout from '../components/AuthScreenLayout';
import { editorial } from '../components/editorialArt';
import { colors, space, type } from '../theme';
import { useAuth } from '../context/AuthContext';
import { AppButton, Notice } from '../ui';
import type { AuthStackParamList } from '../navigation/authTypes';
import { captureApiSession, getApiSession, isApiSessionCurrent } from '../api/client';

type Props = NativeStackScreenProps<AuthStackParamList, 'Register'>;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const validPassword = (value: string) => value.length >= 10 && value.length <= 128;

export default function RegisterScreen({ navigation, route }: Props) {
  const { register, user, phase, isSubmitting, error, clearError, canRetry, retryRestore, registeredEmail } = useAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState<(CustomerRegistration & {resendAt:number;lease:ReturnType<typeof captureApiSession>}) | null>(null);
  const [code,setCode] = useState('');
  const [verifyBusy,setVerifyBusy] = useState(false);
  const [verificationError,setVerificationError] = useState<string | null>(null);
  const lifecycle = useRef({ active: true, busy: false });
  const entered = useRef(false), entryLease = useRef(captureApiSession());
  const navigated = useRef(false), submittedEmail = useRef('');
  useEffect(() => { const life = { active: true, busy: false }; lifecycle.current = life; return () => { life.active = false; }; }, []);
  const blocked = () => !lifecycle.current.active || lifecycle.current.busy || isSubmitting;

  useEffect(() => { if (!entered.current) { entered.current = true; if (isApiSessionCurrent(entryLease.current)) clearError(); } }, []);

  const validName = fullName.trim().length >= 2 && fullName.trim().length <= 120;
  const validEmail = email.trim().length <= 254 && EMAIL_PATTERN.test(email.trim());
  const nameError = submitted && !validName ? 'Họ tên phải có từ 2 đến 120 ký tự.' : undefined;
  const emailError = submitted && !validEmail ? 'Vui lòng nhập email hợp lệ.' : undefined;
  const passwordError = submitted && !validPassword(password) ? 'Mật khẩu phải có từ 10 đến 128 ký tự.' : undefined;
  const confirmError = submitted && confirmPassword !== password ? 'Mật khẩu xác nhận không khớp.' : undefined;

  const finish = () => {
    if (!lifecycle.current.active || navigated.current) return;
    navigated.current = true;
    if (route.params?.returnTo === 'previous' && navigation.canGoBack()) {
      navigation.popTo('MainTabs');
      return;
    }
    navigation.replace('MainTabs', { screen: 'TaiKhoan' });
  };
  useEffect(() => {
    if (phase === 'AUTHENTICATED' && user?.workspace === 'CUSTOMER' && submittedEmail.current && user.email === submittedEmail.current) finish();
  }, [user?.id, user?.sessionId, phase]);

  const submit = async () => {
    if (blocked()) return;
    setSubmitted(true);
    clearError();
    if (!validName || !validEmail || !validPassword(password) || password !== confirmPassword) return;
    const life = lifecycle.current; life.busy = true; submittedEmail.current = email.trim().toLowerCase();
    try {
      const receipt = await register(fullName, email, password);
      if (lifecycle.current === life && life.active) setPending({...receipt,resendAt:Date.now()+receipt.resendAfter*1000,lease:captureApiSession()});
    } catch {
      // AuthContext exposes the server message in the form.
    } finally { if (lifecycle.current === life) life.busy = false; }
  };


  const verify = async () => {
    if (blocked() || verifyBusy || !pending || !isApiSessionCurrent(pending.lease) || !/^\d{6}$/.test(code)) return;
    const life=lifecycle.current,lease=pending.lease;life.busy=true;setVerifyBusy(true);setVerificationError(null);
    try {
      await authApi.verifyRegistration(pending.requestId,code,lease);
      if(lifecycle.current===life&&life.active&&isApiSessionCurrent(lease)){setPassword('');setConfirmPassword('');navigation.replace('Login',route.params);}
    } catch(reason){if(lifecycle.current===life&&life.active&&isApiSessionCurrent(lease))setVerificationError(reason instanceof Error?reason.message:'Verification failed');}
    finally {if(lifecycle.current===life&&life.active){life.busy=false;setVerifyBusy(false);}}
  };
  if(pending)return <AuthScreenLayout image={editorial.authRegister} title="Xác minh email" subtitle="Kiểm tra email để nhận mã 6 chữ số. Mã có hiệu lực 10 phút." onBack={()=>{if(!verifyBusy)setPending(null);}}>
    <Notice tone="info" message="Nếu email có thể đăng ký, bạn sẽ nhận được mã. Email đã có tài khoản: hãy đăng nhập hoặc dùng Quên mật khẩu." style={styles.notice}/>
    <AuthField label="Mã xác minh email" icon="shield-checkmark-outline" value={code} editable={!verifyBusy} keyboardType="number-pad" maxLength={6} autoComplete="one-time-code" onChangeText={v=>setCode(v.replace(/\D/g,''))}/>
    {!!verificationError&&<Notice tone="error" message={verificationError} style={styles.notice}/>}
    <AppButton label="Xác minh email" loading={verifyBusy} onPress={()=>void verify()}/>
    <Pressable accessibilityRole="button" disabled={verifyBusy} style={styles.switchAction} onPress={()=>{if(Date.now()<pending.resendAt){setVerificationError('Vui lòng đợi một phút trước khi gửi lại.');return;}setPending(null);setCode('');}}><Text style={styles.switchActionText}>Quay lại để gửi mã mới</Text></Pressable>
    <Pressable accessibilityRole="link" disabled={verifyBusy} style={styles.switchAction} onPress={()=>navigation.replace('Login',route.params)}><Text style={styles.switchActionText}>Đăng nhập</Text></Pressable>
  </AuthScreenLayout>;
  return (
    <AuthScreenLayout image={editorial.authRegister} title="Tạo tài khoản" subtitle="Tài khoản khách hàng để đặt lịch và theo dõi dịch vụ của bạn." onBack={() => { if (!blocked()) navigation.canGoBack() ? navigation.goBack() : navigation.replace('Login'); }}>
      <AuthField label="Họ và tên" icon="person-outline" value={fullName} editable={!isSubmitting} maxLength={120} onChangeText={(value) => { if (!blocked()) { setFullName(value); if (error) clearError(); } }} placeholder="Nguyễn Thị Lan" autoCapitalize="words" autoComplete="name" textContentType="name" error={nameError} />
      <AuthField label="Email" icon="mail-outline" value={email} editable={!isSubmitting} maxLength={254} onChangeText={(value) => { if (!blocked()) { setEmail(value); if (error) clearError(); } }} placeholder="email@example.com" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress" error={emailError} />
      <AuthField label="Mật khẩu" icon="lock-closed-outline" password value={password} editable={!isSubmitting} maxLength={128} onChangeText={(value) => { if (!blocked()) { setPassword(value); if (error) clearError(); } }} placeholder="Tối thiểu 10 ký tự" helper="Từ 10 đến 128 ký tự." autoComplete="new-password" textContentType="newPassword" error={passwordError} />
      <AuthField label="Xác nhận mật khẩu" icon="shield-checkmark-outline" password value={confirmPassword} editable={!isSubmitting} maxLength={128} onChangeText={value => { if (!blocked()) setConfirmPassword(value); }} placeholder="Nhập lại mật khẩu" autoComplete="new-password" textContentType="newPassword" returnKeyType="done" onSubmitEditing={() => void submit()} error={confirmError} />
      {registeredEmail === email.trim().toLowerCase() && <Notice tone="info" message="Tài khoản đã được tạo. Nếu chưa đăng nhập được, hãy thử lại bằng tài khoản vừa đăng ký." style={styles.notice} />}
      {!!error && <Notice tone="error" message={error} style={styles.notice} actionLabel={canRetry ? 'Thử lại' : undefined} onAction={canRetry ? () => { if (!blocked()) void retryRestore().catch(() => {}); } : undefined} />}
      <AppButton label="Tạo tài khoản" loading={isSubmitting} onPress={() => void submit()} />
      <Text style={styles.business}>Chủ doanh nghiệp đăng ký trên phiên bản web {BRAND.name}.</Text>
      <View style={styles.switchRow}>
        <Text style={styles.switchLabel}>Đã có tài khoản?</Text>
        <Pressable accessibilityRole="link" disabled={isSubmitting} onPress={() => { if (!blocked()) navigation.navigate('Login', route.params); }} style={styles.switchAction}>
          <Text style={styles.switchActionText}>Đăng nhập</Text>
        </Pressable>
      </View>
    </AuthScreenLayout>
  );
}

const styles = StyleSheet.create({
  notice: { marginBottom: space.lg },
  business: { ...type.caption, textAlign: 'center', marginTop: space.md },
  switchRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', flexWrap: 'wrap', gap: space.xs, marginTop: space.sm },
  switchLabel: { ...type.secondary },
  switchAction: { minHeight: 44, justifyContent: 'center' },
  switchActionText: { ...type.secondaryStrong, color: colors.primary },
});
