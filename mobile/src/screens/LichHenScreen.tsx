import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import type { NavigationProp } from '@react-navigation/native';
import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import type { HoatDongStackParamList, SearchTabParamList } from '../navigation/customerTypes';
import { TAB_BAR_CLEARANCE } from '../navigation/customerTypes';
import type { AuthStackParamList } from '../navigation/authTypes';
import { colors, layout, radius, space, type, fw } from '../theme';
import { useAuth } from '../context/AuthContext';
import { captureApiSession, getApiSession, isApiSessionCurrent } from '../api/client';
import { customerCan } from '../utils/customerSession';
import { useBookingResource } from '../hooks/useBookingResource';
import { formatCatalogPrice } from '../utils/catalogPrice';
import { mapPurchasedAppointment, isPastPending, type Appointment } from '../mappers/appointments';
import { bookingStatusMeta } from '../data/appointments';
import BookingPagination from '../components/BookingPagination';
import AppointmentTools from '../components/AppointmentTools';
import AppointmentCard from '../components/AppointmentCard';
import { AppButton, BrandGradient, EmptyState, LoadingState, Notice, ScreenHeader, Segmented, StatusPill } from '../ui';
import SelectListSheet from '../components/SelectListSheet';

type Props = NativeStackScreenProps<HoatDongStackParamList, 'HoatDongMain'>;
type SubTab = 'upcoming' | 'history';
const localNow = () => new Date(Date.now() + 7 * 3600000);
const dayDifference = (item: Appointment) => {
  const [day, month, year] = item.date.split('/').map(Number), today = localNow();
  return Math.round((Date.UTC(year, month - 1, day) - Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())) / 86400000);
};
const countdown = (item: Appointment) => { const days = dayDifference(item); return days === 0 ? 'Hôm nay' : days === 1 ? 'Ngày mai' : days > 1 ? `Còn ${days} ngày` : 'Đã qua giờ hẹn'; };
function groupHeader(item: Appointment): string {
  const diff = dayDifference(item), [day, month, year] = item.date.split('/').map(Number), dayText = item.date.slice(0, 5);
  if (diff === 0) return `Hôm nay, ${dayText}`;
  if (diff === 1) return `Ngày mai, ${dayText}`;
  if (diff === -1) return `Hôm qua, ${dayText}`;
  return `${['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'][new Date(Date.UTC(year, month - 1, day)).getUTCDay()]}, ${dayText}${year === localNow().getUTCFullYear() ? '' : '/' + year}`;
}

