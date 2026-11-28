import { Ionicons } from '@expo/vector-icons';
import BookingPagination from '../components/BookingPagination';
import { bookingReference } from '../utils/humanReference';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import type { HoatDongStackParamList } from '../navigation/customerTypes';
import type { AuthStackParamList } from '../navigation/authTypes';
import type { BookingChangeRead, BookingChangeReadStatus } from '../types/bookingChangeReads';
import { TAB_BAR_CLEARANCE } from '../navigation/customerTypes';
import { useAuth } from '../context/AuthContext';
import { captureApiSession, getApiSession, isApiSessionCurrent } from '../api/client';
import { catalogId } from '../utils/catalogContract';
import { customerCan } from '../utils/customerSession';
import { useBookingResource } from '../hooks/useBookingResource';
import { colors, layout, radius, space, type } from '../theme';
import { AppButton, EmptyState, LoadingState, Notice, ScreenHeader, Segmented, StatusPill } from '../ui';

type Props = NativeStackScreenProps<HoatDongStackParamList, 'ChangeRequests'>;
type Status = BookingChangeReadStatus | 'ALL';
type RequestType = 'ALL' | 'RESCHEDULE' | 'CANCEL';
type Selection = { owner: string | null; target: string; status: Status; requestType: RequestType; page: number };
const filters: { key: Status; label: string }[] = [{ key: 'ALL', label: 'Tất cả' }, { key: 'PENDING', label: 'Chờ duyệt' }, { key: 'APPROVED', label: 'Đã duyệt' }, { key: 'REJECTED', label: 'Từ chối' }, { key: 'EXPIRED', label: 'Hết hiệu lực' }];
const types: { key: RequestType; label: string }[] = [{ key: 'ALL', label: 'Mọi yêu cầu' }, { key: 'RESCHEDULE', label: 'Đổi lịch' }, { key: 'CANCEL', label: 'Hủy lịch' }];
const statuses = { PENDING: { label: 'Chờ duyệt', tone: 'warning' as const }, APPROVED: { label: 'Đã duyệt yêu cầu', tone: 'success' as const }, REJECTED: { label: 'Đã từ chối', tone: 'danger' as const }, EXPIRED: { label: 'Hết hiệu lực', tone: 'neutral' as const } };
const time = (value: string) => { const d = new Date(Date.parse(value) + 7 * 3600000).toISOString(); return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)} ${d.slice(11, 16)}`; };

export default function ChangeRequestsScreen({ route, navigation }: Props) {
  const scroll = useRef<ScrollView>(null);
  const auth = useAuth(), focused = useIsFocused(), lease = captureApiSession(), owner = getApiSession()?.user.id ?? null;
  let bookingId: string | undefined, invalid = false;
  try { if (route.params?.bookingId !== undefined) bookingId = catalogId(route.params.bookingId, 400); } catch { invalid = true; }
  const target = invalid ? 'invalid' : bookingId ?? 'mine';
  const fallback = useMemo<Selection>(() => ({ owner, target, status: 'ALL', requestType: 'ALL', page: 1 }), [owner, target]);
  const [saved, setSaved] = useState(fallback), selection = saved.owner === owner && saved.target === target ? saved : fallback;
  const selected = useRef(selection); selected.current = selection;
  const enabled = focused && auth.phase === 'AUTHENTICATED' && auth.isLoggedIn;
  const query = { page: selection.page, limit: 20, status: selection.status, ...(selection.requestType === 'ALL' ? {} : { requestType: selection.requestType }) };
  const list = useBookingResource(bookingId || invalid ? { kind: 'requestHistory', id: bookingId ?? '', query } : { kind: 'requests', query }, enabled, selection);
  const native = useRef({ epoch: 0 }), epoch = native.current.epoch, lifetime = useRef({ active: true, focused }); lifetime.current.focused = focused;
  useEffect(() => { lifetime.current.active = true; const subscription = AppState.isAvailable === false ? undefined : AppState.addEventListener('change', () => { native.current.epoch++; }); return () => { lifetime.current.active = false; subscription?.remove(); }; }, []);
  const scope = useMemo(() => ({ active: false }), [list.reload, selection, focused, lease.generation, epoch]), rendered = useRef(scope); rendered.current = scope;
  useEffect(() => { scope.active = true; return () => { scope.active = false; }; }, [scope]);
  const currentView = () => scope.active && lifetime.current.active && lifetime.current.focused && rendered.current === scope && selected.current === selection
    && native.current.epoch === epoch && AppState.currentState === 'active' && isApiSessionCurrent(lease);
  const current = () => currentView() && customerCan(getApiSession(), 'customer.booking');
  const data = list.isCurrent(list.data) ? list.data : undefined, rowCurrent = () => current() && !invalid && list.isCurrent(data);
  const select = (next: Selection) => { selected.current = next; setSaved(next); };
  const changeStatus = (status: Status) => { if (current() && !invalid && filters.some(row => row.key === status) && status !== selection.status) select({ ...selection, status, page: 1 }); };
  const changeType = (requestType: RequestType) => { if (current() && !invalid && types.some(row => row.key === requestType) && requestType !== selection.requestType) select({ ...selection, requestType, page: 1 }); };
  const page = (next: number) => { if (rowCurrent() && data && Number.isInteger(next) && next >= 1 && next <= 100000 && (next <= selection.page || (next - 1) * 20 < data.total)) select({ ...selection, page: next }); };
  const show = (row: BookingChangeRead) => { if (rowCurrent() && data?.items.includes(row)) navigation.navigate('ChangeRequestDetail', { id: row.id, expectedBookingId: row.bookingId }); };
  const login = () => { if (currentView()) navigation.getParent<NativeStackNavigationProp<AuthStackParamList>>()?.navigate('Login', { returnTo: 'previous' }); };
  const recoverLogin = async () => { if (!currentView()) return; try { const pending = auth.logout(), signedOut = captureApiSession(); await pending;
    if (lifetime.current.active && lifetime.current.focused && native.current.epoch === epoch && AppState.currentState === 'active' && isApiSessionCurrent(signedOut) && getApiSession() === null) navigation.getParent<NativeStackNavigationProp<AuthStackParamList>>()?.navigate('Login', { returnTo: 'previous' });
  } catch { /* AuthContext owns credential-storage recovery. */ } };
  const expiredGrant = auth.phase === 'AUTHENTICATED' && !customerCan(getApiSession(), 'customer.booking');
  const errorMessage = list.error ? list.error.message + (list.error.retryAt !== null && list.error.retryAt > Date.now() ? ` Vui lòng chờ khoảng ${Math.ceil((list.error.retryAt - Date.now()) / 1000)} giây trước khi thử lại.` : '') : undefined;
  return <View style={styles.screen}><ScreenHeader title={bookingId ? 'Yêu cầu của lịch hẹn' : 'Yêu cầu thay đổi lịch'} onBack={() => { if (currentView()) navigation.goBack(); }} />
    <ScrollView ref={scroll} showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
      {!enabled || list.phase === 'SUSPENDED' ? auth.phase === 'GUEST' ? <EmptyState icon="person-circle-outline" title="Đăng nhập để xem yêu cầu" actionLabel="Đăng nhập" onAction={login} />
        : expiredGrant ? <Notice tone="warning" title="Phiên khách hàng cần xác minh lại" message="Quyền xem yêu cầu đã hết hạn." actionLabel="Đăng nhập lại" onAction={recoverLogin} />
          : <Notice tone="info" message={auth.error || 'Đang xác minh phiên đăng nhập.'} actionLabel={auth.canRetry ? 'Thử lại phiên' : undefined} onAction={() => { if (currentView()) void auth.retryRestore().catch(() => {}); }} />
        : invalid ? <EmptyState icon="calendar-clear-outline" title="Mã lịch hẹn không hợp lệ" message="Hãy mở lại lịch hẹn trước khi xem yêu cầu." /> : <>
          <View style={requestLayout.intro}><View style={requestLayout.icon}><Ionicons name="swap-horizontal-outline" size={26} color={colors.primary} /></View><View style={requestLayout.flex}><Text style={styles.title}>Theo dõi yêu cầu của bạn</Text><Text style={styles.body}>Xem tiến trình duyệt, phản hồi và lịch hẹn sau khi xử lý.</Text></View></View>
          <Text style={requestLayout.label}>Trạng thái xử lý</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}><Segmented options={filters} value={selection.status} onChange={changeStatus} style={styles.statusFilters} /></ScrollView>
          <Text style={requestLayout.label}>Loại yêu cầu</Text>
          <Segmented options={types} value={selection.requestType} onChange={changeType} />
          <Text style={styles.meta}>Lịch hẹn vẫn giữ nguyên khi yêu cầu đang chờ duyệt.</Text>
          {list.loading ? <LoadingState message="Đang tải yêu cầu…" /> : list.error ? <EmptyState icon="cloud-offline-outline" title="Không tải được yêu cầu" message={errorMessage} actionLabel="Thử lại" onAction={() => { if (current()) void list.reload(); }} />
            : !data ? <LoadingState message="Đang xác minh yêu cầu…" /> : <>
              <Text style={styles.meta}>{data.total} yêu cầu · {filters.find(row => row.key === selection.status)?.label}</Text>
              {!data.items.length ? <EmptyState icon="calendar-clear-outline" title={data.page > 1 ? 'Không còn yêu cầu ở trang này' : 'Chưa có yêu cầu trong bộ lọc này'} /> : data.items.map(row => <Pressable key={row.id} accessibilityRole="button" accessibilityLabel={`Xem ${row.requestType === 'CANCEL' ? 'yêu cầu hủy' : 'yêu cầu đổi lịch'} ${bookingReference(row.booking)}, ${statuses[row.status].label}`} onPress={() => show(row)} style={styles.card}>
                <View style={styles.row}><Ionicons name={row.requestType === 'CANCEL' ? 'calendar-clear-outline' : 'swap-horizontal-outline'} size={23} color={colors.primary} /><Text style={styles.title}>{row.requestType === 'CANCEL' ? 'Yêu cầu hủy lịch' : 'Yêu cầu đổi lịch'}</Text></View>
                <StatusPill {...statuses[row.status]} />
                <Text style={requestLayout.branch}>{row.booking.branch.name}</Text>
                <Text selectable style={styles.meta}>Mã lịch hẹn · {bookingReference(row.booking)}</Text>
                <View style={requestLayout.schedule}><Text style={styles.meta}>Lịch hẹn hiện tại</Text><Text style={requestLayout.when}>{time(row.booking.startAt)}</Text>
                {row.proposedStartAt ? <><Text style={styles.meta}>Thời gian muốn đổi sang</Text><Text style={requestLayout.when}>{time(row.proposedStartAt)}</Text></> : null}</View>
                <Text style={styles.body} numberOfLines={2}>Lý do: {row.reason}</Text>
                <Text style={styles.meta}>Gửi lúc {time(row.createdAt)}</Text>
                {row.status === 'PENDING' && !row.pendingEffective ? <Text style={styles.meta}>Đang chờ theo trạng thái đã lưu; yêu cầu hiện không còn đủ điều kiện xử lý.</Text> : null}
                {!row.booking.branch.available ? <Text style={styles.meta}>Thông tin lịch sử; cơ sở hiện không mở đặt lịch công khai.</Text> : null}
                <View style={requestLayout.link}><Text style={styles.link}>{row.status === 'PENDING' ? 'Theo dõi yêu cầu' : 'Xem phản hồi và lịch hẹn'}</Text><Ionicons name="chevron-forward" size={18} color={colors.primary} /></View>
              </Pressable>)}
              {data.page > 1 && !data.items.length ? <AppButton label="Trang đầu" onPress={() => page(1)} /> : null}
              <BookingPagination page={selection.page} total={data.total} limit={20} noun="yêu cầu" onChange={next => { if (rowCurrent()) { page(next); scroll.current?.scrollTo({ y: 0, animated: false }); } }} />
            </>}
          <AppButton variant="ghost" label="Tải lại yêu cầu" onPress={() => { if (current()) void list.reload(); }} />
        </>}
    </ScrollView></View>;
}

const requestLayout = StyleSheet.create({
  intro: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm },
  icon: { width: 52, height: 52, backgroundColor: colors.primarySoft, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1, gap: space.xs }, label: { ...type.caption, marginTop: space.xs },
  branch: { ...type.secondaryStrong, color: colors.heading, marginTop: space.xs },
  schedule: { gap: space.xs, padding: space.md, backgroundColor: colors.surfaceMuted, borderRadius: radius.md }, when: { ...type.secondaryStrong, color: colors.heading },
  link: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: space.md },
});
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: layout.gutter, paddingTop: space.md, paddingBottom: TAB_BAR_CLEARANCE + space.lg, gap: space.md },
  statusFilters: { minWidth: 510 },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: space.md, gap: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  title: { ...type.h3, flex: 1, minWidth: 0 }, body: { ...type.secondary }, meta: { ...type.caption }, link: { ...type.secondaryStrong, color: colors.primary },
});
