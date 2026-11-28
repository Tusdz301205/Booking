import WaitlistJoin from '../components/WaitlistJoin';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, BackHandler, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused, usePreventRemove } from '@react-navigation/native';
import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { bookingResultState } from '../navigation/bookingResultState';
import type { BrowseStackParamList, SearchTabParamList } from '../navigation/customerTypes';
import type { AuthStackParamList } from '../navigation/authTypes';
import type { PublicServiceDetail } from '../types/catalogDetail';
import type { PublicBookingSelection } from '../types/bookingSelection';
import type { PublicService } from '../types/catalog';
import { colors, elevation, layout, radius, space, tones, type, fw } from '../theme';
import { formatCatalogPrice } from '../utils/catalogPrice';
import { bookingReference, recurringPlanReference } from '../utils/humanReference';
import { moneyCents } from '../utils/catalogContract';
import { useBookingFlow, bookingClock, bookingDate, bookingDay } from '../hooks/useBookingFlow';
import { useDetailPages } from '../hooks/useDetailPages';
import { EmptyState, LoadingState } from '../ui';
import DetailPageStatus, { detailErrorMessage } from '../components/DetailPageStatus';
import BookingPromotions from '../components/BookingPromotions';
import BookingBill from '../components/BookingBill';
import BookingRecurrence from '../components/BookingRecurrence';
import BookingSuccess from '../components/BookingSuccess';

