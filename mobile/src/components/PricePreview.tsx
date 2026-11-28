import React from 'react';
import { Text, View } from 'react-native';
import type { PricePreviewInput } from '../types/pricePreview';
import { usePricePreview } from '../hooks/usePricePreview';
import { formatCatalogPrice } from '../utils/catalogPrice';
import { AppButton, LoadingState, Notice } from '../ui';
import { detailErrorMessage } from './DetailPageStatus';
import { discoveryStyles as styles } from './discoveryStyles';

type Props = { input?: PricePreviewInput; proof?: object; enabled?: boolean };
const asOf = (iso: string) => {
  const date = new Date(Date.parse(iso) + 7 * 3600000), two = (n: number) => String(n).padStart(2, '0');
  const ms = date.getUTCMilliseconds();
  return `${two(date.getUTCDate())}/${two(date.getUTCMonth() + 1)}/${date.getUTCFullYear()} ${two(date.getUTCHours())}:${two(date.getUTCMinutes())}:${two(date.getUTCSeconds())}${ms ? '.' + String(ms).padStart(3, '0') : ''} (TP.HCM)`;
};

export default function PricePreview({ input, proof, enabled = true }: Props) {
  const view = usePricePreview(input, proof, enabled);
  if (view.phase === 'SUSPENDED') return null;
  const quote = view.data;
  const programs = quote ? [...new Map(quote.items.filter(item => item.promotionId).map(item => [item.promotionId, item.promotionNameSnapshot])).values()] : [];
  return <View style={styles.card}>
    <Text accessibilityRole="header" style={styles.heading}>Giá dự kiến cho lựa chọn</Text>
    {view.loading ? <LoadingState message="Đang kiểm tra giá và ưu đãi…" /> : view.error ? <Notice tone="warning" title="Chưa xác định được giá dự kiến" message={detailErrorMessage(view.error)} actionLabel="Thử lại giá" onAction={view.reload} /> : quote ? <>
      <Text style={styles.meta}>Tổng giá mua lẻ: {formatCatalogPrice(quote.totalOriginalAmount)}</Text>
      <Text style={styles.meta}>Giảm so với mua lẻ: {formatCatalogPrice(quote.totalDiscountAmount)}</Text>
      <Text style={styles.price}>Dự kiến: {formatCatalogPrice(quote.totalEstimatedAmount)}</Text>
      <Text style={styles.meta}>{quote.durationMinutes} phút</Text>
      {programs.length ? <Text style={styles.body}>Khuyến mãi trong giá dự kiến: {programs.join('; ')}</Text> : null}
      {quote.items.some(item => item.comboId) ? <Text style={styles.meta}>Mức giảm so với mua lẻ có thể bao gồm phần tiết kiệm của combo.</Text> : null}
      <Text style={styles.meta}>Giá tại {asOf(quote.serverNow)}. Giá, ưu đãi và giờ trống được kiểm tra lại khi đặt lịch.</Text>
      <AppButton variant="ghost" label="Cập nhật giá dự kiến" onPress={view.reload} />
    </> : null}
  </View>;
}
