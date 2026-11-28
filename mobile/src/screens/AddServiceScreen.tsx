import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { BrowseStackParamList } from '../navigation/customerTypes';
import { colors, elevation, layout, radius, space, type } from '../theme';
import { formatCatalogPrice } from '../utils/catalogPrice';
import { pricePreviewInput } from '../utils/pricePreviewContract';
import { useBookingSelection } from '../hooks/useBookingSelection';
import { useDetailPages } from '../hooks/useDetailPages';
import { AppButton, EmptyState, LoadingState, ScreenHeader } from '../ui';
import DetailPageStatus from '../components/DetailPageStatus';

type Props = NativeStackScreenProps<BrowseStackParamList, 'AddService'>;
// ADR-013: original AddServiceScreen StyleSheet is retained verbatim below.
export default function AddServiceScreen({ route, navigation }: Props) {
  const focused = useIsFocused();
  let initial: ReturnType<typeof pricePreviewInput> | undefined;
  try { initial = pricePreviewInput({ branchId: route.params.branchId, selections: route.params.selected.map(row => ({ serviceId: row.serviceId, quantity: row.quantity })) }); } catch { /* Invalid internal route is shown, never queried. */ }
  const key = initial ? JSON.stringify(initial) : 'INVALID';
  const seed = () => Object.fromEntries(initial?.selections.map(row => [row.serviceId!, row.quantity]) ?? []);
  const [saved, setSaved] = useState({ key, quantities: seed() }), quantities = saved.key === key ? saved.quantities : seed();
  useEffect(() => { if (saved.key !== key) setSaved({ key, quantities: seed() }); }, [key, saved.key]);
  const main = useBookingSelection(initial ? { branchId: initial.branchId, serviceIds: initial.selections.map(row => row.serviceId!) } : undefined, focused);
  const primary = useMemo(() => main.data ? Object.freeze({ kind: 'branch' as const, branch: main.data.branch, business: main.data.business }) : undefined, [main.data]);
  const services = useDetailPages('services', primary, focused), categories = useDetailPages('categories', primary, focused);
  const binding = useMemo(() => ({}), [key, main.data, services.items, services.phase, services.error, services.moreError, categories.items, focused, quantities]);
  const rendered = useRef(binding); rendered.current = binding;
  const current = () => rendered.current === binding && focused && AppState.currentState === 'active' && main.isCurrent(main.data)
    && services.phase === 'READY' && !services.error && services.moreError?.status !== 409 && typeof route.params.onConfirm === 'function';
  const change = (id: string, quantity: number) => {
    if (!current() || !services.items.some(row => row.id === id) || !Number.isSafeInteger(quantity) || quantity < 0 || quantity > 100) return;
    const next = { ...quantities, [id]: quantity }; if (Object.values(next).reduce((sum, value) => sum + value, 0) > 100) return;
    rendered.current = {}; setSaved({ key, quantities: next });
  };
  const selectedCount = Object.values(quantities).filter(Boolean).length;
  const confirm = () => {
    if (!current() || !selectedCount) return;
    const selected = Object.entries(quantities).filter(([, quantity]) => quantity > 0).map(([serviceId, quantity]) => Object.freeze({ serviceId, quantity }));
    if (route.params.onConfirm(Object.freeze(selected))) { rendered.current = {}; navigation.goBack(); }
  };
  const groups = [...new Set(services.items.map(row => row.categoryId))].map(id => ({ id,
    name: categories.items.find(category => category.id === id)?.name ?? 'Dịch vụ', items: services.items.filter(row => row.categoryId === id) }));
  const valid = Boolean(initial && typeof route.params.onConfirm === 'function');
  return <View style={styles.screen}>
    <ScreenHeader title="Thêm dịch vụ" subtitle={primary?.branch.name} onBack={() => { if (focused) navigation.goBack(); }} />
    {!valid ? <EmptyState title="Lựa chọn dịch vụ không hợp lệ" message="Vui lòng quay lại màn đặt lịch và mở lại danh sách." />
      : main.phase === 'SUSPENDED' ? null : main.loading ? <LoadingState message="Đang kiểm tra dịch vụ đã chọn…" />
        : !primary ? <EmptyState icon="cloud-offline-outline" title="Không tải được dịch vụ" message={main.error?.message} actionLabel="Thử lại" onAction={main.reload} />
          : <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
            <Text style={styles.hint}>Xem tổng giá cùng các dịch vụ đã chọn ở bước tiếp theo.</Text>
            <Text style={styles.hint}>Đã chọn {selectedCount} dịch vụ. Các lựa chọn ở trang khác vẫn được giữ lại.</Text>
            {groups.map(group => <View key={group.id} style={styles.group}>
              <Text accessibilityRole="header" style={styles.groupTitle}>{group.name} <Text style={styles.groupCount}>· {group.items.length}</Text></Text>
              {group.items.map(item => {
                const quantity = quantities[item.id] ?? 0, checked = quantity > 0;
                return <View key={item.id}>
                  <Pressable accessibilityRole="checkbox" accessibilityState={{ checked }} accessibilityLabel={`${item.name}, ${item.durationMinutes} phút, ${formatCatalogPrice(item.price)}`} onPress={() => change(item.id, checked ? 0 : 1)} style={[styles.row, checked && styles.rowChecked]}>
                    <Ionicons accessible={false} name={checked ? 'checkbox' : 'square-outline'} size={24} color={checked ? colors.primary : colors.borderStrong} />
                    <View style={styles.flex}><Text style={styles.name}>{item.name}</Text><Text style={styles.meta}>{item.durationMinutes} phút · đơn giá</Text></View>
                    <Text style={styles.price}>{formatCatalogPrice(item.price)}</Text>
                  </Pressable>
                  {checked ? <View style={styles.row}>
                    <AppButton variant="ghost" label="−" accessibilityLabel={`Giảm số lượng ${item.name}`} onPress={() => change(item.id, Math.max(0, quantity - 1))} />
                    <Text style={styles.meta}>Số lượng: {quantity}</Text>
                    <AppButton variant="ghost" label="+" accessibilityLabel={`Tăng số lượng ${item.name}`} onPress={() => change(item.id, quantity + 1)} disabled={quantity >= 100} />
                  </View> : null}
                </View>;
              })}
            </View>)}
            <DetailPageStatus feed={services} loadingLabel="Đang tải dịch vụ…" emptyLabel="Chi nhánh chưa công bố dịch vụ." errorLabel="Không tải được dịch vụ" moreLabel="Xem thêm dịch vụ" onConflict={main.reload} />
          </ScrollView>}
    <SafeAreaView edges={['bottom']} style={styles.bottomBar}><AppButton label={selectedCount ? `Xong · ${selectedCount} dịch vụ` : 'Xong'} onPress={confirm}
      disabled={!valid || !selectedCount || main.loading || services.phase !== 'READY' || Boolean(services.error) || services.moreError?.status === 409} /></SafeAreaView>
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1, minWidth: 0 },
  content: { paddingHorizontal: layout.gutter, paddingBottom: space.xxl },
  hint: { ...type.secondary, marginTop: space.sm },
  group: { marginTop: space.lg },
  groupTitle: { ...type.h3, marginBottom: space.sm },
  groupCount: { ...type.secondary },
  row: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: space.md, marginBottom: space.sm },
  rowChecked: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  name: { ...type.bodyStrong },
  meta: { ...type.secondary },
  price: { ...type.price, color: colors.primary, maxWidth: '40%', textAlign: 'right' },
  bottomBar: { paddingHorizontal: layout.gutter, paddingTop: space.md, paddingBottom: space.md, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.divider, ...elevation.raised },
});
