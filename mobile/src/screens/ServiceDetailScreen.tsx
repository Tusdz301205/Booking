import React, { useEffect, useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, Text, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { BrowseStackParamList } from '../navigation/customerTypes';
import type { PublicGalleryImage } from '../types/media';
import { useCatalogDetail } from '../hooks/useCatalogDetail';
import { useDetailPages } from '../hooks/useDetailPages';
import { catalogId } from '../utils/catalogContract';
import { formatCatalogPrice } from '../utils/catalogPrice';
import { publicThumbnailUri } from '../utils/publicMedia';
import { AppButton, Avatar, EmptyState, LoadingState, Notice, ScreenHeader } from '../ui';
import DiscoveryReviews from '../components/DiscoveryReviews';
import BranchPromotions from '../components/BranchPromotions';
import PricePreview from '../components/PricePreview';
import ResultPhotos from '../components/ResultPhotos';
import DetailPageStatus, { detailErrorMessage } from '../components/DetailPageStatus';
import { discoveryStyles as styles } from '../components/discoveryStyles';

type Props = NativeStackScreenProps<BrowseStackParamList, 'ServiceDetail'>;
export default function ServiceDetailScreen({ route, navigation }: Props) {
  const focused = useIsFocused();
  const main = useCatalogDetail('service', route.params.serviceId, focused);
  const primary = main.data?.kind === 'service' ? main.data : undefined;
  const variants = useDetailPages('variants', primary, focused), staff = useDetailPages('staff', primary, focused), gallery = useDetailPages('gallery', primary, focused);
  const intentKey = JSON.stringify([route.params.serviceId, route.params.initialStaffId]);
  const [cleared, setCleared] = useState({ key: intentKey, value: false });
  useEffect(() => { setCleared(current => current.key === intentKey ? current : { key: intentKey, value: false }); }, [intentKey]);
  const hasIntent = route.params.initialStaffId !== undefined && !(cleared.key === intentKey && cleared.value);
  let requestedStaff: string | undefined, invalidStaff = false;
  if (hasIntent) { try { requestedStaff = catalogId(route.params.initialStaffId, 400); } catch { invalidStaff = true; } }
  const chosen = staff.phase === 'READY' && !staff.error && staff.moreError?.status !== 409 ? staff.items.find(person => person.id === requestedStaff) : undefined;
  const unavailable = staff.phase === 'READY' && !staff.hasMore && !staff.error && !staff.moreError && !chosen;
  const [failures, setFailures] = useState<Readonly<{ primary: typeof primary; images: readonly PublicGalleryImage[] }>>({ primary: undefined, images: [] });
  const failed = failures.primary === primary ? failures.images : [];
  const scope = useMemo(() => ({ active: false }), [focused, primary, variants.items, staff.items, staff.error, staff.moreError, gallery.items, intentKey, hasIntent, requestedStaff]);
  useEffect(() => { scope.active = focused; return () => { scope.active = false; }; }, [scope, focused]);
  const run = (action: () => unknown) => { if (scope.active) void action(); };
  const refreshPrimary = () => run(main.reload);
  const imageError = (image: PublicGalleryImage) => run(() => {
    if (!gallery.items.includes(image)) return;
    setFailures(current => {
      const images = current.primary === primary ? current.images.filter(entry => gallery.items.includes(entry)) : [];
      return images.includes(image) ? current : { primary, images: Object.freeze([...images, image]) };
    });
  });
  const book = () => run(() => {
    if (!primary || hasIntent && !chosen) return;
    navigation.navigate('Booking', { branchId: primary.branch.id, serviceIds: [primary.service.id], ...(chosen ? { initialStaffId: chosen.id } : {}) });
  });
  return <View style={styles.screen}>
    <ScreenHeader title="Chi tiết dịch vụ" onBack={() => run(() => navigation.goBack())} />
    <ScrollView contentContainerStyle={styles.content}>
      {main.phase === 'SUSPENDED' ? null : main.loading ? <LoadingState message="Đang tải dịch vụ…" /> : !primary ? <EmptyState title="Chưa mở được dịch vụ" message={detailErrorMessage(main.error) || 'Dịch vụ không còn nhận lịch.'} actionLabel="Thử lại" onAction={main.reload} /> : <>
        <Text accessibilityRole="header" style={styles.title}>{primary.service.name}</Text>
        <Text style={styles.meta}>Giá niêm yết dịch vụ cơ bản</Text>
        <Text style={styles.price}>{formatCatalogPrice(primary.service.price)}</Text>
        <Text style={styles.meta}>{primary.service.durationMinutes} phút</Text>
        <AppButton variant="ghost" label={primary.branch.name} onPress={() => run(() => navigation.navigate('VenueDetail', { venueId: primary.branch.id }))} />
        {gallery.items.length ? <ScrollView horizontal contentContainerStyle={styles.row}>{gallery.items.map(image => failed.includes(image)
          ? <View key={image.id} style={styles.photo}><Text style={styles.meta}>Ảnh chưa tải được.</Text></View>
          : <Image key={image.id} source={{ uri: publicThumbnailUri(image.mediaId, image.contentUrl) }} accessibilityLabel={`Ảnh ${primary.service.name} ${image.sortOrder + 1}`} style={styles.photo} onError={() => imageError(image)} />)}</ScrollView> : null}
        {gallery.items.some(image => failed.includes(image)) ? <Notice tone="warning" title="Một số ảnh chưa tải được" actionLabel="Thử lại ảnh" onAction={() => run(gallery.reload)} /> : null}
        <DetailPageStatus feed={gallery} loadingLabel="Đang tải ảnh…" emptyLabel="Cơ sở chưa công bố ảnh dịch vụ." errorLabel="Chưa tải được ảnh dịch vụ" moreLabel="Xem thêm ảnh" onConflict={refreshPrimary} />
        <Text style={styles.body}>{primary.service.description || 'Cơ sở chưa cập nhật mô tả dịch vụ.'}</Text>
        <View style={styles.section}>
          <Text accessibilityRole="header" style={styles.heading}>Lựa chọn dịch vụ</Text>
          {variants.items.map(variant => <View key={variant.id} style={styles.card}>
            <Text style={styles.strong}>{variant.name}</Text><Text style={styles.price}>{formatCatalogPrice(variant.price)}</Text><Text style={styles.meta}>{variant.durationMinutes} phút</Text>
          </View>)}
          <DetailPageStatus feed={variants} loadingLabel="Đang tải lựa chọn dịch vụ…" emptyLabel="Cơ sở chưa công bố lựa chọn khác." errorLabel="Chưa tải được lựa chọn dịch vụ" moreLabel="Xem thêm lựa chọn" onConflict={refreshPrimary} />
        </View>
        <View style={styles.section}>
          <Text accessibilityRole="header" style={styles.heading}>Chuyên viên thực hiện</Text>
          {staff.items.map(person => <Pressable key={person.id} accessibilityRole="button" accessibilityLabel={`Xem chuyên viên ${person.name}`} style={[styles.card, styles.row]} onPress={() => run(() => navigation.push('StaffDetail', { staffId: person.id }))}>
            <Avatar name={person.name} size={48} /><View style={styles.flex}><Text style={styles.strong}>{person.name}</Text><Text style={styles.meta}>Chuyên viên</Text></View>
          </Pressable>)}
          <DetailPageStatus feed={staff} loadingLabel="Đang tải chuyên viên…" emptyLabel="Chưa có chuyên viên được công bố." errorLabel="Chưa tải được chuyên viên" moreLabel="Xem thêm chuyên viên" onConflict={refreshPrimary} />
        </View>
        {hasIntent && !chosen ? <Notice tone="warning" title={invalidStaff ? 'Chuyên viên đã chọn không hợp lệ' : unavailable ? 'Chuyên viên đã chọn không còn nhận dịch vụ này' : 'Chưa xác minh chuyên viên đã chọn'}
          message={invalidStaff || unavailable ? 'Bạn có thể bỏ lựa chọn để tiếp tục xem giờ phù hợp.' : 'Hãy tải tiếp danh sách chuyên viên hoặc bỏ lựa chọn trước khi tiếp tục.'} /> : null}
        {hasIntent ? <AppButton variant="ghost" label="Bỏ lựa chọn chuyên viên" onPress={() => run(() => setCleared({ key: intentKey, value: true }))} /> : null}
        <AppButton label={chosen ? 'Đặt lịch với chuyên viên đã chọn' : 'Đặt dịch vụ này'} onPress={book} disabled={hasIntent && !chosen} />
        <AppButton variant="outline" label="Chọn nhiều dịch vụ tại cơ sở" onPress={() => run(() => navigation.navigate('VenueDetail', { venueId: primary.branch.id, serviceId: primary.service.id }))} />
        <PricePreview input={{ branchId: primary.branch.id, selections: [{ serviceId: primary.service.id, quantity: 1 }] }} proof={primary} enabled={focused} />
        <BranchPromotions primary={primary} enabled={focused} onService={id => run(() => navigation.push('ServiceDetail', { serviceId: id }))} onCombo={id => run(() => navigation.push('ComboDetail', { comboId: id }))} onRefreshPrimary={refreshPrimary} />
        <DiscoveryReviews kind="service" id={primary.service.id} enabled={focused} />
        <ResultPhotos primary={primary} isCurrent={main.isCurrent} enabled={focused} />
      </>}
    </ScrollView>
  </View>;
}
