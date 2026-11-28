import React, { useMemo, useState } from 'react';
import { Image, ScrollView, Text, View } from 'react-native';
import type { PublicServiceDetail } from '../types/catalogDetail';
import type { PublicResultPhoto } from '../types/media';
import { useResultPhotos } from '../hooks/useResultPhotos';
import { publicThumbnailUri } from '../utils/publicMedia';
import { AppButton, LoadingState, Notice } from '../ui';
import { detailErrorMessage } from './DetailPageStatus';
import { discoveryStyles as styles } from './discoveryStyles';

type Props = Readonly<{
  primary: PublicServiceDetail | undefined;
  isCurrent: (primary: PublicServiceDetail | undefined) => boolean;
  enabled?: boolean;
}>;

export default function ResultPhotos({ primary, isCurrent, enabled = true }: Props) {
  const source = useMemo(() => primary ? { primary, isCurrent } : undefined, [primary, isCurrent]);
  const feed = useResultPhotos(source, enabled);
  const [failures, setFailures] = useState<Readonly<{ primary: typeof primary; photos: readonly PublicResultPhoto[] }>>({ primary: undefined, photos: [] });
  const failed = failures.primary === primary ? failures.photos : [];
  const imageError = (photo: PublicResultPhoto) => {
    if (!feed.isCurrent(photo)) return;
    setFailures(current => {
      const photos = current.primary === primary ? current.photos.filter(item => feed.isCurrent(item)) : [];
      return photos.includes(photo) ? current : { primary, photos: Object.freeze([...photos, photo]) };
    });
  };
  if (feed.phase === 'SUSPENDED') return null;
  const error = feed.error ?? feed.moreError;
  return <View style={styles.section}>
    <Text accessibilityRole="header" style={styles.heading}>Ảnh kết quả</Text>
    {feed.isLoading ? <LoadingState message="Đang tải ảnh kết quả…" /> : error ?
      <Notice tone="warning" title="Chưa tải được ảnh kết quả" message={detailErrorMessage(error)} actionLabel="Thử lại" onAction={feed.reload} /> : <>
        {feed.phase === 'READY' && !feed.items.length ? <Text style={styles.meta}>Chưa có ảnh kết quả được công khai.</Text> : null}
        {feed.items.length ? <ScrollView horizontal contentContainerStyle={styles.row}>
          {feed.items.map(photo => failed.includes(photo) ? <View key={photo.id} style={styles.photo}><Text style={styles.meta}>Ảnh không còn khả dụng.</Text></View>
            : <Image key={photo.id} source={{ uri: publicThumbnailUri(photo.mediaId, photo.contentUrl), cache: 'reload' }} accessibilityLabel={`Ảnh kết quả ${primary?.service.name ?? ''} ${photo.sortOrder + 1}`} style={styles.photo} onError={() => imageError(photo)} />)}
        </ScrollView> : null}
        {feed.items.some(photo => failed.includes(photo)) ? <Notice tone="warning" title="Một số ảnh không còn khả dụng" message="Ảnh có thể đã được ẩn hoặc chưa tải được. Hãy tải lại để cập nhật." actionLabel="Tải lại ảnh kết quả" onAction={feed.reload} /> : null}
        {feed.isLoadingMore ? <LoadingState message="Đang tải thêm ảnh kết quả…" /> : feed.hasMore ? <AppButton variant="outline" label="Xem thêm ảnh kết quả" onPress={feed.loadMore} /> : null}
        <AppButton variant="ghost" label="Cập nhật ảnh kết quả" onPress={feed.reload} />
      </>}
  </View>;
}
