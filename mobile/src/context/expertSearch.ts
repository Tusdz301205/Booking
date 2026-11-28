import { catalogApi } from '../api/catalog';
import type { PublicPage, PublicStaff } from '../types/catalog';
import type { SearchVenue } from '../types/catalogView';
import type { ExpertScope, ExpertSnapshot, ExpertTarget, SearchExpert } from '../types/expertSearch';
import { catalogId, requiredText } from '../utils/catalogContract';
import { viewArea } from '../utils/catalogLocation';
import { ApiError } from '../utils/requestError';
import type { CatalogFeedError } from '../utils/catalogFeed';

export function expertTargets(venues: readonly SearchVenue[]): readonly ExpertTarget[] {
  if (!Array.isArray(venues)) throw new ApiError('Kết quả tìm kiếm chưa hợp lệ.', 400);
  const seen = new Set<string>();
  return Object.freeze(venues.slice(0, 8).map(source => {
    const id = catalogId(source.id, 400), businessId = catalogId(source.businessId, 400), area = viewArea(source);
    const service = source.servicesFromSearch?.[0];
    if (seen.has(id) || !service || catalogId(service.branchId, 400) !== id || catalogId(service.businessId, 400) !== businessId
      || service.districtId !== area.districtId || (service.wardId ?? null) !== (area.wardId ?? null)) throw new ApiError('Kết quả tìm kiếm đã thay đổi. Hãy tìm lại.', 400);
    seen.add(id);
    const venue = Object.freeze({ id, businessId, ...area, name: requiredText(source.name), branchName: requiredText(source.branchName),
      address: requiredText(source.address) });
    return Object.freeze({ venue, serviceId: catalogId(service.id, 400) });
  }));
}
const emptyRows: readonly SearchExpert[] = Object.freeze([]);
const failure = (reason: unknown): CatalogFeedError => Object.freeze({
  message: reason instanceof ApiError ? reason.message : 'Chưa tải được chuyên viên. Vui lòng thử lại.',
  status: reason instanceof ApiError ? reason.status : 0,
  retryAt: reason instanceof ApiError && reason.retryAfterMs !== undefined ? Date.now() + reason.retryAfterMs : null,
});
const changed = () => new ApiError('Danh sách chuyên viên đã thay đổi. Hãy tải lại kết quả.', 409);

