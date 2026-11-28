import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { captureApiSession, getApiSession, isApiSessionCurrent, subscribeApiSession } from '../api/client';
import { recurringManagementApi } from '../api/recurringManagement';
import type { RecurringPlan, RecurringPlanStatus } from '../types/recurringManagement';
import type { BookingCancellationInput } from '../types/bookingCancellation';
import { bookingCancellationInput } from '../utils/bookingCancellationContract';
import { customerCan } from '../utils/customerSession';
import { ApiError } from '../utils/requestError';
import { useBookingResource } from './useBookingResource';

type Command = { kind: 'PLAN'; target: RecurringPlanStatus } | { kind: 'OCCURRENCE'; bookingId: string; input: BookingCancellationInput };
type Mutation = Command & { proof: RecurringPlan; phase: 'SENDING' | 'UNKNOWN' | 'ERROR' | 'SUCCESS'; message: string; settledRead?: object };
// Process-local command lock, retained through remount and same-Customer login.
// This is not durable idempotency: an uncertain command is never replayed.
const mutations = new Map<string, Mutation>(), listeners = new Set<() => void>(), cooldowns = new Map<'STATUS' | 'CANCEL' | 'OCCURRENCE', number>();
// Change the resource proof at settlement. A read begun while SENDING cannot
// reconcile an uncertain command, even when its response is newer than proof.
const readProofs = new Map<string, object>();
let revision = 0;
const notify = () => { revision++; for (const listener of listeners) listener(); };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const snapshot = () => revision;

