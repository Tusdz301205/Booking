import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { captureApiSession, getApiSession, isApiSessionCurrent, subscribeApiSession } from '../api/client';
import { ownReviewCreateApi } from '../api/ownReviewCreate';
import type { OwnReviewCreateAttempt, OwnReviewCreateInput } from '../types/ownReviewCreate';
import type { PurchasedBookingDetail } from '../types/bookingHistory';
import type { OwnReview } from '../types/ownReviews';
import { catalogId } from '../utils/catalogContract';
import { customerCan } from '../utils/customerSession';
import { ApiError } from '../utils/requestError';
import { useOwnReview } from './useOwnReview';

type Source = Readonly<{ booking: PurchasedBookingDetail; isCurrent: (booking: PurchasedBookingDetail | undefined) => boolean }>;
type Mutation = { phase: 'SENDING' | 'UNKNOWN' | 'ERROR' | 'SUCCESS'; attempt: OwnReviewCreateAttempt; uncertain: boolean;
  message: string; receipt?: OwnReview; cancel?: () => void; settledRead?: object };
// Process memory only: same Customer/Booking across reauthentication/remount.
// Old Customer content is never returned by a new Customer's screen.
const mutations = new Map<string, Mutation>(), readProofs = new Map<string, object>(), listeners = new Set<() => void>();
const initialGuards = new WeakMap<Mutation, () => boolean>();
let revision = 0, retryAt = 0;
const notify = () => { ++revision; for (const listener of listeners) listener(); };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const snapshot = () => revision;

