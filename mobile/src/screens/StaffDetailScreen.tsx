import React, { useEffect, useMemo, useState } from 'react';
import { Image, ScrollView, Text, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { BrowseStackParamList } from '../navigation/customerTypes';
import type { PublicGalleryImage } from '../types/media';
import { useCatalogDetail } from '../hooks/useCatalogDetail';
import { useDetailPages } from '../hooks/useDetailPages';
import { publicThumbnailUri } from '../utils/publicMedia';
import { AppButton, Avatar, EmptyState, LoadingState, Notice, ScreenHeader } from '../ui';
import DiscoveryReviews from '../components/DiscoveryReviews';
import DetailPageStatus, { detailErrorMessage } from '../components/DetailPageStatus';
import { discoveryStyles as styles } from '../components/discoveryStyles';

type Props = NativeStackScreenProps<BrowseStackParamList, 'StaffDetail'>;
export default function StaffDetailScreen({ route, navigation }: Props) {
  const focused = useIsFocused(), main = useCatalogDetail('staff', route.params.staffId, focused);
  const primary = main.data?.kind === 'staff' ? main.data : undefined;
  const services = useDetailPages('services', primary, focused), gallery = useDetailPages('gallery', primary, focused);
  const conflict = services.error?.status === 409 || services.moreError?.status === 409;
  const [failures, setFailures] = useState<Readonly<{ primary: typeof primary; images: readonly PublicGalleryImage[] }>>({ primary: undefined, images: [] });
  const failed = failures.primary === primary ? failures.images : [];
  const scope = useMemo(() => ({ active: false }), [focused, primary, services.items, services.error, services.moreError, gallery.items]);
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
  return <View style={styles.screen}>
    <ScreenHeader title="Chi tiết chuyên viên" onBack={() => run(() => navigation.goBack())} />
    <ScrollView contentContainerStyle={styles.content}>
      {main.phase === 'SUSPENDED' ? null : main.loading ? <LoadingState message="Đang tải chuyên viên…" /> : !primary ? <EmptyState title="Chưa mở được chuyên viên" message={detailErrorMessage(main.error) || 'Chuyên viên không còn nhận lịch.'} actionLabel="Thử lại" onAction={main.reload} /> : <>
        <Avatar name={primary.staff.name} size={88} />
        <Text accessibilityRole="header" style={styles.title}>{primary.staff.name}</Text>
        <Text style={styles.meta}>Chuyên viên</Text>
        <Text style={styles.body}>{primary.staff.bio || 'Chuyên viên chưa cập nhật giới thiệu.'}</Text>
        <AppButton variant="outline" label={`Xem ${primary.branch.name}`} onPress={() => run(() => navigation.navigate('VenueDetail', { venueId: primary.branch.id }))} />
        {gallery.items.length ? <ScrollView horizontal contentContainerStyle={styles.row}>{gallery.items.map(image => failed.includes(image)
          ? <View key={image.id} style={styles.photo}><Text style={styles.meta}>Ảnh chưa tải được.</Text></View>
          : <Image key={image.id} source={{ uri: publicThumbnailUri(image.mediaId, image.contentUrl) }} accessibilityLabel={`Ảnh ${primary.staff.name} ${image.sortOrder + 1}`} style={styles.photo} onError={() => imageError(image)} />)}</ScrollView> : null}
        {gallery.items.some(image => failed.includes(image)) ? <Notice tone="warning" title="Một số ảnh chưa tải được" actionLabel="Thử lại ảnh" onAction={() => run(gallery.reload)} /> : null}
        <DetailPageStatus feed={gallery} loadingLabel="Đang tải ảnh…" emptyLabel="Chưa có ảnh chuyên viên được công bố." errorLabel="Chưa tải được ảnh chuyên viên" moreLabel="Xem thêm ảnh" onConflict={refreshPrimary} />
        <Text accessibilityRole="header" style={styles.heading}>Dịch vụ nhận lịch</Text>
        {services.items.map(service => <View key={service.id} style={styles.card}>
          <Text style={styles.strong}>{service.name}</Text>
          <Text style={styles.meta}>{service.durationMinutes} phút</Text>
          <AppButton variant="outline" label="Xem dịch vụ và đặt với chuyên viên" disabled={conflict} onPress={() => run(() => {
            if (conflict || service.branchId !== primary.branch.id || !services.items.includes(service)) return;
            navigation.push('ServiceDetail', { serviceId: service.id, initialStaffId: primary.staff.id });
          })} />
        </View>)}
        <DetailPageStatus feed={services} loadingLabel="Đang tải dịch vụ nhận lịch…" emptyLabel="Chưa có dịch vụ nhận lịch." errorLabel="Chưa tải được dịch vụ nhận lịch" moreLabel="Xem thêm dịch vụ" onConflict={refreshPrimary} />
        <DiscoveryReviews kind="staff" id={primary.staff.id} enabled={focused} />
      </>}
    </ScrollView>
  </View>;
}
