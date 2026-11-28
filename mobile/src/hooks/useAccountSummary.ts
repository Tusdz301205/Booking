import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { captureApiSession, getApiSession, isApiSessionCurrent, subscribeApiSession } from '../api/client';
import { bookingStatsApi } from '../api/bookingStats';
import { savedServicesApi } from '../api/savedServices';
import { createPublicResource, createPublicResourceCooldown } from '../context/publicResource';
import { customerCan } from '../utils/customerSession';
import { ApiError } from '../utils/requestError';
import type { useAuth } from '../context/AuthContext';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { AuthStackParamList } from '../navigation/authTypes';

const suspended = Object.freeze({ phase: 'SUSPENDED' as const, data: undefined, error: null });
export function useAccountSummary(enabled = true, focused = true) {
  const session = useSyncExternalStore(subscribeApiSession, getApiSession, getApiSession), lease = captureApiSession();
  const native = useRef({ state: AppState.currentState as string | null, epoch: 0 }), [epoch, setEpoch] = useState(0), [, expire] = useState(0);
  const reads = useRef<readonly { stop: () => void }[]>([]);
  useEffect(() => { let active = true; const update = (state: string | null) => { if (!active) return; native.current = { state, epoch: native.current.epoch + 1 };
    for (const resource of reads.current) resource.stop(); setEpoch(native.current.epoch); };
    const subscription = AppState.isAvailable === false ? undefined : AppState.addEventListener('change', update);
    if (native.current.state !== AppState.currentState) update(AppState.currentState);
    return () => { active = false; subscription?.remove(); for (const resource of reads.current) resource.stop(); };
  }, []);
  useEffect(() => { const expiry = Math.min(...(session?.scopes.map(s => s.expiresAt ? Date.parse(s.expiresAt) : Infinity) ?? []));
    if (!Number.isFinite(expiry) || expiry <= Date.now()) return; let active = true, timer: ReturnType<typeof setTimeout>;
    const arm = () => { timer = setTimeout(() => { if (!active || !isApiSessionCurrent(lease)) return; if (Date.now() >= expiry) { for (const resource of reads.current) resource.stop(); expire(n => n + 1); } else arm(); }, Math.min(2147483647, Math.max(1, expiry - Date.now()))); };
    arm(); return () => { active = false; clearTimeout(timer); };
  }, [session]);
  const foreground = focused && native.current.state === 'active' && AppState.currentState === 'active' && native.current.epoch === epoch;
  const allowed = enabled && foreground && customerCan(session, 'account.self');
  const binding = useMemo(() => ({ active: false }), [session, lease.generation, enabled, focused, allowed, epoch]);
  const rendered = useRef(binding); rendered.current = binding;
  const currentView = () => rendered.current === binding && binding.active && focused && native.current.epoch === epoch && native.current.state === 'active'
    && AppState.currentState === 'active' && isApiSessionCurrent(lease) && getApiSession() === session;
  const current = () => currentView() && allowed && customerCan(getApiSession(), 'account.self');
  const cooldowns = useMemo(() => ({ stats: createPublicResourceCooldown(), saved: createPublicResourceCooldown() }), [lease.userId]);
  const resources = useMemo(() => {
    const loader = <T,>(load: (options: Readonly<{ signal: AbortSignal }>) => Promise<T>) => async (options: Readonly<{ signal: AbortSignal }>) => {
      const check = () => { if (!current() || options.signal.aborted) throw new ApiError('Lượt xem tài khoản đã thay đổi.', 0); }; check();
      try { const result = await load(options); check(); return result; } catch (error) { check(); throw error; }
    };
    return { stats: createPublicResource(loader(options => bookingStatsApi.get({}, lease, options)), cooldowns.stats),
      saved: createPublicResource(loader(options => savedServicesApi.list({ page: 1, limit: 1 }, lease, options)), cooldowns.saved) };
  }, [binding, cooldowns]);
  reads.current = [resources.stats, resources.saved];
  const rawStats = useSyncExternalStore(resources.stats.subscribe, resources.stats.getSnapshot, resources.stats.getSnapshot), rawSaved = useSyncExternalStore(resources.saved.subscribe, resources.saved.getSnapshot, resources.saved.getSnapshot);
  useEffect(() => { binding.active = true; if (allowed) { resources.stats.start(); resources.saved.start(); }
    return () => { binding.active = false; resources.stats.stop(); resources.saved.stop(); };
  }, [binding, resources, allowed]);
  const stats = allowed ? rawStats : suspended, saved = allowed ? rawSaved : suspended;
  return Object.freeze({ binding, currentView, foreground, stats, saved, user: allowed ? session!.user : null,
    upcoming: stats.data ? stats.data.byStatus.PENDING + stats.data.byStatus.CONFIRMED + stats.data.byStatus.CHECKED_IN : null,
    savedTotal: saved.data?.total ?? null,
    reload: () => current() ? Promise.all([resources.stats.reload(), resources.saved.reload()]).then(() => undefined) : Promise.resolve(),
  });
}
export function useAccountActions(flow: ReturnType<typeof useAccountSummary>, auth: ReturnType<typeof useAuth>, focused: boolean,
  navigation: { goBack: () => void; getParent: <T>() => T | undefined }) {
  const life = useRef({ active: true, focused, epoch: 0 });
  if (life.current.focused !== focused) { life.current.focused = focused; life.current.epoch++; }
  const epoch = life.current.epoch;
  useEffect(() => { life.current.active = true; const subscription = AppState.isAvailable === false ? undefined : AppState.addEventListener('change', () => { life.current.epoch++; });
    return () => { life.current.active = false; subscription?.remove(); };
  }, []);
  const run = (work: () => void, privateOnly = true) => { if (flow.currentView() && (!privateOnly || customerCan(getApiSession(), 'account.self'))) work(); };
  const login = (register = false) => run(() => navigation.getParent<NativeStackNavigationProp<AuthStackParamList>>()?.navigate(register ? 'Register' : 'Login', { returnTo: 'account' }), false);
  const recover = async () => { if (!flow.currentView()) return; try { const pending = auth.logout(), signedOut = captureApiSession(); await pending;
    if (life.current.active && life.current.focused && life.current.epoch === epoch && AppState.currentState === 'active' && isApiSessionCurrent(signedOut) && getApiSession() === null)
      navigation.getParent<NativeStackNavigationProp<AuthStackParamList>>()?.navigate('Login', { returnTo: 'account' });
  } catch { /* Current AuthContext exposes session/storage recovery. */ } };
  return { run, login, recover, logout: () => run(() => { void auth.logout().catch(() => {}); }), back: () => run(navigation.goBack, false) };
}