// A single immutable search scope, with a restartable React effect lifetime.
// Each action reads at most one real page per branch; it never walks all pages.
export function createExpertSearch(venues: readonly SearchVenue[]) {
  let targets: readonly ExpertTarget[] = [], inputError: unknown;
  try { targets = expertTargets(venues); } catch (reason) { inputError = reason; }
  const blank = (phase: ExpertSnapshot['phase']): ExpertSnapshot => Object.freeze({ phase, experts: emptyRows,
    scopes: Object.freeze(targets.map(target => Object.freeze({ branchId: target.venue.id, serviceId: target.serviceId, page: 0, limit: 20 as const, total: null, loaded: 0 }))),
    hasMore: false, isLoadingMore: false, error: inputError ? failure(inputError) : null, moreError: null });
  let snapshot = blank(inputError ? 'ERROR' : 'IDLE'), active = false, revision = 0;
  let initial: Promise<void> | null = null, more: Promise<void> | null = null;
  const listeners = new Set<() => void>(), controllers = new Set<AbortController>();
  const publish = (next: ExpertSnapshot) => { snapshot = Object.freeze(next); for (const listener of listeners) listener(); };
  const abort = () => { for (const controller of controllers) controller.abort(); controllers.clear(); };
  const current = (version: number) => active && revision === version;
  const allowed = (error: CatalogFeedError | null) => error?.retryAt == null || Date.now() >= error.retryAt;

  async function read(target: ExpertTarget, page: number, version: number): Promise<PublicPage<PublicStaff>> {
    const controller = new AbortController(); controllers.add(controller);
    let timer: ReturnType<typeof setTimeout> | undefined, stop: (() => void) | undefined;
    const cancelled = new Promise<never>((_, reject) => {
      stop = () => reject(new ApiError('Yêu cầu tải chuyên viên đã dừng.', 0));
      controller.signal.addEventListener('abort', stop, { once: true });
      timer = setTimeout(() => controller.abort(), 15000);
    });
    try {
      if (!current(version)) throw new ApiError('Yêu cầu tải chuyên viên đã dừng.', 0);
      return await Promise.race([catalogApi.staff({ branchId: target.venue.id, serviceId: target.serviceId, page, limit: 20 }, { signal: controller.signal }), cancelled]);
    } finally { clearTimeout(timer); if (stop) controller.signal.removeEventListener('abort', stop); controllers.delete(controller); }
  }

  function run(append: boolean): Promise<void> {
    const prior = snapshot;
    if (!append) { ++revision; abort(); more = null; }
    const version = revision;
    // Install single-flight handles before subscribers can re-enter actions.
    const operation = Promise.resolve().then(async () => {
      if (!current(version)) return;
      const selected = targets.map((target, index) => ({ target, index, scope: prior.scopes[index] }))
        .filter(({ scope }) => !append || (scope.total !== null && scope.loaded < scope.total));
      const pages = new Map<number, PublicPage<PublicStaff>>();
      let cursor = 0, failed = false;
      async function worker() {
        while (current(version) && !failed && cursor < selected.length) {
          const item = selected[cursor++];
          try { pages.set(item.index, await read(item.target, append ? item.scope.page + 1 : 1, version)); }
          catch (reason) { failed = true; throw reason; }
        }
      }
      try {
        await Promise.all(Array.from({ length: Math.min(4, selected.length) }, worker));
        if (!current(version)) return;
        const rows = append ? [...prior.experts] : [], scopes: ExpertScope[] = [];
        for (let index = 0; index < targets.length; index++) {
          const target = targets[index], previous = prior.scopes[index], result = pages.get(index);
          if (!result) { scopes.push(previous); continue; }
          const expected = append ? previous.page + 1 : 1, loaded = (append ? previous.loaded : 0) + result.items.length;
          if (result.page !== expected || result.limit !== 20 || (append && result.total !== previous.total)
            || loaded > result.total || (loaded < result.total && result.items.length !== 20)) throw changed();
          for (const staff of result.items) rows.push(Object.freeze({ ...staff, venue: target.venue }));
          scopes.push(Object.freeze({ branchId: target.venue.id, serviceId: target.serviceId, page: result.page, limit: 20, total: result.total, loaded }));
        }
        if (new Set(rows.map(row => row.id)).size !== rows.length) throw changed();
        publish({ phase: 'READY', experts: Object.freeze(rows), scopes: Object.freeze(scopes),
          hasMore: scopes.some(scope => scope.total !== null && scope.loaded < scope.total), isLoadingMore: false, error: null, moreError: null });
      } catch (reason) {
        if (current(version)) { abort(); publish(append ? { ...prior, isLoadingMore: false, moreError: failure(reason) } : { ...blank('ERROR'), error: failure(reason) }); }
      }
    }).finally(() => {
      if (initial === operation) initial = null;
      if (more === operation) more = null;
    });
    if (append) more = operation; else initial = operation;
    publish(append ? { ...prior, isLoadingMore: true, moreError: null } : blank('LOADING'));
    return operation;
  }
  return Object.freeze({
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    start: () => { if (active) return; active = true; if (!inputError) void run(false); },
    stop: () => { active = false; ++revision; abort(); initial = more = null; publish(blank(inputError ? 'ERROR' : 'IDLE')); },
    reload: (): Promise<void> => !active || inputError || !allowed(snapshot.error) || !allowed(snapshot.moreError) ? Promise.resolve() : initial ?? run(false),
    loadMore: (): Promise<void> => !active ? Promise.resolve() : more ?? (snapshot.phase === 'READY' && snapshot.hasMore && allowed(snapshot.moreError)
      && snapshot.moreError?.status !== 409 ? run(true) : Promise.resolve()),
  });
}
