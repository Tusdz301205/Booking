import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { captureApiSession, getApiSession, isApiSessionCurrent } from '../api/client';
import { useBookingResource } from '../hooks/useBookingResource';
import { customerCan } from '../utils/customerSession';
import { bookingStatusMeta } from '../data/appointments';
import { colors, radius, space, type } from '../theme';
import { AppButton, EmptyState, LoadingState, StatusPill } from '../ui';

type Props = { bookingId: string; proof: object; current: () => boolean; enabled: boolean };
const localDateTime = (instant: string) => { const date = new Date(Date.parse(instant) + 7 * 3600000).toISOString(); return `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)} ${date.slice(11, 16)}:${date.slice(17, 19)}`; };

export default function BookingStatusHistory({ bookingId, proof, current: parentCurrent, enabled }: Props) {
  const lease = captureApiSession(), parent = useRef(parentCurrent); parent.current = parentCurrent;
  const [selection, setSelection] = useState({ id: bookingId, open: false, page: 1 }), selected = useRef(selection);
  const open = selection.id === bookingId && selection.open, page = open ? selection.page : 1;
  const allowed = enabled && parentCurrent() && customerCan(getApiSession(), 'customer.booking');
  const list = useBookingResource({ kind: 'history', id: bookingId, query: { page, limit: 20 } }, allowed && open, proof);
  const native = useRef({ epoch: 0 }), nativeEpoch = native.current.epoch;
  useEffect(() => { const subscription = AppState.isAvailable === false ? undefined : AppState.addEventListener('change', () => { native.current.epoch++; }); return () => subscription?.remove(); }, []);
  const scope = useMemo(() => ({ active: false }), [bookingId, proof, enabled, selection, list.reload, lease.generation, nativeEpoch]);
  const rendered = useRef(scope); rendered.current = scope;
  useEffect(() => { scope.active = true; return () => { scope.active = false; }; }, [scope]);
  const current = () => scope.active && rendered.current === scope && selected.current === selection && enabled && parent.current() && native.current.epoch === nativeEpoch && AppState.currentState === 'active' && isApiSessionCurrent(lease) && customerCan(getApiSession(), 'customer.booking');
  const change = (next: typeof selection) => { selected.current = next; setSelection(next); };
  const data = list.isCurrent(list.data) ? list.data : undefined;
  const rowsCurrent = () => current() && open && list.isCurrent(data);
  const errorMessage = list.error ? list.error.message + (list.error.retryAt !== null && list.error.retryAt > Date.now() ? ` Vui lòng chờ khoảng ${Math.ceil((list.error.retryAt - Date.now()) / 1000)} giây trước khi thử lại.` : '') : undefined;
  if (!allowed || AppState.currentState !== 'active') return null;
  return <View style={styles.section}>
    <Text accessibilityRole="header" style={styles.title}>Nhật ký trạng thái</Text>
    <AppButton compact variant="outline" label={open ? 'Ẩn nhật ký' : 'Xem nhật ký'} onPress={() => { if (current()) change({ id: bookingId, open: !open, page: 1 }); }} />
    {open ? <>
      {list.loading ? <LoadingState message="Đang tải nhật ký trạng thái…" /> : list.error ? <EmptyState tone="warning" icon="cloud-offline-outline" title="Không tải được nhật ký trạng thái" message={errorMessage} actionLabel="Thử lại nhật ký" onAction={() => { if (current()) void list.reload(); }} />
        : !data ? <LoadingState message="Đang xác minh nhật ký trạng thái…" /> : <>
          <Text style={styles.meta}>Trang {data.page} · {data.total} bản ghi · mới nhất trước · giờ TP.HCM</Text>
          {data.items.length === 0 ? <EmptyState icon="time-outline" title={page > 1 ? 'Không còn bản ghi ở trang này' : 'Chưa có bản ghi trạng thái'} /> : data.items.map(event => {
            const meta = bookingStatusMeta(event.toStatus);
            return <View key={event.id} style={styles.card}>
              <Text style={styles.body}>{event.fromStatus === null ? 'Khởi tạo' : bookingStatusMeta(event.fromStatus).label} → {meta.label}</Text>
              <StatusPill label={meta.label} tone={meta.tone} />
              <Text style={styles.meta}>{localDateTime(event.occurredAt)} (TP.HCM)</Text>
              {event.reason ? <Text style={styles.body}>Lý do: {event.reason}</Text> : null}
            </View>;
          })}
          {page > 1 && data.items.length === 0 ? <AppButton label="Trang đầu nhật ký" onPress={() => { if (rowsCurrent()) change({ id: bookingId, open: true, page: 1 }); }} /> : null}
          <View style={styles.row}>
            <AppButton compact variant="outline" label="Nhật ký trước" disabled={page === 1} onPress={() => { if (rowsCurrent() && page > 1) change({ id: bookingId, open: true, page: page - 1 }); }} />
            <AppButton compact variant="outline" label="Nhật ký tiếp" disabled={page * 20 >= data.total} onPress={() => { if (rowsCurrent() && page * 20 < data.total) change({ id: bookingId, open: true, page: page + 1 }); }} />
          </View>
        </>}
      <AppButton compact variant="ghost" label="Tải lại nhật ký" onPress={() => { if (current()) void list.reload(); }} />
    </> : null}
  </View>;
}

const styles = StyleSheet.create({
  section: { gap: space.sm }, title: { ...type.h3 }, body: { ...type.secondary }, meta: { ...type.caption },
  card: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, padding: space.md, gap: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
});