export function useRecurringPlanDetail(id: string, focused: boolean, enabled = true) {
  const session = useSyncExternalStore(subscribeApiSession, getApiSession, getApiSession), lease = captureApiSession();
  useSyncExternalStore(subscribe, snapshot, snapshot);
  const native = useRef({ epoch: 0 }), [epoch, setEpoch] = useState(0), [clock, tick] = useState(0), flight = useRef<(() => void) | undefined>(undefined);
  const allowed = enabled && focused && customerCan(session, 'customer.booking') && native.current.epoch === epoch && AppState.currentState === 'active';
  const key = session && typeof id === 'string' ? session.user.id + ':' + id.toLowerCase() : undefined;
  const readProof = key ? readProofs.get(key) : undefined;
  const detail = useBookingResource({ kind: 'plan', id }, allowed, readProof), data = detail.data;
  const view = useMemo(() => ({ active: false }), [id, focused, enabled, lease.generation, epoch]);
  const rendered = useRef(view); rendered.current = view;
  const lifetime = useRef({ active: true, focused }); lifetime.current.focused = focused;
  const isForeground = () => lifetime.current.active && lifetime.current.focused && native.current.epoch === epoch && AppState.currentState === 'active';
  const shellCurrent = () => view.active && rendered.current === view && focused && isApiSessionCurrent(lease) && isForeground();
  const currentView = () => shellCurrent() && allowed && customerCan(getApiSession(), 'customer.booking');
  useEffect(() => {
    lifetime.current.active = true;
    const update = () => { native.current.epoch++; flight.current?.(); setEpoch(native.current.epoch); };
    const subscription = AppState.isAvailable === false ? undefined : AppState.addEventListener('change', update);
    return () => { lifetime.current.active = false; subscription?.remove(); flight.current?.(); };
  }, []);
  useEffect(() => { view.active = true; return () => { view.active = false; flight.current?.(); }; }, [view, allowed]);
  const binding = useMemo(() => ({}), [view, data, detail.reload]), actionView = useRef(binding); actionView.current = binding;
  const current = () => actionView.current === binding && currentView() && detail.isCurrent(data) && (!key || readProofs.get(key) === readProof);
  const entry = allowed && key ? mutations.get(key) : undefined;
  const canMutate = () => Boolean(current() && data && key && !mutations.has(key));
  const canAct = () => canMutate() && data?.status !== 'CANCELLED';
  const canOpenOccurrence = (bookingId: string) => canMutate() && Boolean(data?.occurrences.some(row => row.bookingId === bookingId));
  const eligibleOccurrence = (bookingId: string) => Boolean(data?.occurrences.some(row => row.bookingId === bookingId && ['PENDING', 'CONFIRMED'].includes(row.status) && row.version < 2147483647 && Date.parse(row.startAt) > Date.now()));
  const canCancelOccurrence = (bookingId: string) => canMutate() && eligibleOccurrence(bookingId);
  useEffect(() => {
    if (!allowed || !data) return;
    const now = Date.now(), next = Math.min(...data.occurrences.filter(row => ['PENDING', 'CONFIRMED'].includes(row.status)).map(row => Date.parse(row.startAt)).filter(time => time >= now));
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => tick(value => value + 1), Math.min(2147483647, Math.max(1, next - now + 1))); return () => clearTimeout(timer);
  }, [allowed, data, clock]);
  const launch = (command: Command, proof: RecurringPlan): Promise<void> => {
    if (!canMutate() || !key || !data || proof !== data) return Promise.resolve();
    const bucket = command.kind === 'OCCURRENCE' ? 'OCCURRENCE' : command.target === 'CANCELLED' ? 'CANCEL' : 'STATUS', retryAt = cooldowns.get(bucket) ?? 0;
    const mutation: Mutation = { ...command, proof: data, phase: 'ERROR', message: '' }; mutations.set(key, mutation);
    const settle = () => { mutation.settledRead = {}; readProofs.set(key, mutation.settledRead); notify(); };
    if (retryAt > Date.now()) { mutation.message = `Vui lòng chờ khoảng ${Math.ceil((retryAt - Date.now()) / 1000)} giây trước khi xem lại thao tác.`; settle(); return Promise.resolve(); }
    mutation.phase = 'SENDING'; mutation.message = command.kind === 'OCCURRENCE' ? 'Đang hủy lần hẹn…' : 'Đang cập nhật kế hoạch…'; notify();
    const controller = new AbortController(); let active = true, dispatched = false;
    return new Promise(resolve => {
      const abandon = (timeout = false) => {
        if (!active) return; active = false; clearTimeout(timer); controller.abort();
        if (flight.current === cancel) flight.current = undefined;
        mutation.phase = dispatched ? 'UNKNOWN' : 'ERROR';
        mutation.message = dispatched ? timeout ? 'Chưa xác minh được kết quả sau thời gian chờ. Hãy tải lại kế hoạch và xem trạng thái trước khi thao tác tiếp.' : 'Yêu cầu đã dừng. Chưa xác minh được kết quả cập nhật kế hoạch.' : 'Chưa gửi yêu cầu. Vui lòng tải lại kế hoạch và xem lại thao tác.';
        settle(); resolve();
      };
      const cancel = () => abandon(), timer = setTimeout(() => abandon(true), 15000); flight.current = cancel;
      void Promise.resolve().then(async () => {
        if (!current() || command.kind === 'OCCURRENCE' && !eligibleOccurrence(command.bookingId)) { abandon(); return; }
        try {
          dispatched = true;
          if (command.kind === 'OCCURRENCE') await recurringManagementApi.cancelOccurrence(proof.id, command.bookingId, command.input, lease, { signal: controller.signal });
          else if (command.target === 'CANCELLED') await recurringManagementApi.cancel(proof, lease, { signal: controller.signal });
          else await recurringManagementApi.changeStatus(proof, command.target, lease, { signal: controller.signal });
          if (!active) return;
          if (!currentView()) { abandon(); return; }
          mutation.phase = 'SUCCESS'; mutation.message = command.kind === 'OCCURRENCE' ? 'Đã hủy lần hẹn đã chọn. Kế hoạch và các lần hẹn khác giữ nguyên.' : command.target === 'CANCELLED' ? 'Đã hủy kế hoạch. Các lịch hẹn đã tạo giữ nguyên.' : command.target === 'PAUSED' ? 'Đã tạm dừng kế hoạch. Các lịch hẹn đã tạo giữ nguyên.' : 'Đã tiếp tục kế hoạch. Các lịch hẹn đã tạo giữ nguyên.';
        } catch (error) {
          if (!active) return;
          const failure = error as ApiError & { outcome?: string };
          mutation.phase = failure.outcome === 'NOT_SENT' || failure.outcome === 'REJECTED' ? 'ERROR' : 'UNKNOWN';
          mutation.message = error instanceof ApiError ? error.message : 'Chưa xác minh được kết quả. Vui lòng tải lại kế hoạch.';
          if (currentView() && error instanceof ApiError && error.retryAfterMs !== undefined) cooldowns.set(bucket, Math.max(cooldowns.get(bucket) ?? 0, Date.now() + error.retryAfterMs));
        } finally {
          if (active) { active = false; clearTimeout(timer); if (flight.current === cancel) flight.current = undefined; settle(); resolve(); }
        }
      });
    });
  };
  const submit = (target: RecurringPlanStatus, proof: RecurringPlan): Promise<void> => !canAct() || target === data?.status || !['ACTIVE', 'PAUSED', 'CANCELLED'].includes(target) ? Promise.resolve() : launch({ kind: 'PLAN', target }, proof);
  const cancelOccurrence = async (bookingId: string, reason: string, proof: RecurringPlan): Promise<void> => {
    if (!canCancelOccurrence(bookingId) || proof !== data) return;
    const row = data!.occurrences.find(item => item.bookingId === bookingId)!;
    const input = bookingCancellationInput({ expectedVersion: row.version, reason });
    return launch({ kind: 'OCCURRENCE', bookingId, input }, proof);
  };
  const canReview = () => Boolean(current() && key && entry && mutations.get(key) === entry && entry.phase !== 'SENDING' && entry.settledRead !== undefined && readProof === entry.settledRead && data !== entry.proof);
  return { detail, data, current, currentView, shellCurrent, isForeground, canAct, canOpenOccurrence, canCancelOccurrence,
    mutation: entry ? Object.freeze({ kind: entry.kind, target: entry.kind === 'PLAN' ? entry.target : undefined, phase: entry.phase, message: entry.message }) : undefined,
    submit, cancelOccurrence, check: () => currentView() ? detail.reload() : Promise.resolve(),
    canReview: canReview(), review: () => { if (canReview() && key) { mutations.delete(key); notify(); } },
  };
}
