import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { captureApiSession, getApiSession, isApiSessionCurrent, subscribeApiSession } from '../api/client';
import { bookingCancellationApi } from '../api/bookingCancellation';
import { bookingChangeApi } from '../api/bookingChange';
import { branchBookingRulesApi } from '../api/branchBookingRules';
import { bookingCancellationInput } from '../utils/bookingCancellationContract';
import { customerCan } from '../utils/customerSession';
import { ApiError } from '../utils/requestError';
import type { BookingChangeAttempt } from '../types/bookingChange';
import type { PurchasedBookingDetail } from '../types/bookingHistory';
import type { OwnRescheduleSlots } from '../types/rescheduleSlots';
import type { PublicBookingSlot } from '../types/bookingAvailability';
import { useBookingResource } from './useBookingResource';
import { useDiscoveryResource } from './useDiscoveryResource';

type Mode = 'DIRECT' | 'REQUEST' | 'RESCHEDULE';
type CancelMode = Exclude<Mode, 'RESCHEDULE'>;
type Mutation = { mode: Mode; phase: 'SENDING' | 'UNKNOWN' | 'ERROR' | 'SUCCESS'; proof: PurchasedBookingDetail;
  attempt?: BookingChangeAttempt; uncertain: boolean; message: string; cancel?: () => void; settledRead?: object };
// Retain an uncertain command through same-Customer reauthentication/remount.
// This is process memory only, never a persisted route or a private data export.
const mutations = new Map<string, Mutation>(), listeners = new Set<() => void>(), cooldowns = new Map<CancelMode, number>();
const initialGuards = new WeakMap<Mutation, () => boolean>();
// Reconciliation must use a read begun after this command attempt settles.
// Keep the proof after review so acknowledging it does not trigger another GET.
const readProofs = new Map<string, object>();
let revision = 0;
const notify = () => { revision++; for (const listener of listeners) listener(); };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const snapshot = () => revision;

