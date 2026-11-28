import ReviewPhotoGallery from './ReviewPhotoGallery';
import React, { useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { publicReviewsApi } from '../api/publicReviews';
import { useDiscoveryResource } from '../hooks/useDiscoveryResource';
import type { PublicReviewKind } from '../types/publicReviews';
import { AppButton, EmptyState, LoadingState, RatingPill } from '../ui';
import { discoveryStyles as styles } from './discoveryStyles';

type Props = { kind: PublicReviewKind; id: string; rating?: number; enabled?: boolean };
const dateLabel = (iso: string) => { const date = new Date(Date.parse(iso) + 7 * 3600000); return `${date.getUTCDate()}/${date.getUTCMonth() + 1}/${date.getUTCFullYear()}`; };

export default function DiscoveryReviews({ kind, id, rating, enabled = true }: Props) {
  const key = JSON.stringify([kind, id, rating]);
  const [cursor, setCursor] = useState({ key, page: 1 });
  const page = cursor.key === key ? cursor.page : 1;
  useEffect(() => { setCursor(current => current.key === key ? current : { key, page: 1 }); }, [key]);
  const fetcher = useMemo(() => (options: Readonly<{ signal: AbortSignal }>) => publicReviewsApi.list(kind, id, { page, limit: 20, ...(rating === undefined ? {} : { rating }) }, options), [kind, id, rating, page]);
  const { data, loading, error, reload } = useDiscoveryResource(fetcher, enabled);
  const scope = useMemo(() => ({ active: false }), [fetcher, enabled, data]);
  useEffect(() => { scope.active = enabled; return () => { scope.active = false; }; }, [scope, enabled]);
  const move = (next: number) => {
    if (!scope.active || loading || next < 1 || next > 100000 || (next > page && (!data || page * data.limit >= data.total))) return;
    setCursor({ key, page: next });
  };
  const message = error ? error.message + (error.retryAt != null && error.retryAt > Date.now() ? ` Vui lòng chờ khoảng ${Math.ceil((error.retryAt - Date.now()) / 1000)} giây trước khi thử lại.` : '') : undefined;
  if (!enabled) return null;
  return <View style={styles.section}>
    <Text accessibilityRole="header" style={styles.heading}>{kind === 'business' ? 'Đánh giá toàn salon' : 'Đánh giá'}</Text>
    {loading ? <LoadingState message="Đang tải đánh giá…" /> : error ? <EmptyState title="Chưa tải được đánh giá" message={message} actionLabel="Thử lại" onAction={reload} /> : data ? <>
      {data.metrics.overallRatingAverage !== null ? <><Text style={styles.meta}>Điểm đánh giá lịch hẹn</Text><RatingPill value={data.metrics.overallRatingAverage} count={data.metrics.reviewCount} /></> : null}
      {data.metrics.unitRatingAverage !== null ? <><Text style={styles.meta}>Điểm lượt dịch vụ được chấm</Text><RatingPill value={data.metrics.unitRatingAverage} count={data.metrics.ratedUnitCount} /></> : null}
      {!data.items.length ? data.total === 0 ? <Text style={styles.meta}>Chưa có đánh giá.</Text> : <EmptyState title="Trang này không còn đánh giá" message="Danh sách đã thay đổi. Hãy xem lại từ trang đầu." actionLabel="Về trang đầu" onAction={() => move(1)} /> : <>
        {data.total > data.items.length ? <Text style={styles.meta}>Hiển thị {(data.page - 1) * data.limit + 1}–{(data.page - 1) * data.limit + data.items.length} / {data.total} đánh giá lịch hẹn.</Text> : null}
        {data.items.map(review => <View key={review.id} style={styles.card}>
          <Text style={styles.strong}>{review.customerName}</Text>
          <RatingPill value={review.rating} />
          <Text style={styles.meta}>{dateLabel(review.createdAt)}</Text>
          {review.comment ? <Text style={styles.body}>{review.comment}</Text> : null}
          <ReviewPhotoGallery photos={review.photos} publicAccess />
          {review.itemRatings.map(unit => <View key={`${unit.service.selectionOrder}:${unit.service.unitOrdinal}`} style={styles.section}>
            {unit.service.comboNameSnapshot ? <Text style={styles.meta}>{unit.service.comboNameSnapshot}</Text> : null}
            <Text style={styles.meta}>{unit.service.serviceNameSnapshot}{unit.service.variantNameSnapshot ? ` · ${unit.service.variantNameSnapshot}` : ''} · Lượt {unit.service.unitOrdinal + 1}</Text>
            <Text style={styles.meta}>{unit.staff.name}</Text>
            <RatingPill value={unit.rating} />
            {unit.comment ? <Text style={styles.body}>{unit.comment}</Text> : null}
          </View>)}
        </View>)}
      </>}
    </> : null}
    {page > 1 || data && data.total > data.limit ? <View style={styles.row}>
      <AppButton style={styles.flex} variant="outline" label="Đánh giá trước" disabled={loading || page <= 1} onPress={() => move(page - 1)} />
      <AppButton style={styles.flex} variant="outline" label="Đánh giá sau" disabled={loading || !data || page >= 100000 || data.page * data.limit >= data.total} onPress={() => move(page + 1)} />
    </View> : null}
  </View>;
}
