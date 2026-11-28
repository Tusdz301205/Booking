import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { captureApiSession, getApiSession, isApiSessionCurrent, subscribeApiSession } from '../api/client';
import type { SessionLease } from '../api/client';
import { bookingHistoryApi } from '../api/bookingHistory';
import { recurringManagementApi } from '../api/recurringManagement';
import { bookingStatsApi } from '../api/bookingStats';
import { bookingCalendarApi } from '../api/bookingCalendar';
import { bookingChangeReadsApi } from '../api/bookingChangeReads';
import { bookingChangeReadQuery } from '../utils/bookingChangeReadsContract';
import type { BookingChangeReadQuery, OwnBookingChangeQuery } from '../types/bookingChangeReads';
import type { BookingCalendarQuery } from '../types/bookingCalendar';
import { bookingCalendarQuery } from '../utils/bookingCalendarContract';
import type { BookingStatsQuery } from '../types/bookingStats';
import { bookingStatsQuery } from '../utils/bookingStatsContract';
import { createPublicResource, createPublicResourceCooldown } from '../context/publicResource';
import type { BookingResourceData, BookingResourceRequest, BookingResourceResult } from '../types/bookingResource';
import type { BookingHistoryQuery } from '../types/bookingHistory';
import type { RecurringPlanQuery } from '../types/recurringManagement';
import type { PublicResourceLoader } from '../types/publicResource';
import { bookingHistoryQuery, bookingPageQuery } from '../utils/bookingHistoryContract';
import { recurringManagementQuery } from '../utils/recurringManagementContract';
import { catalogId, invalidCatalog, record } from '../utils/catalogContract';
import { customerCan } from '../utils/customerSession';
import { ApiError } from '../utils/requestError';

const suspended = Object.freeze({ phase: 'SUSPENDED' as const, data: undefined, error: null });
const invalidView = Object.freeze({ phase: 'ERROR' as const, data: undefined, error: Object.freeze({ status: 400,
  message: 'Bộ lọc hoặc mã lịch hẹn chưa hợp lệ. Vui lòng chọn lại.', retryAt: null }) });
