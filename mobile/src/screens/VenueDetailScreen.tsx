import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Image, Linking, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useIsFocused, type CompositeScreenProps } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { BrowseStackParamList } from '../navigation/customerTypes';
import type { AuthStackParamList } from '../navigation/authTypes';
import type { PublicGalleryImage } from '../types/media';
import { colors, elevation, families, familyOf, fw, layout, radius, space, tones, type, type Tone } from '../theme';
import { useCatalogDetail } from '../hooks/useCatalogDetail';
import { useDetailPages } from '../hooks/useDetailPages';
import useVenueExtras from '../hooks/useVenueExtras';
import { catalogId, moneyCents } from '../utils/catalogContract';
import { formatCatalogPrice } from '../utils/catalogPrice';
import { publicThumbnailUri } from '../utils/publicMedia';
import VenueMap from '../components/VenueMap';
import BannerCarousel from '../components/home/BannerCarousel';
import ComboCard from '../components/home/ComboCard';
import FavoriteButton from '../components/FavoriteButton';
import DiscoveryReviews from '../components/DiscoveryReviews';
import BranchPromotions from '../components/BranchPromotions';
import PricePreview from '../components/PricePreview';
import DetailPageStatus, { detailErrorMessage } from '../components/DetailPageStatus';
import { AppButton, ArtCover, Avatar, EmptyState, FamilyTag, IconButton, LoadingState, Notice, Segmented, StatusBarShade } from '../ui';

