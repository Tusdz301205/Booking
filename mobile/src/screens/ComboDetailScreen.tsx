import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { BrowseStackParamList } from '../navigation/customerTypes';
import type { PublicGalleryImage } from '../types/media';
import { colors, elevation, layout, radius, space, type, fw } from '../theme';
import { useCatalogDetail } from '../hooks/useCatalogDetail';
import { useDetailPages } from '../hooks/useDetailPages';
import { mapComboCard } from '../mappers/combos';
import ComboCard from '../components/home/ComboCard';
import BannerCarousel from '../components/home/BannerCarousel';
import DetailPageStatus, { detailErrorMessage } from '../components/DetailPageStatus';
import BranchPromotions from '../components/BranchPromotions';
import PricePreview from '../components/PricePreview';
import { AppButton, EmptyState, IconButton, LoadingState, Notice } from '../ui';

type Props = NativeStackScreenProps<BrowseStackParamList, 'ComboDetail'>;
export default function ComboDetailScreen({ route, navigation }: Props) {
  const insets = useSafeAreaInsets(), focused = useIsFocused(), main = useCatalogDetail('combo', route.params.comboId, focused);
  const primary = main.data?.kind === 'combo' ? main.data : undefined;
  const combo = useMemo(() => primary ? mapComboCard(primary.combo, primary.branch) : undefined, [primary]);
  const gallery = useDetailPages('gallery', primary, focused), related = useDetailPages('combos', primary, focused);
  const conflict = related.error?.status === 409 || related.moreError?.status === 409;
  const others = related.items.filter(item => item.id !== combo?.id);
  const [failures, setFailures] = useState<Readonly<{ primary: typeof primary; images: readonly PublicGalleryImage[] }>>({ primary: undefined, images: [] });
  const failed = failures.primary === primary ? failures.images : [];
  const scope = useMemo(() => ({ active: false }), [focused, primary, related.items, related.error, related.moreError, gallery.items]);
  useEffect(() => { scope.active = focused; return () => { scope.active = false; }; }, [scope, focused]);
  const run = (action: () => unknown) => { if (scope.active) void action(); };
  const refreshPrimary = () => run(main.reload);
  const imageError = (image: PublicGalleryImage) => run(() => {
    if (!gallery.items.includes(image)) return;
    setFailures(current => { const images = current.primary === primary ? current.images.filter(entry => gallery.items.includes(entry)) : []; return images.includes(image) ? current : { primary, images: [...images, image] }; });
  });
  if (main.phase === 'SUSPENDED') return <View style={styles.screen} />;
  if (main.loading) return <View style={styles.screen}><LoadingState message="Đang tải gói dịch vụ…" /></View>;
  if (!combo || !primary) return <SafeAreaView style={styles.screen}><View style={styles.backRow}><IconButton icon="chevron-back" label="Quay lại" onPress={() => run(() => navigation.goBack())} /></View><EmptyState icon="gift-outline" title="Chưa mở được gói dịch vụ" message={detailErrorMessage(main.error) || 'Không tìm thấy gói dịch vụ này.'} actionLabel="Thử lại" onAction={main.reload} /></SafeAreaView>;
  const terms = [`Áp dụng tại ${primary.branch.name}.`, `${combo.totalUnits} lượt dịch vụ theo thành phần trên.`, 'Giá và giờ nhận lịch được kiểm tra khi đặt lịch.'];
  return <View style={styles.screen}>
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
      <View>
        {gallery.items.length ? <BannerCarousel slides={gallery.items} failed={failed} onImageError={imageError} enabled={focused} height={240} label={`Ảnh gói ${combo.title}`} />
          : <View style={[styles.cover, { paddingTop: insets.top + space.xl }]}><Ionicons accessible={false} name="gift-outline" size={30} color={colors.accent} /><Text style={styles.coverText}>{combo.shopName}</Text></View>}
        <IconButton icon="chevron-back" label="Quay lại" variant="scrim" onPress={() => run(() => navigation.goBack())} style={[styles.back, { top: insets.top + space.sm }]} />
      </View>
      <View style={styles.content}>
        {gallery.items.some(image => failed.includes(image)) ? <Notice tone="warning" title="Một số ảnh chưa tải được" actionLabel="Thử lại ảnh" onAction={() => run(gallery.reload)} /> : null}
        <DetailPageStatus feed={gallery} loadingLabel="Đang tải ảnh gói…" emptyLabel="Gói chưa có ảnh được công bố." errorLabel="Chưa tải được ảnh gói" moreLabel="Xem thêm ảnh gói" onConflict={refreshPrimary} />
        <Text style={styles.eyebrow}>Gói dịch vụ</Text>
        <Text accessibilityRole="header" style={styles.title}>{combo.title}</Text>
        <Text style={styles.meta}>Giá niêm yết gói</Text>
        <View style={styles.priceRow}>
          <Text style={styles.price}>{combo.priceLabel}</Text>
          {combo.comparisonPriceLabel ? <Text style={styles.original}>{combo.comparisonPriceLabel}</Text> : null}
          {(combo.savingPercent ?? 0) > 0 ? <Text style={styles.badge}>Tiết kiệm {combo.savingPercent}% so với mua lẻ</Text> : null}
        </View>
        {combo.comparisonPriceLabel ? <Text style={styles.meta}>So với mua lẻ các thành phần hiện tại.</Text> : null}
        <View style={styles.metaRow}><Ionicons accessible={false} name="time-outline" size={16} color={colors.secondaryText} /><Text style={styles.meta}>{combo.durationMinutes} phút · {combo.totalUnits} lượt dịch vụ</Text></View>
        {combo.description ? <Text style={styles.meta}>{combo.description}</Text> : null}
        <PricePreview input={{ branchId: primary.branch.id, selections: [{ comboId: primary.combo.id, quantity: 1 }] }} proof={primary} enabled={focused} />
        <BranchPromotions primary={primary} enabled={focused} onService={id => run(() => navigation.push('ServiceDetail', { serviceId: id }))} onCombo={id => run(() => navigation.push('ComboDetail', { comboId: id }))} onRefreshPrimary={refreshPrimary} />
        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>Bao gồm</Text>
          {combo.members.map(member => <View key={member.sortOrder} style={styles.stepRow}><Text style={styles.stepIndex}>{member.sortOrder + 1}</Text><Text style={styles.stepText}>{member.quantity} × {member.service.name}{member.variant ? ` · ${member.variant.name}` : ''} — {(member.variant ?? member.service).durationMinutes} phút/lượt</Text></View>)}
        </View>
        <View style={styles.card}><Text accessibilityRole="header" style={styles.sectionTitle}>Điều kiện áp dụng</Text>{terms.map(term => <View key={term} style={styles.termRow}><Ionicons accessible={false} name="checkmark-circle-outline" size={18} color={colors.sage} /><Text style={styles.termText}>{term}</Text></View>)}</View>
        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>Cơ sở áp dụng</Text><Text style={styles.shopName}>{combo.shopName}</Text>
          <View style={styles.metaRow}><Ionicons accessible={false} name="location-outline" size={16} color={colors.secondaryText} /><Text style={styles.meta}>{combo.address}</Text></View>
          <AppButton compact variant="tonal" label="Xem cơ sở" icon="storefront-outline" onPress={() => run(() => navigation.navigate('VenueDetail', { venueId: primary.branch.id }))} style={styles.shopButton} />
        </View>
      </View>
      <View style={styles.similar}>
        <Text accessibilityRole="header" style={[styles.sectionTitle, styles.gutter]}>Gói khác tại cơ sở</Text>
        {others.length ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rail}>{others.map(item => <ComboCard key={item.id} combo={item} disabled={conflict} onPress={() => run(() => { if (!conflict && related.items.includes(item)) navigation.push('ComboDetail', { comboId: item.id }); })} />)}</ScrollView> : null}
        <View style={styles.gutter}>
          {related.phase === 'READY' && !related.hasMore && !related.error && !related.moreError && related.items.length > 0 && !others.length ? <Text style={styles.meta}>Chưa có gói khác tại cơ sở.</Text> : null}
          <DetailPageStatus feed={related} loadingLabel="Đang tải gói khác…" emptyLabel="Chưa có gói khác tại cơ sở." errorLabel="Chưa tải được gói khác" moreLabel="Xem thêm gói khác" onConflict={refreshPrimary} />
        </View>
      </View>
    </ScrollView>
    <SafeAreaView edges={['bottom']} style={styles.bottomBar}>
      <View style={styles.flex}><Text style={styles.bottomLabel}>Giá niêm yết gói</Text><Text style={styles.bottomPrice}>{combo.priceLabel}</Text></View>
      <AppButton label="Đặt lịch gói này" style={styles.bookButton} onPress={() => run(() => navigation.navigate('Booking', { branchId: primary.branch.id, comboId: primary.combo.id }))} />
    </SafeAreaView>
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1, minWidth: 0 },
  backRow: { paddingHorizontal: space.xs },
  scrollContent: { paddingBottom: space.xxl },
  cover: { minHeight: 150, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center', gap: space.sm, paddingBottom: space.xl },
  coverText: { ...type.secondaryStrong, color: colors.accent },
  back: { position: 'absolute', left: space.md },
  content: { paddingHorizontal: layout.gutter, paddingTop: space.lg, gap: space.sm },
  eyebrow: { ...type.overline, color: colors.accent },
  title: { ...type.h1 },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: space.sm, marginTop: space.xs },
  price: { ...type.numeric, fontSize: 24, color: colors.primary },
  original: { ...type.secondary, textDecorationLine: 'line-through' },
  badge: { ...type.caption, ...fw.bold, color: colors.accent, backgroundColor: colors.accentSoft, borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: 2, overflow: 'hidden' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs + 2, marginTop: space.xs },
  meta: { ...type.secondary, flex: 1 },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: space.lg, marginTop: space.md, gap: space.sm },
  sectionTitle: { ...type.h3 },
  gutter: { marginHorizontal: layout.gutter },
  stepRow: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start' },
  stepIndex: { width: 24, height: 24, borderRadius: 12, textAlign: 'center', ...type.caption, lineHeight: 24, ...fw.bold, color: colors.secondary, backgroundColor: colors.secondarySoft, overflow: 'hidden' },
  stepText: { ...type.body, flex: 1 },
  termRow: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
  termText: { ...type.body, flex: 1 },
  shopName: { ...type.bodyStrong },
  shopButton: { alignSelf: 'flex-start', marginTop: space.sm },
  similar: { marginTop: layout.sectionGap },
  rail: { paddingHorizontal: layout.gutter, gap: space.md, paddingTop: space.md },
  bottomBar: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: layout.gutter, paddingTop: space.md, paddingBottom: space.md, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.divider, ...elevation.raised },
  bottomLabel: { ...type.caption },
  bottomPrice: { ...type.price, fontSize: 18, color: colors.primary },
  bookButton: { minWidth: 168 },
});
