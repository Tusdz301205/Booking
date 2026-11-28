import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import type { HoatDongStackParamList } from '../navigation/customerTypes';
import { TAB_BAR_CLEARANCE } from '../navigation/customerTypes';
import type { AuthStackParamList } from '../navigation/authTypes';
import { colors, layout, space, type } from '../theme';
import { AppButton, EmptyState, LoadingState, Notice, ScreenHeader } from '../ui';
import { useAuth } from '../context/AuthContext';
import { captureApiSession, getApiSession, isApiSessionCurrent } from '../api/client';
import { customerCan } from '../utils/customerSession';
import { bookingCalendarQuery } from '../utils/bookingCalendarContract';
import { useBookingResource } from '../hooks/useBookingResource';
import { mapPurchasedAppointment } from '../mappers/appointments';
import AppointmentCalendar, { calendarDate, dateKey, type DayMark } from '../components/AppointmentCalendar';
import AppointmentCard from '../components/AppointmentCard';

type Props = NativeStackScreenProps<HoatDongStackParamList, 'CalendarView'>;
const today = () => new Date(Date.now() + 7 * 3600000);
const midnight = (key: string) => key + 'T00:00:00+07:00';
function gridRange(month: Date) {
  const first = calendarDate(month.getUTCFullYear(), month.getUTCMonth(), 1), offset = (first.getUTCDay() + 6) % 7;
  return bookingCalendarQuery({ from: midnight(dateKey(calendarDate(first.getUTCFullYear(), first.getUTCMonth(), 1 - offset))), to: midnight(dateKey(calendarDate(first.getUTCFullYear(), first.getUTCMonth(), 43 - offset))) });
}
function monthDate(value: Date): Date | undefined {
  if (!(value instanceof Date) || !Number.isFinite(+value)) return;
  const month = calendarDate(value.getUTCFullYear(), value.getUTCMonth(), 1);
  try { gridRange(month); return month; } catch { return; }
}
function parseDay(key: string): Date | undefined {
  if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return;
  const date = new Date(key + 'T00:00:00.000Z');
  if (Number.isFinite(+date) && dateKey(date) === key && monthDate(date)) return date;
}
function dayLabel(key: string): string {
  const [year, month, day] = key.split('-').map(Number), date = calendarDate(year, month - 1, day), current = today();
  const delta = Math.round((+date - +calendarDate(current.getUTCFullYear(), current.getUTCMonth(), current.getUTCDate())) / 86400000), display = `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}${year === current.getUTCFullYear() ? '' : '/' + String(year).padStart(4, '0')}`;
  return `${delta === 0 ? 'Hôm nay' : delta === 1 ? 'Ngày mai' : delta === -1 ? 'Hôm qua' : ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'][date.getUTCDay()]}, ${display}`;
}
export default function AppointmentCalendarScreen({ navigation }: Props) {
  const auth = useAuth(), focused = useIsFocused(), lease = captureApiSession();
  const [selection, setSelection] = useState(() => { const now = today(); return { month: calendarDate(now.getUTCFullYear(), now.getUTCMonth(), 1), key: dateKey(now), page: 1 }; });
  const range = useMemo(() => gridRange(selection.month), [selection.month]);
  const dayRange = useMemo(() => { const [year, month, day] = selection.key.split('-').map(Number); return { from: midnight(selection.key), to: midnight(dateKey(calendarDate(year, month - 1, day + 1))) }; }, [selection.key]);
  const enabled = focused && auth.phase === 'AUTHENTICATED' && auth.isLoggedIn;
  const summary = useBookingResource({ kind: 'calendar', query: range }, enabled);
  const list = useBookingResource({ kind: 'bookings', query: { tab: 'all', ...dayRange, page: selection.page, limit: 20 } }, enabled);
  const native = useRef({ epoch: 0 }), nativeEpoch = native.current.epoch;
  useEffect(() => { const subscription = AppState.isAvailable === false ? undefined : AppState.addEventListener('change', () => { native.current.epoch++; }); return () => subscription?.remove(); }, []);
  const scope = useMemo(() => ({ active: false }), [summary.reload, list.reload, selection, focused, lease.generation, nativeEpoch]);
  const rendered = useRef<object | null>(null); rendered.current = scope;
  const lifetime = useRef({ active: true, focused }); lifetime.current.focused = focused;
  useEffect(() => { lifetime.current.active = true; return () => { lifetime.current.active = false; }; }, []);
  useEffect(() => { scope.active = true; return () => { scope.active = false; }; }, [scope]);
  const currentView = () => scope.active && rendered.current === scope && focused && native.current.epoch === nativeEpoch && AppState.currentState === 'active' && isApiSessionCurrent(lease);
  const current = () => currentView() && customerCan(getApiSession(), 'customer.booking');
  const marksKnown = enabled && summary.data !== undefined && summary.isCurrent(summary.data);
  const marks = useMemo(() => {
    const values: Record<string, DayMark> = {};
    if (marksKnown && summary.data) for (const day of summary.data.days) values[day.date] = { hasUpcoming: day.byStatus.PENDING + day.byStatus.CONFIRMED + day.byStatus.CHECKED_IN > 0,
      hasCompleted: day.byStatus.COMPLETED > 0, hasCancelled: day.byStatus.CANCELLED + day.byStatus.NO_SHOW + day.byStatus.REJECTED + day.byStatus.EXPIRED > 0 };
    return values;
  }, [marksKnown, summary.data]);
  const appointments = useMemo(() => list.data?.items.map(mapPurchasedAppointment) ?? [], [list.data]);
  const login = () => { if (currentView()) navigation.getParent<NativeStackNavigationProp<AuthStackParamList>>()?.navigate('Login', { returnTo: 'previous' }); };
  const recoverLogin = async () => {
    if (!currentView()) return;
    try { const pending = auth.logout(), signedOut = captureApiSession(); await pending;
      if (lifetime.current.active && lifetime.current.focused && native.current.epoch === nativeEpoch && AppState.currentState === 'active' && isApiSessionCurrent(signedOut) && getApiSession() === null)
        navigation.getParent<NativeStackNavigationProp<AuthStackParamList>>()?.navigate('Login', { returnTo: 'previous' });
    } catch { /* Existing AuthContext exposes storage/session recovery. */ }
  };
  const changeMonth = (value: Date) => {
    if (!current()) return; const month = monthDate(value); if (!month) return;
    setSelection(previous => ({ month, key: dateKey(month), page: 1 }));
  };
  const selectDate = (key: string) => {
    if (!current()) return; const date = parseDay(key); if (!date) return;
    setSelection(previous => ({ month: date.getUTCFullYear() === previous.month.getUTCFullYear() && date.getUTCMonth() === previous.month.getUTCMonth() ? previous.month : calendarDate(date.getUTCFullYear(), date.getUTCMonth(), 1), key, page: 1 }));
  };
  const rowCurrent = () => current() && list.isCurrent(list.data);
  const detail = (id: string) => { if (rowCurrent() && list.data?.items.some(row => row.id === id)) navigation.navigate('AppointmentDetail', { id }); };
  const errorText = (error: typeof list.error) => error ? error.message + (error.retryAt !== null && error.retryAt > Date.now() ? ` Vui lòng chờ khoảng ${Math.ceil((error.retryAt - Date.now()) / 1000)} giây trước khi thử lại.` : '') : undefined;
  const grantExpired = auth.phase === 'AUTHENTICATED' && !customerCan(getApiSession(), 'customer.booking');
  return <View style={styles.screen}>
    <ScreenHeader title="Lịch hẹn theo tháng" onBack={() => { if (currentView()) navigation.goBack(); }} />
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
      <AppointmentCalendar visibleMonth={selection.month} onChangeMonth={changeMonth} selectedDateKey={selection.key} onSelectDate={selectDate} marks={marks} marksKnown={marksKnown} />
      {!enabled || list.phase === 'SUSPENDED' ? auth.phase === 'GUEST' ? <EmptyState icon="person-circle-outline" title="Đăng nhập để xem lịch hẹn" actionLabel="Đăng nhập" onAction={login} />
        : grantExpired ? <Notice tone="warning" title="Phiên khách hàng cần xác minh lại" message="Quyền xem lịch hẹn đã hết hạn. Vui lòng đăng nhập lại." actionLabel="Đăng nhập lại" onAction={recoverLogin} />
          : <Notice tone={auth.phase === 'RECOVERY' ? 'warning' : 'info'} title="Chưa thể xem lịch hẹn" message={auth.error || 'Đang xác minh phiên đăng nhập.'} actionLabel={auth.canRetry ? 'Thử lại phiên' : undefined} onAction={() => { if (currentView()) void auth.retryRestore().catch(() => {}); }} /> : <>
        {summary.loading ? <LoadingState message="Đang tải dấu lịch theo tháng…" /> : summary.error ? <Notice tone="warning" title="Chưa tải được dấu lịch theo tháng" message={errorText(summary.error)} actionLabel="Thử lại dấu lịch" onAction={summary.reload} /> : null}
        <View style={styles.agendaHeader}><Text accessibilityRole="header" style={styles.agendaTitle}>{dayLabel(selection.key)}</Text>{list.data ? <Text style={styles.agendaCount}>{list.data.total} lịch hẹn</Text> : null}</View>
        {list.loading ? <LoadingState message="Đang tải lịch hẹn trong ngày…" /> : list.error ? <EmptyState icon="cloud-offline-outline" tone="warning" title="Không tải được lịch trong ngày" message={errorText(list.error)} actionLabel="Thử lại lịch trong ngày" onAction={list.reload} />
          : !appointments.length ? <View style={styles.agendaEmpty}><Ionicons accessible={false} name="calendar-clear-outline" size={28} color={colors.secondaryText} /><Text style={styles.agendaEmptyText}>{selection.page > 1 ? 'Không còn lịch hẹn ở trang này' : 'Không có lịch hẹn vào ngày này'}</Text>{selection.page > 1 ? <AppButton label="Trang đầu" onPress={() => { if (rowCurrent()) setSelection(previous => ({ ...previous, page: 1 })); }} /> : null}</View>
            : <>{appointments.map(item => <AppointmentCard key={item.id} item={item} onPress={() => detail(item.id)} onRebook={['COMPLETED', 'CANCELLED', 'NO_SHOW', 'REJECTED', 'EXPIRED'].includes(item.status) ? () => detail(item.id) : undefined} />)}
              <Text style={styles.agendaCount}>Trang {selection.page} · {list.data?.total} lịch hẹn trong ngày</Text>
              <View style={styles.agendaHeader}><AppButton compact variant="outline" label="Trang trước" disabled={selection.page === 1} onPress={() => { if (rowCurrent() && selection.page > 1) setSelection(previous => ({ ...previous, page: selection.page - 1 })); }} /><AppButton compact variant="outline" label="Trang tiếp" disabled={!list.data || selection.page * 20 >= list.data.total} onPress={() => { if (rowCurrent() && list.data && selection.page * 20 < list.data.total) setSelection(previous => ({ ...previous, page: selection.page + 1 })); }} /></View>
            </>}
        <AppButton label="Tải lại lịch" variant="ghost" onPress={() => { if (current()) { void summary.reload(); void list.reload(); } }} />
      </>}
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: layout.gutter, paddingTop: space.sm, paddingBottom: TAB_BAR_CLEARANCE + space.lg },
  agendaHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.xl, marginBottom: space.md },
  agendaTitle: { ...type.h3 },
  agendaCount: { ...type.secondary },
  agendaEmpty: { alignItems: 'center', justifyContent: 'center', paddingVertical: space.huge, gap: space.sm },
  agendaEmptyText: { ...type.secondary },
});