type Props = CompositeScreenProps<NativeStackScreenProps<BrowseStackParamList, 'VenueDetail'>, NativeStackScreenProps<AuthStackParamList>>;
type TabKey = 'services' | 'info' | 'offers' | 'reviews';
const TABS: { key: TabKey; label: string }[] = [{ key: 'services', label: 'Dịch vụ' }, { key: 'info', label: 'Thông tin' }, { key: 'offers', label: 'Ưu đãi' }, { key: 'reviews', label: 'Đánh giá' }];
const COVER_CLEAR = 150;
const DAYS = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];
const totalLabel = (cents: bigint) => {
  const whole = (cents / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.'), fraction = (cents % 100n).toString().padStart(2, '0').replace(/0+$/, '');
  return whole + (fraction ? ',' + fraction : '') + ' đ';
};

export default function VenueDetailScreen({ route, navigation }: Props) {
  const insets = useSafeAreaInsets(), focused = useIsFocused(), { height: windowHeight } = useWindowDimensions();
  const main = useCatalogDetail('branch', route.params.venueId, focused), primary = main.data?.kind === 'branch' ? main.data : undefined;
  const services = useDetailPages('services', primary, focused), staff = useDetailPages('staff', primary, focused), gallery = useDetailPages('gallery', primary, focused);
  const { hours, categories, combos } = useVenueExtras(primary, focused);
  const intentKey = JSON.stringify([route.params.venueId, route.params.serviceId, route.params.serviceIds, route.params.rebooking]);
  const intent = useMemo(() => {
    try {
      const values = route.params.serviceIds ?? (route.params.serviceId ? [route.params.serviceId] : []);
      if (!Array.isArray(values) || values.length > 100) throw Error('Invalid intent');
      const ids = values.map(value => catalogId(value, 400));
      if (new Set(ids).size !== ids.length) throw Error('Duplicate intent');
      return { ids, invalid: false };
    } catch { return { ids: [] as string[], invalid: true }; }
  }, [intentKey]);
  const [selection, setSelection] = useState({ key: intentKey, ids: intent.ids, clearedInvalid: false });
  const [tab, setTab] = useState<{ key: string; value: TabKey }>({ key: intentKey, value: 'services' });
  const activeTab = tab.key === intentKey ? tab.value : 'services';
  const selectedIds = selection.key === intentKey ? selection.ids : intent.ids;
  const invalidSelection = intent.invalid && !(selection.key === intentKey && selection.clearedInvalid);
  useEffect(() => { setSelection(current => current.key === intentKey ? current : { key: intentKey, ids: intent.ids, clearedInvalid: false }); }, [intentKey, intent]);
  const serviceConflict = services.error?.status === 409 || services.moreError?.status === 409;
  const comboConflict = combos.error?.status === 409 || combos.moreError?.status === 409;
  const selected = selectedIds.flatMap(id => services.items.filter(item => item.id === id));
  const unresolved = selectedIds.filter(id => !services.items.some(item => item.id === id));
  const unavailable = services.phase === 'READY' && !services.hasMore && !services.error && !services.moreError;
  const canBook = services.phase === 'READY' && !services.error && !serviceConflict && !invalidSelection && !unresolved.length && selected.length > 0;
  const selectedTotal = selected.reduce((sum, item) => sum + moneyCents(item.price), 0n);
  const groups = [...new Set(services.items.map(item => item.categoryId))].map(id => ({ id, name: categories.items.find(item => item.id === id)?.name,
    items: [...services.items.filter(item => item.categoryId === id)].sort((a, b) => Number(selectedIds.includes(b.id)) - Number(selectedIds.includes(a.id))) }));
  const [failures, setFailures] = useState<Readonly<{ primary: typeof primary; images: readonly PublicGalleryImage[] }>>({ primary: undefined, images: [] });
  const failed = failures.primary === primary ? failures.images : [];
  const scrollRef = useRef<ScrollView>(null);
  const [scroll, setScroll] = useState({ primary, tabsY: 0, coverGone: false, tabsPinned: false });
  const { tabsY, coverGone, tabsPinned } = scroll.primary === primary ? scroll : { tabsY: 0, coverGone: false, tabsPinned: false };
  const scope = useMemo(() => ({ active: false }), [focused, primary, services.items, services.error, services.moreError, staff.items, gallery.items, categories.items, combos.items, combos.error, combos.moreError, intentKey, selectedIds, invalidSelection, activeTab]);
  useEffect(() => { scope.active = focused; return () => { scope.active = false; }; }, [scope, focused]);
  const run = (action: () => unknown) => { if (scope.active) void action(); };
  const refreshPrimary = () => run(main.reload);
  const changeTab = (value: TabKey) => run(() => { if (!TABS.some(item => item.key === value)) return; setTab({ key: intentKey, value }); if (tabsPinned) scrollRef.current?.scrollTo({ y: tabsY - insets.top, animated: false }); });
  const imageError = (image: PublicGalleryImage) => run(() => {
    if (!gallery.items.includes(image)) return;
    setFailures(current => { const images = current.primary === primary ? current.images.filter(entry => gallery.items.includes(entry)) : []; return images.includes(image) ? current : { primary, images: [...images, image] }; });
  });
  const external = (url: string, title: string) => run(() => { void Linking.openURL(url).catch(() => { if (scope.active) Alert.alert(title, 'Vui lòng thử lại hoặc kiểm tra ứng dụng trên thiết bị.'); }); });
  const toggleService = (id: string) => run(() => {
    if (serviceConflict || !services.items.some(item => item.id === id)) return;
    setSelection(current => { const ids = current.key === intentKey ? current.ids : intent.ids; return { key: intentKey, ids: ids.includes(id) ? ids.filter(value => value !== id) : ids.length < 100 ? [...ids, id] : ids, clearedInvalid: current.key === intentKey && current.clearedInvalid }; });
  });
  const book = () => run(() => { if (primary && canBook) navigation.navigate('Booking', { branchId: primary.branch.id, serviceIds: selectedIds }); });
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => run(() => { const y = event.nativeEvent.contentOffset.y; if (Number.isFinite(y)) setScroll({ primary, tabsY, coverGone: y > COVER_CLEAR, tabsPinned: tabsY > 0 && y >= tabsY - insets.top }); });
  if (main.phase === 'SUSPENDED') return <View style={styles.screen} />;
  if (main.loading) return <View style={styles.screen}><LoadingState message="Đang tải chi tiết cơ sở…" /></View>;
  if (!primary) return <SafeAreaView style={styles.screen}><View style={styles.backRow}><IconButton icon="chevron-back" label="Quay lại" onPress={() => run(() => navigation.goBack())} /></View><EmptyState icon="storefront-outline" title="Chưa mở được cơ sở này" message={detailErrorMessage(main.error) || 'Không tìm thấy cơ sở.'} actionLabel="Thử lại" onAction={main.reload} /></SafeAreaView>;
  const venue = primary.branch, phone = primary.business.contactPhone?.replace(/[^+0-9]/g, '') ?? '';
  const openGoogleMaps = () => external(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(venue.address)}`, 'Không thể mở chỉ đường');
  return <View style={styles.screen}>
    <ScrollView ref={scrollRef} showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent} onScroll={onScroll} scrollEventThrottle={16}>
      <View>
        {gallery.items.length ? <BannerCarousel slides={gallery.items} failed={failed} onImageError={imageError} enabled={focused} height={264} label={`Ảnh ${venue.name}`} />
          : <ArtCover name={primary.business.name} monogram={venue.name.slice(0, 2).toUpperCase()} height={insets.top + 196} inset={radius.xl} accessibilityLabel={`${venue.name}, ${gallery.phase === 'READY' && gallery.total === 0 ? 'cơ sở chưa có ảnh' : 'ảnh cơ sở chưa tải'}`} />}
        <LinearGradient pointerEvents="none" colors={['rgba(48,41,31,0.70)', 'rgba(48,41,31,0)']} style={[styles.topScrim, { height: insets.top + 72 }]} />
        <IconButton icon="chevron-back" label="Quay lại" variant="scrim" onPress={() => run(() => navigation.goBack())} style={[styles.back, { top: insets.top + space.sm }]} />
      </View>
      <View style={styles.header}>
        <View style={styles.tagRow}><FamilyTag name={primary.business.name} label={primary.business.name} /></View>
        <Text accessibilityRole="header" style={styles.venueName}>{venue.name}</Text>
        <View style={styles.infoLine}><Ionicons accessible={false} name="location-outline" size={16} color={colors.secondaryText} /><Text style={styles.infoLineText}>{venue.address}</Text></View>
        <View style={styles.infoLine}><Ionicons accessible={false} name="time-outline" size={16} color={colors.secondaryText} /><Text style={styles.infoLineText}>Xem lịch mở cửa hằng tuần trong Thông tin</Text></View>
        <View style={styles.actions}>
          <QuickAction tone="success" icon="call" label="Gọi" onPress={() => { if (phone) external(`tel:${phone}`, 'Không thể gọi'); }} disabled={!phone} />
          <QuickAction tone="info" icon="chatbubble-ellipses" label="Zalo" onPress={() => { if (phone) external(`https://zalo.me/${phone.replace(/[^0-9]/g, '')}`, 'Không thể mở Zalo'); }} disabled={!phone} />
          <QuickAction tone="request" icon="navigate" label="Chỉ đường" onPress={openGoogleMaps} />
        </View>
        <Text style={styles.caption}>{phone ? 'Liên hệ theo số điện thoại salon.' : 'Salon chưa cập nhật số điện thoại.'}</Text>
        {gallery.items.some(image => failed.includes(image)) ? <Notice tone="warning" title="Một số ảnh chưa tải được" actionLabel="Thử lại ảnh" onAction={() => run(gallery.reload)} /> : null}
        <DetailPageStatus feed={gallery} loadingLabel="Đang tải ảnh…" emptyLabel="Cơ sở chưa có ảnh được công bố." errorLabel="Chưa tải được ảnh cơ sở" moreLabel="Xem thêm ảnh" onConflict={refreshPrimary} />
      </View>
      <View aria-hidden={tabsPinned} onLayout={event => run(() => { const y = event.nativeEvent.layout.y; if (Number.isFinite(y) && y >= 0) setScroll({ primary, tabsY: y, coverGone, tabsPinned }); })} style={styles.tabsWrap}><Segmented value={activeTab} onChange={changeTab} options={TABS} /></View>
      <View style={[styles.body, { minHeight: Math.max(0, windowHeight - insets.top - insets.bottom - 120) }]}>
        {activeTab === 'services' ? <View>
          {invalidSelection || unresolved.length ? <><Notice tone="warning" title={invalidSelection ? 'Lựa chọn dịch vụ không hợp lệ' : unavailable ? 'Một số dịch vụ đã chọn không còn nhận lịch' : 'Chưa xác minh đủ dịch vụ đã chọn'} message={invalidSelection ? 'Bỏ lựa chọn cũ để chọn lại dịch vụ.' : 'Tải thêm dịch vụ hoặc bỏ các dịch vụ chưa xác minh để tiếp tục.'} style={styles.notice} /><AppButton variant="outline" label="Bỏ dịch vụ chưa xác minh" onPress={() => run(() => setSelection({ key: intentKey, ids: selectedIds.filter(id => services.items.some(item => item.id === id)), clearedInvalid: true }))} /></> : null}
          {route.params.rebooking ? <Notice tone="info" message="Giá và thời lượng dưới đây là thông tin hiện tại. Chọn lại dịch vụ nếu cần, sau đó chọn chuyên viên và giờ mới." style={styles.notice} /> : null}
          {services.items.length ? <Text style={styles.hint}>Chọn một hoặc nhiều dịch vụ để đặt lịch.</Text> : null}
          {groups.map(group => <View key={group.id} style={styles.group}>
            <View style={styles.groupHead}><View style={[styles.groupBadge, { backgroundColor: families[familyOf(group.name ?? '')].soft }]}><Ionicons accessible={false} name={families[familyOf(group.name ?? '')].icon as keyof typeof Ionicons.glyphMap} size={16} color={families[familyOf(group.name ?? '')].fg} /></View><Text accessibilityRole="header" style={styles.groupTitle}>{group.name ?? 'Chưa tải tên danh mục'}</Text><Text style={styles.groupCount}>{group.items.length} dịch vụ đã tải</Text></View>
            {group.items.map(item => <View key={item.id} style={[styles.service, selectedIds.includes(item.id) && styles.serviceSelected]}>
              <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: selectedIds.includes(item.id), disabled: serviceConflict }} disabled={serviceConflict} accessibilityLabel={`${item.name}, ${item.durationMinutes} phút, ${formatCatalogPrice(item.price)}`} onPress={() => toggleService(item.id)} style={styles.serviceMain}>
                <Ionicons accessible={false} name={selectedIds.includes(item.id) ? 'checkbox' : 'square-outline'} size={24} color={selectedIds.includes(item.id) ? colors.primary : colors.borderStrong} />
                <View style={styles.flex}><Text style={styles.serviceName}>{item.name}</Text><Text style={styles.serviceMeta}>{item.durationMinutes} phút</Text><Text style={styles.servicePrice}>{formatCatalogPrice(item.price)}</Text></View>
              </Pressable>
              <IconButton icon="information-circle-outline" label={`Xem chi tiết ${item.name}`} disabled={serviceConflict} onPress={() => run(() => { if (!serviceConflict) navigation.push('ServiceDetail', { serviceId: item.id }); })} />
              <FavoriteButton serviceId={item.id} name={item.name} onLoginRequired={() => run(() => navigation.navigate('Login', { returnTo: 'previous' }))} />
            </View>)}
          </View>)}
          <DetailPageStatus feed={services} loadingLabel="Đang tải dịch vụ…" emptyLabel="Chưa có dịch vụ nhận lịch." errorLabel="Chưa tải được dịch vụ" moreLabel="Xem thêm dịch vụ" onConflict={refreshPrimary} />
          <DetailPageStatus feed={categories} loadingLabel="Đang tải tên danh mục…" emptyLabel="Salon chưa có danh mục công khai." errorLabel="Chưa tải được tên danh mục" moreLabel="Xem thêm danh mục" onConflict={refreshPrimary} />
          <PricePreview input={primary && canBook ? { branchId: primary.branch.id, selections: selectedIds.map(serviceId => ({ serviceId, quantity: 1 })) } : undefined} proof={services.items} enabled={focused} />
        </View> : null}
        {activeTab === 'info' ? <View style={styles.infoTab}>
          <InfoRow icon="location-outline" label="Địa chỉ" value={venue.address} />
          <InfoRow icon="call-outline" label="Điện thoại salon" value={phone || 'Chưa cập nhật'} />
          <Text accessibilityRole="header" style={styles.subTitle}>Giờ mở cửa hằng tuần</Text>
          {hours.loading ? <LoadingState message="Đang tải giờ mở cửa…" /> : hours.error ? <Notice tone="warning" title="Chưa tải được giờ mở cửa" message={detailErrorMessage(hours.error)} actionLabel="Thử lại" onAction={hours.reload} /> : hours.data ? <>
            {!hours.data.configured ? <Notice tone="info" message="Lịch tuần chưa cấu hình đủ; ngày chưa cập nhật không có nghĩa là đóng cửa." /> : null}
            {DAYS.map((day, index) => { const row = hours.data?.days.find(item => item.dayOfWeek === index); return <InfoRow key={day} icon="time-outline" label={day} value={!row ? 'Chưa cập nhật' : row.isOff ? 'Nghỉ theo lịch tuần' : `${row.openTime} – ${row.closeTime}`} />; })}
            <Text style={styles.caption}>Lịch tuần có thể có ngoại lệ ngày nghỉ. Giờ nhận lịch được kiểm tra khi đặt lịch.</Text>
          </> : null}
          <View style={styles.map}><VenueMap title={venue.name} description={venue.address} onPress={openGoogleMaps} /></View>
          <AppButton variant="outline" icon="navigate-outline" label="Mở chỉ đường" onPress={openGoogleMaps} />
          <Text accessibilityRole="header" style={styles.subTitle}>Đội ngũ chuyên viên</Text>
          {staff.items.length ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.staffRail} style={styles.staffScroll}>{staff.items.map(person => <Pressable key={person.id} accessibilityRole="button" onPress={() => run(() => navigation.push('StaffDetail', { staffId: person.id }))} accessibilityLabel={`${person.name}. Xem chi tiết chuyên viên`} style={styles.staffCard}><Avatar name={person.name} size={56} /><Text style={styles.staffName} numberOfLines={2}>{person.name}</Text>{person.bio ? <Text style={styles.staffMeta} numberOfLines={2}>{person.bio}</Text> : null}</Pressable>)}</ScrollView> : null}
          <DetailPageStatus feed={staff} loadingLabel="Đang tải chuyên viên…" emptyLabel="Chưa có chuyên viên nhận lịch." errorLabel="Chưa tải được chuyên viên" moreLabel="Xem thêm chuyên viên" onConflict={refreshPrimary} />
          <Text accessibilityRole="header" style={styles.subTitle}>Hình ảnh</Text>
          <View style={styles.photoGrid}>{gallery.items.map(image => failed.includes(image) ? <View key={image.id} style={styles.photo}><Text style={styles.metaText}>Ảnh chưa tải được.</Text></View> : <Image key={image.id} source={{ uri: publicThumbnailUri(image.mediaId, image.contentUrl) }} style={styles.photo} resizeMode="cover" accessibilityLabel={`Ảnh ${venue.name} ${image.sortOrder + 1}`} onError={() => imageError(image)} />)}</View>
        </View> : null}
        {activeTab === 'offers' ? <View style={styles.offerList}>
          <BranchPromotions primary={primary} enabled={focused} onService={id => run(() => navigation.push('ServiceDetail', { serviceId: id }))} onCombo={id => run(() => navigation.push('ComboDetail', { comboId: id }))} onRefreshPrimary={refreshPrimary} />
          <Text accessibilityRole="header" style={styles.subTitle}>Combo dịch vụ</Text>
          {combos.items.map(combo => <ComboCard key={combo.id} combo={combo} width="100%" disabled={comboConflict} onPress={() => run(() => { if (!comboConflict) navigation.push('ComboDetail', { comboId: combo.id }); })} />)}
          <DetailPageStatus feed={combos} loadingLabel="Đang tải combo…" emptyLabel="Cơ sở chưa có combo công khai." errorLabel="Chưa tải được combo" moreLabel="Xem thêm combo" onConflict={refreshPrimary} />
        </View> : null}
        {activeTab === 'reviews' ? <DiscoveryReviews kind="business" id={primary.business.id} enabled={focused} /> : null}
      </View>
    </ScrollView>
    {tabsPinned ? <View style={[styles.pinnedTabs, { paddingTop: insets.top }]}><StatusBarShade visible /><View style={styles.tabsWrap}><Segmented value={activeTab} onChange={changeTab} options={TABS} /></View></View> : <StatusBarShade visible={coverGone} />}
    <SafeAreaView edges={['bottom']} style={styles.bottomBar}>
      <View style={styles.flex}><Text style={styles.bottomLabel}>{selectedIds.length ? `${selectedIds.length} dịch vụ đã chọn` : 'Chưa chọn dịch vụ'}</Text>{canBook ? <Text style={styles.bottomPrice}>Giá niêm yết {totalLabel(selectedTotal)}</Text> : <Text style={styles.caption}>{unresolved.length || invalidSelection ? 'Chưa xác minh đủ dịch vụ đã chọn' : selectedIds.length ? 'Giá niêm yết cần được cập nhật' : 'Giá cuối cùng được xác nhận khi đặt lịch'}</Text>}</View>
      <AppButton label={selectedIds.length ? 'Tiếp tục đặt lịch' : 'Chọn dịch vụ'} disabled={!canBook} onPress={book} style={styles.bookButton} />
    </SafeAreaView>
  </View>;
}