function canonical(input: BookingResourceRequest): BookingResourceRequest {
  const row = record(input), kind = row.kind;
  const allowed = kind === 'bookings' || kind === 'plans' || kind === 'stats' || kind === 'calendar' || kind === 'requests' ? ['kind', 'query']
    : kind === 'history' || kind === 'requestHistory' ? ['kind', 'id', 'query'] : kind === 'request' ? ['kind', 'id', 'expectedBookingId'] : ['kind', 'id'];
  if (Object.keys(row).some(key => !allowed.includes(key))) invalidCatalog(400);
  switch (kind) {
    case 'bookings': return Object.freeze({ kind, query: bookingHistoryQuery(row.query as BookingHistoryQuery) });
    case 'booking': case 'plan': return Object.freeze({ kind, id: catalogId(row.id, 400) });
    case 'history': return Object.freeze({ kind, id: catalogId(row.id, 400), query: bookingPageQuery(row.query as Parameters<typeof bookingPageQuery>[0]) });
    case 'plans': return Object.freeze({ kind, query: recurringManagementQuery(row.query as RecurringPlanQuery) });
    case 'stats': return Object.freeze({ kind, query: bookingStatsQuery(row.query as BookingStatsQuery) });
    case 'calendar': return Object.freeze({ kind, query: bookingCalendarQuery(row.query as BookingCalendarQuery) });
    case 'requests': return Object.freeze({ kind, query: bookingChangeReadQuery(row.query as OwnBookingChangeQuery, true) });
    case 'requestHistory': return Object.freeze({ kind, id: catalogId(row.id, 400), query: bookingChangeReadQuery(row.query as BookingChangeReadQuery) });
    case 'request': return Object.freeze({ kind, id: catalogId(row.id, 400), ...(row.expectedBookingId === undefined ? {} : { expectedBookingId: catalogId(row.expectedBookingId, 400) }) });
    default: return invalidCatalog(400);
  }
}
function load(request: BookingResourceRequest, lease: SessionLease, signal: AbortSignal): Promise<BookingResourceData[BookingResourceRequest['kind']]> {
  switch (request.kind) {
    case 'bookings': return bookingHistoryApi.list(request.query, lease, { signal });
    case 'booking': return bookingHistoryApi.detail(request.id, lease, { signal });
    case 'history': return bookingHistoryApi.history(request.id, request.query, lease, { signal });
    case 'plans': return recurringManagementApi.list(request.query, lease, { signal });
    case 'plan': return recurringManagementApi.detail(request.id, lease, { signal });
    case 'stats': return bookingStatsApi.get(request.query, lease, { signal });
    case 'calendar': return bookingCalendarApi.get(request.query, lease, { signal });
    case 'requests': return bookingChangeReadsApi.mine(request.query, lease, { signal });
    case 'requestHistory': return bookingChangeReadsApi.history(request.id, request.query, lease, { signal });
    case 'request': return bookingChangeReadsApi.detail(request.id, lease, { signal, expectedBookingId: request.expectedBookingId });
  }
}
export function useBookingResource<R extends BookingResourceRequest>(input: R | undefined, enabled = true, proof?: object): BookingResourceResult<BookingResourceData[R['kind']]> {
  type Data = BookingResourceData[R['kind']];
  const session = useSyncExternalStore(subscribeApiSession, getApiSession, getApiSession), lease = captureApiSession();
  const capability = input?.kind === 'stats' ? 'customer.profile' : 'customer.booking';
  const authenticated = customerCan(session, capability), [, expireAuthorization] = useState(0);
  useEffect(() => {
    const expiry = Math.min(...(session?.scopes.map(scope => scope.expiresAt ? Date.parse(scope.expiresAt) : Infinity) ?? []));
    if (!Number.isFinite(expiry) || expiry <= Date.now()) return;
    let timer: ReturnType<typeof setTimeout>;
    const arm = () => { timer = setTimeout(() => { if (Date.now() >= expiry) expireAuthorization(value => value + 1); else arm(); }, Math.min(2147483647, Math.max(1, expiry - Date.now()))); };
    arm(); return () => clearTimeout(timer);
  }, [session]);
  const native = useRef<{ state: string | null; epoch: number }>({ state: AppState.currentState, epoch: 0 });
  const flights = useRef(new Set<AbortController>()), rendered = useRef<object | null>(null), [epoch, setEpoch] = useState(0);
  useEffect(() => {
    let active = true;
    const update = (state: string | null) => {
      if (!active) return;
      native.current = { state, epoch: native.current.epoch + 1 };
      for (const controller of flights.current) controller.abort();
      flights.current.clear(); setEpoch(native.current.epoch);
    };
    const subscription = AppState.isAvailable === false ? undefined : AppState.addEventListener('change', update);
    if (native.current.state !== AppState.currentState) update(AppState.currentState);
    return () => { active = false; subscription?.remove(); for (const controller of flights.current) controller.abort(); flights.current.clear(); };
  }, []);
  let request: BookingResourceRequest | undefined, invalid = false;
  try { if (input !== undefined) request = canonical(input); } catch { invalid = true; }
  const key = request ? JSON.stringify(request) : undefined;
  const allowed = Boolean(enabled && input !== undefined && authenticated
    && native.current.epoch === epoch && native.current.state === 'active' && AppState.currentState === 'active');
  const binding = useMemo(() => ({}), [key, proof, lease.generation, lease.userId, lease.sessionId, epoch, allowed, invalid]);
  rendered.current = binding;
  const currentIdentity = () => isApiSessionCurrent(lease) && customerCan(getApiSession(), capability)
    && native.current.epoch === epoch && native.current.state === 'active' && AppState.currentState === 'active';
  // Retain a known route cooldown across query/owner/view changes and while
  // visiting another route, without spreading it to unrelated GET buckets.
  const cooldowns = useMemo(() => new Map<string, ReturnType<typeof createPublicResourceCooldown>>(), []);
  const cooldown = useMemo(() => {
    const route = request?.kind ?? 'invalid'; let value = cooldowns.get(route);
    if (!value) { value = createPublicResourceCooldown(); cooldowns.set(route, value); } return value;
  }, [cooldowns, request?.kind]);
  const fetcher = useMemo<PublicResourceLoader<Data>>(() => async options => {
    const current = () => rendered.current === binding && currentIdentity();
    const abandoned = () => new ApiError('Lượt xem lịch hẹn đã thay đổi. Vui lòng tải lại.', 0);
    if (!current() || options.signal.aborted || !request) throw abandoned();
    const controller = new AbortController(), abort = () => { controller.abort(); flights.current.delete(controller); };
    flights.current.add(controller); options.signal.addEventListener('abort', abort, { once: true });
    try {
      const data = await load(request, lease, controller.signal);
      if (!current() || options.signal.aborted || controller.signal.aborted) throw abandoned(); return data as Data;
    } catch (reason) { if (!current() || options.signal.aborted || controller.signal.aborted) throw abandoned(); throw reason; }
    finally { options.signal.removeEventListener('abort', abort); flights.current.delete(controller); }
  }, [binding]);
  const resource = useMemo(() => createPublicResource(fetcher, cooldown), [fetcher, cooldown]);
  const snapshot = useSyncExternalStore(resource.subscribe, resource.getSnapshot, resource.getSnapshot);
  const scope = useMemo(() => ({ active: false }), [resource, allowed, invalid]);
  useEffect(() => { scope.active = allowed && !invalid; if (scope.active) resource.start(); else resource.stop(); return () => { scope.active = false; resource.stop(); }; }, [resource, scope, allowed, invalid]);
  const actions = useMemo(() => {
    const current = () => rendered.current === binding && scope.active && currentIdentity();
    return Object.freeze({ reload: () => current() ? resource.reload() : Promise.resolve(),
      isCurrent: (receipt: Data | undefined) => current() && receipt !== undefined && resource.getSnapshot().phase === 'READY' && resource.getSnapshot().data === receipt });
  }, [scope, resource, binding]);
  const visible = !allowed ? suspended : invalid ? invalidView : snapshot;
  return useMemo(() => Object.freeze({ ...visible, loading: visible.phase === 'IDLE' || visible.phase === 'LOADING', ...actions }), [visible, actions]);
}
