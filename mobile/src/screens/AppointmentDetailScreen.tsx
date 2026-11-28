import BookingDeposit from '../components/BookingDeposit';
import { chatIntent } from '../navigation/chatIntent';
import React, { useRef, useState } from 'react';
import { Alert, Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import type { NavigationProp } from '@react-navigation/native';
import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import type { HoatDongStackParamList, SearchTabParamList } from '../navigation/customerTypes';
import type { AuthStackParamList } from '../navigation/authTypes';
import { colors, fw, layout, radius, space, tones, type } from '../theme';
import { bookingStatusMeta } from '../data/appointments';
import { formatCatalogPrice } from '../utils/catalogPrice';
import { bookingReference } from '../utils/humanReference';
import { mapPurchasedAppointment, isPastPending } from '../mappers/appointments';
import { customerCan } from '../utils/customerSession';
import { captureApiSession, getApiSession, isApiSessionCurrent } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useBookingDetail } from '../hooks/useBookingDetail';
import { useBookingReview } from '../hooks/useBookingReview';
import ReviewPhotoGallery from '../components/ReviewPhotoGallery';
import WriteReviewSheet from '../components/WriteReviewSheet';
import { buildReviewInput, type ServiceReviewDrafts } from '../utils/reviewForm';
import type { OwnReviewCreateInput } from '../types/ownReviewCreate';
import BookingStatusHistory from '../components/BookingStatusHistory';
import type { PurchasedBookingUnit } from '../types/bookingHistory';
import { AppButton, EmptyState, LoadingState, Notice, TextField } from '../ui';