type Props = NativeStackScreenProps<BrowseStackParamList, 'Booking'>;
type VariantGuard = (id: string, guard: (() => boolean) | null, proof: PublicBookingSelection) => void;
const WEEKDAY_LABELS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const WEEK_COUNT = 5;
const dayOffset = (day: string, days: number) => new Date(Date.parse(day + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
function StepTitle({ index, title, hint }: { index: number; title: string; hint?: string }) {
  return <View style={styles.stepHead}><Text style={styles.stepIndex}>{index}</Text><View style={styles.flex}><Text accessibilityRole="header" style={styles.stepTitle}>{title}</Text>{hint ? <Text style={styles.helperText}>{hint}</Text> : null}</View></View>;
}
function ServiceVariants({ selection, service, selectedId, locked, focused, onSelect, onGuard, onRefresh }: {
  selection: PublicBookingSelection; service: PublicService; selectedId?: string; locked: boolean; focused: boolean;
  onSelect: (serviceId: string, variantId: string | undefined) => void; onGuard: VariantGuard; onRefresh: () => void;
}) {
  const primary = useMemo<PublicServiceDetail>(() => ({ kind: 'service', service, branch: selection.branch, business: selection.business }), [selection, service]);
  const feed = useDetailPages('variants', primary, focused && !locked);
  const live = useRef(false), current = useRef<() => boolean>(() => false);
  current.current = () => live.current && focused && !locked && AppState.currentState === 'active' && feed.error?.status !== 409 && feed.moreError?.status !== 409
    && (selectedId === undefined || feed.phase === 'READY' && feed.items.some(row => row.id === selectedId));
  const guard = useMemo(() => () => current.current(), []);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useEffect(() => { onGuard(service.id, guard, selection); return () => onGuard(service.id, null, selection); }, [onGuard, service.id, guard, selection, feed.items, feed.error, feed.moreError, feed.phase, selectedId, focused, locked]);
  const select = (variantId?: string) => {
    if (!guard() || variantId !== undefined && !feed.items.some(row => row.id === variantId)) return;
    onSelect(service.id, variantId);
  };
  return <View style={styles.card}>
    <Text style={styles.variantTitle}>Lựa chọn cho {service.name}</Text>
    <TouchableOpacity accessibilityRole="radio" accessibilityLabel={`Tiêu chuẩn ${service.name}`} accessibilityState={{ checked: selectedId === undefined, disabled: locked }} disabled={locked}
      style={[styles.option, selectedId === undefined && styles.optionSelected]} onPress={() => { if (!locked && focused && live.current && AppState.currentState === 'active') onSelect(service.id, undefined); }}>
      <Ionicons name={selectedId === undefined ? 'radio-button-on' : 'radio-button-off'} size={22} color={colors.primary} />
      <View style={styles.flex}><Text style={styles.optionTitle}>Tiêu chuẩn</Text><Text style={styles.helperText}>{formatCatalogPrice(service.price)} · {service.durationMinutes} phút</Text></View>
    </TouchableOpacity>
    {feed.items.map(variant => <TouchableOpacity key={variant.id} accessibilityRole="radio" accessibilityLabel={`Chọn ${variant.name} cho ${service.name}`}
      accessibilityState={{ checked: selectedId === variant.id, disabled: locked }} disabled={locked} style={[styles.option, selectedId === variant.id && styles.optionSelected]} onPress={() => select(variant.id)}>
      <Ionicons name={selectedId === variant.id ? 'radio-button-on' : 'radio-button-off'} size={22} color={colors.primary} />
      <View style={styles.flex}><Text style={styles.optionTitle}>{variant.name}</Text><Text style={styles.helperText}>{formatCatalogPrice(variant.price)} · {variant.durationMinutes} phút</Text></View>
    </TouchableOpacity>)}
    {selectedId && !feed.items.some(row => row.id === selectedId) ? <Text style={styles.errorText}>Cần tải lựa chọn đã chọn trước khi tiếp tục; không tự thay bằng tiêu chuẩn.</Text> : null}
    {!locked ? <DetailPageStatus feed={feed} loadingLabel="Đang tải lựa chọn…" emptyLabel="Chưa có lựa chọn bổ sung." errorLabel="Chưa kiểm tra được lựa chọn" moreLabel="Xem thêm lựa chọn" onConflict={onRefresh} /> : null}
  </View>;
}
// ADR-013: original BookingScreen StyleSheet is retained verbatim below.
export default function BookingScreen({ route, navigation }: Props) {
  const focused = useIsFocused(), flow = useBookingFlow(route.params, focused), primary = flow.primary;
  const branchProof = useMemo(() => {
    const selection = flow.activePrimary;
    if (!selection) return undefined;
    const venue = { branch: selection.branch, business: selection.business };
    // A single-service booking must offer only active, qualified specialists.
    return selection.kind === 'services' && selection.services.length === 1
      ? { ...venue, kind: 'service' as const, service: selection.services[0] }
      : { ...venue, kind: 'branch' as const };
  }, [flow.activePrimary]);
  const staff = useDetailPages('staff', branchProof, flow.visible && !flow.locked);
  const [slotHeight,setSlotHeight]=useState(180);
  const [weekIndex, setWeekIndex] = useState(0), [, forceOptions] = useState(0);
  const variantGuards = useRef(new Map<string, { proof: PublicBookingSelection; guard: () => boolean; value: boolean }>()), mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const onGuard = useMemo<VariantGuard>(() => (id, guard, proof) => {
    if (!mounted.current || proof !== flow.activePrimary || !flow.selection.isCurrent(proof)) return;
    const before = variantGuards.current.get(id);
    if (guard === null) { if (before?.proof === proof) { variantGuards.current.delete(id); forceOptions(value => value + 1); } return; }
    const value = guard(); if (before?.proof === proof && before.guard === guard && before.value === value) return;
    variantGuards.current.set(id, { proof, guard, value }); forceOptions(tick => tick + 1);
  }, [flow.activePrimary]);
  const optionsReady = () => staff.error?.status !== 409 && staff.moreError?.status !== 409 && (primary?.kind !== 'services' || primary.services.every(service => {
    const entry = variantGuards.current.get(service.id); return entry?.proof === primary && entry.guard();
  }));
  const binding = useMemo(() => ({}), [flow, staff.items, staff.error, staff.moreError, weekIndex]), rendered = useRef(binding); rendered.current = binding;
  const current = () => rendered.current === binding && flow.visible && AppState.currentState === 'active';
  const run = (action: () => unknown) => { if (current()) void action(); };
  const ready = flow.ready && optionsReady(), unknown = flow.state.phase === 'UNKNOWN' || flow.state.phase === 'SUSPENDED' && flow.state.locked;
  const today = bookingDay(flow.quote?.serverNow ?? Date.now()), weekday = (new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7;
  const monday = dayOffset(today, -weekday), weekDays = Array.from({ length: 7 }, (_, index) => dayOffset(monday, weekIndex * 7 + index));
  const selectedDate = flow.form.date, selectedTime = flow.selectedSlot?.start;
  const selectedStaff = primary?.kind === 'services' && primary.requestedStaff?.id === flow.form.staffId ? primary.requestedStaff : staff.items.find(row => row.id === flow.form.staffId);
  const staffChoices = [...staff.items]; if (selectedStaff && !staffChoices.some(row => row.id === selectedStaff.id)) staffChoices.push(selectedStaff);
  const staffLabel = flow.assignedStaffLabel ?? selectedStaff?.name ?? (flow.form.staffId ? 'Đang kiểm tra nhân viên đã chọn' : 'Cơ sở tự phân công');
  const slots = flow.availability.slots ?? [];
  const groups = [{ label: 'Buổi sáng', slots: slots.filter(slot => Number(bookingClock(slot.start).slice(0, 2)) < 12) },
    { label: 'Buổi chiều', slots: slots.filter(slot => { const hour = Number(bookingClock(slot.start).slice(0, 2)); return hour >= 12 && hour < 18; }) },
    { label: 'Buổi tối', slots: slots.filter(slot => Number(bookingClock(slot.start).slice(0, 2)) >= 18) }].filter(group => group.slots.length);
  const canRetry = flow.state.phase === 'UNKNOWN' && !flow.preparing && (flow.retryAt === null || flow.retryAt <= Date.now());
  const blockedReason = flow.error?.message ?? (!flow.authenticated ? 'Đăng nhập bằng tài khoản khách hàng để gửi đặt lịch.' : !flow.policy.data?.selfBookingAllowed && !flow.locked
    ? flow.policy.error?.message ?? (flow.policy.data ? 'Tài khoản đang bị hạn chế tự đặt lịch tại cơ sở này.' : 'Đang kiểm tra chính sách đặt lịch…')
    : !flow.shownStart ? 'Chọn giờ trống còn hiệu lực để tiếp tục.' : !flow.form.name.trim() || !flow.form.phone.trim() ? 'Nhập họ tên và số điện thoại liên hệ.'
      : !flow.form.consent ? 'Đồng ý xử lý thông tin liên hệ trước khi gửi.' : !optionsReady() ? 'Cần kiểm tra lại lựa chọn dịch vụ hoặc nhân viên.' : flow.policy.data?.acknowledgmentRequired && !flow.acknowledged ? 'Xác nhận cảnh báo chính sách để tiếp tục.' : !ready && !flow.locked ? 'Kiểm tra thông tin liên hệ, giá và giờ trống trước khi tiếp tục.' : null);
  const completed = flow.state.phase === 'CREATED' ? flow.state.receipt : undefined;
  const openedReceipt = useRef<string | null>(null);
  const viewCreatedBooking = () => {
    if (!mounted.current || !flow.visible || AppState.currentState !== 'active' || !completed || openedReceipt.current === completed.id) return false;
    let tabs = navigation.getParent<BottomTabNavigationProp<SearchTabParamList>>();
    while (tabs && !tabs.getState().routeNames.includes('LichHen')) tabs = tabs.getParent();
    const next = tabs && bookingResultState(tabs.getState(), navigation.getState(), route.key, { id: completed.id, recurring: 'occurrences' in completed });
    if (!tabs || !next || !flow.finish()) return false;
    openedReceipt.current = completed.id;
    tabs.reset(next);
    return true;
  };
  usePreventRemove(flow.navigationLocked, () => { Alert.alert('Chưa rõ kết quả đặt lịch', 'Vui lòng kiểm tra cùng yêu cầu đã gửi trước khi đặt lịch khác.'); });
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (flow.navigationLocked) return true;
      if (completed && flow.visible) { viewCreatedBooking(); return true; }
      if (flow.reviewVisible) { flow.closeReview(); return true; }
      return false;
    });
    return () => listener.remove();
  }, [binding, flow.navigationLocked, flow.reviewVisible, flow.closeReview, completed, flow.visible]);
  const login = () => navigation.getParent<NativeStackNavigationProp<AuthStackParamList>>()?.navigate('Login', { returnTo: 'previous' });
  const appointments = () => navigation.getParent<BottomTabNavigationProp<SearchTabParamList>>()?.navigate('LichHen');
  if (completed && flow.visible && primary) return <BookingSuccess bookingIds={'occurrences' in completed ? completed.occurrences.map(o=>o.bookingId) : [completed.id]}
    reference={'occurrences' in completed ? recurringPlanReference(completed.id) : bookingReference(completed.bookingCode, flow.shownStart)}
    serviceName={primary.kind === 'combo' ? primary.combo.name : primary.services.map(service => service.name).join(', ')}
    branchName={primary.branch.name} address={primary.branch.address}
    when={flow.shownStart ? `${bookingClock(flow.shownStart)} · ${bookingDate(flow.shownStart)}` : 'Xem trong lịch hẹn'}
    staffName={staffLabel} amount={flow.quote?.totalEstimatedAmount}
    occurrenceCount={'occurrences' in completed ? completed.occurrences.length : undefined}
    onView={viewCreatedBooking}
  />;
  return <View style={styles.screen}>
    <SafeAreaView edges={['top']} style={styles.header}>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Quay lại" style={styles.backButton} disabled={flow.navigationLocked} onPress={() => run(() => navigation.goBack())}><Ionicons name="chevron-back" size={24} color={flow.navigationLocked ? colors.disabledText : colors.heading} /></TouchableOpacity>
      <View style={styles.headerCenter}><Text accessibilityRole="header" style={styles.headerTitle}>Đặt lịch</Text><Text style={styles.headerSubtitle}>{primary?.branch.name ?? 'Chọn dịch vụ và giờ hẹn'}</Text></View>
      <View style={styles.backButton} />
    </SafeAreaView>
    {!flow.visible ? null : !primary ? flow.selection.loading ? <LoadingState message="Đang kiểm tra dịch vụ…" /> : unknown ? <View style={styles.unknownBox}><Text style={styles.errorText}>Yêu cầu đã gửi thuộc phiên khách hàng trước. Đăng nhập lại đúng tài khoản để kiểm tra cùng yêu cầu.</Text><TouchableOpacity accessibilityRole="button" accessibilityLabel="Đăng nhập lại để kiểm tra yêu cầu đã gửi" style={styles.outlineButton} onPress={() => run(login)}><Text style={styles.outlineButtonText}>Đăng nhập lại</Text></TouchableOpacity></View>
      : <EmptyState title="Chưa mở được đặt lịch" message={flow.selection.error?.message} actionLabel="Thử lại" onAction={flow.refreshSelection} /> : <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
      <View style={styles.section}><StepTitle index={1} title="Dịch vụ" />
        <View style={[styles.card, styles.summaryCard]}>
          <Text style={styles.serviceName}>{primary.kind === 'combo' ? primary.combo.name : primary.services.map(service => service.name).join(', ')}</Text>
          {primary.kind === 'combo' ? <View style={styles.extraServiceRow}><Text style={styles.helperText}>Số lượng combo</Text><View style={styles.chipRow}><TouchableOpacity accessibilityRole="button" accessibilityLabel="Giảm số lượng combo" disabled={flow.locked||flow.form.comboQuantity<=1} style={styles.chip} onPress={()=>run(()=>flow.setComboQuantity(flow.form.comboQuantity-1))}><Text>−</Text></TouchableOpacity><Text style={styles.helperText}>{flow.form.comboQuantity}</Text><TouchableOpacity accessibilityRole="button" accessibilityLabel="Tăng số lượng combo" disabled={flow.locked||flow.form.comboQuantity>=100||(flow.form.comboQuantity+1)*primary.combo.totalUnits>100} style={styles.chip} onPress={()=>run(()=>flow.setComboQuantity(flow.form.comboQuantity+1))}><Text>+</Text></TouchableOpacity></View></View>:null}
          {primary.kind === 'combo' ? <><Text style={styles.servicePrice}>{formatCatalogPrice(primary.combo.price)}</Text><Text style={styles.helperText}>Giá niêm yết combo · {primary.combo.totalUnits} dịch vụ · {primary.combo.durationMinutes} phút</Text></>
            : primary.services.map(service => <View key={service.id} style={styles.extraServiceRow}><View style={styles.flex}><Text style={styles.extraServiceName}>{service.name}</Text><Text style={styles.helperText}>{service.durationMinutes} phút · số lượng {flow.state.input?.selections.find(row => row.serviceId === service.id)?.quantity ?? flow.form.choices.find(row => row.serviceId === service.id)?.quantity ?? 1}</Text></View><Text style={styles.extraServicePrice}>{formatCatalogPrice(service.price)} / lần</Text></View>)}
          <View style={styles.addressRow}><Ionicons name="location-outline" size={16} color={colors.secondaryText} /><Text style={styles.addressText}>{primary.branch.address}</Text></View>
        </View>
        {flow.locked ? flow.quote?.items.map(item => <View key={`${item.selectionOrder}:${item.unitOrdinal}`} style={styles.card}><Text style={styles.optionTitle}>{item.serviceNameSnapshot}{item.variantNameSnapshot ? ` · ${item.variantNameSnapshot}` : ''}</Text><Text style={styles.helperText}>{formatCatalogPrice(item.priceFinalSnapshot)} · {item.durationSnapshot} phút</Text></View>) : primary.kind === 'services' ? primary.services.map(service => <ServiceVariants key={service.id} selection={primary} service={service} selectedId={flow.form.variants[service.id]}
          locked={flow.locked} focused={flow.visible} onSelect={flow.selectVariant} onGuard={onGuard} onRefresh={flow.refreshSelection} />) : primary.combo.members.map(member => <Text key={member.serviceId} style={styles.helperText}>{member.service.name}{member.variant ? ` · ${member.variant.name}` : ''} × {member.quantity}</Text>)}
        {primary.kind === 'services' ? <TouchableOpacity accessibilityRole="button" accessibilityLabel="Thêm hoặc sửa dịch vụ" disabled={flow.locked} style={styles.outlineButton} onPress={() => run(() => { const params = flow.addServiceParams(); if (params) navigation.navigate('AddService', params); })}><Ionicons name="add" size={20} color={colors.primary} /><Text style={styles.outlineButtonText}>Thêm hoặc sửa dịch vụ</Text></TouchableOpacity> : null}
      </View>
      <View style={styles.section}><StepTitle index={2} title="Nhân viên" hint="Đổi nhân viên sẽ kiểm tra lại giờ trống." />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {[{ id: undefined, name: 'Cơ sở tự phân công' }, ...staffChoices].map(choice => <TouchableOpacity key={choice.id ?? 'any'} accessibilityRole="radio" accessibilityLabel={`Nhân viên: ${choice.name}`} accessibilityState={{ checked: flow.form.staffId === choice.id, disabled: flow.locked }} disabled={flow.locked} style={[styles.chip, flow.form.staffId === choice.id && styles.chipSelected]} onPress={() => run(() => { if (choice.id === undefined || staff.items.includes(choice as typeof staff.items[number]) || selectedStaff === choice) flow.selectStaff(choice.id); })}><Text style={[styles.chipText, flow.form.staffId === choice.id && styles.chipTextSelected]}>{choice.name}</Text></TouchableOpacity>)}
        </ScrollView>
        {flow.form.staffId ? <Text style={styles.helperText}>Đã chọn: {staffLabel}</Text> : null}
        {!flow.locked ? <DetailPageStatus feed={staff} loadingLabel="Đang tải nhân viên…" emptyLabel="Bạn có thể để cơ sở tự phân công." errorLabel="Chưa tải được nhân viên" moreLabel="Xem thêm nhân viên" onConflict={flow.refreshSelection} /> : null}
      </View>
      <View style={styles.section}><StepTitle index={3} title="Ngày" />
        <View style={styles.card}><View style={styles.monthNavRow}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Tuần trước" disabled={flow.locked || weekIndex === 0} style={styles.navButton} onPress={() => run(() => setWeekIndex(value => Math.max(0, value - 1)))}><Ionicons name="chevron-back" size={22} color={colors.heading} /></TouchableOpacity>
          <Text style={styles.monthLabel}>Tháng {weekDays[0].slice(5, 7)}/{weekDays[0].slice(0, 4)}</Text>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Tuần sau" disabled={flow.locked || weekIndex === WEEK_COUNT - 1} style={styles.navButton} onPress={() => run(() => setWeekIndex(value => Math.min(WEEK_COUNT - 1, value + 1)))}><Ionicons name="chevron-forward" size={22} color={colors.heading} /></TouchableOpacity>
        </View><View style={styles.daysRow}>{weekDays.map((day, index) => {
          const disabled = flow.locked || day < today, selected = day === selectedDate;
          return <TouchableOpacity key={day} accessibilityRole="button" accessibilityLabel={`${WEEKDAY_LABELS[index]}, ngày ${day}`} accessibilityState={{ selected, disabled }} disabled={disabled} style={[styles.dayCell, disabled && styles.dayCellDisabled, selected && styles.dayCellSelected]} onPress={() => run(() => flow.selectDate(day))}>
            <Text style={[styles.dayWeekday, selected && styles.dayTextSelected, disabled && styles.dayTextDisabled]}>{WEEKDAY_LABELS[index]}</Text><Text style={[styles.dayNumber, selected && styles.dayTextSelected, disabled && styles.dayTextDisabled]}>{Number(day.slice(8, 10))}</Text>{day === today ? <View style={[styles.todayDot, selected && styles.todayDotSelected]} /> : null}
          </TouchableOpacity>;
        })}</View></View>
      </View>
      <View style={styles.section}><StepTitle index={4} title="Giờ" hint="Giờ theo múi giờ Việt Nam (GMT+7)." /><View style={styles.card}>
        <View onLayout={event=>{if(!flow.availability.loading){const height=Math.ceil(event.nativeEvent.layout.height);if(height!==slotHeight)setSlotHeight(height);}}} style={flow.availability.loading?{minHeight:slotHeight}:undefined}>
        {groups.map(group => <View key={group.label} style={styles.slotGroup}><Text style={styles.timeGroupLabel}>{group.label}</Text><View style={styles.slotGrid}>{group.slots.map(slot => <TouchableOpacity key={slot.start} accessibilityRole="radio" accessibilityLabel={`${bookingClock(slot.start)}, còn trống`} accessibilityState={{ checked: selectedTime === slot.start, disabled: flow.locked }} disabled={flow.locked} style={[styles.timeSlot, selectedTime === slot.start && styles.timeSlotSelected]} onPress={() => run(() => flow.selectSlot(slot))}><Text style={[styles.timeSlotTime, selectedTime === slot.start && styles.timeSlotTextSelected]}>{bookingClock(slot.start)}</Text></TouchableOpacity>)}</View></View>)}
        {flow.availability.loading ? <ActivityIndicator color={colors.primary} style={styles.slotLoader} /> : null}
        </View>
        {flow.availability.error ? <Text style={styles.errorText}>{detailErrorMessage(flow.availability.error)}</Text> : null}
        {!flow.locked && flow.availability.slotTime === 'UNKNOWN' ? <Text style={styles.errorText}>Chưa xác định được thời gian hiện tại. Vui lòng tải lại giờ trống.</Text> : null}
        {!flow.locked && flow.availability.slotTime === 'KNOWN' && !slots.length ? <Text style={styles.helperText}>{flow.availability.expiredSlotCount ? 'Các giờ đã tải đã qua. Vui lòng cập nhật giờ trống.' : 'Không còn giờ trống cho lựa chọn trong ngày này. Thử ngày hoặc nhân viên khác.'}</Text> : null}
        {!flow.locked ? <TouchableOpacity accessibilityRole="button" accessibilityLabel="Tải lại giờ trống" style={styles.linkButton} onPress={() => run(flow.refreshSlots)}><Text style={styles.linkText}>Tải lại giờ trống</Text></TouchableOpacity> : null}
        {!flow.locked&&flow.authenticated&&!flow.recurring&&flow.recipe&&<WaitlistJoin key={JSON.stringify([flow.recipe,flow.form.date,flow.session?.sessionId])} recipe={flow.recipe} date={flow.form.date} disabled={!flow.visible||flow.locked||!flow.policy.data?.selfBookingAllowed} onOpen={()=>run(()=>navigation.getParent<BottomTabNavigationProp<SearchTabParamList>>()?.navigate('LichHen',{screen:'Waitlist'}))}/>}
        {flow.locked && flow.shownStart ? <Text style={styles.helperText}>Giờ đã gửi: {bookingDate(flow.shownStart)} · {bookingClock(flow.shownStart)}</Text> : null}
        {primary.kind === 'combo' && flow.shownSlot && flow.quote ? <View style={styles.slotGroup}><Text style={styles.timeGroupLabel}>Thứ tự dịch vụ dự kiến</Text>
          {flow.shownSlot.assignments.map((assignment, index) => { const item = flow.quote?.items[index];
            return item ? <View key={`${assignment.selectionOrder}:${assignment.unitOrdinal}`} style={styles.extraServiceRow}><View style={styles.flex}><Text style={styles.extraServiceName}>{index + 1}. {item.serviceNameSnapshot}{item.variantNameSnapshot ? ` · ${item.variantNameSnapshot}` : ''}</Text><Text style={styles.helperText}>{bookingClock(assignment.start)}–{bookingClock(assignment.end)} · {assignment.staffName}</Text></View><Text style={styles.extraServicePrice}>{formatCatalogPrice(item.priceFinalSnapshot)}</Text></View> : null;
          })}<Text style={styles.helperText}>Phân công và giá sẽ được kiểm tra lại khi gửi đặt lịch.</Text></View> : null}
      </View></View>
      <BookingRecurrence flow={flow} run={run} />
      <BookingPromotions flow={flow}/>
      <BookingBill flow={flow}/>
      <View style={styles.section}><StepTitle index={5} title="Thông tin và ghi chú" />
        <Text style={styles.fieldLabel}>Họ tên liên hệ</Text><TextInput accessibilityLabel="Họ tên liên hệ" style={styles.input} editable={!flow.locked} value={flow.form.name} onChangeText={flow.setName} maxLength={120} />
        <Text style={[styles.fieldLabel, styles.fieldSpacing]}>Số điện thoại liên hệ</Text><TextInput accessibilityLabel="Số điện thoại liên hệ" style={styles.input} editable={!flow.locked} value={flow.form.phone} onChangeText={flow.setPhone} keyboardType="phone-pad" maxLength={20} />
        <Text style={[styles.fieldLabel,styles.fieldSpacing]}>Email · không bắt buộc</Text><TextInput accessibilityLabel="Email liên hệ" style={styles.input} editable={!flow.locked} value={flow.form.email} onChangeText={flow.setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" maxLength={254}/>
        <TouchableOpacity accessibilityRole="checkbox" accessibilityLabel="Đồng ý xử lý thông tin đặt lịch" accessibilityState={{checked:flow.form.consent,disabled:flow.locked}} disabled={flow.locked} style={styles.ackRow} onPress={()=>run(()=>flow.setConsent(!flow.form.consent))}><Ionicons name={flow.form.consent?'checkbox':'square-outline'} size={24} color={colors.primary}/><Text style={styles.ackText}>Tôi đồng ý để cơ sở xử lý thông tin liên hệ nhằm tiếp nhận và xác nhận lịch hẹn.</Text></TouchableOpacity>
        <View style={{minHeight:24}}>{flow.price.loading ? <ActivityIndicator color={colors.primary} style={styles.inlineLoader} /> : null}</View>
        {flow.price.error ? <Text style={styles.errorText}>{detailErrorMessage(flow.price.error)}</Text> : null}

        <Text style={styles.helperText}>Chỉ ghi hướng dẫn liên hệ hoặc hỗ trợ di chuyển. Không nhập thông tin sức khỏe.</Text>
        {!flow.locked ? <TouchableOpacity accessibilityRole="button" style={styles.linkButton} onPress={() => run(flow.refreshPrice)}><Text style={styles.linkText}>Cập nhật giá dự kiến</Text></TouchableOpacity> : null}
        <Text style={[styles.fieldLabel, styles.fieldSpacing]}>Ghi chú cho cơ sở · không bắt buộc</Text><TextInput accessibilityLabel="Ghi chú cho cơ sở, không bắt buộc" style={[styles.input, styles.noteInput]} editable={!flow.locked} multiline maxLength={1000} value={flow.form.note} onChangeText={flow.setNote} placeholder="Ví dụ: hướng dẫn liên hệ hoặc hỗ trợ di chuyển" placeholderTextColor={colors.disabledText} />
        {flow.policy.error ? <Text style={styles.errorText}>{detailErrorMessage(flow.policy.error)}</Text> : null}
        {!flow.locked && flow.policy.data && flow.policy.data.score > 0 ? <Text style={styles.helperText}>Trong {flow.policy.data.windowDays} ngày: {flow.policy.data.score} điểm vi phạm, {flow.policy.data.noShows} lần không đến, {flow.policy.data.lateCancellations} lần hủy sát giờ.</Text> : null}
        {!flow.locked && flow.authenticated && !flow.policy.data?.selfBookingAllowed ? <TouchableOpacity accessibilityRole="button" style={styles.linkButton} onPress={() => run(flow.refreshPolicy)}><Text style={styles.linkText}>Kiểm tra lại chính sách đặt lịch</Text></TouchableOpacity> : null}
        {!flow.locked && flow.policy.data?.acknowledgmentRequired ? <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked: Boolean(flow.acknowledged) }} style={styles.ackRow} onPress={() => run(flow.acknowledge)}><Ionicons name={flow.acknowledged ? 'checkbox' : 'square-outline'} size={24} color={colors.primary} /><Text style={styles.ackText}>Tôi hiểu cảnh báo {flow.policy.data.score} điểm vi phạm và vẫn muốn đặt lịch.</Text></TouchableOpacity> : null}
      </View>
    </ScrollView>}
    {flow.visible ? <SafeAreaView edges={['bottom']} style={styles.bottomBar}>
      {unknown ? <View accessibilityLiveRegion="polite" style={styles.unknownBox}><View style={styles.unknownHead}><Ionicons name="warning-outline" size={20} color={tones.warning.fg} /><Text style={styles.unknownTitle}>Chưa rõ kết quả đặt lịch</Text></View><Text style={styles.unknownText}>Yêu cầu có thể đã được tạo. Hãy kiểm tra Lịch hẹn. Thử lại sẽ kiểm tra cùng yêu cầu đã gửi, không tạo yêu cầu mới. Cần đăng nhập đúng tài khoản đã gửi yêu cầu.</Text><TouchableOpacity accessibilityRole="button" accessibilityLabel="Xem lịch hẹn của tôi" style={styles.outlineButton} onPress={() => run(appointments)}><Text style={styles.outlineButtonText}>Xem lịch hẹn của tôi</Text></TouchableOpacity><TouchableOpacity accessibilityRole="button" accessibilityLabel="Thử lại yêu cầu đặt lịch đã gửi" disabled={!canRetry} style={[styles.nextButton, !canRetry && styles.nextButtonDisabled]} onPress={() => run(flow.retry)}><Text style={styles.nextButtonText}>Thử lại yêu cầu đã gửi</Text></TouchableOpacity></View> : null}
      <View style={styles.totalRow}><View style={styles.flex}><Text style={styles.totalLabel}>{flow.recurring ? 'Dự kiến mỗi lần hẹn' : 'Tổng dự kiến'}</Text>{flow.quote && moneyCents(flow.quote.totalDiscountAmount) > 0n ? <Text style={styles.savingsText}>Giảm so với mua lẻ {formatCatalogPrice(flow.quote.totalDiscountAmount)}</Text> : null}</View><Text style={styles.totalValue}>{flow.quote ? formatCatalogPrice(flow.quote.totalEstimatedAmount) : 'Chưa xác định'}</Text></View>
      {!unknown && blockedReason ? <Text style={styles.blockedText}>{blockedReason}</Text> : null}
      {!unknown && flow.state.phase !== 'CREATED' ? <TouchableOpacity accessibilityRole="button" accessibilityLabel={flow.authenticated ? 'Xem lại đặt lịch' : 'Đăng nhập để tiếp tục đặt lịch'} accessibilityState={{ disabled: flow.authenticated ? !ready : flow.locked }} disabled={flow.authenticated ? !ready : flow.locked} style={[styles.nextButton, flow.authenticated && !ready && styles.nextButtonDisabled]} onPress={() => run(() => { if (!flow.authenticated) login(); else if (optionsReady()) flow.openReview(); })}>{flow.preparing || flow.state.phase === 'SUBMITTING' ? <ActivityIndicator color={colors.white} /> : <Text style={styles.nextButtonText}>{flow.authenticated ? 'Xem lại đặt lịch' : 'Đăng nhập để tiếp tục'}</Text>}</TouchableOpacity> : null}
    </SafeAreaView> : null}
    {flow.visible && flow.reviewVisible && primary ? <View style={styles.reviewBackdrop} accessibilityViewIsModal>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Đóng xem lại đặt lịch" style={styles.reviewDismissArea} disabled={flow.locked} onPress={() => run(flow.closeReview)} />
      <SafeAreaView edges={['bottom']} style={styles.reviewSheet}><View style={styles.reviewHandle} /><View style={styles.reviewHeading}><View style={styles.flex}><Text style={styles.reviewEyebrow}>Bước cuối</Text><Text accessibilityRole="header" style={styles.reviewTitle}>Xem lại đặt lịch</Text></View><TouchableOpacity accessibilityRole="button" accessibilityLabel="Đóng xem lại đặt lịch" disabled={flow.locked} onPress={() => run(flow.closeReview)} style={styles.backButton}><Ionicons name="close" size={24} color={colors.heading} /></TouchableOpacity></View>
        <ScrollView style={styles.reviewScroll} contentContainerStyle={styles.reviewContent}>
          <Text style={styles.reviewLabel}>Cơ sở</Text><Text style={styles.reviewValue}>{primary.business.name}</Text><Text style={styles.reviewSubvalue}>{primary.branch.name} · {primary.branch.address}</Text><View style={styles.reviewDivider} />
          <Text style={styles.reviewLabel}>Dịch vụ</Text>{flow.quote?.items.map(item => <Text key={`${item.selectionOrder}:${item.unitOrdinal}`} style={styles.reviewValue}>{item.serviceNameSnapshot}{item.variantNameSnapshot ? ` · ${item.variantNameSnapshot}` : ''}{item.comboNameSnapshot ? ` · ${item.comboNameSnapshot}` : ''}</Text>)}<View style={styles.reviewDivider} />
          <Text style={styles.reviewLabel}>Thời gian</Text><Text style={styles.reviewValue}>{flow.shownStart ? `${bookingDate(flow.shownStart)} · ${bookingClock(flow.shownStart)}` : 'Cần chọn lại giờ'}</Text><Text style={styles.reviewSubvalue}>Nhân viên: {staffLabel}</Text><View style={styles.reviewDivider} />
          {flow.recurring && flow.recurrencePreview ? <><Text style={styles.reviewLabel}>Toàn bộ {flow.recurrencePreview.occurrenceCount} lần hẹn · tạo đủ hoặc không tạo</Text>{flow.recurrencePreview.occurrences.map(row => <Text key={row.ordinal} style={styles.reviewValue}>{bookingDate(row.startAt)} · {bookingClock(row.startAt)} · {formatCatalogPrice(row.quote.totalEstimatedAmount)}</Text>)}<View style={styles.reviewDivider} /></> : null}
          <Text style={styles.reviewLabel}>Liên hệ</Text><Text style={styles.reviewValue}>{flow.form.name} · {flow.form.phone}{flow.form.email?' · '+flow.form.email:''}</Text><View style={styles.reviewDivider} />
          <BookingBill flow={flow}/><Text style={styles.reviewLabel}>Giá dự kiến</Text><Text style={styles.reviewPrice}>{flow.quote ? formatCatalogPrice(flow.quote.totalEstimatedAmount) : 'Chưa xác định'}</Text><Text style={styles.reviewNote}>Cơ sở có thể cần xác nhận trước khi lịch có hiệu lực. Giá, chính sách và giờ trống được kiểm tra lại khi bạn gửi.</Text>
        </ScrollView>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Xác nhận gửi đặt lịch" style={[styles.nextButton, !ready && styles.nextButtonDisabled]} disabled={!ready} onPress={() => run(() => { if (optionsReady()) void flow.submit(); })}>{flow.preparing ? <ActivityIndicator color={colors.white} /> : <Text style={styles.nextButtonText}>Xác nhận đặt lịch</Text>}</TouchableOpacity>
      </SafeAreaView>
    </View> : null}
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1, minWidth: 0 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.xs, paddingBottom: space.xs, backgroundColor: colors.background, borderBottomWidth: 1, borderBottomColor: colors.divider },
  backButton: { width: layout.touch, height: layout.touch, alignItems: 'center', justifyContent: 'center' },
  headerCenter: { flex: 1, alignItems: 'center', minWidth: 0 },
  headerTitle: { ...type.h3, ...fw.display, fontSize: 19 },
  headerSubtitle: { ...type.caption },
  content: { paddingHorizontal: layout.gutter, paddingTop: space.lg, paddingBottom: space.xxxl },
  section: { marginBottom: space.xxl },
  stepHead: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, marginBottom: space.md },
  stepIndex: { width: 28, height: 28, borderRadius: 14, textAlign: 'center', ...type.caption, lineHeight: 28, fontSize: 13, ...fw.bold, color: colors.onPrimary, backgroundColor: colors.primary, overflow: 'hidden' },
  stepTitle: { ...type.h3, lineHeight: 28 },
  card: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, padding: space.lg, gap: space.sm, marginBottom: space.md },
  summaryCard: { borderLeftWidth: 4, borderLeftColor: colors.primary, backgroundColor: colors.primaryTint },
  serviceName: { ...type.bodyStrong },
  servicePriceRow: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm, flexWrap: 'wrap' },
  servicePrice: { ...type.price, color: colors.primary },
  serviceOriginalPrice: { ...type.secondary, textDecorationLine: 'line-through' },
  extraServiceRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingTop: space.sm, borderTopWidth: 1, borderTopColor: colors.divider },
  extraServiceName: { ...type.secondaryStrong, color: colors.heading },
  extraServicePrice: { ...type.price, fontSize: 14 },
  addressRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs + 2, paddingTop: space.sm, borderTopWidth: 1, borderTopColor: colors.divider },
  addressText: { ...type.secondary, flex: 1 },
  linkButton: { minHeight: layout.touch, justifyContent: 'center', paddingHorizontal: space.sm },
  linkText: { ...type.secondaryStrong, color: colors.primary },
  variantTitle: { ...type.secondaryStrong, color: colors.heading },
  option: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space.md, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: space.sm },
  optionSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  optionTitle: { ...type.secondaryStrong, color: colors.heading },
  optionTitleSelected: { color: colors.primary },
  outlineButton: { minHeight: layout.touch, flexDirection: 'row', gap: space.sm, borderWidth: 1.5, borderColor: colors.primary, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.lg, backgroundColor: colors.surface },
  outlineButtonText: { ...type.button, color: colors.primary },
  chipRow: { gap: space.sm, paddingVertical: space.xs },
  chip: { minHeight: layout.touch - 4, justifyContent: 'center', borderRadius: radius.pill, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surface, paddingHorizontal: space.lg },
  chipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { ...type.secondaryStrong, color: colors.heading },
  chipTextSelected: { color: colors.onPrimary },
  inlineLoader: { alignSelf: 'flex-start', marginTop: space.sm },
  monthNavRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  navButton: { width: layout.touch, height: layout.touch, alignItems: 'center', justifyContent: 'center' },
  monthLabel: { ...type.secondaryStrong, color: colors.heading, flex: 1, textAlign: 'center' },
  daysRow: { flexDirection: 'row', gap: space.xs + 1 },
  dayCell: { flex: 1, minHeight: 64, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', gap: 2, backgroundColor: colors.surfaceMuted },
  dayCellDisabled: { backgroundColor: 'transparent' },
  dayCellSelected: { backgroundColor: colors.primary },
  dayWeekday: { ...type.caption, ...fw.semibold },
  dayNumber: { ...type.clock, fontSize: 17 },
  dayTextSelected: { color: colors.onPrimary },
  dayTextDisabled: { color: colors.disabledText },
  todayDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.primary },
  todayDotSelected: { backgroundColor: colors.onPrimary },
  slotGroup: { marginBottom: space.sm },
  timeGroupLabel: { ...type.overline, marginBottom: space.sm },
  slotGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  timeSlot: { minWidth: 76, minHeight: layout.touch, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.md, backgroundColor: colors.surface },
  timeSlotSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  timeSlotTime: { ...type.clock },
  timeSlotTextSelected: { color: colors.onPrimary },
  slotLoader: { marginVertical: space.lg },
  inlineNotice: { gap: space.xs },
  fieldLabel: { ...type.secondaryStrong, color: colors.heading, marginBottom: space.xs + 2 },
  fieldSpacing: { marginTop: space.lg },
  input: { minHeight: layout.inputMinHeight, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.md, paddingHorizontal: space.lg, ...type.body, color: colors.heading, backgroundColor: colors.surface },
  noteInput: { minHeight: 96, paddingTop: space.md, textAlignVertical: 'top' },
  helperText: { ...type.secondary },
  errorText: { ...type.secondary, color: colors.error, marginTop: space.sm },
  discountText: { ...type.secondaryStrong, color: colors.success, marginTop: space.sm },
  ackRow: { minHeight: layout.touch, flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.lg, padding: space.md, borderRadius: radius.md, backgroundColor: colors.warningSoft },
  ackText: { ...type.secondary, color: colors.heading, flex: 1 },
  bottomBar: { paddingHorizontal: layout.gutter, paddingTop: space.md, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.divider, gap: space.sm, ...elevation.raised },
  unknownBox: { gap: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: tones.warning.bg, borderWidth: 1, borderColor: tones.warning.border },
  unknownHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  unknownTitle: { ...type.secondaryStrong, color: tones.warning.fg },
  unknownText: { ...type.secondary, color: colors.body },
  totalRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  totalLabel: { ...type.secondaryStrong, color: colors.heading },
  totalValue: { ...type.numeric, fontSize: 22, lineHeight: 28, color: colors.primary },
  savingsText: { ...type.caption, color: colors.success },
  blockedText: { ...type.caption },
  nextButton: { minHeight: layout.buttonMinHeight, backgroundColor: colors.primary, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.lg, marginBottom: space.sm },
  nextButtonDisabled: { backgroundColor: colors.disabledSurface },
  nextButtonText: { ...type.button, color: colors.onPrimary },
  nextButtonTextDisabled: { color: colors.disabledText },
  reviewBackdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 20, elevation: 20, shadowColor: 'transparent', backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  reviewDismissArea: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  reviewSheet: { backgroundColor: colors.background, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, paddingHorizontal: layout.gutter + space.xs, paddingTop: space.sm, maxHeight: '88%' },
  reviewHandle: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: colors.borderStrong, marginBottom: space.sm },
  reviewHeading: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  reviewEyebrow: { ...type.overline, color: colors.primary },
  reviewTitle: { ...type.h2, marginTop: 2 },
  reviewScroll: { flexGrow: 0, marginTop: space.lg, marginBottom: space.lg },
  reviewContent: { paddingBottom: space.xs },
  reviewLabel: { ...type.caption, marginBottom: space.xs },
  reviewValue: { ...type.bodyStrong },
  reviewSubvalue: { ...type.secondary, marginTop: 2 },
  reviewDivider: { height: 1, backgroundColor: colors.divider, marginVertical: space.md },
  reviewPrice: { ...type.numeric, color: colors.primary },
  reviewNote: { ...type.secondary, marginTop: space.md },
});
