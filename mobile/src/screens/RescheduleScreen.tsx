import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import type { HoatDongStackParamList } from '../navigation/customerTypes';
import type { AuthStackParamList } from '../navigation/authTypes';
import { useAuth } from '../context/AuthContext';
import { useBookingDetail } from '../hooks/useBookingDetail';
import { useRescheduleSlots } from '../hooks/useRescheduleSlots';
import { captureApiSession, getApiSession, isApiSessionCurrent } from '../api/client';
import { customerCan } from '../utils/customerSession';
import { mapPurchasedAppointment } from '../mappers/appointments';
import type { OwnRescheduleSlots } from '../types/rescheduleSlots';
import type { PublicBookingSlot } from '../types/bookingAvailability';
import { colors, elevation, layout, space, type } from '../theme';
import { AppButton, Chip, EmptyState, Notice, ScreenHeader, TextField } from '../ui';

type Props = NativeStackScreenProps<HoatDongStackParamList, 'Reschedule'>;
type Draft = { owner: string | null; id: string; date: string; receipt?: OwnRescheduleSlots; slot?: PublicBookingSlot; reason: string };
const hcmDay = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const inWindow = (date: string) => { const today = hcmDay(); return date >= today && date <= new Date(Date.parse(today + 'T00:00:00Z') + 6 * 86400000).toISOString().slice(0, 10); };
const slotClock = (instant: string) => new Date(Date.parse(instant) + 7 * 3600000).toISOString().slice(11, 16);

