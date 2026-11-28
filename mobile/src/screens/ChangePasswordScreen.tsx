import React, { useEffect, useRef, useState } from 'react';
import { AppState, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import type { AccountStackParamList } from '../navigation/customerTypes';
import type { AuthStackParamList } from '../navigation/authTypes';
import { captureApiSession, getApiSession, isApiSessionCurrent } from '../api/client';
import { colors, layout, space, type } from '../theme';
import { useAuth } from '../context/AuthContext';
import { useChangePassword } from '../hooks/useChangePassword';
import { detailErrorMessage } from '../components/DetailPageStatus';
import { AppButton, EmptyState, Notice, ScreenHeader, TextField } from '../ui';

type Props = NativeStackScreenProps<AccountStackParamList, 'ChangePassword'>;
type Draft = { binding: object; currentPassword: string; newPassword: string; confirmPassword: string; submitted: boolean };
export default function ChangePasswordScreen({ navigation }: Props) {
  const auth = useAuth(), focused = useIsFocused(), flow = useChangePassword(auth.phase === 'AUTHENTICATED' && auth.isLoggedIn, focused);
  const [draft, setDraft] = useState<Draft | null>(null), latest = useRef<Draft | null>(null);
  const value = draft?.binding === flow.binding ? draft : { binding: flow.binding, currentPassword: '', newPassword: '', confirmPassword: '', submitted: false }; latest.current = value;
  useEffect(() => { latest.current = null; setDraft(null); }, [flow.binding]);
  const lifetime = useRef({ active: true, focused, epoch: 0 }); lifetime.current.focused = focused; const epoch = lifetime.current.epoch;
  useEffect(() => { lifetime.current.active = true; const subscription = AppState.isAvailable === false ? undefined : AppState.addEventListener('change', () => { lifetime.current.epoch++; });
    return () => { lifetime.current.active = false; latest.current = null; subscription?.remove(); };
  }, []);
  const login = () => { if (flow.currentView() && getApiSession() === null) navigation.getParent<NativeStackNavigationProp<AuthStackParamList>>()?.navigate('Login', { returnTo: 'previous' }); };
  const recover = async () => { if (!flow.currentState()) return;
    try { const pending = auth.logout(), signedOut = captureApiSession(); await pending;
      if (lifetime.current.active && lifetime.current.focused && lifetime.current.epoch === epoch && AppState.currentState === 'active' && isApiSessionCurrent(signedOut) && getApiSession() === null)
        navigation.getParent<NativeStackNavigationProp<AuthStackParamList>>()?.navigate('Login', { returnTo: 'previous' });
    } catch { /* AuthContext exposes storage/session recovery. */ }
  };
  const change = (key: 'currentPassword' | 'newPassword' | 'confirmPassword', text: string) => { const before = latest.current;
    if (!flow.canEdit() || !before || before.binding !== flow.binding) return; const next = { ...before, [key]: text }; latest.current = next; setDraft(next);
  };
  const submit = () => {
    const captured = latest.current; if (!flow.canEdit() || !captured || captured.binding !== flow.binding) return;
    const next = { ...captured, submitted: true }; latest.current = next; setDraft(next);
    if (!captured.currentPassword || captured.currentPassword.length > 128 || captured.newPassword.length < 10 || captured.newPassword.length > 128 || captured.confirmPassword !== captured.newPassword) return;
    void flow.submit(captured.currentPassword, captured.newPassword).catch(() => {});
    // The accepted command owns serialized credentials; the view no longer
    // retains password drafts while awaiting an acknowledgement or UNKNOWN.
    const cleared = { ...next, currentPassword: '', newPassword: '', confirmPassword: '', submitted: false }; latest.current = cleared; setDraft(cleared);
  };
  const pending = flow.phase === 'PENDING', blocked = !flow.canEdit(), acknowledged = flow.phase === 'ACKNOWLEDGED';
  return <View style={styles.screen}>
    <ScreenHeader title="Đổi mật khẩu" onBack={() => { if (flow.currentView()) navigation.goBack(); }} />
    {!focused || AppState.currentState !== 'active' ? null : acknowledged && getApiSession() === null ? <EmptyState icon="checkmark-circle-outline" title="Đã đổi mật khẩu" message="Các phiên cũ đã được thu hồi. Hãy đăng nhập lại bằng mật khẩu mới." actionLabel="Đăng nhập" onAction={login} /> :
      auth.phase === 'GUEST' ? <EmptyState icon="person-circle-outline" title="Đăng nhập để đổi mật khẩu" actionLabel="Đăng nhập" onAction={login} /> :
      !flow.allowed ? <Notice tone="warning" title="Phiên khách hàng cần xác minh lại" message={auth.error || 'Hãy xác minh phiên đăng nhập trước khi đổi mật khẩu.'} actionLabel={auth.canRetry ? 'Thử lại phiên' : 'Đăng nhập lại'}
        onAction={() => { if (!flow.currentView()) return; if (auth.canRetry) void auth.retryRestore().catch(() => {}); else void recover(); }} /> :
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.hint}>Sau khi đổi mật khẩu, các phiên cũ bị thu hồi và bạn cần đăng nhập lại.</Text>
          {flow.error ? <Notice tone="warning" title={flow.phase === 'UNKNOWN' ? 'Chưa xác minh được kết quả đổi mật khẩu' : 'Không thể đổi mật khẩu'} message={detailErrorMessage(flow.error)}
            actionLabel={flow.phase === 'UNKNOWN' || flow.error.status === 401 ? 'Đăng nhập lại để kiểm tra' : undefined} onAction={recover} /> : null}
          <TextField label="Mật khẩu hiện tại" password value={value.currentPassword} onChangeText={text => change('currentPassword', text)} editable={!blocked} maxLength={128} placeholder="Nhập mật khẩu hiện tại" textContentType="password" autoComplete="current-password" error={value.submitted && !value.currentPassword ? 'Vui lòng nhập mật khẩu hiện tại' : undefined} />
          <TextField label="Mật khẩu mới" password value={value.newPassword} onChangeText={text => change('newPassword', text)} editable={!blocked} maxLength={128} placeholder="Tối thiểu 10 ký tự" helper="Từ 10 đến 128 ký tự." textContentType="newPassword" autoComplete="new-password" error={value.submitted && (value.newPassword.length < 10 || value.newPassword.length > 128) ? 'Mật khẩu mới cần từ 10 đến 128 ký tự' : undefined} />
          <TextField label="Xác nhận mật khẩu mới" password value={value.confirmPassword} onChangeText={text => change('confirmPassword', text)} editable={!blocked} maxLength={128} placeholder="Nhập lại mật khẩu mới" textContentType="newPassword" autoComplete="new-password" error={value.submitted && value.confirmPassword !== value.newPassword ? 'Mật khẩu xác nhận không khớp' : undefined} returnKeyType="done" onSubmitEditing={submit} />
          <AppButton label={pending ? 'Đang lưu…' : 'Lưu mật khẩu mới'} loading={pending} disabled={blocked} onPress={submit} />
        </ScrollView></KeyboardAvoidingView>}
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  content: { paddingHorizontal: layout.gutter, paddingTop: space.md, paddingBottom: space.xxxl },
  hint: { ...type.secondary, marginBottom: space.lg },
});
