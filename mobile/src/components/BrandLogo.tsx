import React from 'react';
import { Image, StyleSheet, View, type ImageSourcePropType, type StyleProp, type ViewStyle } from 'react-native';
import { BRAND } from '../config/brand';

const mark = require('../../assets/brand/glowme-mark.png') as ImageSourcePropType;
const wordmark = require('../../assets/brand/glowme-wordmark.png') as ImageSourcePropType;

export default function BrandLogo({ compact = false, style }: { compact?: boolean; style?: StyleProp<ViewStyle> }) {
  return <View accessible accessibilityRole="image" accessibilityLabel={BRAND.name} style={[styles.brand, style]}>
    <Image accessible={false} source={mark} resizeMode="contain" style={compact ? styles.compactMark : styles.mark} />
    <Image accessible={false} source={wordmark} resizeMode="contain" style={[styles.wordmark, compact && styles.compactWordmark]} />
  </View>;
}
const styles = StyleSheet.create({
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1, minWidth: 0 },
  mark: { width: 36, height: 36 }, compactMark: { width: 28, height: 28 },
  wordmark: { width: 120, height: 34, flexShrink: 1 }, compactWordmark: { width: 96, height: 27 },
});
