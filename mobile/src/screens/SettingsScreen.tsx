import { pushNotifications } from '../context/pushNotifications';
import React, { useSyncExternalStore } from 'react';
import { Linking, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { AccountStackParamList } from '../navigation/customerTypes';
import { colors, layout, space, type } from '../theme';
import { useAuth } from '../context/AuthContext';
import { getApiSession } from '../api/client';
import { customerCan } from '../utils/customerSession';
import { useAccountActions, useAccountSummary } from '../hooks/useAccountSummary';
import { Card, ListRow } from '../ui/AccountFields';
import { EmptyState, Notice, ScreenHeader } from '../ui';

type Props = NativeStackScreenProps<AccountStackParamList, 'Settings'>;
export default function SettingsScreen({ navigation }: Props) {
  const auth = useAuth(), focused = useIsFocused(), flow = useAccountSummary(false, focused), actions = useAccountActions(flow, auth, focused, navigation);
  const push = useSyncExternalStore(pushNotifications.subscribe, pushNotifications.getSnapshot, pushNotifications.getSnapshot);
  const authenticated = auth.phase === 'AUTHENTICATED' && auth.isLoggedIn && customerCan(getApiSession(), 'account.self');
  return <View style={styles.screen}><ScreenHeader title="Cài đặt và bảo mật" onBack={actions.back} />
    {!flow.foreground ? null : auth.phase === 'GUEST' ? <>{auth.error ? <Notice tone="warning" title="Thông báo phiên đăng nhập" message={auth.error} /> : null}
      <EmptyState icon="person-circle-outline" title="Đăng nhập để xem cài đặt" actionLabel="Đăng nhập" onAction={() => actions.login()} /></> :
      !authenticated ? <Notice tone="warning" title="Chưa thể xem cài đặt" message={auth.error || 'Hãy xác minh lại phiên khách hàng.'} actionLabel={auth.canRetry ? 'Thử lại phiên' : 'Đăng nhập lại'}
        onAction={() => { if (!flow.currentView()) return; if (auth.canRetry) void auth.retryRestore().catch(() => {}); else void actions.recover(); }} /> :
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
          {Platform.OS === 'android' && <><Text accessibilityRole="header" style={styles.groupTitle}>Thông báo</Text><Card padded={false}><ListRow icon="notifications-outline" label="Thông báo lịch hẹn" detail={push.message} onPress={()=>actions.run(()=>{if(push.phase==='DENIED')void Linking.openSettings();else void pushNotifications.retry();})}/></Card></>}
          <Text accessibilityRole="header" style={styles.groupTitle}>Bảo mật</Text><Card padded={false}>
            <ListRow icon="key-outline" label="Đổi mật khẩu" detail="Sau khi đổi, bạn cần đăng nhập lại." onPress={() => actions.run(() => navigation.navigate('ChangePassword'))} />
            <ListRow icon="trash-outline" label="Yêu cầu xóa tài khoản" detail="Gửi yêu cầu để quản trị viên rà soát." onPress={() => actions.run(() => navigation.navigate('AccountDeletion'))} />
          </Card>
          <Text accessibilityRole="header" style={styles.groupTitle}>Phiên đăng nhập</Text><Card padded={false}><ListRow icon="log-out-outline" label="Đăng xuất" danger chevron={false} onPress={actions.logout} /></Card><Text style={styles.version}>Phiên bản 1.0</Text>
        </ScrollView>}
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: layout.gutter, paddingBottom: space.xxxl },
  groupTitle: { ...type.overline, marginTop: space.lg, marginBottom: space.sm },
  version: { ...type.caption, textAlign: 'center', marginTop: space.xxl },
});
