import { Ionicons } from '@expo/vector-icons';
import BookingPagination from '../components/BookingPagination';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import type { HoatDongStackParamList } from '../navigation/customerTypes';
import type { AuthStackParamList } from '../navigation/authTypes';
import type { RecurringPlanStatus } from '../types/recurringManagement';
import { TAB_BAR_CLEARANCE } from '../navigation/customerTypes';
import { colors, layout, radius, space, type } from '../theme';
import { AppButton, EmptyState, LoadingState, Notice, ScreenHeader, Segmented, StatusPill } from '../ui';
import { useAuth } from '../context/AuthContext';
import { captureApiSession, getApiSession, isApiSessionCurrent } from '../api/client';
import { customerCan } from '../utils/customerSession';
import { useBookingResource } from '../hooks/useBookingResource';

type Props = NativeStackScreenProps<HoatDongStackParamList, 'RecurringPlans'>;
type Filter = 'ALL' | RecurringPlanStatus;
const filters: { key: Filter; label: string }[] = [
  { key: 'ALL', label: 'Tất cả' }, { key: 'ACTIVE', label: 'Hoạt động' }, { key: 'PAUSED', label: 'Tạm dừng' }, { key: 'CANCELLED', label: 'Đã hủy' },
];
const frequency = { WEEKLY: 'Hằng tuần', BIWEEKLY: 'Hai tuần một lần', MONTHLY: 'Hằng tháng' };
const status = {
  ACTIVE: { label: 'Đang hoạt động', tone: 'success' as const },
  PAUSED: { label: 'Tạm dừng', tone: 'warning' as const },
  CANCELLED: { label: 'Đã hủy kế hoạch', tone: 'neutral' as const },
};

