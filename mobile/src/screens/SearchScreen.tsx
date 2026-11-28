import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { CompositeScreenProps } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useBranchFeed, useCategoryFeed, useSearchFeed } from '../hooks/useCatalogFeed';
import { useExpertSearch } from '../hooks/useExpertSearch';
import FavoriteButton from '../components/FavoriteButton';
import { useDistrict } from '../context/DistrictContext';
import { categoryArt } from '../components/categoryArt';
import { colors, layout, radius, space, type, fw } from '../theme';
import { formatCatalogPrice } from '../utils/catalogPrice';
import { areaLabel, branchArea } from '../utils/catalogLocation';
import { groupSearchRows } from '../mappers/catalog';
import { AppButton, ArtCover, Avatar, Chip, EmptyState, FamilyTag, IconButton, Segmented, SheetModal } from '../ui';
import type { SearchTabParamList } from '../navigation/customerTypes';
import type { AuthStackParamList } from '../navigation/authTypes';
import type { CatalogServiceRow } from '../types/catalogView';
import type { CatalogFeedError } from '../utils/catalogFeed';

type Props = CompositeScreenProps<BottomTabScreenProps<SearchTabParamList, 'TimKiem'>, NativeStackScreenProps<AuthStackParamList>>;
type Sort = 'price-asc' | 'price-desc' | undefined;

const SORTS: { label: string; value: Sort }[] = [
  { label: 'Tên dịch vụ', value: undefined },
  { label: 'Giá thấp trước', value: 'price-asc' },
  { label: 'Giá cao trước', value: 'price-desc' },
];
const PRICES: { label: string; value: string | undefined }[] = [{ label: 'Mọi mức giá', value: undefined }, { label: 'Tối đa 500.000 đ', value: '500000' }, { label: 'Tối đa 1.000.000 đ', value: '1000000' }];
const errorMessage = (error: CatalogFeedError | null) => error ? error.message + (error.retryAt != null && error.retryAt > Date.now()
  ? ` Vui lòng chờ khoảng ${Math.ceil((error.retryAt - Date.now()) / 1000)} giây trước khi thử lại.` : '') : undefined;