export function useBookingReview(bookingId: string, source: Source | undefined, focused = true, enabled = true) {
  const session = useSyncExternalStore(subscribeApiSession, getApiSession, getApiSession), lease = captureApiSession();
  const mutationRevision = useSyncExternalStore(subscribe, snapshot, snapshot);
  let id: string | undefined; try { id = catalogId(bookingId, 400); } catch { /* Parent Booking screen handles invalid route. */ }
  const key = session && id ? session.user.id + ':' + id : undefined, readProof = key ? readProofs.get(key) : undefined;
  const native = useRef({ epoch: 0 }), [epoch, setEpoch] = useState(0), [clock, tick] = useState(0), flight = useRef<(() => void) | undefined>(undefined);
  const lifetime = useRef({ active: true, focused }); lifetime.current.focused = focused;
  const allowed = enabled && focused && id !== undefined && customerCan(session, 'customer.review') && native.current.epoch === epoch && AppState.currentState === 'active';
  const view = useMemo(() => ({ active: false }), [id, focused, enabled, lease.generation, epoch]);
  const rendered = useRef(view); rendered.current = view;
  const currentView = () => view.active && rendered.current === view && lifetime.current.active && lifetime.current.focused && allowed
    && native.current.epoch === epoch && AppState.currentState === 'active' && isApiSessionCurrent(lease) && customerCan(getApiSession(), 'customer.review');
  const parentBooking = source?.booking, parentCheck = source?.isCurrent;
  const parentCurrent = () => { try { return currentView() && parentBooking !== undefined && parentBooking.id === id && parentCheck?.(parentBooking) === true; } catch { return false; } };
  useEffect(() => {
    lifetime.current.active = true;
    const update = () => { native.current.epoch++; flight.current?.(); setEpoch(native.current.epoch); };
    const subscription = AppState.isAvailable === false ? undefined : AppState.addEventListener('change', update);
    return () => { lifetime.current.active = false; subscription?.remove(); flight.current?.(); };
  }, []);
  useEffect(() => { view.active = true; return () => { view.active = false; flight.current?.(); }; }, [view, allowed]);
  const readSource = useMemo(() => parentBooking ? { booking: parentBooking,
    isCurrent: () => parentCurrent() && (!key || readProofs.get(key) === readProof) } : undefined,
  [parentBooking, parentCheck, view, key, readProof, allowed]);
  const read = useOwnReview(readSource, allowed);
  const binding = useMemo(() => ({}), [view, parentBooking, parentCheck, read.data, read.reload, readProof]);
  const actionView = useRef(binding); actionView.current = binding;
  const current = () => actionView.current === binding && parentCurrent() && read.isCurrent(read.data) && (!key || readProofs.get(key) === readProof);
  useEffect(() => () => { flight.current?.(); }, [binding]);
  const entry = allowed && key ? mutations.get(key) : undefined;
  useEffect(() => {
    if (!allowed || retryAt <= Date.now()) return;
    const timer = setTimeout(() => tick(value => value + 1), Math.min(2147483647, Math.max(1, retryAt - Date.now())));
    return () => clearTimeout(timer);
  }, [allowed, mutationRevision, clock]);

  const launch = (mutation: Mutation, replaying = false): Promise<void> => {
    if (!key || !(replaying ? currentView() : current()) || mutations.get(key) !== mutation || mutation.phase === 'SENDING') return Promise.resolve();
    if (retryAt > Date.now()) return Promise.resolve();
    const canLaunch = () => replaying ? currentView() : current();
    const settle = () => { initialGuards.delete(mutation); mutation.settledRead = {}; readProofs.set(key, mutation.settledRead); notify(); };
    mutation.phase = 'SENDING'; mutation.message = 'Đang gửi đánh giá…'; notify();
    const controller = new AbortController(); let active = true, dispatched = false;
    return new Promise(resolve => {
      const abandon = (timeout = false) => {
        if (!active) return; active = false; clearTimeout(timer); controller.abort();
        mutation.cancel = undefined; if (flight.current === cancel) flight.current = undefined;
        if (dispatched) mutation.uncertain = true;
        mutation.phase = mutation.uncertain ? 'UNKNOWN' : 'ERROR';
        mutation.message = mutation.uncertain ? timeout ? 'Chưa xác minh được kết quả sau thời gian chờ. Hãy kiểm tra đánh giá đã lưu.' : 'Chưa xác minh được kết quả gửi đánh giá. Hãy kiểm tra lại trước khi gửi tiếp.' : 'Chưa gửi đánh giá. Vui lòng tải lại lịch hẹn và xem lại nội dung.';
        settle(); resolve();
      };
      const cancel = () => abandon(), timer = setTimeout(() => abandon(true), 15000);
      mutation.cancel = cancel; flight.current = cancel;
      void Promise.resolve().then(async () => {
        if (!active || mutation.phase !== 'SENDING' || mutations.get(key) !== mutation) return;
        if (!canLaunch() || !replaying && initialGuards.get(mutation)?.() === false) { abandon(); return; }
        try {
          initialGuards.delete(mutation); dispatched = true;
          const receipt = await ownReviewCreateApi.submit(mutation.attempt, { signal: controller.signal });
          if (!active) return;
          if (!currentView()) { abandon(); return; }
          mutation.uncertain = false; mutation.phase = 'SUCCESS'; mutation.receipt = receipt; mutation.message = 'Đã gửi đánh giá. Hãy tải lại để xem kết quả đã lưu.';
        } catch (reason) {
          if (!active) return;
          const failure = reason as ApiError & { outcome?: string };
          if (failure.outcome !== 'NOT_SENT' && failure.outcome !== 'REJECTED') mutation.uncertain = true;
          mutation.phase = mutation.uncertain ? 'UNKNOWN' : 'ERROR';
          mutation.message = reason instanceof ApiError ? reason.message : 'Chưa xác minh được kết quả gửi đánh giá. Vui lòng kiểm tra lại.';
          if (currentView() && reason instanceof ApiError && reason.retryAfterMs !== undefined) retryAt = Math.max(retryAt, Math.min(Number.MAX_SAFE_INTEGER, Date.now() + reason.retryAfterMs));
        } finally {
          if (active) { active = false; clearTimeout(timer); mutation.cancel = undefined; if (flight.current === cancel) flight.current = undefined; settle(); resolve(); }
        }
      });
    });
  };
  const eligible = () => current() && parentBooking?.status === 'COMPLETED' && read.data?.eligible === true && read.data.review === null;
  const canAct = () => Boolean(key && eligible() && !mutations.has(key) && retryAt <= Date.now());
  const submit = async (input: OwnReviewCreateInput, confirmed: () => boolean = () => true) => {
    const valid = () => { try { return eligible() && confirmed() === true; } catch { return false; } };
    if (!key || !parentBooking || !canAct() || !valid()) return;
    const attempt = ownReviewCreateApi.prepare(parentBooking, input), mutation: Mutation = { phase: 'ERROR', attempt, uncertain: false, message: '' };
    initialGuards.set(mutation, () => mutations.get(key) === mutation && valid()); mutations.set(key, mutation); return launch(mutation);
  };
  const canReview = () => Boolean(key && entry && mutations.get(key) === entry && entry.phase !== 'SENDING' && current() && entry.settledRead !== undefined && readProof === entry.settledRead
    && (entry.phase === 'UNKNOWN' ? read.data?.review !== null && read.data?.review !== undefined
      : entry.phase === 'SUCCESS' ? read.data?.review?.id === entry.receipt?.id : true));
  return { read, data: current() ? read.data : undefined, current, currentView, canAct,
    canLeave: () => currentView() && (!key || mutations.get(key)?.phase !== 'SENDING'),
    mutation: entry ? Object.freeze({ phase: entry.phase, message: entry.message, input: entry.attempt.input, retryAt: retryAt > Date.now() ? retryAt : null }) : undefined,
    submit, retry: () => currentView() && entry?.phase === 'UNKNOWN' ? launch(entry, true) : Promise.resolve(),
    check: () => currentView() ? read.reload() : Promise.resolve(),
    review: () => { if (canReview() && key) { mutations.delete(key); notify(); return true; } return false; },
    canReview: canReview(),
  };
}
