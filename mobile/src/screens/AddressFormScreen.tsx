import React, { useEffect, useRef, useState } from 'react';
import { Alert, AppState, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { AccountStackParamList } from '../navigation/customerTypes';
import type { OwnProfile } from '../types/profile';
import { colors, layout, space } from '../theme';
import { useAuth } from '../context/AuthContext';
import { useOwnProfile } from '../hooks/useOwnProfile';
import { AccountState, useAccountRecovery } from '../ui/AccountFields';
import { detailErrorMessage } from '../components/DetailPageStatus';
import { AppButton, EmptyState, Notice, ScreenHeader, TextField } from '../ui';

type Props = NativeStackScreenProps<AccountStackParamList, 'AddressForm'>;
type Draft = { binding: object; source: OwnProfile; value: string };
export default function AddressFormScreen({ route, navigation }: Props) {
  const auth = useAuth(), focused = useIsFocused(), valid = route.params?.addressType === 'home';
  const flow = useOwnProfile(valid && auth.phase === 'AUTHENTICATED' && auth.isLoggedIn, focused), recovery = useAccountRecovery(flow, auth, focused, navigation), profile = flow.data;
  const [draft, setDraft] = useState<Draft | null>(null), latest = useRef<Draft | null>(null);
  const currentDraft: Draft | null = profile ? draft?.binding === flow.binding && draft.source === profile ? draft : { binding: flow.binding, source: profile, value: profile.address ?? '' } : null;
  latest.current = currentDraft;
  useEffect(() => { latest.current = null; setDraft(null); }, [flow.binding]);
  const change = (value: string) => { const before = latest.current; if (!before || before.binding !== flow.binding || before.source !== profile || !flow.isCurrent(before.source)) return;
    const next = { ...before, value }; latest.current = next; setDraft(next);
  };
  const save = async () => {
    const captured = latest.current; if (!captured || captured !== currentDraft || !flow.isCurrent(captured.source)) return;
    try { const address = captured.value.trim(), result = await flow.update(captured.source, { address });
      if (!result?.data || !flow.isCurrent(result.data)) return;
      if (result.outcome === 'ACKNOWLEDGED' && result.data.address === address) navigation.goBack();
      else if (result.outcome === 'REJECTED') { const next = { ...captured, source: result.data }; latest.current = next; setDraft(next); }
      else { latest.current = null; setDraft(null); }
    } catch (error) { if (flow.isCurrent(captured.source)) Alert.alert('Không thể lưu địa chỉ', error instanceof Error ? error.message : 'Vui lòng thử lại.'); }
  };
  return <View style={styles.screen}>
    <ScreenHeader title="Địa chỉ nhà" onBack={recovery.back} />
    {!focused || AppState.currentState !== 'active' ? null : !valid ? <EmptyState title="Địa chỉ chưa hợp lệ" message="Hãy mở lại địa chỉ từ hồ sơ." actionLabel="Quay lại" onAction={recovery.back} /> :
      !profile || flow.phase !== 'READY' ? <AccountState flow={flow} auth={auth} recovery={recovery} label="địa chỉ" /> :
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {flow.writeError ? <Notice tone="warning" title="Chưa lưu được địa chỉ hoặc chưa xác minh được kết quả" message={detailErrorMessage(flow.writeError)} actionLabel="Tải lại địa chỉ" onAction={flow.reload} /> : null}
          <TextField label="Địa chỉ nhà" value={currentDraft?.value ?? ''} onChangeText={change} editable={!flow.busy} placeholder="Ví dụ: 12 Nguyễn Trãi, Quận 1, TP Hồ Chí Minh" multiline textContentType="fullStreetAddress" />
          <AppButton label={flow.busy ? 'Đang lưu…' : 'Lưu địa chỉ'} loading={flow.busy} disabled={flow.busy} onPress={() => { void save(); }} />
        </ScrollView></KeyboardAvoidingView>}
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  content: { paddingHorizontal: layout.gutter, paddingTop: space.md, paddingBottom: space.xxxl },
});
