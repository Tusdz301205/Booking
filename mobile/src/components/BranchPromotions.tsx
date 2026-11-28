import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Text, View } from 'react-native';
import { promotionsApi } from '../api/promotions';
import type { PublicComboDetail, PublicServiceDetail, PublicVenueDetail } from '../types/catalogDetail';
import type { PublicPromotion } from '../types/promotions';
import { formatCatalogPrice } from '../utils/catalogPrice';
import { ApiError } from '../utils/requestError';
import { useDiscoveryResource } from '../hooks/useDiscoveryResource';
import { AppButton, EmptyState, LoadingState, Notice } from '../ui';
import { discoveryStyles as styles } from './discoveryStyles';

type Primary = PublicVenueDetail | PublicServiceDetail | PublicComboDetail;
type Props = { primary?: Primary; enabled?: boolean; onService?: (id: string) => void; onCombo?: (id: string) => void; onRefreshPrimary?: () => unknown };
const MAX_TIMER = 2147483647;
const monotonic = () => {
  try { const value = performance.now(); return Number.isFinite(value) && value >= 0 ? value : null; } catch { return null; }
};
const dateLabel = (iso: string) => {
  const date = new Date(Date.parse(iso) + 7 * 3600000), two = (value: number) => String(value).padStart(2, '0'), ms = date.getUTCMilliseconds();
  return `${two(date.getUTCDate())}/${two(date.getUTCMonth() + 1)}/${date.getUTCFullYear()} ${two(date.getUTCHours())}:${two(date.getUTCMinutes())}:${two(date.getUTCSeconds())}${ms ? '.' + String(ms).padStart(3, '0') : ''}`;
};
const percentLabel = (value: string) => { const [whole, fraction = ''] = value.split('.'), tail = fraction.replace(/0+$/, ''); return whole + (tail ? ',' + tail : ''); };

