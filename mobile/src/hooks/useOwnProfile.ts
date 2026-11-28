import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { profileApi } from '../api/profile';
import { captureApiSession, getApiSession, isApiSessionCurrent, subscribeApiSession } from '../api/client';
import type { SessionLease } from '../api/client';
import type { OwnProfile, ProfilePatch } from '../types/profile';
import type { PublicResourceSnapshot } from '../types/publicResource';
import { createPublicResource, createPublicResourceCooldown } from '../context/publicResource';
import { customerCan } from '../utils/customerSession';
import { profilePatch } from '../utils/profileContract';
import { ApiError } from '../utils/requestError';
import { customerAuth } from '../context/customerAuth';
import type { CatalogFeedError } from '../utils/catalogFeed';

type Snapshot = PublicResourceSnapshot<OwnProfile> & Readonly<{ writing: boolean; writeError: CatalogFeedError | null }>;
export type ProfileUpdateResult = Readonly<{ outcome: 'ACKNOWLEDGED' | 'UNKNOWN' | 'REJECTED'; data: OwnProfile | undefined }>;
export function createOwnProfile(lease: SessionLease, isCurrent: () => boolean,
  cooldowns = { read: createPublicResourceCooldown(), write: createPublicResourceCooldown() }) {
  const owner = Object.freeze({ ...lease }), listeners = new Set<() => void>();
  const suspended: Snapshot = Object.freeze({ phase: 'SUSPENDED', data: undefined, error: null, writing: false, writeError: null });
  let active = false, revision = 0, read: ReturnType<typeof makeRead> | null = null, off: (() => void) | null = null, snapshot = suspended, writeError: CatalogFeedError | null = null;
  type Command = { resource: ReturnType<typeof createPublicResource<OwnProfile>>; promise: Promise<ProfileUpdateResult | undefined> };
  let command: Command | null = null;
  const current = () => active && isCurrent() && isApiSessionCurrent(owner) && customerCan(getApiSession(), 'account.self');
  const abandoned = () => new ApiError('Lượt xem hồ sơ đã kết thúc.', 0);
  const notify = () => { for (const fn of listeners) fn(); };
  const publish = () => { if (current() && read) { snapshot = Object.freeze({ ...read.getSnapshot(), writing: command !== null, writeError }); notify(); } };
  function makeRead() { return createPublicResource(async options => {
    const live = () => current() && !options.signal.aborted; if (!live()) throw abandoned();
    try { const value = await profileApi.get(owner, options); if (!live()) throw abandoned(); return value; }
    catch (error) { if (!live()) throw abandoned(); throw error; }
  }, cooldowns.read); }
  const receiptCurrent = (receipt: OwnProfile | undefined) => current() && read?.getSnapshot().phase === 'READY' && receipt !== undefined && read.getSnapshot().data === receipt;
  async function update(receipt: OwnProfile, input: ProfilePatch): Promise<ProfileUpdateResult | undefined> {
    if (!receiptCurrent(receipt) || command) return;
    const patch = profilePatch(input), generation = revision;
    const live = () => current() && revision === generation && command === ticket;
    const resource = createPublicResource<OwnProfile>(async options => {
      if (!live() || options.signal.aborted) throw abandoned();
      try { const value = await profileApi.update(patch, owner, options); if (!live() || options.signal.aborted) throw abandoned(); return value; }
      catch (error) { if (!live() || options.signal.aborted) throw abandoned(); throw error; }
    }, cooldowns.write);
    const ticket: Command = { resource, promise: Promise.resolve(undefined) }; command = ticket;
    ticket.promise = Promise.resolve().then(async () => {
      try {
        if (!live()) return; resource.start(); await resource.reload(); if (!live()) return;
        const result = resource.getSnapshot(); command = null;
        writeError = result.phase === 'READY' ? null : result.error ?? Object.freeze({ status: 0, retryAt: null, message: 'Chưa xác minh được kết quả lưu hồ sơ.' });
        const outcome: ProfileUpdateResult['outcome'] = result.phase === 'READY' ? 'ACKNOWLEDGED'
          : writeError && [400, 403, 404, 409, 429].includes(writeError.status) ? 'REJECTED' : 'UNKNOWN';
        // Always read current persisted truth after a settled command. A lost
        // acknowledgement never becomes a fabricated successful save.
        const refreshed = read!.reload(); publish(); await refreshed;
        if (!current() || revision !== generation) return;
        return Object.freeze({ outcome, data: read!.getSnapshot().phase === 'READY' ? read!.getSnapshot().data : undefined });
      } finally { resource.stop(); if (command === ticket) { command = null; publish(); } }
    }); publish(); return ticket.promise;
  }
  return Object.freeze({
    getSnapshot: () => current() ? snapshot : suspended,
    subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    activate: () => { if (active) return; active = true; ++revision; writeError = null; const created = makeRead(); read = created; off = created.subscribe(publish); publish(); if (current() && read === created) created.start(); },
    deactivate: () => { active = false; ++revision; off?.(); off = null; read?.stop(); read = null; const prior = command; command = null; prior?.resource.stop(); snapshot = suspended; notify(); },
    isCurrent: (receipt: OwnProfile | undefined) => receiptCurrent(receipt) && !command,
    reload: () => { if (!current() || !read) return Promise.resolve(); if (command) return command.promise.then(() => undefined); writeError = null; return read.reload(); },
    update,
  });
}

