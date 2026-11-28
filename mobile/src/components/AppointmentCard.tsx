import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, space, tones, type } from '../theme';
import { formatCatalogPrice } from '../utils/catalogPrice';
import { bookingStatusMeta } from '../data/appointments';
import { isPastPending, type Appointment } from '../mappers/appointments';
import { AppButton, StatusPill } from '../ui';

interface Props {
  item: Appointment;
  onPress: () => void;
  onRebook?: () => void;
}

export default function AppointmentCard({ item, onPress, onRebook }: Props) {
  const meta = isPastPending(item)
    ? { label: 'Quá giờ hẹn · chờ cập nhật', tone: 'warning' as const, icon: 'alert-circle-outline' }
    : bookingStatusMeta(item.status);
  return (
    <View style={styles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${item.shopName}, ${item.comboTitle}, ${item.date} lúc ${item.time}, ${meta.label}. Xem chi tiết`}
        onPress={onPress}
        style={({ pressed }) => [styles.main, pressed && styles.pressed]}
      >
        <View style={[styles.timeCol, { backgroundColor: tones[meta.tone].bg }]}>
          <Text numberOfLines={1} style={[styles.time, { color: tones[meta.tone].fg }]}>{item.time}</Text>
          <Text style={[styles.date, { color: tones[meta.tone].fg }]}>{item.date.slice(0, 5)}</Text>
        </View>
        <View style={styles.body}>
          <StatusPill label={meta.label} tone={meta.tone} icon={meta.icon} />
          <Text style={styles.service}>{item.comboTitle}</Text>
          <Text style={styles.meta}>{item.shopName}</Text>
          <View style={styles.row}>
            <Ionicons accessible={false} name="person-outline" size={14} color={colors.secondaryText} />
            <Text style={styles.meta}>{item.staffName}</Text>
          </View>
          <Text style={styles.price}>{formatCatalogPrice(item.price)}</Text>
        </View>
        <Ionicons accessible={false} name="chevron-forward" size={18} color={colors.secondaryText} />
      </Pressable>
      {onRebook ? <View style={styles.footer}><AppButton compact variant="tonal" icon="refresh-outline" label="Đặt lại" accessibilityLabel={`Đặt lại ${item.comboTitle}`} onPress={onRebook} /></View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, marginBottom: space.md, overflow: 'hidden' },
  main: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg },
  pressed: { backgroundColor: colors.surfacePressed },
  // Grows with the font scale so the clock never breaks mid-time.
  timeCol: { minWidth: 60, paddingHorizontal: space.sm, minHeight: 60, alignSelf: 'flex-start', borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', paddingVertical: space.sm },
  time: { ...type.clock },
  date: { ...type.caption },
  body: { flex: 1, minWidth: 0, gap: space.xs },
  service: { ...type.h3 },
  meta: { ...type.secondary, flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  price: { ...type.price, color: colors.primary, marginTop: 2 },
  footer: { borderTopWidth: 1, borderTopColor: colors.divider, paddingHorizontal: space.lg, paddingVertical: space.sm, alignItems: 'flex-end' },
});
