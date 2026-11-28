import { chatIntent } from '../navigation/chatIntent';
import React, { useEffect, useRef } from 'react';
import { Alert, AppState, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import type { NavigationProp } from '@react-navigation/native';
import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import type { AccountStackParamList, SearchTabParamList } from '../navigation/customerTypes';
import type { AuthStackParamList } from '../navigation/authTypes';
import type { CustomerNotificationTarget } from '../types/notifications';
import { captureApiSession, getApiSession, isApiSessionCurrent } from '../api/client';
import { customerCan } from '../utils/customerSession';
import { colors, layout, radius, space, type, fw } from '../theme';
import { useNotificationRequests } from '../hooks/useNotificationRequests';
import { useAuth } from '../context/AuthContext';
import { detailErrorMessage } from '../components/DetailPageStatus';
import { AppButton, EmptyState, IconButton, LoadingState, Notice, ScreenHeader } from '../ui';

type Props = NativeStackScreenProps<AccountStackParamList, 'Messages'>;

/** Current account notifications, with validated Booking/request intents only. */
export default function MessagesScreen({ navigation }: Props) {
  const auth = useAuth(), focused = useIsFocused(), enabled = auth.phase === 'AUTHENTICATED' && auth.isLoggedIn;
  const flow = useNotificationRequests(enabled, focused), items = flow.items, error = flow.error ?? flow.moreError;
  const lifetime = useRef({ active: true, focused, epoch: 0 }); lifetime.current.focused = focused;
  const epoch = lifetime.current.epoch;
  useEffect(() => {
    lifetime.current.active = true;
    const subscription = AppState.isAvailable === false ? undefined : AppState.addEventListener('change', () => { lifetime.current.epoch++; });
    return () => { lifetime.current.active = false; subscription?.remove(); };
  }, []);
  const back = () => { if (flow.currentView()) navigation.goBack(); };
  const login = () => { if (flow.currentView()) navigation.getParent<NativeStackNavigationProp<AuthStackParamList>>()?.navigate('Login', { returnTo: 'previous' }); };
  const recoverLogin = async () => {
    if (!flow.currentView()) return;
    try { const pending = auth.logout(), signedOut = captureApiSession(); await pending;
      if (lifetime.current.active && lifetime.current.focused && lifetime.current.epoch === epoch && AppState.currentState === 'active'
        && isApiSessionCurrent(signedOut) && getApiSession() === null) navigation.getParent<NativeStackNavigationProp<AuthStackParamList>>()?.navigate('Login', { returnTo: 'previous' });
    } catch { /* AuthContext exposes storage/session recovery. */ }
  };
  const open = (target: CustomerNotificationTarget | null) => {
    if (!flow.currentView() || !customerCan(getApiSession(), 'notification.self') || !target) return;
    const parent = navigation.getParent<NavigationProp<SearchTabParamList>>();
    if (target.kind === 'WAITLIST') { parent?.navigate('LichHen', {screen:'Waitlist',params:{entryId:target.id}}); return; }
    if (target.kind === 'CHAT') { parent?.navigate('TinNhan', { screen: 'ChatInbox', params: chatIntent({ conversationId: target.id }) }); return; }
    if (target.kind === 'BOOKING') parent?.navigate('LichHen', { screen: 'AppointmentDetail', params: { id: target.id } });
    else parent?.navigate('LichHen', { screen: 'ChangeRequestDetail', params: { id: target.id, expectedBookingId: target.bookingId } });
  };
  const markError = (reason: unknown) => { if (flow.currentView()) Alert.alert('Chưa xác minh được đánh dấu đã đọc', reason instanceof Error ? reason.message : 'Hãy tải lại thông báo rồi thử lại.'); };
  const unread = flow.unreadCount, grantExpired = enabled && !customerCan(getApiSession(), 'notification.self');
  return <View style={styles.screen}>
    <ScreenHeader title="Thông báo" subtitle={unread ? `${unread} chưa đọc` : undefined} onBack={back} right={<IconButton icon="checkmark-done-outline" label="Đánh dấu tất cả đã đọc" color={colors.primary}
      disabled={!enabled || !unread || flow.busy || Boolean(error)} onPress={() => { void flow.markAllRead(markError).catch(markError); }} />} />
    {!focused || AppState.currentState !== 'active' ? null : !enabled || flow.phase === 'SUSPENDED' ? auth.phase === 'GUEST' ?
      <EmptyState icon="person-circle-outline" title="Đăng nhập để xem thông báo" actionLabel="Đăng nhập" onAction={login} /> : grantExpired ?
        <Notice tone="warning" title="Phiên khách hàng cần xác minh lại" message="Quyền xem thông báo đã hết hạn." actionLabel="Đăng nhập lại" onAction={recoverLogin} /> :
        <Notice tone={auth.phase === 'RECOVERY' ? 'warning' : 'info'} title="Chưa thể xem thông báo" message={auth.error || 'Đang xác minh phiên đăng nhập.'} actionLabel={auth.canRetry ? 'Thử lại phiên' : undefined}
          onAction={() => { if (flow.currentView()) void auth.retryRestore().catch(() => {}); }} />
      : flow.busy && items.length === 0 ? <LoadingState message="Đang tải thông báo…" /> : error ?
        <EmptyState icon="cloud-offline-outline" title="Không tải được thông báo" message={detailErrorMessage(error)} actionLabel="Thử lại" onAction={flow.reload} /> :
        <FlatList data={items} keyExtractor={item => item.id} contentContainerStyle={styles.list} refreshing={flow.phase === 'LOADING'} onRefresh={flow.reload}
          ListHeaderComponent={flow.markError ? <Notice tone="warning" title="Chưa xác minh được đánh dấu đã đọc" message={detailErrorMessage(flow.markError)} style={styles.notice} actionLabel="Tải lại thông báo" onAction={flow.reload} /> : null}
          ListEmptyComponent={<EmptyState icon="notifications-outline" title="Chưa có thông báo" message="Cập nhật về lịch hẹn và tài khoản sẽ xuất hiện ở đây." />}
          renderItem={({ item }) => <Pressable accessibilityRole="button" accessibilityLabel={`${item.isRead ? '' : 'Chưa đọc. '}${item.title}. ${item.body ?? ''}`}
            accessibilityHint={item.target ? 'Xem lịch hẹn hoặc yêu cầu đổi lịch' : item.isRead ? undefined : 'Đánh dấu đã đọc'} disabled={flow.busy}
            onPress={() => { void flow.markRead(item, () => open(item.target), markError).catch(markError); }}
            style={({ pressed }) => [styles.card, !item.isRead && styles.unread, pressed && { backgroundColor: colors.surfacePressed }]}>
            <View style={[styles.dot, item.isRead && styles.dotRead]} />
            <View style={styles.flex}><Text style={[styles.title, !item.isRead && styles.titleUnread]}>{item.title}</Text>{!!item.body && <Text style={styles.body}>{item.body}</Text>}
              <Text style={styles.time}>{new Date(item.createdAt).toLocaleString('vi-VN')}</Text></View>
          </Pressable>}
          ListFooterComponent={flow.hasMore ? <AppButton variant="ghost" label={flow.busy ? 'Đang tải…' : 'Xem thêm'} loading={flow.busy} disabled={flow.busy} onPress={flow.loadMore} /> : null} />}
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1, minWidth: 0 },
  list: { paddingHorizontal: layout.gutter, paddingBottom: space.xxxl, paddingTop: space.sm, flexGrow: 1 },
  notice: { marginBottom: space.md },
  card: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start', backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: space.lg, marginBottom: space.sm },
  unread: { borderColor: '#D9C9B8', backgroundColor: colors.primarySoft },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary, marginTop: 7 },
  dotRead: { backgroundColor: 'transparent' },
  title: { ...type.bodyStrong, ...fw.medium },
  titleUnread: { ...fw.bold },
  body: { ...type.secondary, color: colors.body, marginTop: 2 },
  time: { ...type.caption, marginTop: space.xs },
});
