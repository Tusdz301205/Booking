import { Ionicons } from '@expo/vector-icons';
import { bookingReference } from '../utils/humanReference';
import React, { useEffect, useMemo, useRef } from 'react';
import { AppState, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import type { HoatDongStackParamList } from '../navigation/customerTypes';
import type { AuthStackParamList } from '../navigation/authTypes';
import type { PurchasedBookingUnit } from '../types/bookingHistory';
import { TAB_BAR_CLEARANCE } from '../navigation/customerTypes';
import { useAuth } from '../context/AuthContext';
import { captureApiSession, getApiSession, isApiSessionCurrent } from '../api/client';
import { useBookingResource } from '../hooks/useBookingResource';
import { customerCan } from '../utils/customerSession';
import { formatCatalogPrice } from '../utils/catalogPrice';
import { bookingStatusMeta } from '../data/appointments';
import { colors, layout, radius, space, type } from '../theme';
import { AppButton, EmptyState, LoadingState, Notice, ScreenHeader, StatusPill } from '../ui';

type Props = NativeStackScreenProps<HoatDongStackParamList, 'ChangeRequestDetail'>;
const statuses = { PENDING: { label: 'Chờ cơ sở duyệt', tone: 'warning' as const }, APPROVED: { label: 'Đã duyệt yêu cầu', tone: 'success' as const }, REJECTED: { label: 'Đã từ chối yêu cầu', tone: 'danger' as const }, EXPIRED: { label: 'Yêu cầu hết hiệu lực', tone: 'neutral' as const } };
const time = (value: string) => { const d = new Date(Date.parse(value) + 7 * 3600000).toISOString(); return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)} ${d.slice(11, 16)}`; };
export default function ChangeRequestDetailScreen({ route, navigation }: Props) {
  const auth = useAuth(), focused = useIsFocused(), lease = captureApiSession(), enabled = focused && auth.phase === 'AUTHENTICATED' && auth.isLoggedIn;
  const detail = useBookingResource({ kind: 'request', id: route.params?.id ?? '', ...(route.params?.expectedBookingId === undefined ? {} : { expectedBookingId: route.params.expectedBookingId }) }, enabled);
  const native = useRef({ epoch: 0 }), epoch = native.current.epoch, lifetime = useRef({ active: true, focused }); lifetime.current.focused = focused;
  useEffect(() => { lifetime.current.active = true; const subscription = AppState.isAvailable === false ? undefined : AppState.addEventListener('change', () => { native.current.epoch++; }); return () => { lifetime.current.active = false; subscription?.remove(); }; }, []);
  const scope = useMemo(() => ({ active: false }), [detail.reload, focused, lease.generation, epoch]), rendered = useRef(scope); rendered.current = scope;
  useEffect(() => { scope.active = true; return () => { scope.active = false; }; }, [scope]);
  const currentView = () => scope.active && lifetime.current.active && lifetime.current.focused && rendered.current === scope && native.current.epoch === epoch && AppState.currentState === 'active' && isApiSessionCurrent(lease);
  const current = () => currentView() && customerCan(getApiSession(), 'customer.booking');
  const data = detail.isCurrent(detail.data) ? detail.data : undefined, booking = data?.booking;
  const showBooking = () => { if (current() && data && detail.isCurrent(data)) navigation.navigate('AppointmentDetail', { id: data.bookingId }); };
  const login = () => { if (currentView()) navigation.getParent<NativeStackNavigationProp<AuthStackParamList>>()?.navigate('Login', { returnTo: 'previous' }); };
  const recoverLogin = async () => { if (!currentView()) return; try { const pending = auth.logout(), signedOut = captureApiSession(); await pending;
    if (lifetime.current.active && lifetime.current.focused && native.current.epoch === epoch && AppState.currentState === 'active' && isApiSessionCurrent(signedOut) && getApiSession() === null) navigation.getParent<NativeStackNavigationProp<AuthStackParamList>>()?.navigate('Login', { returnTo: 'previous' });
  } catch { /* AuthContext owns credential-storage recovery. */ } };
  const expiredGrant = auth.phase === 'AUTHENTICATED' && !customerCan(getApiSession(), 'customer.booking');
  const errorMessage = detail.error ? detail.error.message + (detail.error.retryAt !== null && detail.error.retryAt > Date.now() ? ` Vui lòng chờ khoảng ${Math.ceil((detail.error.retryAt - Date.now()) / 1000)} giây trước khi thử lại.` : '') : undefined;
  return <View style={styles.screen}><ScreenHeader title="Chi tiết yêu cầu" onBack={() => { if (currentView()) navigation.goBack(); }} />
    <ScrollView contentContainerStyle={styles.content}>
      {!enabled || detail.phase === 'SUSPENDED' ? auth.phase === 'GUEST' ? <EmptyState icon="person-circle-outline" title="Đăng nhập để xem yêu cầu" actionLabel="Đăng nhập" onAction={login} />
        : expiredGrant ? <Notice tone="warning" title="Phiên khách hàng cần xác minh lại" message="Quyền xem yêu cầu đã hết hạn." actionLabel="Đăng nhập lại" onAction={recoverLogin} />
          : <Notice tone="info" message={auth.error || 'Đang xác minh phiên đăng nhập.'} actionLabel={auth.canRetry ? 'Thử lại phiên' : undefined} onAction={() => { if (currentView()) void auth.retryRestore().catch(() => {}); }} />
        : detail.loading ? <LoadingState message="Đang tải chi tiết yêu cầu…" /> : detail.error ? <EmptyState icon="cloud-offline-outline" title="Không tải được yêu cầu" message={errorMessage} actionLabel="Thử lại" onAction={() => { if (current()) void detail.reload(); }} />
          : !data || !booking ? <LoadingState message="Đang xác minh yêu cầu…" /> : <>
            <View style={detailLayout.hero}><View style={detailLayout.icon}><Ionicons name={data.requestType === 'CANCEL' ? 'calendar-clear-outline' : 'swap-horizontal-outline'} size={28} color={colors.primary} /></View><Text style={detailLayout.heroTitle}>{data.requestType === 'CANCEL' ? 'Yêu cầu hủy lịch' : 'Yêu cầu đổi lịch'}</Text><StatusPill {...statuses[data.status]} large /><Text style={styles.meta}>{booking.branch.name}</Text></View>
            <View style={styles.card}><Text style={styles.heading}>Nội dung yêu cầu</Text><Text style={styles.body}>Lý do: {data.reason}</Text><Text style={styles.meta}>Đã gửi: {time(data.createdAt)} (TP.HCM)</Text><Text style={styles.meta}>Hạn xử lý: {time(data.expiresAt)} (TP.HCM)</Text>
              {data.proposedStartAt ? <><Text style={styles.body}>Giờ đề xuất: {time(data.proposedStartAt)} – {time(data.proposedEndAt!)} (TP.HCM)</Text><Text style={styles.meta}>{data.proposedStaff ? `Chuyên viên đề xuất: ${data.proposedStaff.name}` : 'Không yêu cầu thay toàn bộ chuyên viên của lịch hẹn.'}</Text></> : null}
            </View>
            <View style={[styles.card, detailLayout.result]}><Text style={styles.heading}>{data.status === 'PENDING' ? 'Tiến trình xử lý' : 'Kết quả từ cơ sở'}</Text><StatusPill {...statuses[data.status]} />
              {data.reviewedAt ? <Text style={styles.meta}>Cơ sở phản hồi: {time(data.reviewedAt)} (TP.HCM)</Text> : null}{data.reviewNote ? <Text style={styles.body}>Phản hồi của cơ sở: {data.reviewNote}</Text> : null}
            </View>
            {data.status === 'PENDING' ? <Notice tone="warning" message={data.pendingEffective ? 'Yêu cầu đang chờ cơ sở xem xét. Lịch hiện tại giữ nguyên cho đến khi có quyết định.' : 'Trạng thái đã lưu vẫn là chờ duyệt, nhưng yêu cầu hiện không còn đủ điều kiện xử lý. Tải lại để xem cập nhật.'} /> : <Notice tone={data.status === 'APPROVED' ? 'success' : 'info'} message={data.status === 'APPROVED' ? 'Cơ sở đã duyệt yêu cầu này. Lịch hẹn hiện tại bên dưới có thể đã được cập nhật thêm sau quyết định đó.' : data.status === 'REJECTED' ? 'Cơ sở đã từ chối yêu cầu này. Xem phản hồi và lịch hẹn hiện tại bên dưới.' : 'Yêu cầu này đã hết hiệu lực theo trạng thái được lưu trên hệ thống.'} />}
            <Text style={styles.heading}>Lịch hẹn hiện tại</Text><View style={styles.card}><Text selectable style={styles.body}>Mã đặt lịch #{bookingReference(booking)}</Text><Text style={styles.body}>Trạng thái lịch hẹn: {bookingStatusMeta(booking.status).label}</Text><Text style={styles.body}>{booking.branch.business.name} · {booking.branch.name}</Text><Text style={styles.meta}>{booking.branch.address}</Text><Text style={styles.body}>{time(booking.startAt)} – {time(booking.endAt)} (TP.HCM)</Text><Text style={styles.body}>Giá dự kiến: {formatCatalogPrice(booking.totalEstimatedAmount)}</Text></View>
            {(booking.items as readonly PurchasedBookingUnit[]).map(unit => <View key={unit.id} style={styles.card}><Text style={styles.heading}>{[unit.comboNameSnapshot, unit.serviceNameSnapshot, unit.variantNameSnapshot].filter(value => value !== null).join(' · ')}</Text><Text style={styles.body}>Chuyên viên hiện tại: {unit.staff.name}</Text><Text style={styles.meta}>{time(unit.startAt)} – {time(unit.endAt)} · {unit.durationSnapshot} phút</Text><Text style={styles.meta}>Giá dự kiến: {formatCatalogPrice(unit.priceFinalSnapshot)}</Text></View>)}
            {!booking.branch.available ? <Notice tone="info" message="Thông tin lịch sử vẫn được giữ. Cơ sở hiện không mở đặt lịch công khai." /> : null}
            <View style={styles.card}><Text style={styles.heading}>Liên hệ của lịch hẹn</Text><Text style={styles.body}>{booking.contact.name} · {booking.contact.phone}</Text></View>
            <AppButton label="Xem lịch hẹn hiện tại" onPress={showBooking} />
          </>}
      {enabled && detail.phase !== 'SUSPENDED' ? <AppButton variant="ghost" label="Tải lại kết quả" onPress={() => { if (current()) void detail.reload(); }} /> : null}
    </ScrollView></View>;
}
const detailLayout = StyleSheet.create({ hero: { alignItems: 'center', gap: space.md, paddingVertical: space.md }, icon: { width: 60, height: 60, borderRadius: radius.lg, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }, heroTitle: { ...type.h2, textAlign: 'center' }, result: { borderLeftWidth: 4, borderLeftColor: colors.primary } });
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background }, content: { paddingHorizontal: layout.gutter, paddingTop: space.md, paddingBottom: TAB_BAR_CLEARANCE + space.lg, gap: space.md },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: space.md, gap: space.sm },
  title: { ...type.h2 }, heading: { ...type.h3 }, body: { ...type.secondary }, meta: { ...type.caption },
});
