import React, { useEffect, useMemo } from 'react';
import { Image, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { NavigationProp } from '@react-navigation/native';
import { colors, elevation, families, familyOf, fw, gradients, layout, radius, space, type } from '../theme';
import { categoryArt } from '../components/categoryArt';
import { editorial } from '../components/editorialArt';
import BrandLogo from '../components/BrandLogo';
import ComboCard from '../components/home/ComboCard';
import { TAB_BAR_CLEARANCE } from '../navigation/customerTypes';
import { useCatalog } from '../hooks/useCatalog';
import { useDistrict } from '../context/DistrictContext';
import { useNextBooking } from '../hooks/useNextBooking';
import { useAuth } from '../context/AuthContext';
import { bookingStatusMeta } from '../data/appointments';
import { ArtCover, BrandGradient, EmptyState, Notice, SectionHeader, SkeletonBlock, StatusBarShade, StatusPill, useStatusBarShade } from '../ui';
import type { BrowseStackParamList, SearchTabParamList } from '../navigation/customerTypes';
import type { NextBookingDetail } from '../types/bookings';

type Props = NativeStackScreenProps<BrowseStackParamList, 'HomeMain'>;
type ReadError = Readonly<{ message: string; retryAt: number | null }> | null;
const readMessage = (error: ReadError) => error ? error.message + (error.retryAt != null && error.retryAt > Date.now()
  ? ` Vui lòng chờ khoảng ${Math.ceil((error.retryAt - Date.now()) / 1000)} giây trước khi thử lại.` : '') : undefined;
function nextCard(booking: NextBookingDetail) {
  // The product's only booking timezone is HCMC (UTC+7, no DST). Use UTC
  // getters after the offset so the device timezone cannot alter the card.
  const local = new Date(Date.parse(booking.startAt) + 7 * 3600000), two = (value: number) => String(value).padStart(2, '0');
  const labels = [...new Set(booking.items.map(item => item.comboNameSnapshot ?? [item.serviceNameSnapshot, item.variantNameSnapshot].filter(Boolean).join(' · ')))];
  return { ...booking, serviceName: labels.join(' + '), shopName: booking.branch.name,
    date: `${two(local.getUTCDate())}/${two(local.getUTCMonth() + 1)}/${local.getUTCFullYear()}`, time: `${two(local.getUTCHours())}:${two(local.getUTCMinutes())}` };
}

export default function HomeScreen({ navigation }: Props) {
  const insets = useSafeAreaInsets();
  const shade = useStatusBarShade(140);
  const { selectedDistrict: legacyLabel, selectedLocationLabel, selectedDistrictId, selectedWardId, openPicker } = useDistrict();
  const auth = useAuth(), { userName, isLoggedIn } = auth;
  const selectedDistrict = selectedLocationLabel ?? legacyLabel;
  const catalog = useCatalog(selectedDistrictId, selectedWardId), next = useNextBooking();
  const { venues, combos, categories, isLoading, error, categoryFeed, comboFeed, photos } = catalog;
  const nextBooking = useMemo(() => next.booking ? nextCard(next.booking) : null, [next.booking]);
  const scope = useMemo(() => ({ active: false }), [catalog.reload, next.reload]);
  useEffect(() => { scope.active = true; return () => { scope.active = false; }; }, [scope]);
  const perform = (work: () => void) => { if (scope.active) work(); };
  const reload = () => scope.active ? Promise.all([catalog.reload(), next.reload()]).then(() => undefined) : Promise.resolve();
  const tabs = navigation.getParent<NavigationProp<SearchTabParamList>>();
  const openSearch = (query?: string, categoryId?: string) => perform(() => tabs?.navigate('TimKiem', query || categoryId
    ? { ...(query ? { initialQuery: query } : {}), ...(categoryId ? { categoryId } : {}) } : undefined));
  const nextMeta = nextBooking ? bookingStatusMeta(nextBooking.status) : null;
  const givenName = userName.trim().split(/\s+/).pop();
  const featured = venues.slice(0, 8);
  // Real rows from the catalogue search; never invented “popular” claims.
  const services = venues.flatMap((venue) => venue.servicesFromSearch.slice(0, 1).map((service) => ({ service, venue }))).slice(0, 5);
  const firstLoad = isLoading && venues.length === 0;
  const photoError = photos.error ?? Object.values(photos.entries).find(photo => photo.error)?.error ?? null;
  const canShowIdentity = isLoggedIn && next.phase !== 'GUEST' && next.phase !== 'SUSPENDED';

  return (
    <View style={styles.screen}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content} onScroll={shade.onScroll} scrollEventThrottle={16} refreshControl={<RefreshControl refreshing={!firstLoad && (isLoading || categoryFeed.isLoading || comboFeed.isLoading || next.isLoading || photos.isLoading)} onRefresh={() => void reload()} colors={[colors.primary]} tintColor={colors.white} progressViewOffset={insets.top} />}>
        <BrandGradient decor style={[styles.hero, { paddingTop: insets.top + space.sm }]}>
          <View style={styles.top}>
            <BrandLogo compact />
            <Pressable accessibilityRole="button" accessibilityLabel={`Khu vực: ${selectedDistrict}. Đổi khu vực`} onPress={() => perform(openPicker)} style={({ pressed }) => [styles.location, pressed && styles.locationPressed]}>
              <Ionicons accessible={false} name="location" size={15} color={colors.white} />
              <Text style={styles.locationText} numberOfLines={1}>{selectedDistrict}</Text>
              <Ionicons accessible={false} name="chevron-down" size={15} color={colors.white} />
            </Pressable>
          </View>
          {canShowIdentity && givenName ? <Text style={styles.hello}>Chào {givenName},</Text> : null}
          <Text accessibilityRole="header" style={styles.greeting}>Hôm nay bạn muốn chăm sóc gì?</Text>
          <Pressable accessibilityRole="search" accessibilityLabel="Tìm dịch vụ hoặc cơ sở" onPress={() => openSearch()} style={({ pressed }) => [styles.search, pressed && styles.searchPressed]}>
            <Ionicons accessible={false} name="search" size={20} color={colors.primary} />
            <Text style={styles.searchText}>Tìm dịch vụ, cơ sở…</Text>
            <View style={styles.searchGo}><Ionicons accessible={false} name="arrow-forward" size={18} color={colors.onPrimary} /></View>
          </Pressable>
        </BrandGradient>

        {nextBooking && nextMeta ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Lịch hẹn kế tiếp: ${nextBooking.serviceName}, ${nextBooking.date} lúc ${nextBooking.time} tại ${nextBooking.shopName}, ${nextMeta.label}`}
            onPress={() => perform(() => tabs?.navigate('LichHen'))}
            style={({ pressed }) => [styles.upcoming, pressed && styles.pressed]}
          >
            <View style={styles.upcomingDate}>
              <Text style={styles.upcomingDay}>{nextBooking.date.slice(0, 2)}</Text>
              <Text style={styles.upcomingMonth}>Th{Number(nextBooking.date.slice(3, 5))}</Text>
            </View>
            <View style={styles.flex}>
              <Text style={styles.upcomingEyebrow}>Lịch hẹn kế tiếp · {nextBooking.time}</Text>
              <Text style={styles.upcomingTitle} numberOfLines={2}>{nextBooking.serviceName}</Text>
              <Text style={styles.upcomingMeta} numberOfLines={1}>{nextBooking.shopName}</Text>
              <StatusPill label={nextMeta.label} tone={nextMeta.tone} icon={nextMeta.icon} />
            </View>
            <Ionicons accessible={false} name="chevron-forward" size={18} color={colors.secondaryText} />
          </Pressable>
        ) : null}
        {next.isLoading ? <View accessibilityLiveRegion="polite" accessibilityLabel="Đang tải lịch hẹn kế tiếp" style={[styles.gutter, styles.notice]}><SkeletonBlock height={104} /></View> : next.phase === 'ERROR'
          ? <Notice tone="warning" title="Chưa tải được lịch hẹn kế tiếp" message={readMessage(next.error)} actionLabel="Thử lại" onAction={() => void next.reload()} style={[styles.gutter, styles.notice]} />
          : next.phase === 'SUSPENDED' && auth.phase !== 'GUEST' ? <Notice tone={auth.phase === 'RECOVERY' ? 'warning' : 'info'} title={auth.phase === 'RECOVERY' ? 'Chưa thể xác minh phiên đăng nhập' : undefined}
            message={auth.phase === 'RECOVERY' ? auth.error || 'Vui lòng xác minh lại phiên để xem lịch hẹn.' : 'Đang xác minh phiên đăng nhập để xem lịch hẹn.'}
            actionLabel={auth.canRetry ? 'Thử lại phiên' : undefined} onAction={() => perform(() => { void auth.retryRestore().catch(() => { /* Auth context exposes the recovery error. */ }); })} style={[styles.gutter, styles.notice]} /> : null}
        {nextBooking && !nextBooking.branch.available ? <Notice tone="warning" message="Cơ sở hiện không nhận lịch mới. Lịch hẹn của bạn vẫn được giữ; mở mục Lịch hẹn để xem cập nhật." style={[styles.gutter, styles.notice]} /> : null}
        {categoryFeed.error ? <Notice tone="warning" title="Chưa tải được loại dịch vụ" message={readMessage(categoryFeed.error)} actionLabel="Thử lại" onAction={() => void categoryFeed.reload()} style={[styles.gutter, styles.notice]} /> : null}
        {comboFeed.error ? <Notice tone="warning" title="Chưa tải được gói dịch vụ" message={readMessage(comboFeed.error)} actionLabel="Thử lại" onAction={() => void comboFeed.reload()} style={[styles.gutter, styles.notice]} /> : null}
        {photoError && featured.length ? <Notice tone="warning" title="Một số ảnh chưa tải được" message={readMessage(photoError)} actionLabel="Thử lại ảnh" onAction={() => void photos.reload()} style={[styles.gutter, styles.notice]} /> : null}

          <>
            {categories.length > 0 ? (
              <View style={styles.section}>
                <SectionHeader title="Khám phá theo nhu cầu" actionLabel={categoryFeed.hasMore ? 'Tìm thêm' : undefined} onAction={() => openSearch()} style={styles.gutter} />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rail}>
                  {categories.map((item) => {
                    const label = item.label + (item.businessName ? ` · ${item.businessName}` : '');
                    const artwork = categoryArt(item.label);
                    const look = families[familyOf(item.label)];
                    return (
                      <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={`Tìm ${label}`} onPress={() => openSearch(undefined, item.id)} style={({ pressed }) => [styles.category, { backgroundColor: look.soft }, pressed && styles.pressed]}>
                        {artwork ? (
                          <>
                            <Image source={artwork} style={styles.categoryImage} resizeMode="cover" accessibilityLabel={`Ảnh minh họa ${item.label}`} />
                            <LinearGradient pointerEvents="none" colors={['rgba(48,41,31,0)', 'rgba(48,41,31,0.78)']} style={styles.categoryScrim} />
                            <Text style={styles.categoryNameOnImage} numberOfLines={3}>{label}</Text>
                          </>
                        ) : (
                          <>
                            <ArtCover name={item.label} height={96} />
                            <Text style={[styles.categoryName, { color: look.fg }]} numberOfLines={3}>{label}</Text>
                          </>
                        )}
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            ) : null}
            {categoryFeed.isLoading ? <View accessibilityLabel="Đang tải loại dịch vụ" style={[styles.section, styles.gutter]}><SkeletonBlock height={150} width={124} /></View> : null}

            <View style={styles.section}>
              <SectionHeader title="Cơ sở đang nhận lịch" subtitle="Từ trang dịch vụ hiện tại" actionLabel="Xem tất cả" onAction={() => openSearch()} style={styles.gutter} />
              {firstLoad ? <View accessibilityLiveRegion="polite" accessibilityLabel="Đang tải dịch vụ và cơ sở" style={styles.skeleton}>
                <View style={styles.skeletonRow}><SkeletonBlock height={150} width={124} /><SkeletonBlock height={150} width={124} /><SkeletonBlock height={150} width={124} /></View>
                <SkeletonBlock height={210} />
              </View> : error ? <EmptyState icon="cloud-offline-outline" tone="warning" title="Chưa thể tải thông tin cơ sở" message={readMessage(error)} actionLabel="Thử lại" onAction={() => void catalog.serviceFeed.reload()} /> : featured.length === 0 ? (
                <EmptyState icon="storefront-outline" title="Chưa có cơ sở phù hợp" message="Thử chọn khu vực khác hoặc tìm theo tên dịch vụ." actionLabel="Đổi khu vực" onAction={() => perform(openPicker)} />
              ) : (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rail} snapToInterval={272} decelerationRate="fast">
                  {featured.map((venue) => {
                    const lead = venue.servicesFromSearch[0];
                    const photoState = venue.photo, photo = photoState?.image?.uri;
                    return (
                      <Pressable key={venue.id} accessibilityRole="button" accessibilityLabel={`${venue.name}, ${venue.address}. Xem cơ sở`} onPress={() => perform(() => navigation.navigate('VenueDetail', { venueId: venue.id }))} style={({ pressed }) => [styles.venue, pressed && styles.pressed]}>
                        <View>
                          {photo ? <Image source={{ uri: photo, cache: 'reload' }} style={styles.venueImage} resizeMode="cover" accessibilityLabel={`Ảnh cơ sở ${venue.name}`} onError={photoState ? () => photos.reportFailure(venue.id, photoState) : undefined} /> : <ArtCover name={lead?.categoryName || lead?.displayName || venue.name} monogram={venue.logoText} height={132} />}
                        </View>
                        <View style={styles.venueBody}>
                          <Text style={styles.venueName} numberOfLines={2}>{venue.name}</Text>
                          <View style={styles.row}><Ionicons accessible={false} name="location-outline" size={14} color={colors.secondaryText} /><Text style={styles.venueAddress} numberOfLines={1}>{venue.address}</Text></View>
                          {lead ? <Text style={styles.venueLead} numberOfLines={1}>{lead.displayName} · <Text style={styles.venuePrice}>{lead.priceLabel}</Text></Text> : null}
                        </View>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              )}
            </View>

            <Pressable accessibilityRole="button" accessibilityLabel="Khám phá tất cả dịch vụ" onPress={() => openSearch()} style={({ pressed }) => [styles.banner, pressed && styles.pressed]}>
              <LinearGradient colors={[...gradients.blush]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.bannerFill}>
                <View style={styles.bannerText}>
                  <Text style={styles.bannerEyebrow}>Dành cho bạn</Text>
                  <Text style={styles.bannerTitle}>Một khoảng thời gian cho chính mình</Text>
                  <View style={styles.bannerCta}><Text style={styles.bannerCtaText}>Khám phá dịch vụ</Text><Ionicons accessible={false} name="arrow-forward" size={16} color={colors.onPrimary} /></View>
                </View>
                <Image source={editorial.homeHero} accessible={false} style={styles.bannerImage} resizeMode="cover" />
              </LinearGradient>
            </Pressable>

            {services.length > 0 ? (
              <View style={[styles.section, styles.gutter]}>
                <SectionHeader title="Dịch vụ đang nhận lịch" actionLabel="Tìm thêm" onAction={() => openSearch()} />
                <View style={styles.list}>
                  {services.map(({ service, venue }, index) => (
                    <Pressable key={service.id} accessibilityRole="button" accessibilityLabel={`${service.displayName} tại ${venue.name}, ${service.priceLabel}, ${service.durationMinutes} phút`} onPress={() => perform(() => navigation.navigate('VenueDetail', { venueId: venue.id, serviceId: service.id }))} style={({ pressed }) => [styles.listRow, index < services.length - 1 && styles.listDivider, pressed && styles.pressed]}>
                      <ArtCover name={service.categoryName || service.displayName} height={52} width={52} rounded={radius.md} />
                      <View style={styles.flex}>
                        <Text style={styles.listTitle} numberOfLines={2}>{service.displayName}</Text>
                        <Text style={styles.listMeta} numberOfLines={1}>{venue.name}</Text>
                      </View>
                      <View style={styles.listPriceCol}>
                        <Text style={styles.listPrice}>{service.priceLabel}</Text>
                        <Text style={styles.listMeta}>{service.durationMinutes} phút</Text>
                      </View>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}

            {combos.length > 0 ? (
              <LinearGradient colors={[...gradients.lilac]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.comboBand}>
                <SectionHeader title="Gói dịch vụ tại TP.HCM" subtitle={selectedDistrictId || selectedWardId ? 'Gói của các cơ sở trên toàn TP.HCM' : undefined} style={styles.gutter} />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rail}>
                  {combos.slice(0, 6).map((combo) => <ComboCard key={combo.id} combo={combo} onPress={() => perform(() => navigation.navigate('ComboDetail', { comboId: combo.id }))} />)}
                </ScrollView>
              </LinearGradient>
            ) : null}
            {comboFeed.isLoading ? <View accessibilityLabel="Đang tải gói dịch vụ" style={[styles.section, styles.gutter]}><SkeletonBlock height={196} width={240} /></View> : null}
          </>
      </ScrollView>
      <StatusBarShade visible={shade.shaded} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingBottom: TAB_BAR_CLEARANCE + space.lg },
  gutter: { marginHorizontal: layout.gutter },
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  pressed: { opacity: 0.88 },
  hero: { paddingHorizontal: layout.gutter, paddingBottom: space.xxl, borderBottomLeftRadius: radius.sheet, borderBottomRightRadius: radius.sheet },
  top: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  wordmark: { ...type.h2, ...fw.display, fontSize: 22, color: colors.white },
  location: { minHeight: 40, maxWidth: '58%', flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: space.md, borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.18)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.32)' },
  locationPressed: { backgroundColor: 'rgba(255,255,255,0.3)' },
  locationText: { ...type.secondaryStrong, color: colors.white, flexShrink: 1 },
  hello: { ...type.secondaryStrong, color: colors.accentFill, marginTop: space.md },
  greeting: { ...type.display, color: colors.white, marginTop: space.xs, marginBottom: space.lg, maxWidth: 320 },
  search: { minHeight: 54, borderRadius: radius.pill, backgroundColor: colors.surface, paddingLeft: space.lg, paddingRight: space.xs + 2, flexDirection: 'row', alignItems: 'center', gap: space.md, ...elevation.float },
  searchPressed: { backgroundColor: colors.primaryTint },
  searchText: { ...type.body, color: colors.secondaryText, flex: 1 },
  searchGo: { width: 42, height: 42, borderRadius: 21, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  upcoming: { marginHorizontal: layout.gutter, marginTop: space.lg, borderRadius: radius.lg, backgroundColor: colors.surface, padding: space.md, flexDirection: 'row', alignItems: 'center', gap: space.md, borderWidth: 1, borderColor: colors.border, ...elevation.card },
  upcomingDate: { width: 56, minHeight: 64, borderRadius: radius.md, backgroundColor: colors.secondary, alignItems: 'center', justifyContent: 'center' },
  upcomingDay: { ...type.numeric, fontSize: 22, lineHeight: 28, color: colors.white },
  upcomingMonth: { ...type.caption, color: colors.secondarySoft },
  upcomingEyebrow: { ...type.caption, ...fw.semibold, color: colors.primary },
  upcomingTitle: { ...type.h3 },
  upcomingMeta: { ...type.secondary, marginBottom: space.xs },
  skeleton: { padding: layout.gutter, gap: space.md },
  skeletonRow: { flexDirection: 'row', gap: space.md, overflow: 'hidden' },
  section: { marginTop: layout.sectionGap },
  rail: { paddingHorizontal: layout.gutter, gap: space.md, paddingTop: space.md, paddingBottom: space.xs },
  category: { width: 124, minHeight: 192, borderRadius: radius.lg, overflow: 'hidden', justifyContent: 'flex-end' },
  categoryImage: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' },
  categoryScrim: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '62%' },
  illustration: { position: 'absolute', left: space.sm, top: space.sm, ...type.caption, color: colors.white, backgroundColor: 'rgba(48,41,31,0.6)', borderRadius: radius.sm, paddingHorizontal: space.xs + 2, overflow: 'hidden' },
  categoryNameOnImage: { ...type.secondaryStrong, color: colors.white, padding: space.md },
  categoryName: { ...type.secondaryStrong, padding: space.md, minHeight: 60 },
  notice: { marginTop: space.md },
  venue: { width: 260, borderRadius: radius.lg, backgroundColor: colors.surface, overflow: 'hidden', borderWidth: 1, borderColor: colors.border },
  venueImage: { width: '100%', height: 132, backgroundColor: colors.surfaceMuted },
  venueRating: { position: 'absolute', right: space.sm, top: space.sm, backgroundColor: colors.surface },
  venueBody: { padding: space.md, gap: space.xs },
  venueName: { ...type.h3, minHeight: 48 },
  venueAddress: { ...type.secondary, flex: 1 },
  venueLead: { ...type.secondary, color: colors.body, marginTop: 2 },
  venuePrice: { ...fw.bold, color: colors.primary },
  banner: { marginHorizontal: layout.gutter, marginTop: layout.sectionGap, borderRadius: radius.xl, overflow: 'hidden' },
  bannerFill: { flexDirection: 'row', alignItems: 'stretch', minHeight: 156 },
  bannerText: { flex: 1, padding: space.lg, justifyContent: 'center', gap: space.sm },
  bannerEyebrow: { ...type.overline, color: colors.accent },
  bannerTitle: { ...type.h2, ...fw.display, fontSize: 21, lineHeight: 28 },
  bannerCta: { alignSelf: 'flex-start', minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: space.xs + 2, backgroundColor: colors.primary, borderRadius: radius.pill, paddingHorizontal: space.lg },
  bannerCtaText: { ...type.secondaryStrong, color: colors.onPrimary },
  bannerImage: { width: 128, height: '100%', minHeight: 156 },
  list: { marginTop: space.md, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  listRow: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md },
  listDivider: { borderBottomWidth: 1, borderBottomColor: colors.divider },
  listTitle: { ...type.bodyStrong },
  listMeta: { ...type.caption },
  listPriceCol: { alignItems: 'flex-end', maxWidth: '38%' },
  listPrice: { ...type.price, color: colors.primary },
  comboBand: { marginTop: layout.sectionGap, paddingTop: space.xl, paddingBottom: space.xl },
});
