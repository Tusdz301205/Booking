import React from 'react';
import { Text } from 'react-native';
import type { DetailPageSnapshot } from '../context/detailPages';
import type { CatalogFeedError } from '../utils/catalogFeed';
import { AppButton, LoadingState, Notice } from '../ui';
import { discoveryStyles as styles } from './discoveryStyles';

type Feed = DetailPageSnapshot<unknown> & Readonly<{ isLoading: boolean; reload: () => Promise<void>; loadMore: () => Promise<void> }>;
type Props = { feed: Feed; loadingLabel: string; emptyLabel: string; errorLabel: string; moreLabel: string; onConflict: () => void };
export const detailErrorMessage = (error: CatalogFeedError | null) => error ? error.message + (error.retryAt != null && error.retryAt > Date.now()
  ? ` Vui lòng chờ khoảng ${Math.ceil((error.retryAt - Date.now()) / 1000)} giây trước khi thử lại.` : '') : undefined;

export default function DetailPageStatus({ feed, loadingLabel, emptyLabel, errorLabel, moreLabel, onConflict }: Props) {
  return <>
    {feed.isLoading ? <LoadingState message={loadingLabel} /> : feed.error ? <Notice tone="warning" title={errorLabel} message={detailErrorMessage(feed.error)} actionLabel="Thử lại" onAction={feed.error.status === 409 ? onConflict : feed.reload} />
      : feed.phase === 'READY' && !feed.items.length ? <Text style={styles.meta}>{emptyLabel}</Text> : null}
    {feed.isLoadingMore ? <LoadingState message={loadingLabel} /> : feed.moreError ? <Notice tone="warning" title="Chưa tải được trang tiếp" message={detailErrorMessage(feed.moreError)} actionLabel="Thử lại" onAction={feed.moreError.status === 409 ? onConflict : feed.loadMore} />
      : feed.hasMore ? <AppButton variant="outline" label={moreLabel} onPress={feed.loadMore} /> : null}
  </>;
}
