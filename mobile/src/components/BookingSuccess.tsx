import BookingDeposit from './BookingDeposit';
import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, layout, radius, space, type } from '../theme';
import { formatCatalogPrice } from '../utils/catalogPrice';

type Props = {
  bookingIds?: readonly string[];
  reference: string;
  serviceName: string;
  branchName: string;
  address: string;
  when: string;
  staffName: string;
  amount?: string;
  occurrenceCount?: number;
  onView: () => void;
};

export default function BookingSuccess({ bookingIds, reference, serviceName, branchName, address, when, staffName, amount, occurrenceCount, onView }: Props) {
  const recurring = occurrenceCount !== undefined;
  return <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={styles.hero}>
        <View style={styles.check}><Ionicons name="checkmark" size={40} color={colors.success} /></View>
        <Text accessibilityRole="header" style={styles.title}>{recurring ? 'Đã tạo lịch định kỳ' : 'Đặt lịch thành công'}</Text>
        <Text style={styles.subtitle}>{recurring ? `Đã tạo đủ ${occurrenceCount} lịch hẹn trong kế hoạch của bạn.` : 'Yêu cầu đặt lịch của bạn đã được ghi nhận.'}</Text>
      </View>
      <View style={styles.receipt}>
        <View style={styles.reference}><Text style={styles.label}>{recurring ? 'MÃ KẾ HOẠCH' : 'MÃ LỊCH HẸN'}</Text><Text selectable style={styles.code}>{reference}</Text></View>
        <Text style={styles.service}>{serviceName}</Text>
        <View style={styles.row}><Ionicons name="storefront-outline" size={21} color={colors.primary} /><View style={styles.flex}><Text style={styles.value}>{branchName}</Text><Text style={styles.caption}>{address}</Text></View></View>
        <View style={styles.row}><Ionicons name="calendar-outline" size={21} color={colors.primary} /><View style={styles.flex}><Text style={styles.label}>{recurring ? 'Lần hẹn đầu tiên' : 'Ngày, giờ hẹn'}</Text><Text style={styles.value}>{when}</Text></View></View>
        {!recurring ? <View style={styles.row}><Ionicons name="person-outline" size={21} color={colors.primary} /><View style={styles.flex}><Text style={styles.label}>Nhân viên thực hiện</Text><Text style={styles.value}>{staffName}</Text></View></View> : null}
        {amount !== undefined ? <View style={styles.total}><Text style={styles.label}>{recurring ? 'Tạm tính lần hẹn đầu' : 'Tổng tạm tính'}</Text><Text style={styles.price}>{formatCatalogPrice(amount)}</Text></View> : null}
      </View>
      {bookingIds?.map(id=><BookingDeposit key={id} bookingId={id}/>)}<View style={styles.notice}><Ionicons name="information-circle-outline" size={21} color={colors.secondaryText} /><Text style={styles.noticeText}>Cơ sở sẽ xử lý theo chính sách nhận lịch. Mở lịch hẹn để theo dõi trạng thái{recurring ? ' của từng lần hẹn' : ''} mới nhất.</Text></View>
    </ScrollView>
    <View style={styles.footer}>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Xem lịch hẹn" style={styles.button} onPress={onView}><Ionicons name="calendar-outline" size={21} color={colors.onPrimary} /><Text style={styles.buttonText}>Xem lịch hẹn</Text><Ionicons name="arrow-forward" size={20} color={colors.onPrimary} /></TouchableOpacity>
    </View>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1, justifyContent: 'center', padding: space.xxl, gap: space.xl },
  hero: { alignItems: 'center', gap: space.md },
  check: { width: 80, height: 80, borderRadius: 40, backgroundColor: colors.successSoft, alignItems: 'center', justifyContent: 'center' },
  title: { ...type.h1, textAlign: 'center' },
  subtitle: { ...type.secondary, textAlign: 'center' },
  receipt: { padding: space.xl, borderRadius: radius.xl, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, gap: space.xl },
  reference: { gap: space.xs, paddingBottom: space.lg, borderBottomWidth: 1, borderBottomColor: colors.divider },
  code: { ...type.bodyStrong, color: colors.primary },
  service: { ...type.h3 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  flex: { flex: 1, minWidth: 0, gap: space.xs },
  label: { ...type.caption },
  value: { ...type.secondaryStrong, color: colors.heading },
  caption: { ...type.secondary },
  total: { borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: space.lg, gap: space.xs },
  price: { ...type.numeric, fontSize: 24, color: colors.primary },
  notice: { flexDirection: 'row', gap: space.sm, paddingHorizontal: space.xs },
  noticeText: { ...type.secondary, flex: 1 },
  footer: { paddingHorizontal: space.xxl, paddingTop: space.md, paddingBottom: space.lg },
  button: { minHeight: layout.buttonMinHeight, borderRadius: radius.md, backgroundColor: colors.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.md },
  buttonText: { ...type.button, color: colors.onPrimary, flexShrink: 1 },
});