export default function BranchPromotions({ primary, enabled = true, onService, onCombo, onRefreshPrimary }: Props) {
  const native = useRef<{ state: string | null; epoch: number }>({ state: AppState.currentState, epoch: 0 });
  const flights = useRef(new Set<AbortController>());
  const [epoch, setEpoch] = useState(0);
  useEffect(() => {
    let active = true;
    const update = (state: string | null) => {
      if (!active) return;
      native.current = { state, epoch: native.current.epoch + 1 };
      for (const controller of flights.current) controller.abort();
      flights.current.clear();
      setEpoch(native.current.epoch);
    };
    const subscription = AppState.isAvailable === false ? undefined : AppState.addEventListener('change', update);
    if (native.current.state !== AppState.currentState) update(AppState.currentState);
    return () => { active = false; subscription?.remove(); for (const controller of flights.current) controller.abort(); flights.current.clear(); };
  }, []);
  const allowed = Boolean(enabled && primary && native.current.epoch === epoch && native.current.state === 'active' && AppState.currentState === 'active');
  const [cursor, setCursor] = useState({ primary, page: 1 });
  const page = cursor.primary === primary ? cursor.page : 1;
  useEffect(() => { setCursor(current => current.primary === primary ? current : { primary, page: 1 }); }, [primary]);
  const fetcher = useMemo(() => async (options: Readonly<{ signal: AbortSignal }>) => {
    const current = () => native.current.epoch === epoch && native.current.state === 'active' && AppState.currentState === 'active';
    const abandoned = () => new ApiError('Lượt xem khuyến mãi đã thay đổi. Vui lòng tải lại.', 0);
    if (!current() || options.signal.aborted) throw abandoned();
    const requestedAt = monotonic();
    if (!primary || requestedAt === null) throw new ApiError('Chưa xác định được thời gian khuyến mãi. Vui lòng tải lại.', 0);
    const controller = new AbortController(), abort = () => { controller.abort(); flights.current.delete(controller); };
    flights.current.add(controller);
    options.signal.addEventListener('abort', abort, { once: true });
    try {
      const result = await promotionsApi.list(primary, { page, limit: 20 }, { signal: controller.signal });
      if (!current() || options.signal.aborted || controller.signal.aborted) throw abandoned();
      return Object.freeze({ page: result, requestedAt });
    } catch (reason) {
      // Revoke pending reads before React cleanup; obsolete429 cannot block
      // the new foreground page through the consumer's shared cooldown.
      if (!current() || options.signal.aborted || controller.signal.aborted) throw abandoned();
      throw reason;
    } finally { options.signal.removeEventListener('abort', abort); flights.current.delete(controller); }
  }, [primary, page, epoch]);
  const { data, loading, error, reload } = useDiscoveryResource(fetcher, allowed);
  const timing = useMemo(() => ({ last: data?.requestedAt ?? 0, valid: true }), [data]);
  const scope = useMemo(() => ({ active: false }), [fetcher, allowed, data, onService, onCombo, onRefreshPrimary]);
  useEffect(() => { scope.active = allowed; return () => { scope.active = false; }; }, [scope, allowed]);
  const [, setTick] = useState(0);
  const serverTime = () => {
    const now = monotonic();
    if (!data) return null;
    if (now === null || now < timing.last) timing.valid = false;
    if (!timing.valid || now === null) return null;
    timing.last = now;
    return Date.parse(data.page.serverNow) + now - data.requestedAt;
  };
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      const now = serverTime();
      if (!scope.active || !data || now === null) return;
      const ends = data.page.items.map(item => Date.parse(item.endsAt)).filter(end => end > now);
      if (!ends.length) return;
      timer = setTimeout(() => { if (scope.active) { setTick(value => value + 1); arm(); } }, Math.min(MAX_TIMER, Math.max(1, Math.ceil(Math.min(...ends) - now))));
    };
    arm(); return () => { if (timer !== undefined) clearTimeout(timer); };
  }, [scope, data]);
  const currentView = () => scope.active && native.current.epoch === epoch && AppState.currentState === 'active';
  const refresh = () => { if (currentView()) void (error && [404, 409, 502].includes(error.status) && onRefreshPrimary ? onRefreshPrimary() : reload()); };
  const move = (next: number) => {
    if (!currentView() || loading || next < 1 || next > 100000 || next > page && (!data || page * data.page.limit >= data.page.total)) return;
    setCursor({ primary, page: next });
  };
  const visit = (item: PublicPromotion, kind: 'service' | 'combo', id: string) => {
    const now = serverTime();
    if (!currentView() || !data?.page.items.includes(item) || !/[1-9]/.test(item.value)) return;
    if (now === null || Date.parse(item.endsAt) <= now) { setTick(value => value + 1); return; }
    const targets = kind === 'service' ? item.serviceTargets : item.comboTargets;
    if (targets.some(target => target.id === id)) (kind === 'service' ? onService : onCombo)?.(id);
  };
  if (!allowed) return null;
  const now = serverTime(), rows = data && now !== null ? data.page.items.filter(item => Date.parse(item.endsAt) > now && /[1-9]/.test(item.value)) : [];
  const message = error ? error.message + (error.retryAt != null && error.retryAt > Date.now() ? ` Vui lòng chờ khoảng ${Math.ceil((error.retryAt - Date.now()) / 1000)} giây trước khi thử lại.` : '') : undefined;
  return <View style={styles.section}>
    <Text accessibilityRole="header" style={styles.heading}>Khuyến mãi tại cơ sở</Text>
    {loading ? <LoadingState message="Đang tải khuyến mãi…" /> : error ? <EmptyState title="Chưa tải được khuyến mãi" message={message} actionLabel="Thử lại" onAction={refresh} /> : data ? <>
      <Text style={styles.meta}>Chương trình có thể phù hợp; mức giảm thực tế được chọn khi kiểm tra giá.</Text>
      <Text style={styles.meta}>Thông tin lúc {dateLabel(data.page.serverNow)} (TP.HCM).</Text>
      {now === null ? <Notice tone="warning" title="Cần cập nhật thời gian khuyến mãi" actionLabel="Tải lại khuyến mãi" onAction={refresh} /> : data.page.items.some(item => Date.parse(item.endsAt) <= now) ? <Notice tone="info" title="Thời hạn của một số chương trình cần được cập nhật" actionLabel="Tải lại khuyến mãi" onAction={refresh} /> : null}
      {!data.page.items.length ? data.page.total === 0 ? <Text style={styles.meta}>Chưa có khuyến mãi phù hợp.</Text> : <EmptyState title="Trang này không còn chương trình" message="Danh sách đã thay đổi. Hãy xem lại từ trang đầu." actionLabel="Về trang đầu" onAction={() => move(1)} /> : null}
      {data.page.total > data.page.items.length ? <Text style={styles.meta}>Trang {page} · {data.page.total} chương trình tại thời điểm tải.</Text> : null}
      {now !== null && data.page.items.length > 0 && rows.length === 0 && data.page.items.every(item => !/[1-9]/.test(item.value)) ? <Text style={styles.meta}>Chưa có ưu đãi giảm giá trên trang này.</Text> : null}
      {rows.map(item => <View key={item.id} style={styles.card}>
        <Text style={styles.heading}>{item.name}</Text>
        <Text style={styles.price}>{item.type === 'PERCENT' ? `Giảm ${percentLabel(item.value)}%` : `Giảm ${formatCatalogPrice(item.value)}`}</Text>
        <Text style={styles.meta}>Từ {dateLabel(item.startsAt)} đến trước {dateLabel(item.endsAt)} (TP.HCM)</Text>
        <Text style={styles.meta}>Tự động áp dụng khi đủ điều kiện và có lợi hơn giá hiện tại.</Text>
        <Text style={styles.meta}>Không kết hợp ưu đãi khác</Text>
        {item.targetMode === 'ALL' ? <Text style={styles.meta}>Áp dụng cho dịch vụ và combo tại cơ sở</Text> : <>
          {item.serviceTargets.map(target => <AppButton key={target.id} variant="ghost" label={`Dịch vụ: ${target.name}`} disabled={!onService} onPress={() => visit(item, 'service', target.id)} />)}
          {item.comboTargets.map(target => <AppButton key={target.id} variant="ghost" label={`Combo: ${target.name}`} disabled={!onCombo} onPress={() => visit(item, 'combo', target.id)} />)}
        </>}
        <Text style={styles.meta}>Mức giảm cuối cùng được xác nhận khi đặt lịch.</Text>
      </View>)}
    </> : null}
    {page > 1 || data && data.page.total > data.page.limit ? <View style={styles.row}>
      <AppButton style={styles.flex} variant="outline" label="Khuyến mãi trước" disabled={loading || page <= 1} onPress={() => move(page - 1)} />
      <AppButton style={styles.flex} variant="outline" label="Khuyến mãi sau" disabled={loading || !data || page >= 100000 || data.page.page * data.page.limit >= data.page.total} onPress={() => move(page + 1)} />
    </View> : null}
  </View>;
}
