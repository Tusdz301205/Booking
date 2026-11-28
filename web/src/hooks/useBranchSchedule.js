import {useEffect, useRef, useState} from 'react';
import toast from 'react-hot-toast';
import {branchesApi} from '../api/apiClient';
import {useAuthStore} from '../store/authStore';
import {captureSessionGeneration, isSessionGenerationCurrent} from '../utils/sessionGeneration';
import {useBranchWorkspaceLock} from '../components/layout/BranchWorkspace';

// Read and write the selected Branch only. Each editor has its own lifecycle;
// a successful calendar write remains successful if its following GET fails.
export function useBranchSchedule({businessId, branchId, read, resourceKey = '', disabled = false}) {
  const user = useAuthStore(s => s.user), revision = useAuthStore(s => s.contextRevision ?? 0);
  const allowed = Boolean(businessId && branchId) && useAuthStore.getState().can('branch.manage');
  const key = JSON.stringify([user?.id, user?.sessionId, revision, businessId, branchId, resourceKey, allowed]);
  const [state, setState] = useState({key: null, loading: true, error: '', mutationError: '', value: null, lastMutation: null});
  const [busy, setBusy] = useState(false), life = useRef({active: false, busy: false, sequence: 0});
  useBranchWorkspaceLock(busy);
  const renderKey = useRef(key), readRef = useRef(read), disabledRef = useRef(disabled);
  renderKey.current = key; readRef.current = read; disabledRef.current = disabled;
  const current = (owner, lease) => {
    const s = useAuthStore.getState();
    return life.current === owner && owner.active && renderKey.current === key && owner.key === key &&
      isSessionGenerationCurrent(lease) && (s.contextRevision ?? 0) === revision &&
      s.user?.id === user?.id && s.user?.sessionId === user?.sessionId &&
      s.activeContext().tenantId === businessId && s.can('branch.manage');
  };
  const load = async (duringMutation = false) => {
    const owner = life.current, lease = captureSessionGeneration();
    if (!allowed || !current(owner, lease) || owner.busy && !duringMutation) return;
    const sequence = ++owner.sequence;
    setState(s => ({...s, key, loading: true, error: '', value: s.key === key ? s.value : null, lastMutation: owner.lastMutation ?? null}));
    try {
      const branch = await branchesApi.getById(branchId);
      if (!current(owner, lease) || owner.sequence !== sequence) return;
      if (branch.id !== branchId || branch.businessId !== businessId) throw new Error('Chi nhánh không thuộc doanh nghiệp đang chọn.');
      const value = await readRef.current();
      if (current(owner, lease) && owner.sequence === sequence) setState({key, loading: false, error: '', mutationError: '', value, lastMutation: owner.lastMutation ?? null});
    } catch (error) {
      if (current(owner, lease) && owner.sequence === sequence) setState(s => ({...s, key, loading: false, error: error.message, lastMutation: owner.lastMutation ?? null}));
    }
  };
  useEffect(() => {
    const owner = {active: true, key, busy: false, sequence: 0, lastMutation: null};
    life.current = owner; setBusy(false); void load();
    return () => {owner.active = false;};
  }, [key]);
  const ready = allowed && state.key === key && !state.loading && !state.error;
  const mutate = async (operation, successMessage) => {
    const owner = life.current, lease = captureSessionGeneration();
    if (!ready || disabledRef.current || owner.busy || !current(owner, lease)) return false;
    owner.busy = true; owner.lastMutation = null; setBusy(true);
    setState(s => ({...s, mutationError: '', lastMutation: null}));
    try {
      const result = await operation();
      if (!current(owner, lease)) return false;
      owner.lastMutation = result; setState(s => ({...s, lastMutation: result}));
      toast.success(successMessage);
      await load(true);
      return current(owner, lease);
    } catch (error) {
      if (current(owner, lease)) setState(s => ({...s, mutationError: error.message}));
      return false;
    } finally {
      owner.busy = false;
      if (current(owner, lease)) setBusy(false);
    }
  };
  return {...state, allowed, ready, busy, loading: state.key !== key || state.loading,
    lastMutation: state.key === key ? state.lastMutation : null,
    reload: () => load(), mutate, canEdit: () => ready && !disabledRef.current && !life.current.busy && current(life.current, captureSessionGeneration())};
}