export function useOwnProfile(enabled = true, focused = true) {
  const session = useSyncExternalStore(subscribeApiSession, getApiSession, getApiSession), lease = captureApiSession();
  const native = useRef({ state: AppState.currentState as string | null, epoch: 0 }), [epoch, setEpoch] = useState(0), [, expire] = useState(0);
  const live = useRef<ReturnType<typeof createOwnProfile> | null>(null);
  useEffect(() => { let active = true;
    const update = (state: string | null) => { if (!active) return; native.current = { state, epoch: native.current.epoch + 1 }; live.current?.deactivate(); setEpoch(native.current.epoch); };
    const subscription = AppState.isAvailable === false ? undefined : AppState.addEventListener('change', update);
    if (native.current.state !== AppState.currentState) update(AppState.currentState);
    return () => { active = false; subscription?.remove(); live.current?.deactivate(); };
  }, []);
  useEffect(() => { const expiry = Math.min(...(session?.scopes.map(scope => scope.expiresAt ? Date.parse(scope.expiresAt) : Infinity) ?? []));
    if (!Number.isFinite(expiry) || expiry <= Date.now()) return; let timer: ReturnType<typeof setTimeout>, active = true;
    const arm = () => { timer = setTimeout(() => { if (!active || !isApiSessionCurrent(lease)) return; if (Date.now() >= expiry) { live.current?.deactivate(); expire(value => value + 1); } else arm(); }, Math.min(2147483647, Math.max(1, expiry - Date.now()))); };
    arm(); return () => { active = false; clearTimeout(timer); };
  }, [session]);
  const allowed = enabled && focused && native.current.state === 'active' && AppState.currentState === 'active' && native.current.epoch === epoch && customerCan(session, 'account.self');
  // Successful same-lease token rotation is a new session publication too.
  // Obtain a new profile after it; never retry a refused old name receipt.
  const binding = useMemo(() => ({ active: false }), [session, lease.generation, lease.userId, lease.sessionId, enabled, focused, allowed, epoch]);
  const rendered = useRef(binding); rendered.current = binding;
  const currentView = () => rendered.current === binding && binding.active && focused && native.current.epoch === epoch && native.current.state === 'active'
    && AppState.currentState === 'active' && isApiSessionCurrent(lease) && getApiSession() === session;
  const cooldowns = useMemo(() => ({ read: createPublicResourceCooldown(), write: createPublicResourceCooldown() }), [lease.userId]);
  const controller = useMemo(() => createOwnProfile(lease, () => currentView() && allowed, cooldowns), [binding, cooldowns]); live.current = controller;
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  useEffect(() => { binding.active = true; if (allowed) controller.activate(); return () => { binding.active = false; controller.deactivate(); }; }, [binding, controller, allowed]);
  useEffect(() => { const value = snapshot.data, owner = getApiSession();
    if (controller.isCurrent(value) && !snapshot.writeError && owner && value && owner.user.fullName !== value.fullName)
      customerAuth.tryProjectName(value.fullName, lease);
  }, [controller, snapshot.data, snapshot.writeError]);
  return Object.freeze({ ...snapshot, binding, currentView,
    busy: snapshot.writing || snapshot.phase === 'IDLE' || snapshot.phase === 'LOADING',
    isCurrent: controller.isCurrent,
    reload: () => currentView() ? controller.reload() : Promise.resolve(),
    update: (receipt: OwnProfile, input: ProfilePatch) => currentView() ? controller.update(receipt, input) : Promise.resolve(undefined),
  });
}
