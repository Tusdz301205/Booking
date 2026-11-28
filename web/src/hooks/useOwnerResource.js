import {useEffect, useRef, useState} from 'react';
import toast from 'react-hot-toast';
import {bookingsApi, branchesApi, changeRequestsApi, combosApi, mediaApi, resultPhotosApi, servicesApi, staffApi} from '../api/apiClient';
import {useAuthStore} from '../store/authStore';
import {captureSessionGeneration, isSessionGenerationCurrent} from '../utils/sessionGeneration';

export function useOwnerResource({permission, businessId, branchId, serviceId, staffId, comboId, mediaId, mediaPurpose, photoId, bookingId, requestId, requestBookingId, requiredBranch = false, resourceKey = '', read, disabled = false}) {
  const user = useAuthStore(s => s.user), revision = useAuthStore(s => s.contextRevision ?? 0);
  const permitted = () => {
    const s = useAuthStore.getState();
    return ['catalog.manage', 'staff.manage', 'promotion.manage', 'booking.read', 'change.review', 'media.manage', 'branch.manage', 'reports.owner'].includes(permission) && Boolean(businessId) && (!requiredBranch || Boolean(branchId)) && s.activeContext().tenantId === businessId &&
      s.can(permission, {businessId, ...(branchId ? {branchId} : {})});
  };
  const allowed = permitted(), key = JSON.stringify([user?.id, user?.sessionId, revision, permission, businessId, branchId, serviceId, staffId, comboId, mediaId, mediaPurpose, photoId, bookingId, requestId, requestBookingId, requiredBranch, resourceKey, allowed]);
  const [state, setState] = useState({key: null, loading: true, value: null, error: '', mutationError: '', lastMutation: null});
  const [busy, setBusy] = useState(false), life = useRef({active: false}), renderKey = useRef(key), readRef = useRef(read), disabledRef = useRef(disabled);
  renderKey.current = key; readRef.current = read; disabledRef.current = disabled;
  const current = (owner, lease) => {
    const s = useAuthStore.getState();
    return life.current === owner && owner.active && owner.key === key && renderKey.current === key && owner.lease === lease &&
      isSessionGenerationCurrent(lease) && (s.contextRevision ?? 0) === revision &&
      s.user?.id === user?.id && s.user?.sessionId === user?.sessionId && permitted();
  };
  const load = async (duringWrite = false) => {
    const owner = life.current, lease = captureSessionGeneration();
    if (!allowed || !current(owner, lease) || owner.busy && !duringWrite) return;
    const sequence = ++owner.sequence; owner.loading = true;
    setState(s => ({...s, key, loading: true, error: '', value: s.key === key ? s.value : null}));
    try {
      if (branchId) {
        const branch = await branchesApi.getById(branchId);
        if (!current(owner, lease) || sequence !== owner.sequence) return;
        if (branch.id !== branchId || branch.businessId !== businessId) throw new Error('Chi nhánh không thuộc doanh nghiệp đang chọn.');
      }
      if (serviceId) {
        if (!branchId) throw new Error('Chọn chi nhánh của dịch vụ trước khi tiếp tục.');
        const service = await servicesApi.getById(serviceId);
        if (!current(owner, lease) || sequence !== owner.sequence) return;
        if (service.id !== serviceId || service.branchId !== branchId) throw new Error('Dịch vụ không thuộc chi nhánh đang chọn.');
      }
      if (staffId) {
        if (!branchId) throw new Error('Chọn chi nhánh của chuyên viên trước khi tiếp tục.');
        const staff = await staffApi.getById(staffId);
        if (!current(owner, lease) || sequence !== owner.sequence) return;
        if (staff.id !== staffId || staff.branchId !== branchId) throw new Error('Chuyên viên không thuộc chi nhánh đang chọn.');
      }
      if (comboId) {
        if (!branchId) throw new Error('Chọn chi nhánh của combo trước khi tiếp tục.');
        const combo = await combosApi.getById(comboId);
        if (!current(owner, lease) || sequence !== owner.sequence) return;
        if (combo.id !== comboId || combo.branchId !== branchId) throw new Error('Combo không thuộc chi nhánh đang chọn.');
      }
      let photo, media;
      if (photoId) {
        if (!serviceId) throw new Error('Chọn dịch vụ của ảnh kết quả trước khi tiếp tục.');
        photo = await resultPhotosApi.getById(photoId);
        if (!current(owner, lease) || sequence !== owner.sequence) return;
        if (photo.id !== photoId || photo.serviceId !== serviceId || mediaId && photo.mediaId !== mediaId) throw new Error('Ảnh kết quả không thuộc dịch vụ hoặc tệp đang chọn.');
      }
      if (mediaId) {
        media = await mediaApi.getMetadata(mediaId);
        if (!current(owner, lease) || sequence !== owner.sequence) return;
        if (media.id !== mediaId || media.businessId !== businessId || media.branchId !== null && media.branchId !== branchId || !['PROMOTIONAL','RESULT','CONSENT_PROOF'].includes(media.purpose) || mediaPurpose && media.purpose !== mediaPurpose) throw new Error('Tệp không thuộc phạm vi hoặc mục đích đang chọn.');
      }
      let booking;
      if (bookingId) {
        if (!branchId) throw new Error('Chọn chi nhánh của lịch hẹn trước khi tiếp tục.');
        booking = await bookingsApi.getById(bookingId);
        if (!current(owner, lease) || sequence !== owner.sequence) return;
        if (booking.id !== bookingId || booking.branch?.id !== branchId || booking.branch?.business?.id !== businessId) throw new Error('Lịch hẹn không thuộc chi nhánh và doanh nghiệp đang chọn.');
      }
      let changeRequest;
      if (requestId) {
        if (!branchId) throw new Error('Chọn chi nhánh của yêu cầu trước khi tiếp tục.');
        changeRequest = await changeRequestsApi.getById(requestId);
        if (!current(owner, lease) || sequence !== owner.sequence) return;
        if (changeRequest.id !== requestId || changeRequest.bookingId !== changeRequest.booking?.id || requestBookingId && changeRequest.bookingId !== requestBookingId || changeRequest.booking?.branch?.id !== branchId || changeRequest.booking?.branch?.business?.id !== businessId) throw new Error('Yêu cầu không thuộc lịch hẹn, chi nhánh và doanh nghiệp đang chọn.');
      }
      const value = await readRef.current(booking, changeRequest, {photo, media});
      if (current(owner, lease) && sequence === owner.sequence) setState({key, loading: false, value, error: '', mutationError: '', lastMutation: owner.lastMutation});
    } catch (error) {
      if (current(owner, lease) && sequence === owner.sequence) setState(s => ({...s, key, loading: false, error: error.message}));
    } finally {if (sequence === owner.sequence) owner.loading = false;}
  };
  useEffect(() => {
    const owner = {active: true, key, lease: captureSessionGeneration(), busy: false, loading: false, sequence: 0, lastMutation: null};
    life.current = owner; setBusy(false); void load();
    return () => {owner.active = false;};
  }, [key]);
  const ready = allowed && state.key === key && !state.loading && !state.error;
  const canEdit = () => ready && !disabledRef.current && !life.current.busy && !life.current.loading && current(life.current, captureSessionGeneration());
  const mutate = async (operation, message) => {
    const owner = life.current, lease = captureSessionGeneration();
    if (!canEdit()) return false;
    owner.busy = true; owner.lastMutation = null; setBusy(true);
    setState(s => ({...s, mutationError: '', lastMutation: null}));
    try {
      const result = await operation();
      if (!current(owner, lease)) return false;
      owner.lastMutation = result; setState(s => ({...s, lastMutation: result})); toast.success(message);
      // A committed write remains successful even if this following read fails.
      await load(true); return current(owner, lease);
    } catch (error) {
      if (current(owner, lease)) setState(s => ({...s, mutationError: error.message}));
      return false;
    } finally {owner.busy = false; if (current(owner, lease)) setBusy(false);}
  };
  return {...state, key, allowed, ready, busy, loading: state.key !== key || state.loading,
    value: state.key === key ? state.value : null, error: state.key === key ? state.error : '',
    mutationError: state.key === key ? state.mutationError : '', lastMutation: state.key === key ? state.lastMutation : null,
    reload: () => load(), mutate, canEdit, isCurrent: () => current(life.current, captureSessionGeneration()),
    clearMutationError: () => {if (canEdit()) setState(s => ({...s, mutationError: ''}));}};
}
