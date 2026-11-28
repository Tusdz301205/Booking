import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Image, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import type { PublicGalleryImage } from '../../types/media';
import { publicThumbnailUri } from '../../utils/publicMedia';
import { radius, space, type } from '../../theme';

interface Props {
  slides: readonly PublicGalleryImage[];
  failed?: readonly PublicGalleryImage[];
  onImageError: (image: PublicGalleryImage) => void;
  enabled?: boolean;
  height?: number;
  style?: ViewStyle;
  imageBorderRadius?: number;
  label?: string;
}

/** Swipe-only gallery: no auto-advance, so motion is always user initiated. */
export default function BannerCarousel({ slides, failed = [], onImageError, enabled = true, height = 240, style, imageBorderRadius = 0, label = 'Ảnh' }: Props) {
  const [width, setWidth] = useState(0), [selected, setSelected] = useState<PublicGalleryImage>();
  const list = useRef<FlatList<PublicGalleryImage>>(null);
  const active = Math.max(0, selected ? slides.indexOf(selected) : 0);
  const scope = useMemo(() => ({ active: false }), [slides, enabled, width]);
  useEffect(() => { scope.active = enabled; return () => { scope.active = false; }; }, [scope, enabled]);
  useEffect(() => { if (enabled && width > 0) list.current?.scrollToOffset({ offset: active * width, animated: false }); }, [slides, enabled, width]);
  const onLayout = (event: LayoutChangeEvent) => {
    const next = event.nativeEvent.layout.width;
    if (scope.active && Number.isFinite(next) && next > 0 && next !== width) setWidth(next);
  };
  const onScrollEnd = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const offset = event.nativeEvent.contentOffset.x;
    if (scope.active && width > 0 && Number.isFinite(offset) && slides.length) setSelected(slides[Math.max(0, Math.min(slides.length - 1, Math.round(offset / width)))]);
  };
  return (
    <View style={[{ height }, style]} onLayout={onLayout}>
      {enabled && width > 0 ? (
        <FlatList
          ref={list}
          data={slides}
          keyExtractor={(item) => item.id}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={onScrollEnd}
          renderItem={({ item, index }) => failed.includes(item)
            ? <View style={{ width, height, borderRadius: imageBorderRadius }}><Text>Ảnh chưa tải được.</Text></View>
            : <Image source={{ uri: publicThumbnailUri(item.mediaId, item.contentUrl) }} accessibilityLabel={`${label} ${index + 1}/${slides.length}`} style={{ width, height, borderRadius: imageBorderRadius }} resizeMode="cover" onError={() => { if (scope.active && slides.includes(item)) onImageError(item); }} />}
        />
      ) : null}
      {enabled && slides.length > 1 ? <View style={styles.counter}><Text style={styles.counterText}>{active + 1}/{slides.length}</Text></View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  counter: { position: 'absolute', right: space.md, bottom: space.xxxl + space.xs, backgroundColor: 'rgba(48,41,31,0.72)', borderRadius: radius.pill, paddingHorizontal: space.sm + 2, paddingVertical: 3 },
  counterText: { ...type.caption, color: '#FFFFFF', fontVariant: ['tabular-nums'] },
});
