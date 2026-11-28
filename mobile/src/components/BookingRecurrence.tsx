import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { bookingClock, bookingDate, useBookingFlow } from '../hooks/useBookingFlow';
import { formatCatalogPrice } from '../utils/catalogPrice';
import { colors, fw, layout, radius, space, type } from '../theme';

// ADR-013: original BookingRecurrence layout and complete StyleSheet retained.
// Labels/count and conflict behavior follow the approved ADR-004 contract.
export default function BookingRecurrence({ flow, run }: { flow: ReturnType<typeof useBookingFlow>; run: (action: () => unknown) => void }) {
  const reasons = { TIME_POLICY: 'Ngoài thời gian được phép nhận lịch', BRANCH_WINDOW: 'Chi nhánh không mở trong giờ này', STAFF_UNAVAILABLE: 'Không có nhân viên phù hợp còn trống', CUSTOMER_OVERLAP: 'Trùng lịch hẹn khác của bạn' };
  return <View style={styles.card}>
    <TouchableOpacity accessibilityRole="checkbox" accessibilityLabel="Đặt lịch định kỳ" accessibilityState={{ checked: flow.recurring, disabled: flow.locked }} disabled={flow.locked} onPress={() => run(() => flow.setRecurring(!flow.recurring))} style={styles.row}><Ionicons name={flow.recurring ? 'checkbox' : 'square-outline'} size={24} color={colors.primary} /><Text style={styles.label}>Lặp lại lịch hẹn này</Text></TouchableOpacity>
    <Text style={styles.hint}>Kiểm tra từng kỳ trước khi tạo chuỗi lịch.</Text>
    {flow.recurring && <>
      <Text style={styles.label}>Tần suất</Text><View style={styles.options}>{([['WEEKLY', 'Mỗi tuần'], ['BIWEEKLY', 'Mỗi 2 tuần'], ['MONTHLY', 'Mỗi tháng']] as const).map(([value, label]) => <TouchableOpacity key={value} accessibilityRole="radio" accessibilityLabel={`Lặp lại: ${label}`} accessibilityState={{ checked: flow.form.frequency === value, disabled: flow.locked }} disabled={flow.locked} style={[styles.option, flow.form.frequency === value && styles.selected]} onPress={() => run(() => flow.setFrequency(value))}><Text style={styles.label}>{label}</Text></TouchableOpacity>)}</View>
      <Text style={styles.label}>Số kỳ (1–12)</Text><TextInput accessibilityLabel="Số lần hẹn định kỳ" keyboardType="number-pad" value={flow.form.occurrenceCount} onChangeText={flow.setOccurrenceCount} maxLength={2} editable={!flow.locked} style={styles.input} />
      <View style={styles.options}>{([['ANY_AVAILABLE', 'Bất kỳ người phù hợp'], ['SAME_STAFF', 'Giữ cùng nhân viên']] as const).map(([value, label]) => <TouchableOpacity key={value} accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked: flow.form.staffMode === value, disabled: flow.locked || value === 'SAME_STAFF' && !flow.form.staffId }} disabled={flow.locked || value === 'SAME_STAFF' && !flow.form.staffId} style={[styles.option, flow.form.staffMode === value && styles.selected]} onPress={() => run(() => flow.setStaffMode(value))}><Text style={styles.label}>{label}</Text></TouchableOpacity>)}</View>
      {!flow.form.staffId && <Text style={styles.hint}>Chọn nhân viên ở bước 2 để giữ cùng người cho mọi kỳ.</Text>}
      {!/^([1-9]|1[0-2])$/.test(flow.form.occurrenceCount) && <Text style={styles.warning}>Số lần hẹn phải từ 1 đến 12.</Text>}
      <Text style={styles.hint}>Tạo đủ toàn bộ chuỗi hoặc không tạo lịch nào. Preview không giữ chỗ; giá và từng kỳ được kiểm tra lại khi gửi. Lịch tháng giữ ngày gốc, tháng ngắn dùng ngày cuối tháng. Hủy kế hoạch không tự hủy các lịch đã tạo.</Text>
      {flow.recurrencePreview?.bookingLimits?<Text style={styles.hint}>Nhận đặt trước tối đa {flow.recurrencePreview.bookingLimits.bookingHorizonDays} ngày, trước giờ hẹn ít nhất {flow.recurrencePreview.bookingLimits.leadTimeMinutes} phút. Bạn có {flow.recurrencePreview.bookingLimits.futureBookingCount}/{flow.recurrencePreview.bookingLimits.maxFutureBookings} lịch sắp tới.{flow.recurrencePreview.bookingLimits.confirmationMode==='MANUAL'?` Tối đa ${flow.recurrencePreview.bookingLimits.maxPendingBookings} lịch chờ xác nhận.`:''}</Text>:null}
      {flow.recurrence.loading && <ActivityIndicator color={colors.primary} />}
      {!flow.locked && flow.recurrence.error && <Text style={styles.warning}>{flow.recurrence.error.message}</Text>}
      {flow.recurrencePreview && <>
        <Text accessibilityLiveRegion="polite" style={styles.label}>{flow.recurrencePreview.occurrences.filter(row => row.available).length} kỳ còn chỗ · {flow.recurrencePreview.occurrences.filter(row => !row.available).length} kỳ xung đột</Text>
        {flow.recurrencePreview.occurrences.map(row => <View key={row.ordinal} style={styles.occurrence}><Text style={styles.label}>{row.ordinal + 1}. {bookingDate(row.startAt)} · {bookingClock(row.startAt)}–{bookingClock(row.endAt)}</Text><Text style={row.available ? styles.hint : styles.warning}>{row.available ? 'Còn chỗ tại thời điểm kiểm tra' : reasons[row.reasonCode!]}</Text><Text style={styles.label}>Dự kiến {formatCatalogPrice(row.quote.totalEstimatedAmount)}</Text>{row.assignments.map((assignment, index) => <Text key={`${assignment.selectionOrder}:${assignment.unitOrdinal}`} style={styles.hint}>{row.quote.items[index].serviceNameSnapshot}{row.quote.items[index].variantNameSnapshot ? ` · ${row.quote.items[index].variantNameSnapshot}` : ''} · {bookingClock(assignment.start)}–{bookingClock(assignment.end)} · {assignment.staffName}</Text>)}</View>)}
        {!flow.locked && flow.recurrencePreview.blockingReasons.map(reason => <Text key={reason} style={styles.warning}>{({ CUSTOMER_RESTRICTED: 'Tài khoản đang bị hạn chế đặt lịch tại cơ sở này.', WARNING_ACKNOWLEDGMENT_REQUIRED: 'Cần xác nhận cảnh báo trước khi gửi chuỗi lịch.', FUTURE_BOOKING_LIMIT: 'Chuỗi lịch vượt số lịch tương lai được phép.', PENDING_BOOKING_LIMIT: 'Chuỗi lịch vượt số lịch đang chờ được phép.' })[reason]}</Text>)}
        <Text style={styles.hint}>Giá tại {bookingDate(flow.recurrencePreview.serverNow)} · {bookingClock(flow.recurrencePreview.serverNow)}.</Text>
      </>}
      {!flow.locked && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Kiểm tra lại chuỗi lịch" onPress={() => run(flow.refreshRecurrence)} style={styles.option}><Text style={styles.label}>Kiểm tra lại chuỗi lịch</Text></TouchableOpacity>}
    </>}
  </View>;
}

const styles = StyleSheet.create({
  card: { padding: space.lg, gap: space.sm, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, marginBottom: space.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: layout.touch },
  label: { ...type.secondaryStrong, color: colors.heading, flexShrink: 1 },
  hint: { ...type.secondary },
  warning: { ...type.secondary, color: colors.error },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  option: { minHeight: layout.touch, justifyContent: 'center', padding: space.sm, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.md },
  selected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  input: { minHeight: layout.inputMinHeight, ...type.body, ...fw.semibold, paddingHorizontal: space.md, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.md, color: colors.heading },
  occurrence: { borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: space.sm, gap: space.xs },
});
