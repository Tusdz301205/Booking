import { mediaApi } from '../api/media';
import { publicThumbnailUri } from '../utils/publicMedia';
import { catalogId, invalidCatalog } from '../utils/catalogContract';
import { ApiError } from '../utils/requestError';

export type VenuePhotoError = Readonly<{ message: string; status: number; retryAt: number | null }>;
export type VenuePhoto = Readonly<{
  phase: 'LOADING' | 'READY' | 'ERROR'; total: number | null;
  image: Readonly<{ id: string; mediaId: string; uri: string }> | null | undefined; error: VenuePhotoError | null;
}>;
type Snapshot = Readonly<{ phase: 'IDLE' | 'LOADING' | 'READY' | 'ERROR'; entries: Readonly<Record<string, VenuePhoto>>; error: VenuePhotoError | null }>;
type ReadTicket = { controller: AbortController; timer: ReturnType<typeof setTimeout> | null };
export function venuePhotoIds(input: readonly string[]): readonly string[] {
  if (!Array.isArray(input)) throw new ApiError('Danh sách cơ sở chưa hợp lệ.', 400);
  const ids = input.slice(0, 8).map(id => catalogId(id, 400));
  if (new Set(ids).size !== ids.length) throw new ApiError('Danh sách cơ sở bị trùng.', 400);
  return Object.freeze(ids);
}
const viewError = (reason: unknown): VenuePhotoError => Object.freeze({
  message: reason instanceof ApiError ? reason.message : 'Chưa tải được ảnh cơ sở. Vui lòng thử lại.', status: reason instanceof ApiError ? reason.status : 0,
  retryAt: reason instanceof ApiError && reason.retryAfterMs !== undefined ? Date.now() + reason.retryAfterMs : null,
});
const entry = (phase: VenuePhoto['phase'], image: VenuePhoto['image'], total: number | null, error: VenuePhotoError | null = null): VenuePhoto => Object.freeze({ phase, image, total, error });
export function createVenuePhotoCooldown() {
  let error: VenuePhotoError | null = null;
  return Object.freeze({ get: () => error, remember: (next: VenuePhotoError) => {
    if (next.retryAt != null && (error?.retryAt == null || next.retryAt > error.retryAt))
      error = Object.freeze({ message: next.message, status: next.status, retryAt: next.retryAt });
  } });
}

// Each image is an independent public read. One missing gallery must remain an
// explicit per-Branch error, without hiding proven photos from other Branches.
export function createVenuePhotos(input: readonly string[], cooldown = createVenuePhotoCooldown()) {
  let ids: readonly string[] = [], inputError: VenuePhotoError | null = null;
  try { ids = venuePhotoIds(input); } catch (reason) { inputError = viewError(reason); }
  const idle: Snapshot = Object.freeze({ phase: inputError ? 'ERROR' : 'IDLE', entries: Object.freeze({}), error: inputError });
  let snapshot = idle, active = false, revision = 0, pending: Promise<void> | null = null;
  const listeners = new Set<() => void>(), tickets = new Set<ReadTicket>();
  const current = (version: number) => active && revision === version;
  const blocked = () => { const error = cooldown.get(); return error?.retryAt != null && Date.now() < error.retryAt; };
  const publish = (next: Snapshot) => { snapshot = Object.freeze(next); for (const listener of listeners) listener(); };
  const cancel = () => { ++revision; for (const ticket of tickets) { if (ticket.timer !== null) clearTimeout(ticket.timer); ticket.controller.abort(); } tickets.clear(); pending = null; };
  const update = (id: string, value: VenuePhoto, version: number) => {
    if (current(version)) publish({ ...snapshot, entries: Object.freeze({ ...snapshot.entries, [id]: value }), error: blocked() ? cooldown.get() : null });
  };
  async function read(id: string, version: number): Promise<VenuePhoto> {
    const ticket: ReadTicket = { controller: new AbortController(), timer: null }; tickets.add(ticket);
    let onAbort: (() => void) | undefined;
    const cancelled = new Promise<never>((_, reject) => {
      onAbort = () => reject(new ApiError('Yêu cầu tải ảnh đã dừng hoặc quá thời gian.', 0));
      ticket.controller.signal.addEventListener('abort', onAbort, { once: true });
      ticket.timer = setTimeout(() => ticket.controller.abort(), 15000);
    });
    try {
      if (!current(version)) throw new ApiError('Cơ sở đã thay đổi.', 409);
      const page = await Promise.race([mediaApi.gallery('branch', id, { page: 1, limit: 1 }, { signal: ticket.controller.signal }), cancelled]);
      if (page.items.length !== Math.min(1, page.total)) invalidCatalog();
      const image = page.items[0];
      return entry('READY', image ? Object.freeze({ id: image.id, mediaId: image.mediaId, uri: publicThumbnailUri(image.mediaId, image.contentUrl) }) : null, page.total);
    } finally {
      if (ticket.timer !== null) clearTimeout(ticket.timer);
      if (onAbort) ticket.controller.signal.removeEventListener('abort', onAbort);
      tickets.delete(ticket);
    }
  }
  function reload(): Promise<void> {
    if (!active || inputError || blocked()) return Promise.resolve();
    if (pending) return pending;
    cancel();
    const version = revision;
    const operation = Promise.resolve().then(async () => {
      if (!current(version)) return;
      let cursor = 0;
      async function worker() {
        while (current(version) && cursor < ids.length) {
          const id = ids[cursor++];
          if (blocked()) { update(id, entry('ERROR', undefined, null, cooldown.get()), version); continue; }
          try { const image = await read(id, version); update(id, image, version); }
          catch (reason) {
            if (!current(version)) return;
            const error = viewError(reason);
            cooldown.remember(error);
            update(id, entry('ERROR', undefined, null, error), version);
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(4, ids.length) }, worker));
      if (current(version)) publish({ ...snapshot, phase: 'READY', error: blocked() ? cooldown.get() : null });
    }).finally(() => { if (pending === operation) pending = null; });
    pending = operation;
    publish({ phase: 'LOADING', entries: Object.freeze(Object.fromEntries(ids.map(id => [id, entry('LOADING', undefined, null)]))), error: null });
    return operation;
  }
  return Object.freeze({
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    start: () => { if (active || inputError) return; active = true;
      if (blocked()) publish({ phase: 'ERROR', entries: Object.freeze(Object.fromEntries(ids.map(id => [id, entry('ERROR', undefined, null, cooldown.get())]))), error: cooldown.get() });
      else void reload();
    },
    stop: () => { active = false; cancel(); publish(idle); }, reload,
    reportFailure: (id: string, expected: VenuePhoto) => {
      if (!active || snapshot.entries[id] !== expected || expected.phase !== 'READY' || !expected.image) return;
      update(id, entry('ERROR', undefined, expected.total, viewError(new ApiError('Chưa tải được ảnh cơ sở. Kéo để thử lại.', 0))), revision);
    },
  });
}