function QuickAction({ icon, label, onPress, disabled, tone }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; disabled?: boolean; tone: Tone }) {
  const palette = tones[tone];
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: Boolean(disabled) }} disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.quick, { backgroundColor: disabled ? colors.disabledSurface : palette.bg }, pressed && { opacity: 0.8 }]}><Ionicons accessible={false} name={icon} size={20} color={disabled ? colors.disabledText : palette.fg} /><Text style={[styles.quickLabel, { color: disabled ? colors.disabledText : palette.fg }]}>{label}</Text></Pressable>;
}
function InfoRow({ icon, label, value }: { icon: keyof typeof Ionicons.glyphMap; label: string; value: string }) {
  return <View style={styles.infoRow}><Ionicons accessible={false} name={icon} size={20} color={colors.secondaryText} /><View style={styles.flex}><Text style={styles.caption}>{label}</Text><Text style={styles.infoValue}>{value}</Text></View></View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1, minWidth: 0 },
  backRow: { paddingHorizontal: space.xs },
  scrollContent: { paddingBottom: space.xxl },
  topScrim: { position: 'absolute', top: 0, left: 0, right: 0 },
  back: { position: 'absolute', left: space.md },
  header: { backgroundColor: colors.surface, paddingHorizontal: layout.gutter, paddingTop: space.lg, paddingBottom: space.lg, gap: space.xs, marginTop: -radius.xl, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl },
  tagRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm, marginBottom: space.xs },
  venueName: { ...type.h1 },
  metaText: { ...type.secondary },
  infoLine: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, marginTop: space.xs },
  infoLineText: { ...type.secondary, color: colors.body, flex: 1 },
  actions: { flexDirection: 'row', gap: space.sm, marginTop: space.md },
  quick: { flex: 1, minHeight: layout.touch + 8, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', gap: 2 },
  quickLabel: { ...type.caption, ...fw.semibold },
  caption: { ...type.caption, marginTop: space.xs },
  tabsWrap: { backgroundColor: colors.background, paddingHorizontal: layout.gutter, paddingVertical: space.md },
  pinnedTabs: { position: 'absolute', top: 0, left: 0, right: 0, borderBottomWidth: 1, borderBottomColor: colors.divider },
  body: { paddingHorizontal: layout.gutter },
  notice: { marginBottom: space.md },
  hint: { ...type.secondary, marginBottom: space.sm },
  group: { marginTop: space.md },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.sm },
  groupBadge: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  groupTitle: { ...type.h3, flex: 1 },
  groupCount: { ...type.caption },
  service: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, marginBottom: space.sm, paddingRight: space.xs },
  serviceSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  serviceMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'flex-start', gap: space.md, padding: space.md, minHeight: 72 },
  serviceName: { ...type.bodyStrong },
  serviceMeta: { ...type.secondary },
  servicePrice: { ...type.price, color: colors.primary, marginTop: 2 },
  infoTab: { gap: space.md },
  infoRow: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start', backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: space.md },
  infoValue: { ...type.body, color: colors.heading },
  map: { height: 112, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.lavenderSoft },
  subTitle: { ...type.h3, marginTop: space.sm },
  staffScroll: { marginHorizontal: -layout.gutter },
  staffRail: { paddingHorizontal: layout.gutter, gap: space.md },
  staffCard: { width: 148, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: space.md, gap: space.xs },
  staffName: { ...type.secondaryStrong, color: colors.heading, marginTop: space.xs },
  staffMeta: { ...type.caption },
  staffRating: { marginTop: space.xs },
  photoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  photo: { width: '31.5%', aspectRatio: 1, borderRadius: radius.md, backgroundColor: colors.surfaceMuted },
  offerList: { gap: space.md },
  reviewSummary: { flexDirection: 'row', gap: space.lg, alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: space.lg },
  reviewScore: { alignItems: 'center', minWidth: 72 },
  reviewAverage: { ...type.numeric },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 20 },
  barLabel: { ...type.caption, width: 24 },
  barTrack: { flex: 1, height: 6, borderRadius: 3, backgroundColor: colors.surfaceMuted, overflow: 'hidden' },
  barFill: { height: 6, borderRadius: 3, backgroundColor: colors.goldFill },
  barCount: { ...type.caption, width: 24, textAlign: 'right', fontVariant: ['tabular-nums'] },
  reviewCard: { backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: space.md, marginTop: space.md },
  reviewHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  reviewer: { ...type.bodyStrong, flex: 1 },
  reviewText: { ...type.body, marginTop: space.sm },
  bottomBar: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: layout.gutter, paddingTop: space.md, paddingBottom: space.md, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.divider, ...elevation.raised },
  bottomLabel: { ...type.secondaryStrong, color: colors.heading },
  bottomPrice: { ...type.price, color: colors.primary },
  bookButton: { minWidth: 148, flexShrink: 1 },
});
