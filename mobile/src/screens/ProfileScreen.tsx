import React, { useEffect, useRef, useState } from 'react';
import { Alert, AppState, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { AccountStackParamList } from '../navigation/customerTypes';
import type { OwnProfile } from '../types/profile';
import { colors, layout, space, type } from '../theme';
import { useAuth } from '../context/AuthContext';
import { useOwnProfile } from '../hooks/useOwnProfile';
import { AccountState, Card, ListRow, useAccountRecovery } from '../ui/AccountFields';
import { detailErrorMessage } from '../components/DetailPageStatus';
import { AppButton, Notice, ScreenHeader, TextField } from '../ui';

type Props = NativeStackScreenProps<AccountStackParamList, 'Profile'>;
type Draft = { binding: object; source: OwnProfile; lastName: string; firstName: string; phone: string; dob: string };
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(word => word[0]?.toUpperCase() ?? '').join('');
export default function ProfileScreen({ navigation }: Props) {
  const auth = useAuth(), focused = useIsFocused(), flow = useOwnProfile(auth.phase === 'AUTHENTICATED' && auth.isLoggedIn, focused);
  const recovery = useAccountRecovery(flow, auth, focused, navigation), profile = flow.data;
  const [draft, setDraft] = useState<Draft | null>(null), latest = useRef<Draft | null>(null);
  const currentDraft = draft?.binding === flow.binding && draft.source === profile ? draft : null; latest.current = currentDraft;
  useEffect(() => { latest.current = null; setDraft(null); }, [flow.binding]);
  const edit = () => { if (!profile || !flow.isCurrent(profile) || latest.current) return;
    const parts = profile.fullName.split(/\s+/), next: Draft = { binding: flow.binding, source: profile, lastName: parts[0] ?? '', firstName: parts.slice(1).join(' '), phone: profile.phone ?? '', dob: profile.dateOfBirth ?? '' };
    latest.current = next; setDraft(next);
  };
  const change = (key: 'lastName' | 'firstName' | 'phone' | 'dob', value: string) => {
    const before = latest.current; if (!before || before.binding !== flow.binding || before.source !== profile || !flow.isCurrent(before.source)) return;
    const next = { ...before, [key]: value }; latest.current = next; setDraft(next);
  };
  const save = async () => {
    const captured = latest.current; if (!captured || captured !== currentDraft || !flow.isCurrent(captured.source)) return;
    try { const result = await flow.update(captured.source, { fullName: `${captured.lastName} ${captured.firstName}`.trim(), phone: captured.phone.trim() || null, dateOfBirth: captured.dob.trim() || null });
      if (!result?.data || !flow.isCurrent(result.data)) return;
      const next = result.outcome === 'REJECTED' ? { ...captured, source: result.data } : null; latest.current = next; setDraft(next);
    } catch (error) { if (flow.isCurrent(captured.source)) Alert.alert('Không thể lưu hồ sơ', error instanceof Error ? error.message : 'Vui lòng thử lại.'); }
  };
  return <View style={styles.screen}>
    <ScreenHeader title="Hồ sơ của tôi" onBack={recovery.back} />
    {!focused || AppState.currentState !== 'active' ? null : !profile || flow.phase !== 'READY' ? <AccountState flow={flow} auth={auth} recovery={recovery} label="hồ sơ" /> :
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          <View style={styles.identity}><View style={styles.avatar}><Text style={styles.avatarText}>{initials(profile.fullName)}</Text></View><Text style={styles.name}>{profile.fullName}</Text><Text style={styles.email}>{profile.email}</Text></View>
          {flow.writeError ? <Notice tone="warning" title="Chưa lưu được hồ sơ hoặc chưa xác minh được kết quả" message={detailErrorMessage(flow.writeError)} actionLabel="Tải lại hồ sơ" onAction={flow.reload} /> : null}
          {currentDraft ? <View>
            <TextField label="Họ" value={currentDraft.lastName} onChangeText={value => change('lastName', value)} editable={!flow.busy} autoCapitalize="words" textContentType="familyName" />
            <TextField label="Tên" value={currentDraft.firstName} onChangeText={value => change('firstName', value)} editable={!flow.busy} autoCapitalize="words" textContentType="givenName" />
            <TextField label="Số điện thoại" optional value={currentDraft.phone} onChangeText={value => change('phone', value)} editable={!flow.busy} keyboardType="phone-pad" textContentType="telephoneNumber" />
            <TextField label="Ngày sinh" optional value={currentDraft.dob} onChangeText={value => change('dob', value)} editable={!flow.busy} placeholder="YYYY-MM-DD" helper="Định dạng năm-tháng-ngày, ví dụ 1995-08-21." keyboardType="numbers-and-punctuation" />
            <TextField label="Email" value={profile.email} editable={false} helper="Email đăng nhập không đổi trên ứng dụng." />
          </View> : <Card padded={false}>
            <ListRow label="Họ và tên" detail={profile.fullName} divider /><ListRow label="Số điện thoại" detail={profile.phone || 'Chưa cập nhật'} divider /><ListRow label="Ngày sinh" detail={profile.dateOfBirth || 'Chưa cập nhật'} />
          </Card>}
          <AppButton variant={currentDraft ? 'primary' : 'outline'} icon={currentDraft ? 'checkmark' : 'create-outline'} label={flow.busy ? 'Đang lưu…' : currentDraft ? 'Lưu thay đổi' : 'Chỉnh sửa hồ sơ'} loading={flow.busy} disabled={flow.busy}
            onPress={() => { if (currentDraft) void save(); else edit(); }} style={styles.action} />
          <Text accessibilityRole="header" style={styles.groupTitle}>Địa chỉ của tôi</Text>
          <Card padded={false}><ListRow icon="home-outline" label="Địa chỉ" detail={profile.address || 'Thêm địa chỉ'} onPress={() => { if (flow.isCurrent(profile)) navigation.navigate('AddressForm', { addressType: 'home' }); }} /></Card>
        </ScrollView>
      </KeyboardAvoidingView>}
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  content: { paddingHorizontal: layout.gutter, paddingBottom: space.xxxl },
  identity: { alignItems: 'center', paddingVertical: space.xl, gap: space.xs },
  avatar: { width: 72, height: 72, borderRadius: 36, backgroundColor: colors.secondary, alignItems: 'center', justifyContent: 'center', marginBottom: space.sm },
  avatarText: { ...type.h2, color: colors.white },
  name: { ...type.h2, textAlign: 'center' },
  email: { ...type.secondary },
  fieldLabel: { ...type.secondaryStrong, color: colors.heading, marginBottom: space.sm },
  optional: { ...type.secondary },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.lg },
  action: { marginTop: space.lg },
  groupTitle: { ...type.overline, marginTop: space.xxl, marginBottom: space.sm },
});
