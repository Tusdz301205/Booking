import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, radius, space, type } from '../theme';
import { AppButton } from '../ui';
type Props = { page: number; total: number; limit: number; noun: string; onChange: (page: number) => void; disabled?: boolean };
export default function BookingPagination({ page, total, limit, noun, onChange, disabled = false }: Props) {
  if (!total && page === 1) return null;
  const pages = Math.max(1, Math.ceil(total / limit)), start = Math.min(total, (page - 1) * limit + 1), end = Math.min(total, page * limit);
  return <View style={styles.panel}>
    <Text style={styles.caption}>Hiển thị {start}–{end} / {total} {noun}</Text>
    {pages > 1 || page > 1 ? <View style={styles.row}>
      <AppButton compact variant="outline" label="Trang trước" accessibilityLabel="Trang trước" icon="chevron-back" disabled={disabled || page <= 1} onPress={() => { if (!disabled && page > 1) onChange(page - 1); }} style={styles.button} />
      <Text accessibilityLiveRegion="polite" style={styles.page}>{page} / {pages}</Text>
      <AppButton compact variant="outline" label="Trang tiếp" accessibilityLabel="Trang tiếp" iconRight="chevron-forward" disabled={disabled || page >= pages || page >= 100000} onPress={() => { if (!disabled && page < pages && page < 100000) onChange(page + 1); }} style={styles.button} />
    </View> : null}
  </View>;
}
const styles = StyleSheet.create({ panel: { gap: space.md, paddingTop: space.lg, paddingBottom: space.sm }, caption: { ...type.caption, textAlign: 'center' }, row: { flexDirection: 'row', alignItems: 'center', gap: space.sm }, button: { flex: 1, minWidth: 0, borderRadius: radius.md }, page: { ...type.secondaryStrong, color: colors.heading } });