export default function SearchScreen({ navigation, route }: Props) {
  const [query, setQuery] = useState(route.params?.initialQuery ?? '');
  const [categoryId, setCategoryId] = useState<string | undefined>(route.params?.categoryId);
  const [sort, setSort] = useState<Sort>();
  const [maxPrice, setMaxPrice] = useState<string | undefined>();
  const [categoryQuery, setCategoryQuery] = useState('');
  const categories = useCategoryFeed({ ...(categoryQuery.trim() ? { search: categoryQuery.trim() } : {}), limit: 20 });
  const [filterOpen, setFilterOpen] = useState(false);
  const [resultTab, setResultTab] = useState<'services' | 'venues' | 'experts'>('services');
  const showExperts = resultTab === 'experts';
  const showVenues = resultTab === 'venues';
  const [autoFocus] = useState(() => !route.params?.initialQuery && !route.params?.categoryId);
  const { selectedDistrict: legacyLabel, selectedLocationLabel, selectedDistrictId, selectedWardId, openPicker, selectDistrict } = useDistrict();
  useEffect(() => {
    if (route.params?.initialQuery === undefined && route.params?.categoryId === undefined) return;
    setQuery(route.params.initialQuery || '');
    setCategoryId(route.params.categoryId);
    navigation.setParams({ initialQuery: undefined, categoryId: undefined });
  }, [navigation, route.params?.initialQuery, route.params?.categoryId]);
  const selectedDistrict = selectedLocationLabel ?? legacyLabel, location = selectedDistrictId || selectedWardId;
  const areaFilter = { ...(selectedDistrictId ? { districtId: selectedDistrictId } : {}), ...(selectedWardId ? { wardId: selectedWardId } : {}) };
  const filters = { ...(query.trim() ? { search: query.trim() } : {}), ...areaFilter,
    ...(categoryId ? { categoryId } : {}), ...(maxPrice !== undefined ? { maxPrice } : {}), sort: sort ?? 'name' as const, limit: 20 };
  const services = useSearchFeed(filters);
  const branches = useBranchFeed({ ...(query.trim() ? { search: query.trim() } : {}), ...areaFilter, ...(categoryId ? { categoryId } : {}), limit: 20 });
  const venueBranches = useMemo(() => branches.items.map(({ business, ...branch }) => ({ business, branch })), [branches.items]);
  const { items: rows, isLoading, error, hasMore, isLoadingMore, loadMore, reload } = services;
  const venues = useMemo(() => groupSearchRows(rows), [rows]);
  const expertFeed = useExpertSearch(venues, showExperts && services.phase === 'READY');
  const { experts } = expertFeed;
  const expertsLoading = isLoading || expertFeed.isLoading;
  const expertError = error ?? expertFeed.error;
  const openService = (serviceId: string) => navigation.navigate('DiaDiem', { screen: 'ServiceDetail', params: { serviceId } });
  const clear = () => { setQuery(''); setCategoryId(undefined); setSort(undefined); setMaxPrice(undefined); selectDistrict(null); };
  const filterCount = [sort, maxPrice, categoryId].filter((value) => value !== undefined).length;
  const selectedCategory = categories.items.find((item) => item.id === categoryId);
  const categoryName = selectedCategory ? selectedCategory.name + (selectedCategory.businessName ? ` · ${selectedCategory.businessName}` : '') : 'Loại dịch vụ đã chọn';
  const active: { key: string; label: string; remove: () => void }[] = [
    ...(location ? [{ key: 'location', label: selectedDistrict, remove: () => selectDistrict(null) }] : []),
    ...(categoryId ? [{ key: 'category', label: categoryName, remove: () => setCategoryId(undefined) }] : []),
    ...(sort ? [{ key: 'sort', label: SORTS.find((item) => item.value === sort)?.label ?? 'Sắp xếp', remove: () => setSort(undefined) }] : []),
    ...(maxPrice !== undefined ? [{ key: 'price', label: `Tối đa ${formatCatalogPrice(maxPrice)}`, remove: () => setMaxPrice(undefined) }] : []),
  ];

  const serviceCard = ({ item }: { item: CatalogServiceRow }) => {
    const illustration = categoryArt(item.displayName) || categoryArt(item.categoryName || '');
    return (
      <View style={styles.result}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${item.displayName} tại ${item.branchName}, ${item.priceLabel}, ${item.durationMinutes} phút. Xem chi tiết dịch vụ`} onPress={() => openService(item.id)} style={({ pressed }) => [styles.resultMain, pressed && styles.pressed]}>
          <View style={styles.thumb}>
            {illustration ? <><Image source={illustration} style={styles.thumbImage} resizeMode="cover" accessibilityLabel={`Ảnh minh họa ${item.categoryName || item.displayName}`} /></> : <ArtCover name={item.categoryName || item.displayName} height={88} />}
          </View>
          <View style={styles.resultBody}>
            {item.categoryName ? <FamilyTag name={item.categoryName} label={item.categoryName} /> : null}
            <Text style={styles.resultName} numberOfLines={2}>{item.displayName}</Text>
            <Text style={styles.meta} numberOfLines={1}>{item.branchName} · {areaLabel(item)}</Text>
            {/* Two units that wrap as wholes at large font sizes, never mid-number. */}
            <View style={styles.priceRow}>
              <Text style={styles.price}>{item.priceLabel}</Text>
              <View style={styles.durationWrap}><Ionicons accessible={false} name="time-outline" size={14} color={colors.secondaryText} /><Text style={styles.duration}>{item.durationMinutes} phút</Text></View>
            </View>
          </View>
        </Pressable>
        <FavoriteButton serviceId={item.id} name={item.displayName} onLoginRequired={() => navigation.navigate('Login', { returnTo: 'previous' })} style={styles.save} />
      </View>
    );
  };

  const header = (
    <View>
      <Text style={styles.count} accessibilityLiveRegion="polite">{showVenues ? branches.isLoading ? 'Đang tìm cơ sở…' : branches.error ? 'Chưa tải được cơ sở' : `${venueBranches.length}${branches.hasMore ? '+' : ''} cơ sở phù hợp` : showExperts ? expertsLoading ? 'Đang tìm chuyên viên…' : expertError ? 'Chưa tải được chuyên viên' : `${experts.length}${expertFeed.hasMore ? '+' : ''} chuyên viên trong kết quả hiện tại` : isLoading ? 'Đang tìm dịch vụ…' : error ? 'Chưa tải được dịch vụ' : `${rows.length}${hasMore ? '+' : ''} dịch vụ phù hợp`}</Text>
      {showExperts ? <Text style={styles.hint}>Chuyên viên phù hợp dịch vụ khớp đầu tiên của tối đa 8 cơ sở đầu tiên trong kết quả.</Text> : null}
    </View>
  );

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <Text accessibilityRole="header" style={styles.title}>Tìm kiếm</Text>
      <View style={styles.search}>
        <Ionicons accessible={false} name="search" size={20} color={colors.primary} />
        <TextInput accessibilityLabel="Tìm dịch vụ hoặc cơ sở" autoFocus={autoFocus} placeholder="Dịch vụ hoặc cơ sở" placeholderTextColor={colors.disabledText} style={styles.input} value={query} onChangeText={(value) => { setQuery(value); setCategoryId(undefined); }} returnKeyType="search" />
        {query ? <IconButton icon="close-circle" label="Xóa từ khóa" color={colors.secondaryText} onPress={() => { setQuery(''); setCategoryId(undefined); }} /> : null}
      </View>
      <View><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} style={styles.chipScroll}>
        <Chip icon="location-outline" label={location ? selectedDistrict : 'Khu vực'} selected={Boolean(location)} accessibilityLabel={`Khu vực: ${selectedDistrict}. Đổi khu vực`} onPress={openPicker} />
        <Chip icon="options-outline" label={filterCount ? `Bộ lọc · ${filterCount}` : 'Bộ lọc & sắp xếp'} selected={filterCount > 0} onPress={() => setFilterOpen(true)} />
        {active.filter((item) => item.key !== 'location').map((item) => <Chip key={item.key} label={item.label} selected onRemove={item.remove} onPress={() => setFilterOpen(true)} />)}
        {active.length || query ? <Chip label="Xóa tất cả" onPress={clear} /> : null}
      </ScrollView></View>
      <Segmented style={styles.segment} value={resultTab} onChange={(key) => setResultTab(key as typeof resultTab)} options={[{ key: 'services', label: 'Dịch vụ' }, { key: 'venues', label: 'Cơ sở' }, { key: 'experts', label: 'Chuyên viên' }]} />

      {showVenues ? (
        <FlatList
          data={!branches.isLoading && !branches.error ? venueBranches : []}
          keyExtractor={(item) => item.branch.id}
          contentContainerStyle={styles.list}
          ListHeaderComponent={header}
          renderItem={({ item }) => <Pressable accessibilityRole="button" accessibilityLabel={`${item.branch.name}, ${item.branch.address}. Xem cơ sở`} onPress={() => navigation.navigate('DiaDiem', { screen: 'VenueDetail', params: { venueId: item.branch.id } })} style={({ pressed }) => [styles.expert, pressed && styles.pressed]}>
            <Avatar name={item.branch.name} size={56} familyName={item.branch.name} />
            <View style={styles.flex}><Text style={styles.resultName}>{item.branch.name}</Text><Text style={styles.meta}>{item.business.name} · {areaLabel(branchArea(item.branch))}</Text><Text style={styles.meta} numberOfLines={2}>{item.branch.address}</Text></View>
            <Ionicons accessible={false} name="chevron-forward" size={18} color={colors.secondaryText} />
          </Pressable>}
          ListFooterComponent={branches.isLoadingMore ? <ActivityIndicator color={colors.primary} style={styles.loader} /> : branches.moreError ? <EmptyState icon="cloud-offline-outline" title="Chưa tải được trang tiếp" message={errorMessage(branches.moreError)} actionLabel="Thử lại" onAction={branches.moreError.status === 409 ? branches.reload : branches.loadMore} /> : branches.hasMore ? <AppButton variant="outline" label="Xem thêm cơ sở" onPress={branches.loadMore} /> : null}
          ListEmptyComponent={branches.isLoading ? <ActivityIndicator color={colors.primary} style={styles.loader} /> : branches.error ? <EmptyState icon="cloud-offline-outline" title="Chưa tải được cơ sở" message={errorMessage(branches.error)} actionLabel="Thử lại" onAction={branches.reload} /> : <EmptyState icon="storefront-outline" title="Chưa thấy cơ sở phù hợp" message="Thử tên cơ sở khác hoặc mở rộng khu vực." actionLabel="Xóa bộ lọc" onAction={clear} />}
        />
      ) : showExperts ? (
        <FlatList
          data={experts}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          ListHeaderComponent={header}
          renderItem={({ item }) => (
            <Pressable accessibilityRole="button" accessibilityLabel={`${item.name}, Chuyên viên tại ${item.venue.name}. Xem chi tiết chuyên viên`} onPress={() => navigation.navigate('DiaDiem', { screen: 'StaffDetail', params: { staffId: item.id } })} style={({ pressed }) => [styles.expert, pressed && styles.pressed]}>
              <Avatar name={item.name} size={56} familyName={item.name} />
              <View style={styles.flex}>
                <Text style={styles.resultName}>{item.name}</Text>
                <Text style={styles.meta}>Chuyên viên</Text>
                <Text style={styles.expertVenue}>{item.venue.name}</Text>
              </View>
              <Ionicons accessible={false} name="chevron-forward" size={18} color={colors.secondaryText} />
            </Pressable>
          )}
          ListFooterComponent={expertFeed.isLoadingMore || isLoadingMore ? <ActivityIndicator color={colors.primary} style={styles.loader} /> : expertFeed.moreError ? <EmptyState icon="cloud-offline-outline" title="Chưa tải được trang tiếp" message={errorMessage(expertFeed.moreError)} actionLabel="Thử lại" onAction={expertFeed.moreError.status === 409 ? expertFeed.reload : expertFeed.loadMore} /> : expertFeed.hasMore ? <AppButton variant="outline" label="Xem thêm chuyên viên" onPress={expertFeed.loadMore} /> : services.moreError ? <EmptyState icon="cloud-offline-outline" title="Chưa tải được trang dịch vụ tiếp" message={errorMessage(services.moreError)} actionLabel="Thử lại" onAction={services.moreError.status === 409 ? reload : loadMore} /> : hasMore && venues.length < 8 ? <AppButton variant="outline" label="Xem thêm dịch vụ để tìm chuyên viên" onPress={loadMore} /> : null}
          ListEmptyComponent={expertsLoading ? <ActivityIndicator color={colors.primary} style={styles.loader} /> : <EmptyState icon={expertError ? 'cloud-offline-outline' : 'people-outline'} title={expertError ? 'Không tải được chuyên viên' : 'Chưa có chuyên viên phù hợp'} message={errorMessage(expertError) || 'Thử tìm dịch vụ hoặc khu vực khác.'} actionLabel={expertError ? 'Thử lại' : undefined} onAction={error ? reload : expertFeed.reload} />}
        />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          ListHeaderComponent={header}
          renderItem={serviceCard}
          ListFooterComponent={isLoadingMore ? <ActivityIndicator color={colors.primary} style={styles.loader} /> : services.moreError ? <EmptyState icon="cloud-offline-outline" title="Chưa tải được trang tiếp" message={errorMessage(services.moreError)} actionLabel="Thử lại" onAction={services.moreError.status === 409 ? reload : loadMore} /> : hasMore ? <AppButton variant="outline" label="Xem thêm dịch vụ" onPress={loadMore} /> : null}
          ListEmptyComponent={isLoading ? <ActivityIndicator color={colors.primary} style={styles.loader} /> : error
            ? <EmptyState icon="cloud-offline-outline" title="Chưa thể tải kết quả" message={errorMessage(error)} actionLabel="Thử lại" onAction={reload} />
            : <EmptyState icon="search-outline" title="Chưa thấy dịch vụ phù hợp" message="Thử từ khóa khác hoặc mở rộng khu vực." actionLabel={active.length || query ? 'Xóa bộ lọc' : undefined} onAction={clear} />}
        />
      )}

      <SheetModal visible={filterOpen} title="Bộ lọc & sắp xếp" onClose={() => setFilterOpen(false)} footer={<AppButton label="Xem kết quả" onPress={() => setFilterOpen(false)} />}>
        <FilterGroup title="Sắp xếp">{SORTS.map((option) => <Chip key={option.label} role="radio" label={option.label} selected={sort === option.value} onPress={() => setSort(option.value)} />)}</FilterGroup>
        <TextInput accessibilityLabel="Tìm loại dịch vụ" placeholder="Tìm loại dịch vụ" placeholderTextColor={colors.disabledText} style={styles.input} value={categoryQuery} onChangeText={setCategoryQuery} />
        <FilterGroup title="Loại dịch vụ"><Chip role="radio" label="Tất cả dịch vụ" selected={!categoryId} onPress={() => setCategoryId(undefined)} />{categories.items.map((category) => <Chip key={category.id} role="radio" label={category.name + (category.businessName ? ` · ${category.businessName}` : '')} selected={categoryId === category.id} onPress={() => setCategoryId(category.id)} />)}</FilterGroup>
        {categories.isLoading || categories.isLoadingMore ? <ActivityIndicator color={colors.primary} style={styles.loader} /> : categories.error || categories.moreError ? <EmptyState icon="cloud-offline-outline" title="Chưa tải được loại dịch vụ" message={errorMessage(categories.error ?? categories.moreError)} actionLabel="Thử lại" onAction={categories.error || categories.moreError?.status === 409 ? categories.reload : categories.loadMore} /> : categories.hasMore ? <AppButton variant="outline" label="Xem thêm loại dịch vụ" onPress={categories.loadMore} /> : !categories.items.length ? <Text style={styles.meta}>Chưa có loại dịch vụ phù hợp.</Text> : null}
        <FilterGroup title="Giá tối đa">{PRICES.map((option) => <Chip key={option.label} role="radio" label={option.label} selected={maxPrice === option.value} onPress={() => setMaxPrice(option.value)} />)}</FilterGroup>
      </SheetModal>
    </SafeAreaView>
  );
}

function FilterGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return <View style={styles.group}><Text accessibilityRole="header" style={styles.groupTitle}>{title}</Text><View accessibilityRole="radiogroup" style={styles.groupChips}>{children}</View></View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1, minWidth: 0 },
  pressed: { backgroundColor: colors.surfacePressed },
  title: { ...type.h1, marginHorizontal: layout.gutter, marginTop: space.md, marginBottom: space.md },
  search: { marginHorizontal: layout.gutter, minHeight: layout.inputMinHeight, backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.primary, borderRadius: radius.pill, paddingLeft: space.lg, paddingRight: space.xs, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  input: { flex: 1, minWidth: 0, minHeight: 48, ...type.body, color: colors.heading },
  chipScroll: { flexGrow: 0 },
  chips: { paddingHorizontal: layout.gutter, gap: space.sm, paddingVertical: space.md },
  segment: { marginHorizontal: layout.gutter },
  list: { paddingHorizontal: layout.gutter, paddingBottom: space.huge, flexGrow: 1 },
  count: { ...type.secondaryStrong, marginTop: space.lg, marginBottom: space.md },
  hint: { ...type.caption, marginTop: -space.sm, marginBottom: space.md },
  loader: { marginVertical: space.xxl },
  result: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, marginBottom: space.md, overflow: 'hidden' },
  resultMain: { flex: 1, minWidth: 0, flexDirection: 'row', gap: space.md, padding: space.md },
  thumb: { width: 88, height: 88, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  thumbImage: { width: '100%', height: '100%' },
  illustration: { position: 'absolute', left: 0, right: 0, bottom: 0, ...type.caption, color: colors.white, backgroundColor: 'rgba(48,41,31,0.72)', textAlign: 'center' },
  resultBody: { flex: 1, minWidth: 0, gap: 2 },
  resultName: { ...type.h3 },
  meta: { ...type.secondary },
  priceRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.md, rowGap: 2, marginTop: space.xs },
  price: { ...type.price, color: colors.primary },
  durationWrap: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  duration: { ...type.secondary, ...fw.regular },
  save: { marginRight: space.xs },
  expert: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: space.lg, marginBottom: space.md },
  expertVenue: { ...type.secondaryStrong, color: colors.primary, marginTop: space.xs },
  group: { marginBottom: space.xl },
  groupTitle: { ...type.h3, marginBottom: space.sm },
  groupChips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});
