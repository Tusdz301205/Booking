import React, { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { OwnReviewPhoto } from '../types/ownReviews';
import { getApiSession } from '../api/client';
import { publicMediaUri, publicThumbnailUri } from '../utils/publicMedia';
import { reviewPhotoUri } from '../utils/reviewPhotoContent';
import { colors, radius, space, type } from '../theme';
import { SheetModal } from '../ui';

export default function ReviewPhotoGallery({ photos, publicAccess = false }: { photos: readonly OwnReviewPhoto[]; publicAccess?: boolean }) {
  const [selected, setSelected] = useState<{ photos: typeof photos; id: string } | null>(null);
  const active = selected?.photos === photos ? photos.find(photo => photo.id === selected.id) : undefined;
  const source = (photo: OwnReviewPhoto) => publicAccess ? { uri: publicMediaUri(photo.mediaId, photo.contentUrl) } : { uri: reviewPhotoUri(photo.mediaId, photo.contentUrl), headers: { Authorization: `Bearer ${getApiSession()?.accessToken ?? ''}` } };
  return photos.length ? <View style={styles.section}><Text style={styles.label}>Ảnh đánh giá · {photos.length}</Text><ScrollView horizontal contentContainerStyle={styles.row}>
    {photos.map((photo, index) => <Pressable key={photo.id} accessibilityRole="button" accessibilityLabel={`Xem ảnh đánh giá ${index + 1}`} onPress={() => setSelected({ photos, id: photo.id })}><Image source={publicAccess?{uri:publicThumbnailUri(photo.mediaId,photo.contentUrl,320)}:source(photo)} style={styles.image} /></Pressable>)}
  </ScrollView><SheetModal visible={Boolean(active)} title="Ảnh đánh giá" onClose={() => setSelected(null)}>{active ? <Image source={source(active)} resizeMode="contain" style={styles.preview} /> : null}</SheetModal></View> : null;
}
const styles = StyleSheet.create({ section: { gap: space.sm }, label: { ...type.secondaryStrong }, row: { gap: space.sm }, image: { width: 90, height: 90, borderRadius: radius.md, backgroundColor: colors.surfaceMuted }, preview: { width: '100%', height: 380 } });