type Props = NativeStackScreenProps<HoatDongStackParamList, 'AppointmentDetail'>;
const localTime = (instant: string) => new Date(Date.parse(instant) + 7 * 3600000).toISOString().slice(11, 16);
const localDateTime = (instant: string) => { const date = new Date(Date.parse(instant) + 7 * 3600000).toISOString(); return `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)} ${date.slice(11, 16)}`; };
export default function AppointmentDetailScreen({ route, navigation }: Props) {
  const auth = useAuth(), focused = useIsFocused(), flow = useBookingDetail(route.params.id, focused, auth.phase === 'AUTHENTICATED' && auth.isLoggedIn);
  const [draft, setDraft] = useState<{ owner: string | null; id: string; reason: string }>({ owner: null, id: '', reason: '' });
  const draftRef = useRef(draft); draftRef.current = draft;
  const owner = getApiSession()?.user.id ?? null, reason = draft.owner === owner && draft.id === route.params.id ? draft.reason : '';
  const booking = flow.data, item = booking ? mapPurchasedAppointment(booking) : undefined;
  const reviewFlow = useBookingReview(route.params.id, booking?.status === 'COMPLETED' ? { booking, isCurrent: flow.detail.isCurrent } : undefined, focused,
    auth.phase === 'AUTHENTICATED' && auth.isLoggedIn);
  const lease = captureApiSession(), reviewOwner = `${lease.generation}:${lease.userId}:${lease.sessionId}`;
  const [reviewSheet, setReviewSheet] = useState<{ owner: string; id: string; open: boolean; initial?: OwnReviewCreateInput }>({ owner: '', id: '', open: false });
  const ownSheet = reviewSheet.owner === reviewOwner && reviewSheet.id === route.params.id;
  const reviewLines = booking?.items.map(unit => ({ id: unit.id, serviceName: [unit.comboNameSnapshot, unit.serviceNameSnapshot, unit.variantNameSnapshot].filter(Boolean).join(' · '), staffId: unit.staffId, staffName: unit.staff.name })) ?? [];
  const openReview = () => { if (flow.canAct() && reviewFlow.canAct()) setReviewSheet(current => ({ owner: reviewOwner, id: route.params.id, open: true, initial: ownSheet ? current.initial : undefined })); };
  const closeReview = () => { if (reviewFlow.canLeave()) setReviewSheet(current => ({ ...current, open: false })); };
  const submitReview = (score: number, text: string, drafts: ServiceReviewDrafts, isCurrent: () => boolean, photoIds: readonly string[] = []) => {
    if (!ownSheet || !flow.canAct() || !reviewFlow.canAct() || !isCurrent()) return;
    const input = buildReviewInput(score, text, reviewLines, drafts, 0, photoIds); if (!input) return;
    setReviewSheet({ owner: reviewOwner, id: route.params.id, open: true, initial: input });
    void reviewFlow.submit(input, () => isCurrent() && flow.canAct() && reviewFlow.currentView()).catch(error => {
      if (reviewFlow.currentView()) Alert.alert('Chưa gửi được đánh giá', error instanceof Error ? error.message : 'Vui lòng kiểm tra lại nội dung.');
    });
  };
  const reviewMutation = reviewFlow.mutation;
  const reviewPanel = reviewMutation ? <>
    <Notice tone={reviewMutation.phase === 'SUCCESS' ? 'success' : reviewMutation.phase === 'SENDING' ? 'info' : 'warning'} title={reviewMutation.phase === 'UNKNOWN' ? 'Chưa xác minh được đánh giá' : undefined} message={reviewMutation.message} />
    <View style={styles.card}><Text style={styles.rowStrong}>Nội dung đánh giá đã gửi</Text><Text style={styles.metaText}>{reviewMutation.input.rating}/5{reviewMutation.input.comment ? ` · ${reviewMutation.input.comment}` : ''}</Text>
      {reviewMutation.input.itemRatings.map((unit, index) => <Text key={unit.bookingServiceId} style={styles.metaText}>Dịch vụ {index + 1}: {unit.rating}/5{unit.comment ? ` · ${unit.comment}` : ''}</Text>)}
    </View>
    {reviewMutation.phase !== 'SENDING' ? <View style={styles.actions}>
      <AppButton label="Kiểm tra đánh giá đã lưu" variant="outline" onPress={() => void reviewFlow.check()} />
      {reviewMutation.phase === 'UNKNOWN' && !reviewFlow.data?.review ? <AppButton label="Thử lại đúng đánh giá đã gửi" disabled={reviewMutation.retryAt !== null} onPress={() => void reviewFlow.retry()} /> : null}
      <AppButton label={reviewMutation.phase === 'ERROR' ? 'Xem lại nội dung' : 'Đóng thông báo đánh giá'} disabled={!reviewFlow.canReview} onPress={reviewFlow.review} />
    </View> : null}
  </> : null;
  const back = () => { if (flow.shellCurrent() && (reviewFlow.canLeave() || auth.phase !== 'AUTHENTICATED' || !customerCan(getApiSession(), 'customer.review'))) navigation.goBack(); };
  const login = () => { if (flow.shellCurrent()) navigation.getParent<NativeStackNavigationProp<AuthStackParamList>>()?.navigate('Login', { returnTo: 'previous' }); };
  const recoverLogin = async () => {
    if (!flow.shellCurrent()) return;
    try {
      const pending = auth.logout(), signedOut = captureApiSession(); await pending;
      if (flow.isForeground() && isApiSessionCurrent(signedOut) && getApiSession() === null) navigation.getParent<NativeStackNavigationProp<AuthStackParamList>>()?.navigate('Login', { returnTo: 'previous' });
    } catch { /* Existing AuthContext exposes credential-storage recovery. */ }
  };
  const expiredGrant = auth.phase === 'AUTHENTICATED' && !customerCan(getApiSession(), 'customer.booking');
  const mutation = flow.mutation;
  const mutationPanel = mutation ? <>
    <Notice tone={mutation.phase === 'SUCCESS' ? 'success' : mutation.phase === 'SENDING' ? 'info' : 'warning'} title={mutation.phase === 'UNKNOWN' ? 'Chưa xác minh được kết quả' : undefined} message={mutation.message} />
    {mutation.phase !== 'SENDING' ? <View style={styles.actions}>
      <AppButton label="Kiểm tra lại lịch hẹn" variant="outline" onPress={() => void flow.check()} />
      {mutation.phase === 'UNKNOWN' && mutation.mode !== 'DIRECT' ? <AppButton label="Kiểm tra lại yêu cầu đã gửi" onPress={() => void flow.retryRequest()} /> : <AppButton label={mutation.phase === 'SUCCESS' ? 'Đóng thông báo' : 'Xem lại thao tác'} disabled={!flow.canReview} onPress={flow.review} />}
    </View> : null}
  </> : null;
  const confirm = (mode: 'DIRECT' | 'REQUEST') => {
    const confirmedDraft = draft;
    if (draftRef.current !== confirmedDraft || !flow.canAct() || !flow.canChange || mode === 'DIRECT' && !flow.canDirect || !reason.trim()) return;
    Alert.alert(mode === 'DIRECT' ? 'Hủy lịch hẹn' : 'Gửi yêu cầu hủy', mode === 'DIRECT' ? 'Cơ sở sẽ kiểm tra điều kiện hủy hiện tại. Bạn có chắc muốn hủy lịch hẹn này?' : 'Lịch hiện tại vẫn giữ nguyên cho đến khi cơ sở duyệt yêu cầu hủy.', [
      { text: 'Để sau', style: 'cancel' },
      { text: mode === 'DIRECT' ? 'Hủy lịch hẹn' : 'Gửi yêu cầu', style: 'destructive', onPress: () => {
        if (draftRef.current !== confirmedDraft || !flow.canAct()) return;
        void flow.submit(reason, mode).catch(error => { if (flow.currentView()) Alert.alert('Không thể gửi yêu cầu', error instanceof Error ? error.message : 'Vui lòng kiểm tra lại lý do.'); });
      } },
    ]);
  };
  const header = <SafeAreaView edges={['top']} style={styles.header}><TouchableOpacity accessibilityRole="button" accessibilityLabel="Quay lại" style={styles.iconButton} onPress={back}><Ionicons name="chevron-back" size={24} color={colors.heading} /></TouchableOpacity><Text accessibilityRole="header" style={styles.headerTitle}>Chi tiết lịch hẹn</Text><View style={styles.iconButton} /></SafeAreaView>;
  if (!booking || !item) return <View style={styles.screen}>{header}{mutationPanel}{reviewPanel}
    {auth.phase === 'GUEST' ? <EmptyState icon="person-circle-outline" title="Đăng nhập để xem lịch hẹn" actionLabel="Đăng nhập" onAction={login} />
      : expiredGrant ? <Notice tone="warning" title="Phiên khách hàng cần xác minh lại" message="Quyền xem lịch hẹn đã hết hạn." actionLabel="Đăng nhập lại" onAction={recoverLogin} />
        : flow.detail.loading ? <LoadingState message="Đang tải lịch hẹn…" />
          : flow.detail.error ? <EmptyState icon="calendar-clear-outline" title="Không tải được lịch hẹn" message={flow.detail.error.message} actionLabel="Thử lại" onAction={flow.detail.reload} />
            : <Notice tone={auth.phase === 'RECOVERY' ? 'warning' : 'info'} title="Chưa thể xem lịch hẹn" message={auth.error || 'Đang xác minh phiên đăng nhập.'} actionLabel={auth.canRetry ? 'Thử lại phiên' : undefined} onAction={() => { if (flow.shellCurrent()) void auth.retryRestore().catch(() => {}); }} />}
  </View>;
  const meta = bookingStatusMeta(booking.status), tone = tones[meta.tone], terminal = ['COMPLETED', 'CANCELLED', 'NO_SHOW', 'REJECTED', 'EXPIRED'].includes(booking.status);
  const purchasedItems: readonly PurchasedBookingUnit[] = booking.items;
  const locked = Boolean(mutation) || reviewMutation?.phase === 'SENDING', requestPending = booking.recentChangeRequests.filter(request => request.status === 'PENDING');
  const notes = booking.status === 'PENDING' ? ['Cơ sở chưa xác nhận lịch này. Hãy theo dõi trạng thái trước khi đến.']
    : booking.status === 'CHECKED_IN' ? ['Cơ sở đã ghi nhận bạn đến. Trạng thái hoàn thành do cơ sở cập nhật.']
      : booking.status === 'COMPLETED' ? ['Lịch hẹn đã hoàn thành.'] : booking.status === 'CANCELLED' ? ['Lịch hẹn đã hủy. Bạn có thể đặt lịch mới nếu cần.']
        : booking.status === 'EXPIRED' ? ['Yêu cầu đặt lịch đã hết hạn xác nhận và không còn hiệu lực.']
          : booking.status === 'REJECTED' ? ['Cơ sở đã từ chối yêu cầu đặt lịch này.'] : booking.status === 'NO_SHOW' ? ['Lịch hẹn được ghi nhận là không đến.']
            : ['Vui lòng đến trước giờ hẹn khoảng 10 phút để chuẩn bị.', 'Vui lòng cung cấp mã đặt lịch cho nhân viên khi đến nơi.'];
  const policyNote = flow.policyKnown ? `Bạn có thể hủy trước giờ hẹn ít nhất ${(flow.data?.cancellationHours ?? flow.rules.data!.policy.cancellationHours)} giờ. Sát giờ, hãy gửi yêu cầu để cơ sở xem xét.` : 'Chưa tải được quy định hủy. Vui lòng thử lại.';
  const navigate = (work: () => void) => { if (flow.canAct() && reviewFlow.canLeave()) work(); };
  return <View style={styles.screen}>{header}<ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <View style={styles.statusBlock}><View style={[styles.statusBadge, { backgroundColor: tone.bg }]}><Ionicons name={meta.icon as keyof typeof Ionicons.glyphMap} size={16} color={tone.fg} /><Text style={[styles.statusBadgeText, { color: tone.fg }]}>{meta.label}</Text></View><Text style={styles.title}>{item.comboTitle}</Text><Text selectable style={styles.bookingCode}>Mã đặt lịch #{bookingReference(booking.bookingCode, booking.startAt)}</Text></View>
    <View style={styles.card}>
      <View style={styles.row}><Ionicons name="calendar-outline" size={18} color={colors.secondaryText} /><Text style={styles.rowStrong}>{item.date} · {item.time}</Text></View>
      <View style={styles.row}><Ionicons name="storefront-outline" size={18} color={colors.secondaryText} /><Text style={styles.rowText}>{item.shopName}</Text></View>
      <View style={styles.row}><Ionicons name="location-outline" size={18} color={colors.secondaryText} /><Text style={styles.rowText}>{item.address}</Text></View>
      <View style={styles.row}><Ionicons name="person-outline" size={18} color={colors.secondaryText} /><Text style={styles.rowText}>Chuyên viên: {item.staffName}</Text></View>
      <View style={styles.divider} /><View style={styles.rowBetween}><Text style={styles.priceLabel}>Giá dự kiến</Text><Text style={styles.priceValue}>{formatCatalogPrice(booking.totalEstimatedAmount)}</Text></View>
    </View>
    {isPastPending(item) && <Notice tone="warning" message="Đã qua giờ hẹn, đang chờ cơ sở cập nhật trạng thái. Lịch chưa được tính là hoàn thành." />}
    <Text accessibilityRole="header" style={styles.sectionTitle}>Chi tiết dịch vụ</Text>
    {purchasedItems.map(unit => <View key={unit.id} style={styles.card}><Text style={styles.rowStrong}>{[unit.comboNameSnapshot, unit.serviceNameSnapshot, unit.variantNameSnapshot].filter(value => value !== null).join(' · ')}</Text><Text style={styles.metaText}>Chuyên viên: {unit.staff.name}</Text><Text style={styles.metaText}>Dự kiến: {localTime(unit.startAt)} – {localTime(unit.endAt)} · {unit.durationSnapshot} phút</Text><Text style={styles.metaText}>Giá dự kiến: {formatCatalogPrice(unit.priceFinalSnapshot)}</Text>{unit.promotionNameSnapshot ? <Text style={styles.metaText}>Khuyến mãi: {unit.promotionNameSnapshot}</Text> : null}</View>)}
    <View style={styles.card}><Text style={styles.rowStrong}>Thông tin liên hệ</Text><Text style={styles.metaText}>{booking.contact.name} · {booking.contact.phone}</Text>{booking.contact.email ? <Text style={styles.metaText}>{booking.contact.email}</Text> : null}{booking.contact.address ? <Text style={styles.metaText}>{booking.contact.address}</Text> : null}{booking.note ? <Text style={styles.metaText}>Ghi chú: {booking.note}</Text> : null}</View>
    {requestPending.map(request => <View key={request.id} style={[styles.notice, { backgroundColor: tones.request.bg, borderColor: tones.request.border }]}><Ionicons name="time-outline" size={18} color={tones.request.fg} /><Text style={[styles.noticeText, { color: tones.request.fg }]}>{request.requestType === 'CANCEL' ? 'Yêu cầu hủy' : 'Yêu cầu đổi lịch'} đang chờ cơ sở xử lý đến {localDateTime(request.expiresAt)}. Lịch hiện tại giữ nguyên cho đến khi được duyệt.</Text></View>)}
    {flow.rules.loading ? <LoadingState message="Đang tải quy định đặt lịch…" /> : flow.rules.error ? <Notice tone="warning" title="Chưa tải được quy định của cơ sở" message={policyNote} actionLabel="Thử lại quy định" onAction={flow.rules.reload} /> : null}
    {mutationPanel}
    {reviewPanel}
    {booking.status === 'COMPLETED' && reviewFlow.read.loading ? <LoadingState message="Đang tải đánh giá…" /> : null}
    {booking.status === 'COMPLETED' && reviewFlow.read.error ? <Notice tone="warning" title="Chưa tải được đánh giá" message={reviewFlow.read.error.message} actionLabel="Thử lại đánh giá" onAction={() => void reviewFlow.check()} /> : null}
    {reviewFlow.data?.review ? <View style={styles.card}><Text accessibilityRole="header" style={styles.rowStrong}>Đánh giá đã lưu</Text><Text style={styles.metaText}>{reviewFlow.data.review.rating}/5{reviewFlow.data.review.comment ? ` · ${reviewFlow.data.review.comment}` : ''}</Text>
      <ReviewPhotoGallery photos={reviewFlow.data.review.photos} />
      {reviewFlow.data.review.itemRatings.map(unit => <View key={unit.bookingServiceId}><Text style={styles.rowStrong}>{[unit.bookingService.comboNameSnapshot, unit.bookingService.serviceNameSnapshot, unit.bookingService.variantNameSnapshot].filter(Boolean).join(' · ')}</Text><Text style={styles.metaText}>Chuyên viên: {booking.items.find(item => item.id === unit.bookingServiceId)?.staff.name} · {unit.rating}/5{unit.comment ? ` · ${unit.comment}` : ''}</Text></View>)}
    </View> : null}
    <View style={styles.actions}>
      <AppButton label="Nhắn tin chi nhánh" variant="outline" disabled={!flow.current() || !flow.canLeave() || !reviewFlow.canLeave()} onPress={() => { if (flow.current() && flow.canLeave() && reviewFlow.canLeave()) navigation.getParent<NavigationProp<SearchTabParamList>>()?.navigate('TinNhan', { screen: 'ChatInbox', params: chatIntent({ bookingId: booking.id }) }); }} />
      <AppButton label="Xem yêu cầu và kết quả" variant="outline" disabled={!flow.current() || !flow.canLeave() || !reviewFlow.canLeave()} onPress={() => { if (flow.current() && flow.canLeave() && reviewFlow.canLeave()) navigation.navigate('ChangeRequests', { bookingId: booking.id }); }} />
      {booking.status === 'COMPLETED' && reviewFlow.data?.eligible ? <TouchableOpacity accessibilityRole="button" style={styles.primaryButton} disabled={!flow.canAct() || !reviewFlow.canAct()} onPress={openReview}><Ionicons name="star-outline" size={20} color={colors.onPrimary} /><Text style={styles.primaryButtonText}>Viết đánh giá</Text></TouchableOpacity> : null}
      {terminal ? <TouchableOpacity accessibilityRole="button" style={styles.primaryButton} disabled={locked} onPress={() => navigate(() => {
        const parent = navigation.getParent<NavigationProp<SearchTabParamList>>();
        if (booking.branch.available) parent?.navigate('DiaDiem', { screen: 'VenueDetail', params: { venueId: booking.branch.id, serviceIds: [...new Set(booking.items.map(unit => unit.serviceId))], rebooking: true } });
        else parent?.navigate('TimKiem');
      })}><Ionicons name="refresh-outline" size={20} color={colors.onPrimary} /><Text style={styles.primaryButtonText}>Đặt lại dịch vụ</Text></TouchableOpacity> : null}
      {flow.canReschedule ? <TouchableOpacity accessibilityRole="button" accessibilityHint="Lịch hiện tại giữ nguyên tới khi cơ sở duyệt" style={styles.outlineButton} onPress={() => navigate(() => navigation.navigate('Reschedule', { bookingId: booking.id }))}><Ionicons name="swap-horizontal-outline" size={20} color={colors.primary} /><Text style={styles.outlineButtonText}>Yêu cầu đổi lịch</Text></TouchableOpacity> : null}
      <TouchableOpacity accessibilityRole="button" style={styles.outlineButton} disabled={locked} onPress={() => navigate(() => { void Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(item.address)}`).catch(() => {}); })}><Ionicons name="navigate-outline" size={20} color={colors.primary} /><Text style={styles.outlineButtonText}>Chỉ đường</Text></TouchableOpacity>
      {flow.canChange ? <><TextField label="Lý do hủy lịch" value={reason} multiline editable={!locked} onChangeText={value => { if (flow.canAct()) { const next = { owner, id: booking.id, reason: value }; draftRef.current = next; setDraft(next); } }} placeholder="Cho cơ sở biết lý do" helper="Bắt buộc để hủy hoặc gửi yêu cầu." />
        {flow.canDirect ? <TouchableOpacity accessibilityRole="button" style={styles.dangerButton} disabled={!reason.trim()} onPress={() => confirm('DIRECT')}><Text style={styles.dangerButtonText}>{flow.policyKnown ? 'Hủy lịch hẹn' : 'Hủy theo điều kiện cơ sở'}</Text></TouchableOpacity> : null}
        {!flow.canDirect || !flow.policyKnown ? <TouchableOpacity accessibilityRole="button" accessibilityHint="Cơ sở cần duyệt yêu cầu" style={styles.dangerButton} disabled={!reason.trim()} onPress={() => confirm('REQUEST')}><Text style={styles.dangerButtonText}>{flow.policyKnown ? 'Gửi yêu cầu hủy sát giờ' : 'Gửi yêu cầu hủy'}</Text></TouchableOpacity> : null}
      </> : null}
      <AppButton label="Tải lại lịch hẹn" variant="ghost" disabled={mutation?.phase === 'SENDING'} onPress={() => void flow.check()} />
    </View>
    <BookingDeposit bookingId={booking.id}/><BookingStatusHistory key={booking.id} bookingId={booking.id} proof={booking} current={flow.current} enabled={focused && auth.phase === 'AUTHENTICATED' && auth.isLoggedIn} />
    <View style={styles.noteCard}><Text accessibilityRole="header" style={styles.noteTitle}>Lưu ý</Text>{[...notes, policyNote].map(note => <View key={note} style={styles.noteRow}><Ionicons name="information-circle-outline" size={18} color={colors.secondary} /><Text style={styles.noteText}>{note}</Text></View>)}</View>
  </ScrollView><WriteReviewSheet key={`${reviewOwner}:${booking.id}`} services={reviewLines} bookingId={booking.id} canUpload={() => flow.canAct() && reviewFlow.canAct()} visible={Boolean(ownSheet && reviewSheet.open && reviewFlow.currentView() && (reviewFlow.canAct() || reviewMutation?.phase === 'SENDING'))} onClose={closeReview} onSubmit={submitReview} initial={ownSheet ? reviewSheet.initial : undefined} isSubmitting={reviewMutation?.phase === 'SENDING'} /></View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.xs, paddingBottom: space.xs, backgroundColor: colors.background },
  iconButton: { width: layout.touch, height: layout.touch, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { ...type.h3, ...fw.display, fontSize: 19, flex: 1, textAlign: 'center' },
  missing: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.xxl },
  missingText: { ...type.body, textAlign: 'center' },
  content: { paddingHorizontal: layout.gutter, paddingTop: space.sm, paddingBottom: space.xxxl, gap: space.md },
  statusBlock: { gap: space.sm, marginBottom: space.xs },
  statusBadge: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: space.md, paddingVertical: 6, borderRadius: radius.pill },
  statusBadgeText: { ...type.secondaryStrong },
  title: { ...type.h1 },
  bookingCode: { ...type.secondary, fontVariant: ['tabular-nums'] },
  card: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, padding: space.lg, gap: space.sm },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  rowText: { ...type.body, flex: 1 },
  rowStrong: { ...type.bodyStrong, flex: 1 },
  metaText: { ...type.secondary },
  divider: { height: 1, backgroundColor: colors.divider, marginVertical: space.xs },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  priceLabel: { ...type.secondary },
  priceValue: { ...type.price, fontSize: 18, color: colors.primary },
  sectionTitle: { ...type.h3, marginTop: space.sm },
  warningRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, backgroundColor: tones.warning.bg, borderRadius: radius.md, padding: space.md },
  warningText: { ...type.secondaryStrong, color: tones.warning.fg, flex: 1 },
  notice: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, borderRadius: radius.md, borderWidth: 1, padding: space.md },
  noticeText: { ...type.secondaryStrong, flex: 1 },
  actions: { gap: space.sm, marginTop: space.xs },
  primaryButton: { minHeight: layout.buttonMinHeight, flexDirection: 'row', gap: space.sm, backgroundColor: colors.primary, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.lg },
  primaryButtonText: { ...type.button, color: colors.onPrimary },
  outlineButton: { minHeight: layout.buttonMinHeight, flexDirection: 'row', gap: space.sm, borderWidth: 1.5, borderColor: colors.primary, backgroundColor: colors.surface, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.lg },
  outlineButtonText: { ...type.button, color: colors.primary },
  dangerButton: { minHeight: layout.buttonMinHeight, borderWidth: 1.5, borderColor: colors.error, backgroundColor: colors.surface, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.lg, marginTop: space.sm },
  dangerButtonText: { ...type.button, color: colors.error },
  noteCard: { backgroundColor: colors.surfaceMuted, borderRadius: radius.lg, padding: space.lg, gap: space.sm, marginTop: space.sm },
  noteTitle: { ...type.secondaryStrong, color: colors.heading },
  noteRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  noteText: { ...type.secondary, color: colors.body, flex: 1 },
});