export default function LichHenScreen({ navigation }: Props) {
  const auth = useAuth(), focused = useIsFocused(), lease = captureApiSession();
  const scroll = useRef<ScrollView>(null);
  const [subTab, setSubTab] = useState<SubTab>('upcoming'), [page, setPage] = useState(1), [isPullRefreshing, setPullRefreshing] = useState(false);
  const [historyMonth, setHistoryMonth] = useState<number | null>(null), [historyYear, setHistoryYear] = useState<number | null>(null);
  const [periodPicker, setPeriodPicker] = useState<'month' | 'year' | null>(null), [yearWindow, setYearWindow] = useState(() => localNow().getUTCFullYear() + 5);
  const period = useMemo(() => {
    if (historyYear === null) return {};
    const startMonth = historyMonth ?? 1, endMonth = historyMonth === null ? 1 : startMonth === 12 ? 1 : startMonth + 1, endYear = historyMonth === null || startMonth === 12 ? historyYear + 1 : historyYear;
    const date = (year: number, month: number) => `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01T00:00:00+07:00`;
    return { from: date(historyYear, startMonth), to: date(endYear, endMonth) };
  }, [historyMonth, historyYear]);
  const enabled = focused && auth.phase === 'AUTHENTICATED' && auth.isLoggedIn;
  const list = useBookingResource({ kind: 'bookings', query: { tab: subTab === 'upcoming' ? 'upcoming' : 'all', page, limit: 20, ...(subTab === 'history' ? period : {}) } }, enabled);
  const stats = useBookingResource({ kind: 'stats', query: period }, enabled && subTab === 'history');
  const native = useRef({ epoch: 0 }), nativeEpoch = native.current.epoch;
  useEffect(() => {
    const subscription = AppState.isAvailable === false ? undefined : AppState.addEventListener('change', () => { native.current.epoch++; });
    return () => subscription?.remove();
  }, []);
  const scope = useMemo(() => ({ active: false }), [list.reload, stats.reload, focused, subTab, page, historyMonth, historyYear, lease.generation, nativeEpoch]);
  const rendered = useRef<object | null>(null); rendered.current = scope;
  const lifetime = useRef({ active: true, focused }); lifetime.current.focused = focused;
  useEffect(() => { lifetime.current.active = true; return () => { lifetime.current.active = false; }; }, []);
  useEffect(() => { scope.active = true; return () => { scope.active = false; }; }, [scope]);
  const currentView = () => rendered.current === scope && scope.active && focused && native.current.epoch === nativeEpoch && AppState.currentState === 'active' && isApiSessionCurrent(lease);
  const current = () => currentView() && customerCan(getApiSession(), 'customer.booking');
  const perform = (work: () => void) => { if (current()) work(); };
  const reload = () => current() ? Promise.all([list.reload(), ...(subTab === 'history' ? [stats.reload()] : [])]).then(() => undefined) : Promise.resolve();
  const appointments = useMemo(() => list.data?.items.map(mapPurchasedAppointment) ?? [], [list.data]);
  const heroItem = subTab === 'upcoming' && page === 1 ? appointments[0] : undefined;
  const dateGroups = useMemo(() => {
    const groups: { key: string; items: Appointment[] }[] = [];
    for (const item of heroItem ? appointments.slice(1) : appointments) { const last = groups.at(-1); if (last?.key === item.date) last.items.push(item); else groups.push({ key: item.date, items: [item] }); }
    return groups;
  }, [appointments, heroItem]);
  const years = [...new Set([...Array.from({ length: 20 }, (_, index) => yearWindow - index), ...appointments.map(item => Number(item.date.slice(-4))), ...(historyYear === null ? [] : [historyYear])])].filter(year => year >= 1 && year <= 9998).sort((a, b) => b - a);
  const monthLabel = historyMonth === null ? 'Tất cả tháng' : `Tháng ${historyMonth}`, yearLabel = historyYear === null ? 'Tất cả năm' : `Năm ${historyYear}`;
  const rowCurrent = () => current() && list.isCurrent(list.data);
  const navigateToDetail = (item: Appointment) => { if (rowCurrent() && list.data?.items.some(row => row.id === item.id)) navigation.navigate('AppointmentDetail', { id: item.id }); };
  const errorText = (error: typeof list.error) => error ? error.message + (error.retryAt !== null && error.retryAt > Date.now() ? ` Vui lòng chờ khoảng ${Math.ceil((error.retryAt - Date.now()) / 1000)} giây trước khi thử lại.` : '') : undefined;
  const login = () => { if (currentView()) navigation.getParent<NativeStackNavigationProp<AuthStackParamList>>()?.navigate('Login', { returnTo: 'previous' }); };
  const grantExpired = auth.phase === 'AUTHENTICATED' && !customerCan(getApiSession(), 'customer.booking');
  const recoverLogin = async () => {
    if (!currentView()) return;
    try {
      // The existing Login screen redirects authenticated contexts. Complete
      // the existing explicit sign-out first so an expired grant can recover.
      const pending = auth.logout(), signedOut = captureApiSession();
      await pending;
      if (lifetime.current.active && lifetime.current.focused && native.current.epoch === nativeEpoch && AppState.currentState === 'active' && isApiSessionCurrent(signedOut) && getApiSession() === null)
        navigation.getParent<NativeStackNavigationProp<AuthStackParamList>>()?.navigate('Login', { returnTo: 'previous' });
    } catch { /* The existing AuthContext exposes storage/session recovery. */ }
  };
  const search = () => perform(() => navigation.getParent<NavigationProp<SearchTabParamList>>()?.navigate('TimKiem'));
  const summary = stats.data;
  return (
    <View style={styles.screen}>
      <ScreenHeader brand title="Lịch hẹn" right={<AppButton compact variant="onDark" icon="calendar-number-outline" label="Theo lịch" accessibilityLabel="Xem lịch hẹn theo tháng" disabled={!enabled} onPress={() => perform(() => navigation.navigate('CalendarView'))} />} />
      <ScrollView ref={scroll} showsVerticalScrollIndicator={false} contentContainerStyle={appointmentLayout.content} refreshControl={enabled ? <RefreshControl refreshing={isPullRefreshing && list.loading} onRefresh={() => { if (!current()) return; setPullRefreshing(true); void reload().finally(() => { if (currentView()) setPullRefreshing(false); }); }} colors={[colors.primary]} tintColor={colors.primary} /> : undefined}>
      {enabled && list.phase !== 'SUSPENDED' ? <AppointmentTools onWaitlist={() => perform(() => navigation.navigate('Waitlist'))} onPlans={() => perform(() => navigation.navigate('RecurringPlans'))} onRequests={() => perform(() => navigation.navigate('ChangeRequests'))} /> : null}
      <Segmented style={appointmentLayout.segment} value={subTab} onChange={value => perform(() => { setPage(1); setSubTab(value); })} options={[{ key: 'upcoming', label: 'Sắp tới' }, { key: 'history', label: 'Lịch sử' }]} />
      {enabled && subTab === 'history' && <View style={styles.historyPanel}>
        <View style={styles.historyFilters}>
          <AppButton compact variant="outline" icon="calendar-outline" label={monthLabel} accessibilityLabel={`Lọc lịch sử: ${monthLabel}`} onPress={() => perform(() => setPeriodPicker('month'))} style={styles.flex} />
          <AppButton compact variant="outline" icon="chevron-down" label={yearLabel} accessibilityLabel={`Lọc lịch sử: ${yearLabel}`} onPress={() => perform(() => setPeriodPicker('year'))} style={styles.flex} />
        </View>
        {stats.loading ? <LoadingState message="Đang tải thống kê lịch hẹn…" /> : stats.error ? <Notice tone="warning" title="Không tải được thống kê lịch hẹn" message={errorText(stats.error)} actionLabel="Thử lại thống kê" onAction={stats.reload} /> : summary ? <>
          <View style={styles.historyStats} accessibilityLiveRegion="polite">
            {[{ label: 'Tổng số lịch', value: summary.totalBookings, color: colors.primary }, { label: 'Đã hoàn thành', value: summary.byStatus.COMPLETED, color: colors.success }, { label: 'Đã hủy', value: summary.byStatus.CANCELLED, color: colors.error }].map(stat => (
              <View key={stat.label} accessible accessibilityLabel={`${stat.label}: ${stat.value}`} style={styles.historyStat}>
                <Text style={[styles.statNumber, { color: stat.color }]}>{stat.value}</Text><Text style={styles.statLabel}>{stat.label}</Text>
              </View>
            ))}
          </View>
          <Text style={styles.historyHint}>Thống kê theo ngày hẹn. Lịch chỉ qua giờ chưa được tính là hoàn thành.</Text>
        </> : null}
      </View>}
      {!enabled || list.phase === 'SUSPENDED' ? auth.phase === 'GUEST' ? <EmptyState icon="person-circle-outline" title="Đăng nhập để xem lịch hẹn" message="Xem các lịch hẹn và lịch sử của bạn." actionLabel="Đăng nhập" onAction={login} /> : grantExpired ? <Notice tone="warning" title="Phiên khách hàng cần xác minh lại" message="Quyền xem lịch hẹn đã hết hạn. Vui lòng đăng nhập lại." actionLabel="Đăng nhập lại" onAction={recoverLogin} /> : <Notice tone={auth.phase === 'RECOVERY' ? 'warning' : 'info'} title="Chưa thể xem lịch hẹn" message={auth.error || 'Đang xác minh phiên đăng nhập.'} actionLabel={auth.canRetry ? 'Thử lại phiên' : undefined} onAction={() => { if (currentView()) void auth.retryRestore().catch(() => {}); }} />
        : list.loading ? <LoadingState message="Đang tải lịch hẹn…" /> : list.error ? <EmptyState icon="cloud-offline-outline" tone="warning" title="Không tải được lịch hẹn" message={errorText(list.error)} actionLabel="Thử lại" onAction={list.reload} />
          : !appointments.length ? <EmptyState icon={subTab === 'upcoming' ? 'calendar-outline' : 'time-outline'} title={page > 1 ? 'Không còn lịch ở trang này' : subTab === 'history' && historyYear !== null ? 'Không có lịch trong kỳ đã chọn' : subTab === 'upcoming' ? 'Chưa có lịch hẹn sắp tới' : 'Chưa có lịch sử lịch hẹn'} message={subTab === 'upcoming' ? 'Tìm dịch vụ phù hợp và đặt lịch chỉ trong vài bước.' : 'Các lịch hẹn được giữ trong lịch sử của bạn.'} actionLabel={page > 1 ? 'Trang đầu' : subTab === 'upcoming' ? 'Tìm dịch vụ' : undefined} onAction={page > 1 ? () => perform(() => setPage(1)) : search} />
            : <View>
              {heroItem ? <HeroCard item={heroItem} onPress={() => navigateToDetail(heroItem)} onDirections={() => { if (rowCurrent()) void Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(heroItem.address)}`).catch(() => {}); }} /> : null}
              {dateGroups.map(group => <View key={group.key} style={styles.dateGroup}><Text accessibilityRole="header" style={styles.dateGroupHeader}>{groupHeader(group.items[0])}</Text>{group.items.map(item => <AppointmentCard key={item.id} item={item} onPress={() => navigateToDetail(item)} onRebook={['COMPLETED', 'CANCELLED', 'NO_SHOW', 'REJECTED', 'EXPIRED'].includes(item.status) ? () => navigateToDetail(item) : undefined} />)}</View>)}
              <BookingPagination page={page} total={list.data?.total ?? 0} limit={20} noun="lịch hẹn" onChange={next => { if (rowCurrent() && list.data && next >= 1 && (next - 1) * 20 < list.data.total) { setPage(next); scroll.current?.scrollTo({ y: 0, animated: false }); } }} />
            </View>}
      </ScrollView>
      <SelectListSheet visible={enabled && periodPicker !== null} title={periodPicker === 'month' ? 'Chọn tháng' : 'Chọn năm'} options={periodPicker === 'month' ? ['Tất cả tháng', ...Array.from({ length: 12 }, (_, index) => `Tháng ${index + 1}`)] : ['Tất cả năm', ...years.map(year => `Năm ${year}`), 'Các năm trước', 'Các năm sau']} selectedValue={periodPicker === 'month' ? monthLabel : yearLabel} onClose={() => { if (currentView()) setPeriodPicker(null); }} columns={2}
        onSelect={label => perform(() => {
          if (label === 'Các năm trước') { setYearWindow(value => Math.max(20, value - 20)); return; }
          if (label === 'Các năm sau') { setYearWindow(value => Math.min(9998, value + 20)); return; }
          const value = Number(label.split(' ')[1]); setPage(1);
          if (periodPicker === 'month') { const month = Number.isInteger(value) && value >= 1 && value <= 12 ? value : null; setHistoryMonth(month); if (month !== null && historyYear === null) setHistoryYear(localNow().getUTCFullYear()); }
          else { const year = Number.isInteger(value) && value >= 1 && value <= 9998 ? value : null; setHistoryYear(year); if (year === null) setHistoryMonth(null); }
          setPeriodPicker(null);
        })} />
    </View>
  );
}

function HeroCard({ item, onPress, onDirections }: { item: Appointment; onPress: () => void; onDirections: () => void }) {
  const meta = isPastPending(item) ? { label: 'Quá giờ hẹn · chờ cập nhật', tone: 'warning' as const, icon: 'alert-circle-outline' } : bookingStatusMeta(item.status);
  const active = item.status === 'CHECKED_IN';
  return (
    <BrandGradient decor style={styles.hero}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${item.status === 'PENDING' ? 'Yêu cầu chờ xác nhận' : 'Lịch hẹn kế tiếp'}: ${item.comboTitle} tại ${item.shopName}, ${item.date} lúc ${item.time}, ${meta.label}. Xem chi tiết`} onPress={onPress} style={({ pressed }) => [styles.heroBody, pressed && styles.heroPressed]}>
        <View style={styles.heroHead}><Text style={styles.heroEyebrow}>{item.status === 'PENDING' ? 'Yêu cầu chờ xác nhận' : 'Lịch hẹn kế tiếp'}</Text>{!active && item.status !== 'PENDING' ? <Text style={styles.countdown}>{countdown(item)}</Text> : null}</View>
        <Text style={styles.heroTitle}>{item.comboTitle}</Text><StatusPill label={meta.label} tone={meta.tone} icon={meta.icon} />
        <View style={styles.heroRow}><Ionicons accessible={false} name="calendar-outline" size={16} color={colors.secondarySoft} /><Text style={styles.heroMeta}>{item.date} · {item.time}</Text></View>
        <View style={styles.heroRow}><Ionicons accessible={false} name="storefront-outline" size={16} color={colors.secondarySoft} /><Text style={styles.heroMeta}>{item.shopName}</Text></View>
        <View style={styles.heroRow}><Ionicons accessible={false} name="person-outline" size={16} color={colors.secondarySoft} /><Text style={styles.heroMeta}>{item.staffName}</Text></View>
        <Text style={styles.heroPrice}>{formatCatalogPrice(item.price)}</Text>
      </Pressable>
      <View style={styles.heroActions}><AppButton compact variant="onDark" icon="navigate-outline" label="Chỉ đường" onPress={onDirections} style={styles.flex} /><AppButton compact variant="onDark" iconRight="chevron-forward" label="Chi tiết" onPress={onPress} style={styles.flex} /></View>
    </BrandGradient>
  );
}

const appointmentLayout = StyleSheet.create({
  content: { paddingHorizontal: layout.gutter, paddingTop: space.md, paddingBottom: TAB_BAR_CLEARANCE + space.lg },
  segment: { marginBottom: space.lg },
});
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  segment: { marginHorizontal: layout.gutter, marginTop: space.lg, marginBottom: space.sm },
  historyPanel: { paddingHorizontal: layout.gutter, paddingBottom: space.md, gap: space.sm },
  historyFilters: { flexDirection: 'row', gap: space.sm },
  historyStats: { flexDirection: 'row', gap: space.sm },
  historyStat: { flex: 1, minWidth: 0, backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, paddingHorizontal: space.sm, paddingVertical: space.md, alignItems: 'center', gap: space.xs },
  statNumber: { ...type.h1, fontVariant: ['tabular-nums'] },
  statLabel: { ...type.caption, textAlign: 'center' },
  historyHint: { ...type.caption },
  content: { paddingHorizontal: layout.gutter, paddingTop: space.md, paddingBottom: TAB_BAR_CLEARANCE + space.lg },
  notice: { marginBottom: space.md },
  hero: { borderRadius: radius.xl, marginBottom: space.xxl },
  heroBody: { padding: space.lg, gap: space.sm },
  heroPressed: { backgroundColor: 'rgba(48,41,31,0.25)' },
  heroHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  heroEyebrow: { ...type.overline, color: colors.accentFill },
  countdown: { ...type.caption, ...fw.bold, color: colors.secondary, backgroundColor: colors.secondarySoft, borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: 2, overflow: 'hidden' },
  heroTitle: { ...type.h1, fontSize: 23, lineHeight: 31, color: colors.white },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  heroMeta: { ...type.secondary, color: colors.secondarySoft, flex: 1 },
  heroPrice: { ...type.price, color: colors.white, marginTop: space.xs },
  heroActions: { flexDirection: 'row', gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.lg },
  dateGroup: { marginBottom: space.sm },
  dateGroupHeader: { ...type.overline, marginBottom: space.sm },
});