export default function RescheduleScreen({ route, navigation }: Props) {
  const targetId = typeof route.params.bookingId === 'string' ? route.params.bookingId.toLowerCase() : '';
  const auth = useAuth(), focused = useIsFocused(), flow = useBookingDetail(targetId, focused, auth.phase === 'AUTHENTICATED' && auth.isLoggedIn);
  const owner = getApiSession()?.user.id ?? null, today = hcmDay(), [, tickDay] = useState(0);
  useEffect(() => { const next = Date.parse(today + 'T00:00:00+07:00') + 86400000; const timer = setTimeout(() => tickDay(value => value + 1), Math.max(1, next - Date.now())); return () => clearTimeout(timer); }, [today]);
  const [draft, setDraft] = useState<Draft>({ owner: null, id: '', date: '', reason: '' });
  const draftRef = useRef(draft); draftRef.current = draft;
  const ownDraft = draft.owner === owner && draft.id === targetId, date = ownDraft && inWindow(draft.date) ? draft.date : today;
  const booking = flow.data, item = booking ? mapPurchasedAppointment(booking) : undefined;
  // Resource lifetime follows the owned read and focus. A SENDING mutation
  // locks edits without invalidating its own queued slot proof.
  const availability = useRescheduleSlots(booking ? { booking, isCurrent: flow.detail.isCurrent } : undefined, date, focused && auth.phase === 'AUTHENTICATED' && auth.isLoggedIn);
  const mutation = flow.mutation, locked = mutation !== undefined, reason = ownDraft ? draft.reason : '';
  const selected = ownDraft && draft.date === date && draft.receipt === availability.data && availability.canSelect(draft.receipt, draft.slot) ? draft.slot : undefined;
  const days = Array.from({ length: 7 }, (_, index) => new Date(Date.parse(today + 'T00:00:00Z') + index * 86400000));
  const editable = () => flow.canAct() && flow.canReschedule && flow.current() && inWindow(date);
  const update = (next: Draft) => { draftRef.current = next; setDraft(next); };
  const back = () => { if (flow.canLeave()) navigation.goBack(); };
  const login = () => { if (flow.shellCurrent()) navigation.getParent<NativeStackNavigationProp<AuthStackParamList>>()?.navigate('Login', { returnTo: 'previous' }); };
  const recoverLogin = async () => {
    if (!flow.shellCurrent()) return;
    try { const pending = auth.logout(), signedOut = captureApiSession(); await pending;
      if (flow.isForeground() && isApiSessionCurrent(signedOut) && getApiSession() === null) navigation.getParent<NativeStackNavigationProp<AuthStackParamList>>()?.navigate('Login', { returnTo: 'previous' });
    } catch { /* AuthContext owns credential-storage recovery. */ }
  };
  const submit = () => {
    const confirmedDraft = draft, receipt = availability.data, slot = selected;
    if (draftRef.current !== confirmedDraft || !editable() || !receipt || !slot || !reason.trim() || !availability.canSelect(receipt, slot)) return;
    // This check deliberately excludes canAct/canReschedule: the request's own
    // shared SENDING entry disables those while its queued guard still runs.
    const confirmed = () => draftRef.current === confirmedDraft && flow.currentView() && inWindow(date) && confirmedDraft.date === date;
    Alert.alert(receipt.lateReschedule?'Xin đổi lịch muộn':'Gửi yêu cầu đổi lịch', receipt.lateReschedule?'Đã quá hạn đổi lịch. Chỉ chủ cơ sở được duyệt ngoại lệ. Lịch cũ và cọc vẫn giữ nguyên; giờ mới chưa được giữ. Bạn xác nhận gửi yêu cầu?':'Lịch hiện tại vẫn giữ nguyên cho đến khi cơ sở duyệt yêu cầu. Bạn xác nhận giờ mới và lý do này?', [
      { text: 'Để sau', style: 'cancel' },
      { text: 'Gửi yêu cầu', onPress: () => {
        if (!confirmed() || !editable() || !availability.canSelect(receipt, slot)) return;
        void flow.submitReschedule(receipt, slot, reason, availability.canSelect, confirmed).catch(error => { if (flow.currentView()) Alert.alert('Không thể đổi lịch', error instanceof Error ? error.message : 'Vui lòng kiểm tra lại lý do.'); });
      } },
    ]);
  };
  const close = () => {
    if (flow.current() && flow.canReview && flow.review()) navigation.goBack();
  };
  const mutationPanel = mutation ? <>
    <Notice tone={mutation.phase === 'SUCCESS' ? 'success' : mutation.phase === 'SENDING' ? 'info' : 'warning'} title={mutation.phase === 'UNKNOWN' ? 'Chưa xác minh được kết quả' : undefined} message={mutation.message} />
    {mutation.phase !== 'SENDING' ? <><AppButton label="Kiểm tra lại lịch hẹn" variant="outline" onPress={() => void flow.check()} />
      {mutation.phase === 'UNKNOWN' && mutation.mode !== 'DIRECT' ? <AppButton label="Kiểm tra lại yêu cầu đã gửi" onPress={() => void flow.retryRequest()} />
        : <AppButton label={mutation.phase === 'SUCCESS' ? 'Đóng thông báo' : 'Xem lại thao tác'} disabled={!flow.canReview} onPress={mutation.phase === 'SUCCESS' ? close : flow.review} />}</> : null}
  </> : null;
  const expiredGrant = auth.phase === 'AUTHENTICATED' && !customerCan(getApiSession(), 'customer.booking');
  const header = <ScreenHeader title="Yêu cầu đổi lịch" onBack={back} backDisabled={mutation?.phase === 'SENDING'} />;
  if (!booking || !item) return <View style={styles.screen}>{header}{mutationPanel}
    {auth.phase === 'GUEST' ? <EmptyState icon="person-circle-outline" title="Đăng nhập để đổi lịch" actionLabel="Đăng nhập" onAction={login} />
      : expiredGrant ? <Notice tone="warning" title="Phiên khách hàng cần xác minh lại" message="Quyền xem lịch hẹn đã hết hạn." actionLabel="Đăng nhập lại" onAction={recoverLogin} />
        : flow.detail.loading ? <ActivityIndicator color={colors.primary} style={styles.loader} />
          : flow.detail.error ? <EmptyState icon="calendar-clear-outline" title="Không tải được lịch hẹn" message={flow.detail.error.message} actionLabel="Thử lại" onAction={flow.detail.reload} />
            : <Notice tone="info" message={auth.error || 'Đang xác minh phiên đăng nhập.'} actionLabel={auth.canRetry ? 'Thử lại phiên' : undefined} onAction={() => { if (flow.shellCurrent()) void auth.retryRestore().catch(() => {}); }} />}
  </View>;
  return <View style={styles.screen}>{header}
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {mutationPanel}
      {availability.data?.lateReschedule&&<Notice tone="warning" title="Xin đổi lịch muộn" message="Chỉ chủ cơ sở được duyệt ngoại lệ. Lịch cũ và cọc vẫn giữ nguyên; giờ mới chưa được giữ."/>}
      <Notice tone="info" title="Lịch hiện tại vẫn giữ nguyên" message={`${item.comboTitle} · ${item.date} lúc ${item.time}. Lịch chỉ đổi khi cơ sở duyệt yêu cầu.`} />
      {flow.rules.loading ? <Notice tone="info" message="Đang tải quy định đổi lịch…" /> : flow.rules.error ? <Notice tone="error" message={flow.rules.error.message} actionLabel="Tải lại quy định" onAction={flow.rules.reload} /> : null}
      {!locked && flow.rules.data && !flow.canReschedule ? <Notice tone="warning" message="Lịch hẹn hiện chưa đủ điều kiện gửi yêu cầu đổi lịch. Hãy kiểm tra lại trạng thái và quy định của cơ sở." actionLabel="Tải lại lịch hẹn" onAction={() => void flow.check()} /> : null}
      <Text accessibilityRole="header" style={styles.heading}>Chọn ngày mới</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>{days.map(day => {
        const value = day.toISOString().slice(0, 10), weekday = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][day.getUTCDay()];
        return <Chip key={value} role="radio" label={`${weekday} ${day.getUTCDate()}/${day.getUTCMonth() + 1}`} selected={date === value} disabled={!editable()} onPress={() => { if (draftRef.current === draft && editable() && inWindow(value)) update({ owner, id: booking.id, date: value, reason }); }} />;
      })}</ScrollView>
      <Text accessibilityRole="header" style={styles.heading}>Giờ trống</Text>
      <Text style={styles.hint}>Giờ theo múi giờ Việt Nam (GMT+7), cùng chuyên viên hiện tại.</Text>
      {availability.loading ? <ActivityIndicator color={colors.primary} style={styles.loader} /> : null}
      {availability.error ? <Notice tone="error" message={availability.error.message} actionLabel={availability.error.status === 409 ? 'Tải lại lịch hẹn' : 'Tải lại giờ trống'} onAction={availability.error.status === 409 ? () => void flow.check() : availability.reload} /> : null}
      {availability.phase === 'READY' && availability.slotTime === 'UNKNOWN' ? <Notice tone="warning" message="Chưa xác định được thời gian còn hiệu lực của giờ trống. Vui lòng tải lại." actionLabel="Tải lại giờ trống" onAction={availability.reload} /> : null}
      {availability.phase === 'READY' && availability.slotTime === 'KNOWN' && availability.slots?.length === 0 ? <Text style={styles.hint}>{availability.expiredSlotCount ? 'Các giờ vừa xem đã qua. Vui lòng tải lại hoặc chọn ngày khác.' : 'Không có giờ trống trong ngày này. Thử ngày khác.'}</Text> : null}
      <View style={styles.grid}>{availability.slots?.map(slot => <Chip key={slot.start} role="radio" label={slotClock(slot.start)} selected={selected === slot} disabled={!editable()} onPress={() => { if (draftRef.current === draft && editable() && availability.data && availability.canSelect(availability.data, slot)) update({ owner, id: booking.id, date, receipt: availability.data, slot, reason }); }} />)}</View>
      <TextField label="Lý do đổi lịch" value={reason} onChangeText={value => {
        if (!editable()) return; const latest = draftRef.current, same = latest.owner === owner && latest.id === booking.id;
        if (same && latest.date !== date && inWindow(latest.date)) return;
        update({ ...(same && latest.date === date ? latest : { owner, id: booking.id, date }), reason: value });
      }} editable={editable()} multiline placeholder="Cho cơ sở biết lý do" helper="Bắt buộc để cơ sở xem xét yêu cầu." />
      <AppButton label="Tải lại giờ trống" variant="ghost" disabled={locked} onPress={() => { if (editable()) void availability.reload(); }} />
    </ScrollView>
    <SafeAreaView edges={['bottom']} style={styles.bottomBar}>
      <AppButton label={mutation?.phase === 'SENDING' ? 'Đang gửi…' : availability.data?.lateReschedule?'Gửi yêu cầu đổi muộn':'Gửi yêu cầu đổi lịch'} loading={mutation?.phase === 'SENDING'} disabled={!selected || !reason.trim() || !editable()} onPress={submit} />
    </SafeAreaView>
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: layout.gutter, paddingTop: space.sm, paddingBottom: space.xxl, gap: space.md },
  heading: { ...type.h3, marginTop: space.sm },
  hint: { ...type.secondary, marginTop: -space.xs },
  loader: { marginVertical: space.lg },
  row: { gap: space.sm, paddingVertical: space.xs },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  bottomBar: { paddingHorizontal: layout.gutter, paddingTop: space.md, paddingBottom: space.md, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.divider, ...elevation.raised },
});
