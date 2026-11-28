import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, space, type } from '../theme';
export default function AppointmentTools({ onPlans, onRequests, onWaitlist }: { onWaitlist?: () => void; onPlans: () => void; onRequests: () => void }) {
  return <View style={styles.panel}>
    {onWaitlist&&<Pressable accessibilityRole="button" onPress={onWaitlist} style={styles.link}><View style={styles.text}><Text style={styles.title}>Danh sách chờ</Text><Text style={styles.hint}>Nhận lời mời khi có giờ phù hợp</Text></View><Ionicons name="time-outline" size={22} color={colors.primary}/></Pressable>}
    <Pressable accessibilityRole="button" accessibilityLabel="Quản lý lịch định kỳ" onPress={onPlans} style={styles.link}>
      <View style={[styles.icon, { backgroundColor: colors.lavenderSoft }]}><Ionicons name="repeat-outline" size={23} color={colors.lavender} /></View>
      <View style={styles.text}><Text style={styles.title}>Lịch định kỳ</Text><Text style={styles.hint}>Xem các lần hẹn trong kế hoạch</Text></View><Ionicons name="chevron-forward" size={19} color={colors.secondaryText} />
    </Pressable>
    <View style={styles.divider} />
    <Pressable accessibilityRole="button" accessibilityLabel="Yêu cầu và kết quả thay đổi lịch" onPress={onRequests} style={styles.link}>
      <View style={[styles.icon, { backgroundColor: colors.primarySoft }]}><Ionicons name="swap-horizontal-outline" size={23} color={colors.primary} /></View>
      <View style={styles.text}><Text style={styles.title}>Yêu cầu đổi / hủy lịch</Text><Text style={styles.hint}>Theo dõi phản hồi từ cơ sở</Text></View><Ionicons name="chevron-forward" size={19} color={colors.secondaryText} />
    </Pressable>
  </View>;
}
const styles = StyleSheet.create({ panel: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, borderRadius: radius.lg, marginBottom: space.xl }, link: { flexDirection: 'row', alignItems: 'center', padding: space.md, gap: space.md }, icon: { width: 42, height: 42, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' }, text: { flex: 1, minWidth: 0, gap: 2 }, title: { ...type.secondaryStrong, color: colors.heading }, hint: { ...type.caption }, divider: { height: 1, backgroundColor: colors.divider, marginHorizontal: space.md } });