export function useBookingDetail(id: string, focused: boolean, enabled = true) {
  const session = useSyncExternalStore(subscribeApiSession, getApiSession, getApiSession), lease = captureApiSession();
  useSyncExternalStore(subscribe, snapshot, snapshot);
  const native = useRef({ epoch: 0 }), [epoch, setEpoch] = useState(0), [clock, tick] = useState(0), flight = useRef<(() => void) | undefined>(undefined);
  const authenticated = enabled && customerCan(session, 'customer.booking');
  const allowed = authenticated && focused && native.current.epoch === epoch && AppState.currentState === 'active';
  const key = session && typeof id === 'string' ? session.user.id + ':' + id.toLowerCase() : undefined;
  const readProof = key ? readProofs.get(key) : undefined;
  const detail = useBookingResource({ kind: 'booking', id }, allowed, readProof), data = detail.data;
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
  const loader = useMemo(() => async (options: Readonly<{ signal: AbortSignal }>) => {
    const current = () => currentView() && detail.isCurrent(data) && !options.signal.aborted;
    if (!current() || !data) throw new ApiError('Lượt xem lịch hẹn đã thay đổi.', 0);
    try {
      const rules = await branchBookingRulesApi.get(data.branch.id, options);
      if (!current()) throw new ApiError('Lượt xem lịch hẹn đã thay đổi.', 0); return rules;
    } catch (error) { if (!current()) throw new ApiError('Lượt xem lịch hẹn đã thay đổi.', 0); throw error; }
  }, [data, view]);
  const rules = useDiscoveryResource(loader, allowed && Boolean(data));
  const binding = useMemo(() => ({}), [view, data, rules.data, rules.reload]);
  const actionView = useRef(binding); actionView.current = binding;
  const current = () => actionView.current === binding && currentView() && detail.isCurrent(data) && (!key || readProofs.get(key) === readProof);
  const entry = allowed && key ? mutations.get(key) : undefined;
  const live = () => Boolean(current() && data && ['PENDING', 'CONFIRMED'].includes(data.status) && Date.parse(data.startAt) > Date.now()
    && (data.status !== 'PENDING' || data.pendingExpiresAt && Date.parse(data.pendingExpiresAt) > Date.now()));
  const pending = data?.recentChangeRequests.some(request => request.status === 'PENDING' && Date.parse(request.expiresAt) > Date.now()) ?? false;
  const cutoff = data?.cancellationHours ?? (rules.data?.branchId === data?.branch.id ? rules.data?.policy.cancellationHours : undefined);
  const directAllowed = () => live() && !pending && (cutoff === undefined || Date.parse(data!.startAt) - Date.now() >= cutoff * 3600000);
  const rescheduleAllowed = () => live() && !pending && rules.isCurrent(rules.data) && rules.data?.branchId === data?.branch.id;
  useEffect(() => {
    if (!allowed || !data) return;
    const now = Date.now(), times = [Date.parse(data.startAt), data.pendingExpiresAt ? Date.parse(data.pendingExpiresAt) : 0,
      ...(cutoff === undefined ? [] : [Date.parse(data.startAt) - cutoff * 3600000]),
      ...(rules.data ? [Date.parse(data.startAt) - rules.data.policy.rescheduleHours * 3600000] : []),
      ...data.recentChangeRequests.map(request => Date.parse(request.expiresAt))];
    const next = Math.min(...times.filter(time => time >= now));
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => tick(value => value + 1), Math.min(2147483647, Math.max(1, next - now + 1)));
    return () => clearTimeout(timer);
  }, [allowed, data, rules.data, clock]);

  const launch = (mutation: Mutation, replaying = false): Promise<void> => {
    const canLaunch = () => replaying ? currentView() : current();
    if (!key || !canLaunch() || mutations.get(key) !== mutation || mutation.phase === 'SENDING') return Promise.resolve();
    const mode = mutation.mode, bucket = mode === 'DIRECT' ? 'DIRECT' : 'REQUEST', retryAt = cooldowns.get(bucket) ?? 0, capturedReason = reasons.get(mutation) ?? '';
    const settle = () => { initialGuards.delete(mutation); mutation.settledRead = {}; readProofs.set(key, mutation.settledRead); notify(); };
    if (retryAt > Date.now()) { mutation.message = `Vui lòng chờ khoảng ${Math.ceil((retryAt - Date.now()) / 1000)} giây trước khi thử lại.`; settle(); return Promise.resolve(); }
    mutation.phase = 'SENDING'; mutation.message = 'Đang gửi…'; notify();
    const controller = new AbortController(); let active = true, dispatched = false;
    return new Promise(resolve => {
      const abandon = (timeout = false) => {
        if (!active) return; active = false; clearTimeout(timer); controller.abort();
        mutation.cancel = undefined; if (flight.current === cancel) flight.current = undefined;
        if (dispatched) mutation.uncertain = true;
        mutation.phase = mutation.uncertain ? 'UNKNOWN' : 'ERROR';
        mutation.message = mutation.uncertain ? timeout ? 'Chưa xác minh được kết quả sau thời gian chờ. Hãy kiểm tra lịch trước khi thao tác tiếp.' : 'Yêu cầu đã dừng. Chưa xác minh được kết quả trên server.' : 'Chưa gửi yêu cầu. Vui lòng tải lại lịch hẹn và xem lại thao tác.';
        settle(); resolve();
      };
      const cancel = () => abandon(), timer = setTimeout(() => abandon(true), 15000);
      mutation.cancel = cancel; flight.current = cancel;
      void Promise.resolve().then(async () => {
        if (!active || controller.signal.aborted || mutation.phase !== 'SENDING' || mutations.get(key) !== mutation) return;
        if (!canLaunch() || !replaying && initialGuards.get(mutation)?.() === false) { abandon(); return; }
        try {
          initialGuards.delete(mutation);
          dispatched = true;
          if (mode === 'DIRECT') await bookingCancellationApi.cancel(mutation.proof.id, { expectedVersion: mutation.proof.version, reason: capturedReason }, lease, { signal: controller.signal });
          else await bookingChangeApi.submit(mutation.attempt!, { signal: controller.signal });
          if (!active) return;
          mutation.uncertain = false; mutation.phase = 'SUCCESS'; mutation.message = mode === 'DIRECT' ? 'Đã hủy lịch hẹn.' : mode === 'RESCHEDULE' ? 'Đã gửi yêu cầu đổi lịch. Lịch hiện tại giữ nguyên cho đến khi cơ sở duyệt.' : 'Đã gửi yêu cầu hủy. Lịch hiện tại giữ nguyên cho đến khi cơ sở duyệt.';
        } catch (error) {
          if (!active) return;
          const failure = error as ApiError & { outcome?: string };
          if (failure.outcome !== 'NOT_SENT' && failure.outcome !== 'REJECTED') mutation.uncertain = true;
          mutation.phase = mutation.uncertain ? 'UNKNOWN' : 'ERROR';
          mutation.message = error instanceof ApiError ? error.message : 'Chưa xác minh được kết quả. Vui lòng kiểm tra lại lịch hẹn.';
          if (currentView() && error instanceof ApiError && error.retryAfterMs !== undefined) cooldowns.set(bucket, Math.max(cooldowns.get(bucket) ?? 0, Date.now() + error.retryAfterMs));
        } finally {
          if (active) {
            active = false; clearTimeout(timer); mutation.cancel = undefined; if (flight.current === cancel) flight.current = undefined;
            settle(); resolve();
          }
        }
      });
    });
  };
  const submit = async (reason: string, mode: CancelMode) => {
    if (!current() || !key || !data || mutations.has(key) || !live() || pending || mode === 'DIRECT' && !directAllowed()) return Promise.resolve();
    const input = bookingCancellationInput({ expectedVersion: data.version, reason });
    const mutation: Mutation = { mode, phase: 'ERROR', proof: data, uncertain: false, message: '' };
    if (mode === 'REQUEST') mutation.attempt = bookingChangeApi.prepare(data.id, { requestType: 'CANCEL', expectedBookingVersion: data.version, reason: input.reason });
    reasons.set(mutation, input.reason); mutations.set(key, mutation); return launch(mutation);
  };
  const submitReschedule = async (receipt: OwnRescheduleSlots, slot: PublicBookingSlot, reason: string,
    canSelect: (receipt: OwnRescheduleSlots | undefined, slot: PublicBookingSlot | undefined) => boolean, confirmed: () => boolean = () => true) => {
    const eligible = () => {
      try { return current() && rescheduleAllowed() && data !== undefined && receipt.bookingId === data.id && receipt.bookingVersion === data.version
        && (receipt.lateReschedule===true || Date.parse(data.startAt)-Date.now()>=(rules.data?.policy.rescheduleHours??Infinity)*3600000)
        && canSelect(receipt, slot) && confirmed(); } catch { return false; }
    };
    if (!key || mutations.has(key) || !eligible() || !data) return;
    const attempt = bookingChangeApi.prepare(data.id, { requestType: 'RESCHEDULE', expectedBookingVersion: data.version, proposedStartAt: slot.start, reason,...(receipt.lateReschedule?{allowLateReschedule:true}:{}) });
    const mutation: Mutation = { mode: 'RESCHEDULE', phase: 'ERROR', proof: data, attempt, uncertain: false, message: '' };
    initialGuards.set(mutation, () => mutations.get(key) === mutation && eligible());
    mutations.set(key, mutation); return launch(mutation);
  };
  const canAct = () => current() && key !== undefined && !mutations.has(key);
  const canReview = () => Boolean(current() && key && entry && mutations.get(key) === entry && entry.phase !== 'SENDING' && !(entry.mode !== 'DIRECT' && entry.phase === 'UNKNOWN') && entry.settledRead !== undefined && readProof === entry.settledRead && data !== entry.proof);
  return { detail, rules, data, current, currentView, shellCurrent, isForeground, canAct,
    canLeave: () => shellCurrent() && (!key || mutations.get(key)?.phase !== 'SENDING'),
    canChange: live() && !pending && !entry, canDirect: directAllowed() && !entry, cutoffHours: cutoff, policyKnown: cutoff !== undefined,
    canReschedule: rescheduleAllowed() && !entry,
    pending, mutation: entry ? Object.freeze({ mode: entry.mode, phase: entry.phase, message: entry.message }) : undefined,
    submit, submitReschedule,
    retryRequest: () => currentView() && entry && entry.mode !== 'DIRECT' && entry.phase === 'UNKNOWN' ? launch(entry, true) : Promise.resolve(),
    check: () => currentView() ? detail.reload() : Promise.resolve(),
    review: () => { if (canReview() && key) { mutations.delete(key); notify(); return true; } return false; },
    canReview: canReview(),
  };
}
const reasons = new WeakMap<Mutation, string>();
