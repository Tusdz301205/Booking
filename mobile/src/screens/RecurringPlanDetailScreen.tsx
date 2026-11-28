import { Ionicons } from '@expo/vector-icons';
import { bookingReference, recurringPlanReference } from '../utils/humanReference';
import React, { useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import type { HoatDongStackParamList } from '../navigation/customerTypes';
import type { AuthStackParamList } from '../navigation/authTypes';
import type { RecurringPlanStatus } from '../types/recurringManagement';
import { TAB_BAR_CLEARANCE } from '../navigation/customerTypes';
import { colors, layout, radius, space, type } from '../theme';
import { AppButton, EmptyState, LoadingState, Notice, ScreenHeader, StatusPill, TextField } from '../ui';
import { useAuth } from '../context/AuthContext';
import { captureApiSession, getApiSession, isApiSessionCurrent } from '../api/client';
import { customerCan } from '../utils/customerSession';
import { bookingStatusMeta } from '../data/appointments';
import { useRecurringPlanDetail } from '../hooks/useRecurringPlanDetail';

type Props = NativeStackScreenProps<HoatDongStackParamList, 'RecurringPlanDetail'>;
const statuses = { ACTIVE: 'Đang hoạt động', PAUSED: 'Tạm dừng', CANCELLED: 'Đã hủy kế hoạch' };
const frequencies = { WEEKLY: 'Hằng tuần', BIWEEKLY: 'Hai tuần một lần', MONTHLY: 'Hằng tháng' };
const action = { ACTIVE: 'Tiếp tục kế hoạch', PAUSED: 'Tạm dừng kế hoạch', CANCELLED: 'Hủy kế hoạch' };
const localDateTime = (instant: string) => { const date = new Date(Date.parse(instant) + 7 * 3600000).toISOString(); return `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)} ${date.slice(11, 16)}`; };

export default function RecurringPlanDetailScreen({ route, navigation }: Props) {
  const auth = useAuth(), focused = useIsFocused();
  const flow = useRecurringPlanDetail(route.params.id, focused, auth.phase === 'AUTHENTICATED' && auth.isLoggedIn), plan = flow.data;
  const [draft, setDraft] = useState({ owner: '', planId: '', bookingId: '', reason: '', identity: {} });
  const draftRef = useRef(draft); draftRef.current = draft;
  const updateDraft = (next: typeof draft) => { draftRef.current = next; setDraft(next); };
  const draftCurrent = () => draftRef.current.identity === draft.identity;
  const owner = getApiSession()?.user.id ?? '';
  const login = () => { if (flow.shellCurrent()) navigation.getParent<NativeStackNavigationProp<AuthStackParamList>>()?.navigate('Login', { returnTo: 'previous' }); };
  const recoverLogin = async () => {
    if (!flow.shellCurrent()) return;
    try { const pending = auth.logout(), signedOut = captureApiSession(); await pending;
      if (flow.isForeground() && isApiSessionCurrent(signedOut) && getApiSession() === null) navigation.getParent<NativeStackNavigationProp<AuthStackParamList>>()?.navigate('Login', { returnTo: 'previous' });
    } catch { /* Existing AuthContext exposes storage/session recovery. */ }
  };
  const confirm = (target: RecurringPlanStatus) => {
    if (!plan || !flow.canAct() || target === plan.status) return;
    Alert.alert(action[target], 'Thao tác chỉ cập nhật kế hoạch. Các lịch hẹn đã tạo vẫn giữ nguyên; bạn phải hủy riêng từng lịch theo điều kiện của cơ sở.', [
      { text: 'Để sau', style: 'cancel' },
      { text: action[target], style: target === 'CANCELLED' ? 'destructive' : 'default', onPress: () => { if (flow.canAct()) void flow.submit(target, plan); } },
    ]);
  };
  const showBooking = (id: string) => { if (flow.canOpenOccurrence(id)) navigation.navigate('AppointmentDetail', { id }); };
  const selected = draft.owner === owner && draft.planId === plan?.id ? draft.bookingId : '';
  const confirmOccurrence = (bookingId: string) => {
    const confirmedDraft = draftRef.current;
    if (!draftCurrent() || !plan || selected !== bookingId || !confirmedDraft.reason.trim() || !flow.canCancelOccurrence(bookingId)) return;
    const reason = confirmedDraft.reason;
    Alert.alert('Hủy lần hẹn này', 'Cơ sở sẽ kiểm tra điều kiện hủy hiện tại. Thao tác chỉ hủy lần hẹn đã chọn; kế hoạch và các lần khác giữ nguyên.', [
      { text: 'Để sau', style: 'cancel' },
      { text: 'Hủy lần hẹn', style: 'destructive', onPress: () => { if (draftRef.current === confirmedDraft && flow.canCancelOccurrence(bookingId)) void flow.cancelOccurrence(bookingId, reason, plan).catch(error => { if (flow.currentView()) Alert.alert('Không thể hủy lần hẹn', error instanceof Error ? error.message : 'Vui lòng kiểm tra lại lý do.'); }); } },
    ]);
  };
  const expiredGrant = auth.phase === 'AUTHENTICATED' && !customerCan(getApiSession(), 'customer.booking'), mutation = flow.mutation;
  const errorMessage = flow.detail.error ? flow.detail.error.message + (flow.detail.error.retryAt !== null && flow.detail.error.retryAt > Date.now() ? ` Vui lòng chờ khoảng ${Math.ceil((flow.detail.error.retryAt - Date.now()) / 1000)} giây trước khi thử lại.` : '') : undefined;
  return <View style={styles.screen}>
    <ScreenHeader title="Chi tiết lịch định kỳ" onBack={() => { if (flow.shellCurrent()) navigation.goBack(); }} />
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
      {mutation ? <>
        <Notice tone={mutation.phase === 'SUCCESS' ? 'success' : mutation.phase === 'SENDING' ? 'info' : 'warning'} title={mutation.phase === 'UNKNOWN' ? 'Chưa xác minh được kết quả' : undefined} message={mutation.message} />
        {mutation.phase !== 'SENDING' ? <>
          <AppButton variant="outline" label="Kiểm tra lại kế hoạch" onPress={() => void flow.check()} />
          <AppButton label="Đã xem trạng thái mới" disabled={!flow.canReview} onPress={flow.review} />
        </> : null}
      </> : null}
      {!plan ? auth.phase === 'GUEST' ? <EmptyState icon="person-circle-outline" title="Đăng nhập để xem lịch định kỳ" actionLabel="Đăng nhập" onAction={login} />
        : expiredGrant ? <Notice tone="warning" title="Phiên khách hàng cần xác minh lại" message="Quyền xem lịch định kỳ đã hết hạn." actionLabel="Đăng nhập lại" onAction={recoverLogin} />
          : flow.detail.loading ? <LoadingState message="Đang tải kế hoạch…" />
            : flow.detail.error ? <EmptyState icon="cloud-offline-outline" tone="warning" title="Không tải được kế hoạch" message={errorMessage} actionLabel="Thử lại" onAction={flow.detail.reload} />
              : <Notice tone={auth.phase === 'RECOVERY' ? 'warning' : 'info'} title="Chưa thể xem kế hoạch" message={auth.error || 'Đang xác minh phiên đăng nhập.'} actionLabel={auth.canRetry ? 'Thử lại phiên' : undefined} onAction={() => { if (flow.shellCurrent()) void auth.retryRestore().catch(() => {}); }} /> : <>
        <View style={styles.card}>
          <View style={planDetailLayout.hero}><View style={planDetailLayout.icon}><Ionicons name="repeat-outline" size={26} color={colors.lavender} /></View><View style={planDetailLayout.flex}><Text style={styles.meta}>KẾ HOẠCH ĐỊNH KỲ</Text><Text selectable style={planDetailLayout.code}>{recurringPlanReference(plan.id)}</Text></View></View>
          <Text accessibilityRole="header" style={styles.title}>{plan.branch.business.name}</Text><Text style={styles.body}>{plan.branch.name}</Text>
          <StatusPill label={statuses[plan.status]} tone={plan.status === 'ACTIVE' ? 'success' : plan.status === 'PAUSED' ? 'warning' : 'neutral'} />
          <Text style={styles.body}>{frequencies[plan.frequency]} · {plan.occurrenceCount} lịch hẹn đã tạo</Text>
          <Text style={styles.meta}>Lịch gốc: {plan.anchorDate.slice(8, 10)}/{plan.anchorDate.slice(5, 7)}/{plan.anchorDate.slice(0, 4)} · {String(Math.floor(plan.preferredMinute / 60)).padStart(2, '0')}:{String(plan.preferredMinute % 60).padStart(2, '0')} (TP.HCM)</Text>
          <Text style={styles.meta}>{plan.staffMode === 'SAME_STAFF' ? 'Cùng nhân viên theo kế hoạch ban đầu' : 'Cơ sở phân công nhân viên cho từng lần'}</Text>
        </View>
        <Notice tone="info" message="Kế hoạch này đã tạo đủ các lịch hẹn. Tạm dừng, tiếp tục hoặc hủy kế hoạch không thay đổi các lịch hẹn đó. Hãy mở từng lịch để xem trạng thái và điều kiện hủy hiện tại." />
        {!mutation && plan.status !== 'CANCELLED' ? <View style={styles.card}>
          <Text style={styles.title}>Quản lý kế hoạch</Text><Text style={styles.meta}>Các thao tác dưới đây chỉ đổi trạng thái kế hoạch.</Text>
          <View style={planDetailLayout.actions}><AppButton compact variant="outline" label={plan.status === 'ACTIVE' ? action.PAUSED : action.ACTIVE} onPress={() => confirm(plan.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE')} />
          <AppButton compact variant="dangerOutline" label={action.CANCELLED} onPress={() => confirm('CANCELLED')} /></View>
        </View> : null}
        <Text accessibilityRole="header" style={styles.title}>Các lịch hẹn đã tạo</Text>
        {plan.occurrences.map(row => { const meta = bookingStatusMeta(row.status); return <View key={row.bookingId} style={styles.card}>
          <View style={planDetailLayout.hero}><Text style={planDetailLayout.ordinal}>{row.ordinal + 1}</Text><View style={planDetailLayout.flex}><Text style={styles.title}>Lần hẹn {row.ordinal + 1}</Text><Text style={styles.meta}>{bookingReference(row.bookingCode, row.startAt)}</Text></View></View><StatusPill label={meta.label} tone={meta.tone} />
          <Text style={styles.meta}>{localDateTime(row.startAt)} — {localDateTime(row.endAt)} (TP.HCM)</Text>
          <AppButton compact variant="outline" label="Xem lịch hẹn" accessibilityLabel={`Xem lịch hẹn ${bookingReference(row.bookingCode, row.startAt)}`} onPress={() => showBooking(row.bookingId)} />
          {flow.canCancelOccurrence(row.bookingId) ? selected === row.bookingId ? <>
            <Notice tone="info" message="Cơ sở kiểm tra thời hạn và điều kiện hủy trên server. Nếu cần gửi yêu cầu hủy sát giờ, hãy mở chi tiết lịch hẹn." />
            <TextField label="Lý do hủy lần hẹn" value={draft.reason} multiline maxLength={1000} onChangeText={reason => { if (draftCurrent() && flow.canCancelOccurrence(row.bookingId)) updateDraft({ ...draftRef.current, reason }); }} />
            <AppButton compact variant="dangerOutline" label="Xác nhận hủy lần hẹn" disabled={!draft.reason.trim()} onPress={() => confirmOccurrence(row.bookingId)} />
            <AppButton compact variant="ghost" label="Để sau" onPress={() => { if (draftCurrent() && flow.canCancelOccurrence(row.bookingId)) updateDraft({ owner: '', planId: '', bookingId: '', reason: '', identity: {} }); }} />
          </> : <AppButton compact variant="dangerOutline" label="Hủy lần hẹn" accessibilityLabel={`Hủy lần hẹn ${bookingReference(row.bookingCode, row.startAt)}`} onPress={() => { if (draftCurrent() && flow.canCancelOccurrence(row.bookingId)) updateDraft({ owner, planId: plan.id, bookingId: row.bookingId, reason: '', identity: {} }); }} /> : null}
        </View>; })}
        <AppButton variant="ghost" label="Tải lại kế hoạch" onPress={() => void flow.check()} />
      </>}
    </ScrollView>
  </View>;
}

const planDetailLayout = StyleSheet.create({ hero: { flexDirection: 'row', alignItems: 'center', gap: space.md }, icon: { width: 48, height: 48, borderRadius: radius.md, backgroundColor: colors.lavenderSoft, alignItems: 'center', justifyContent: 'center' }, flex: { flex: 1, gap: space.xs }, code: { ...type.secondaryStrong, color: colors.lavender }, ordinal: { ...type.bodyStrong, color: colors.lavender, backgroundColor: colors.lavenderSoft, textAlign: 'center', width: 36, lineHeight: 36, borderRadius: 18 }, actions: { gap: space.sm } });
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: layout.gutter, paddingTop: space.md, paddingBottom: TAB_BAR_CLEARANCE + space.lg, gap: space.md },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: space.md, gap: space.sm },
  title: { ...type.h3 }, body: { ...type.secondary }, meta: { ...type.caption },
});