export default function RecurringPlansScreen({ navigation }: Props) {
  const auth = useAuth(), focused = useIsFocused(), lease = captureApiSession();
  const scroll = useRef<ScrollView>(null);
  const [selection, setSelection] = useState<{ filter: Filter; page: number }>({ filter: 'ALL', page: 1 });
  const enabled = focused && auth.phase === 'AUTHENTICATED' && auth.isLoggedIn;
  const list = useBookingResource({ kind: 'plans', query: { page: selection.page, limit: 20, ...(selection.filter === 'ALL' ? {} : { status: selection.filter }) } }, enabled);
  const native = useRef({ epoch: 0 }), nativeEpoch = native.current.epoch;
  useEffect(() => { const subscription = AppState.isAvailable === false ? undefined : AppState.addEventListener('change', () => { native.current.epoch++; }); return () => subscription?.remove(); }, []);
  const scope = useMemo(() => ({ active: false }), [list.reload, selection, focused, lease.generation, nativeEpoch]);
  const rendered = useRef<object | null>(null); rendered.current = scope;
  const lifetime = useRef({ active: true, focused }); lifetime.current.focused = focused;
  useEffect(() => { lifetime.current.active = true; return () => { lifetime.current.active = false; }; }, []);
  useEffect(() => { scope.active = true; return () => { scope.active = false; }; }, [scope]);
  const currentView = () => scope.active && rendered.current === scope && focused && native.current.epoch === nativeEpoch && AppState.currentState === 'active' && isApiSessionCurrent(lease);
  const current = () => currentView() && customerCan(getApiSession(), 'customer.booking');
  const data = list.isCurrent(list.data) ? list.data : undefined;
  const rowCurrent = () => current() && list.isCurrent(data);
  const selectFilter = (filter: Filter) => { if (current() && filters.some(item => item.key === filter) && filter !== selection.filter) setSelection({ filter, page: 1 }); };
  const showDetail = (id: string) => { if (rowCurrent() && data?.items.some(row => row.id === id)) navigation.navigate('RecurringPlanDetail', { id }); };
  const login = () => { if (currentView()) navigation.getParent<NativeStackNavigationProp<AuthStackParamList>>()?.navigate('Login', { returnTo: 'previous' }); };
  const recoverLogin = async () => {
    if (!currentView()) return;
    try { const pending = auth.logout(), signedOut = captureApiSession(); await pending;
      if (lifetime.current.active && lifetime.current.focused && native.current.epoch === nativeEpoch && AppState.currentState === 'active' && isApiSessionCurrent(signedOut) && getApiSession() === null)
        navigation.getParent<NativeStackNavigationProp<AuthStackParamList>>()?.navigate('Login', { returnTo: 'previous' });
    } catch { /* AuthContext exposes storage/session recovery. */ }
  };
  const grantExpired = auth.phase === 'AUTHENTICATED' && !customerCan(getApiSession(), 'customer.booking');
  const retryMessage = list.error ? list.error.message + (list.error.retryAt !== null && list.error.retryAt > Date.now() ? ` Vui lòng chờ khoảng ${Math.ceil((list.error.retryAt - Date.now()) / 1000)} giây trước khi thử lại.` : '') : undefined;
  return <View style={styles.screen}>
    <ScreenHeader title="Lịch định kỳ" onBack={() => { if (currentView()) navigation.goBack(); }} />
    <ScrollView ref={scroll} showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
      {!enabled || list.phase === 'SUSPENDED' ? auth.phase === 'GUEST' ? <EmptyState icon="person-circle-outline" title="Đăng nhập để xem lịch định kỳ" actionLabel="Đăng nhập" onAction={login} />
        : grantExpired ? <Notice tone="warning" title="Phiên khách hàng cần xác minh lại" message="Quyền xem lịch định kỳ đã hết hạn. Vui lòng đăng nhập lại." actionLabel="Đăng nhập lại" onAction={recoverLogin} />
          : <Notice tone={auth.phase === 'RECOVERY' ? 'warning' : 'info'} title="Chưa thể xem lịch định kỳ" message={auth.error || 'Đang xác minh phiên đăng nhập.'} actionLabel={auth.canRetry ? 'Thử lại phiên' : undefined} onAction={() => { if (currentView()) void auth.retryRestore().catch(() => {}); }} /> : <>
        <View style={planLayout.intro}><View style={planLayout.icon}><Ionicons name="repeat-outline" size={26} color={colors.lavender} /></View><View style={planLayout.flex}><Text style={styles.title}>Kế hoạch chăm sóc của bạn</Text><Text style={styles.body}>Mỗi kế hoạch gồm các lần hẹn đã tạo. Mở kế hoạch để xem từng lịch.</Text></View></View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}><Segmented style={planLayout.filters} options={filters} value={selection.filter} onChange={selectFilter} /></ScrollView>
        {list.loading ? <LoadingState message="Đang tải lịch định kỳ…" /> : list.error ? <EmptyState icon="cloud-offline-outline" tone="warning" title="Không tải được lịch định kỳ" message={retryMessage} actionLabel="Thử lại" onAction={list.reload} />
          : !data ? <LoadingState message="Đang xác minh lịch định kỳ…" /> : <>
            <Text style={styles.meta}>{data.total} kế hoạch · {filters.find(row => row.key === selection.filter)?.label}</Text>
            {!data.items.length ? <EmptyState icon="calendar-clear-outline" title={selection.page > 1 ? 'Không còn kế hoạch ở trang này' : 'Chưa có lịch định kỳ trong bộ lọc này'} /> : data.items.map(row => {
              const [year, month, day] = row.anchorDate.slice(0, 10).split('-');
              const time = `${String(Math.floor(row.preferredMinute / 60)).padStart(2, '0')}:${String(row.preferredMinute % 60).padStart(2, '0')}`;
              return <Pressable key={row.id} accessibilityRole="button" accessibilityLabel={`Xem kế hoạch ${row.branch.business.name}, ${row.branch.name}, ${status[row.status].label}`} onPress={() => showDetail(row.id)} style={styles.card}>
                <StatusPill {...status[row.status]} />
                <Text style={styles.title}>{row.branch.business.name}</Text>
                <Text style={styles.body}>{row.branch.name}</Text>
                <View style={planLayout.schedule}><View style={styles.row}><Ionicons name="calendar-outline" size={20} color={colors.lavender} /><Text style={planLayout.scheduleText}>{frequency[row.frequency]} · {time}</Text></View><Text style={styles.meta}>Bắt đầu {day}/{month}/{year} · {row.occurrenceCount} lần hẹn</Text></View>
                <Text style={styles.meta}>{row.staffMode === 'SAME_STAFF' ? 'Cùng nhân viên theo kế hoạch ban đầu' : 'Cơ sở phân công nhân viên cho từng lần'}</Text>
                <View style={planLayout.link}><Text style={styles.link}>Xem các lần hẹn</Text><Ionicons name="chevron-forward" size={18} color={colors.primary} /></View>
              </Pressable>;
            })}
            {selection.page > 1 && !data.items.length ? <AppButton label="Trang đầu" onPress={() => { if (rowCurrent()) setSelection(previous => ({ ...previous, page: 1 })); }} /> : null}
            <BookingPagination page={selection.page} total={data.total} limit={20} noun="kế hoạch" onChange={page => { if (rowCurrent() && page >= 1 && (page - 1) * 20 < data.total) { setSelection(previous => ({ ...previous, page })); scroll.current?.scrollTo({ y: 0, animated: false }); } }} />
          </>}
        <Notice tone="info" message="Tạm dừng hoặc hủy kế hoạch không hủy các lịch đã tạo. Hãy mở từng lần hẹn để xem điều kiện đổi hoặc hủy." />
        <AppButton compact variant="ghost" icon="refresh-outline" label="Tải lại lịch định kỳ" onPress={list.reload} />
      </>}
    </ScrollView>
  </View>;
}

const planLayout = StyleSheet.create({ intro: { flexDirection: 'row', gap: space.md, alignItems: 'center', paddingVertical: space.sm }, flex: { flex: 1, gap: space.xs }, icon: { width: 52, height: 52, backgroundColor: colors.lavenderSoft, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center' }, filters: { minWidth: 360 }, schedule: { gap: space.sm, padding: space.md, backgroundColor: colors.lavenderSoft, borderRadius: radius.md }, scheduleText: { ...type.secondaryStrong, flex: 1, color: colors.lavender }, link: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: space.md } });
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: layout.gutter, paddingTop: space.md, paddingBottom: TAB_BAR_CLEARANCE + space.lg, gap: space.md },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: space.md, gap: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  title: { ...type.h3, flex: 1, minWidth: 0 },
  body: { ...type.secondary },
  meta: { ...type.caption },
  link: { ...type.secondaryStrong, color: colors.primary },
});
