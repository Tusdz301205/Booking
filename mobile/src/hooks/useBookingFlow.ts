import {cachedBookingDraft,readNativeBookingDraft,saveNativeBookingDraft,clearNativeBookingDraft,type BookingDraftForm} from '../utils/bookingDraft';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { captureApiSession, getApiSession, isApiSessionCurrent, subscribeApiSession } from '../api/client';
import { selfBookingPolicyApi } from '../api/selfBookingPolicy';
import { pricePreviewApi } from '../api/pricePreview';
import { bookingAvailabilityApi } from '../api/bookingAvailability';
import { createBookingCheckout } from '../context/bookingCheckout';
import { createRecurringCheckout } from '../context/recurringCheckout';
import { recurringPreviewApi } from '../api/recurringPreview';
import type { RecurringFrequency, RecurringPreview } from '../types/recurringPreview';
import { recurringPreviewInput } from '../utils/recurringPreviewContract';
import { recurringCreateInput } from '../utils/recurringCreateContract';
import { useRecurringPreview } from './useRecurringPreview';
import type { BookingServiceChoice, BrowseStackParamList, CustomerBookingIntent } from '../navigation/customerTypes';
import type { PublicBookingSelection } from '../types/bookingSelection';
import type { PublicBookingAvailability, PublicBookingSlot } from '../types/bookingAvailability';
import type { PublicPricePreview } from '../types/pricePreview';
import type { SelfBookingPolicy } from '../types/selfBookingPolicy';
import { bookingSelectionIntent } from '../utils/bookingSelectionContract';
import { bookingCreateInput } from '../utils/bookingCreateContract';
import { pricePreviewInput } from '../utils/pricePreviewContract';
import { catalogId } from '../utils/catalogContract';
import { createBookingSlotClock, readBookingMonotonic } from '../utils/bookingSlotClock';
import { customerCan } from '../utils/customerSession';
import { ApiError } from '../utils/requestError';
import { useBookingSelection } from './useBookingSelection';
import { usePricePreview } from './usePricePreview';
import { useBookingAvailability } from './useBookingAvailability';
import { useDiscoveryResource } from './useDiscoveryResource';

const checkout = createBookingCheckout();
const recurringCheckout = createRecurringCheckout();
let consumers = 0, nativeSubscription: ReturnType<typeof AppState.addEventListener> | undefined;
let sent: Readonly<{ owner: string; primary: PublicBookingSelection; quote: PublicPricePreview; slot: PublicBookingSlot; recurrence?: RecurringPreview }> | undefined;
function retainCheckout() {
  if (++consumers === 1) {
    if (AppState.currentState === 'active') { checkout.start(); recurringCheckout.start(); }
    nativeSubscription = AppState.isAvailable === false ? undefined : AppState.addEventListener('change', state => {
      checkout.stop(); recurringCheckout.stop(); if (state === 'active' && consumers > 0) { checkout.start(); recurringCheckout.start(); }
    });
  }
  return () => { if (--consumers === 0) { nativeSubscription?.remove(); nativeSubscription = undefined; checkout.stop(); recurringCheckout.stop(); } };
}
export const bookingDay = (instant: string | number = Date.now()) => new Date(+new Date(instant) + 7 * 3600000).toISOString().slice(0, 10);
export const bookingClock = (instant: string) => new Date(Date.parse(instant) + 7 * 3600000).toISOString().slice(11, 16);
export const bookingDate = (instant: string) => { const [year, month, day] = bookingDay(instant).split('-'); return `${day}/${month}/${year}`; };
const quoteIdentity = (quote: PublicPricePreview) => JSON.stringify([quote.items, quote.totalOriginalAmount, quote.totalDiscountAmount, quote.totalEstimatedAmount, quote.durationMinutes, quote.bookingQuote, quote.deposit, quote.walletDeposit]);
const policyIdentity = (policy: SelfBookingPolicy) => JSON.stringify([policy.businessId, policy.score, policy.warningLevel, policy.acknowledgmentRequired, policy.selfBookingAllowed, policy.lateCancellations, policy.noShows, policy.restriction]);
const recurrenceIdentity = (preview: RecurringPreview) => JSON.stringify([preview.customerPolicy, preview.blockingReasons, preview.canCreate,
  preview.occurrences.map(row => [row.ordinal, row.startAt, row.endAt, row.available, row.reasonCode, quoteIdentity(row.quote), row.assignments])]);
const recurrenceAllowed = (preview: RecurringPreview, acknowledged: boolean) => preview.customerPolicy.selfBookingAllowed && preview.occurrences.every(row => row.available)
  && preview.blockingReasons.every(reason => reason === 'WARNING_ACKNOWLEDGMENT_REQUIRED' && acknowledged);
const recurrenceSlot = (preview: RecurringPreview | undefined): PublicBookingSlot | undefined => {
  const row = preview?.occurrences[0]; if (!row?.available || !row.assignments.length) return undefined;
  const one = row.assignments.every(item => item.staffId === row.assignments[0].staffId);
  return Object.freeze({ start: row.startAt, end: row.endAt, assignments: row.assignments, staffId: one ? row.assignments[0].staffId : null, staffName: one ? row.assignments[0].staffName : null });
};
type Form=BookingDraftForm;
type Picked = Readonly<{ key: string; receipt: PublicBookingAvailability; slot: PublicBookingSlot }>;
type Flight = { controller: AbortController; promise: Promise<void>; cancel: () => void };

export function useBookingFlow(input: CustomerBookingIntent, focused: boolean) {
  const session = useSyncExternalStore(subscribeApiSession, getApiSession, getApiSession), lease = captureApiSession();
  const authenticated = customerCan(session, 'customer.booking');
  const [, expireAuthorization] = useState(0);
  useEffect(() => {
    const expiry = Math.min(...(session?.scopes.map(scope => scope.expiresAt ? Date.parse(scope.expiresAt) : Infinity) ?? []));
    if (!Number.isFinite(expiry) || expiry <= Date.now()) return;
    let timer: ReturnType<typeof setTimeout>;
    const arm = () => { timer = setTimeout(() => { if (Date.now() >= expiry) expireAuthorization(value => value + 1); else arm(); }, Math.min(2147483647, Math.max(1, expiry - Date.now()))); };
    arm(); return () => clearTimeout(timer);
  }, [session]);
  let route: CustomerBookingIntent | undefined;
  try { route = bookingSelectionIntent(input); } catch { /* The selection hook exposes the actual400. */ }
  const routeKey = route ? JSON.stringify(route) : 'INVALID', formKey = `${routeKey}:${session?.user.id ?? 'guest'}:${session?.sessionId??''}`;
  const seed = (): Form => ({ key: formKey, choices: route?.serviceIds?.map(serviceId => ({ serviceId, quantity: 1 })) ?? [], staffId: route?.initialStaffId,
    variants: {}, date: bookingDay(), name: authenticated ? session!.user.fullName : '', phone: '', email: authenticated ? session!.user.email : '', consent: false, comboQuantity: 1, promotionCode: '', note: '', recurring: false, frequency: 'WEEKLY', occurrenceCount: '4', staffMode: route?.initialStaffId ? 'SAME_STAFF' : 'ANY_AVAILABLE' });
  const [savedForm, setForm] = useState<Form>(()=>{const draft=cachedBookingDraft(routeKey);return draft?{...draft.form,key:formKey,consent:false}:seed();}), form = savedForm.key === formKey ? savedForm : seed();
  useEffect(() => { if (savedForm.key !== formKey) setForm(seed()); }, [formKey, savedForm.key]);
  const [draftLoading,setDraftLoading]=useState(authenticated&&!cachedBookingDraft(routeKey));
  const pendingDraftSlot=useRef<{start:string;signature:string}|undefined>(undefined);
  const draftSignature=(value:Form)=>JSON.stringify([value.choices,value.staffId,value.variants,value.date]);
  useEffect(()=>{
   let active=true;if(!authenticated||!route){setDraftLoading(false);return;}
   setDraftLoading(true);
   void readNativeBookingDraft(routeKey).then(draft=>{
    if(!active||!isApiSessionCurrent(lease))return;
    if(draft){const restored={...draft.form,key:formKey,consent:false};setForm(restored);pendingDraftSlot.current=draft.slotStart?{start:draft.slotStart,signature:draftSignature(restored)}:undefined;}
    setDraftLoading(false);
   });return()=>{active=false;};
  },[formKey,lease.generation]);
  const native = useRef<{ epoch: number; state: string | null }>({ epoch: 0, state: AppState.currentState }), [epoch, setEpoch] = useState(0);
  const mounted = useRef(false), revision = useRef(0), routeRef = useRef(formKey), rendered = useRef<object | null>(null);
  routeRef.current = formKey;
  const privateFlights = useRef(new Set<AbortController>()), flight = useRef<Flight | null>(null), [preparing, setPreparing] = useState(false);
  const [localError, setLocalError] = useState<Readonly<{ status: number; message: string; retryAt: number | null }> | null>(null);
  const cooldown = useRef<number | null>(null);
  useEffect(() => {
    mounted.current = true; const release = retainCheckout();
    const update = (state: string | null) => {
      native.current = { state, epoch: native.current.epoch + 1 }; ++revision.current;
      for (const controller of privateFlights.current) controller.abort(); privateFlights.current.clear();
      flight.current?.cancel(); setEpoch(native.current.epoch);
    };
    const subscription = AppState.isAvailable === false ? undefined : AppState.addEventListener('change', update);
    if (native.current.state !== AppState.currentState) update(AppState.currentState);
    return () => { mounted.current = false; ++revision.current; subscription?.remove(); for (const controller of privateFlights.current) controller.abort(); privateFlights.current.clear(); flight.current?.cancel(); release(); };
  }, []);
  const nativeCurrent = () => native.current.epoch === epoch && native.current.state === 'active' && AppState.currentState === 'active';
  const singleState = useSyncExternalStore(checkout.subscribe, checkout.getSnapshot, checkout.getSnapshot);
  const recurringState = useSyncExternalStore(recurringCheckout.subscribe, recurringCheckout.getSnapshot, recurringCheckout.getSnapshot);
  const recurring = recurringState.locked || form.recurring && !singleState.locked;
  const store = recurring ? recurringCheckout : checkout, state = recurring ? recurringState : singleState;
  const command = checkout.bind(lease), recurringCommand = recurringCheckout.bind(lease);
  const retained = authenticated && state.phase !== 'SUSPENDED' && state.locked && sent?.owner === session?.user.id ? sent : undefined;
  const visible = focused && nativeCurrent(), reads = visible && !state.locked&&!draftLoading;
  const intent = route ? route.comboId !== undefined ? route : { branchId: route.branchId, serviceIds: form.choices.map(choice => choice.serviceId), ...(form.staffId ? { initialStaffId: form.staffId } : {}) } : input;
  const selection = useBookingSelection(intent, reads), primary = selection.data;
  let recipe: ReturnType<typeof pricePreviewInput> | undefined;
  if (primary) { try { recipe = pricePreviewInput({ branchId: primary.branch.id, ...(form.promotionCode ? {promotionCode:form.promotionCode} : {}), selections: primary.kind === 'combo'
    ? [{ comboId: primary.combo.id, quantity: form.comboQuantity, ...(form.staffId ? { staffId: form.staffId } : {}) }]
    : form.choices.map(choice => ({ ...choice, ...(form.variants[choice.serviceId] ? { variantId: form.variants[choice.serviceId] } : {}), ...(form.staffId ? { staffId: form.staffId } : {}) })) }); } catch { /* An invalid recipe stays unavailable. */ } }
  const recipeKey = recipe ? JSON.stringify(recipe) : '', price = usePricePreview(recipe, primary, reads);
  const availability = useBookingAvailability(recipe && primary ? { ...recipe, date: form.date } : undefined, price.data, reads);
  const slotKey = JSON.stringify([recipeKey, form.date]);
  const restoreSlot = useRef<{key:string;start:string}|undefined>(undefined);
  const timelineKey = JSON.stringify([recipe?.selections,form.date]);
  const [picked, setPicked] = useState<Picked | undefined>(), selectedSlot = picked?.key === slotKey && availability.canSelect(picked.receipt, picked.slot) ? picked.slot : undefined;
  useEffect(() => {
    const restore = restoreSlot.current;
    if (!restore) return;
    if (restore.key !== timelineKey || !visible || !isApiSessionCurrent(lease)) {restoreSlot.current=undefined;return;}
    if (availability.data && availability.isCurrent(availability.data)) {
      const slot = availability.slots?.find(slot=>slot.start===restore.start);
      restoreSlot.current=undefined;
      if (slot && availability.canSelect(availability.data,slot)) setPicked({key:slotKey,receipt:availability.data,slot});
    }
  },[availability.data,timelineKey,slotKey,visible,lease.generation]);
  useEffect(()=>{
   const draft=pendingDraftSlot.current;if(!draft||draftLoading)return;
   if(draft.signature!==draftSignature(form)){pendingDraftSlot.current=undefined;return;}
   if(!availability.data||!availability.isCurrent(availability.data))return;
   pendingDraftSlot.current=undefined;const actual=availability.slots?.find(slot=>slot.start===draft.start);
   if(actual&&availability.canSelect(availability.data,actual))setPicked({key:slotKey,receipt:availability.data,slot:actual});
   else setLocalError({status:409,message:'Giờ trong bản nháp không còn trống. Hãy chọn giờ mới; các lựa chọn khác vẫn được giữ.',retryAt:null});
  },[availability.data,draftLoading,form,slotKey]);
  useEffect(()=>{
   if(draftLoading||!authenticated||!session||!route||!isApiSessionCurrent(lease))return;
   if(state.phase==='CREATED'){clearNativeBookingDraft(routeKey);return;}
   saveNativeBookingDraft({owner:session.user.id,sessionId:session.sessionId,routeKey,intent:route,form:{...form,consent:false},slotStart:picked?.key===slotKey?picked.slot.start:pendingDraftSlot.current?.start,savedAt:Date.now(),unresolved:state.locked});
  },[form,picked,state.phase,draftLoading]);
  let recurrenceRequest: ReturnType<typeof recurringPreviewInput> | undefined;
  if (recurring && recipe && selectedSlot) { try { recurrenceRequest = recurringPreviewInput({ ...recipe, selections: recipe.selections.map(row => { const { staffId: _staff, ...unit } = row; return unit; }),
    staffMode: form.staffMode, ...(form.staffMode === 'SAME_STAFF' && form.staffId ? { staffId: form.staffId } : {}), frequency: form.frequency,
    occurrenceCount: /^([1-9]|1[0-2])$/.test(form.occurrenceCount) ? Number(form.occurrenceCount) : 0, startDate: form.date, preferredTime: bookingClock(selectedSlot.start) }); } catch { /* Invalid finite settings cannot preview or create. */ } }
  const recurrence = useRecurringPreview(recurrenceRequest, primary?.business.id, primary, reads && recurring);
  const policyBinding = useMemo(() => ({}), [primary, lease.generation, lease.userId, lease.sessionId, epoch, authenticated, reads]);
  const policyRendered = useRef(policyBinding); policyRendered.current = policyBinding;
  const policyFetcher = useMemo(() => async (options: Readonly<{ signal: AbortSignal }>) => {
    const current = () => {
      if (policyRendered.current !== policyBinding || !isApiSessionCurrent(lease) || !nativeCurrent() || options.signal.aborted) throw new ApiError('Lượt xem chính sách đã thay đổi.', 0);
    };
    current(); if (!primary || !authenticated) throw new ApiError('Vui lòng đăng nhập để đặt lịch.', 403);
    const controller = new AbortController(), abort = () => { controller.abort(); privateFlights.current.delete(controller); };
    privateFlights.current.add(controller); options.signal.addEventListener('abort', abort, { once: true });
    try { const data = await selfBookingPolicyApi.get({ branchId: primary.branch.id, businessId: primary.business.id }, lease, { signal: controller.signal }); current(); return data; }
    catch (reason) { current(); throw reason; }
    finally { options.signal.removeEventListener('abort', abort); privateFlights.current.delete(controller); }
  }, [policyBinding]);
  const policy = useDiscoveryResource(policyFetcher, reads && authenticated && Boolean(primary));
  const effectivePolicy = recurring ? recurrence.data?.customerPolicy : policy.data;
  const [ack, setAck] = useState<Readonly<{ receipt: object; value: boolean }> | undefined>();
  const acknowledged = effectivePolicy !== undefined && ack?.receipt === effectivePolicy && ack.value;
  const [review, setReview] = useState<object | null>(null), reviewRef = useRef<object | null>(null);
  const version = revision.current;
  const binding = useMemo(() => ({}), [form, primary, price.data, policy.data, availability.data, selectedSlot, availability.slotTime, state, recurrence.data, recurring, epoch, focused, lease.generation, lease.userId, lease.sessionId, version, acknowledged]);
  rendered.current = binding;
  const current = () => mounted.current && visible && nativeCurrent() && isApiSessionCurrent(lease) && rendered.current === binding && revision.current === version;
  const retryAt = Math.max(cooldown.current ?? 0, state.retryAt ?? 0) || null;
  const blocked = retryAt !== null && retryAt > Date.now();
  const locked = state.locked || preparing || flight.current !== null||draftLoading;
  const editable = () => !draftLoading&&current() && !checkout.getSnapshot().locked && !recurringCheckout.getSnapshot().locked && flight.current === null;
  const invalidate = (clearSlot = true) => {
    if (checkout.getSnapshot().phase === 'REJECTED' && command.reset()) sent = undefined;
    if (recurringCheckout.getSnapshot().phase === 'REJECTED' && recurringCommand.reset()) sent = undefined;
    ++revision.current; reviewRef.current = null; setReview(null); if (clearSlot){setPicked(undefined);pendingDraftSlot.current=undefined;} setLocalError(null);
  };
  const edit = (patch: Partial<Form>, clearSlot = true) => { if (!editable()) return; invalidate(clearSlot); setForm({ ...form, ...patch }); };
  let contactValid = false;
  try { if (recipe && selectedSlot) { bookingCreateInput({ ...recipe, startAt: selectedSlot.start, contact: { name: form.name, phone: form.phone, email: form.email }, note: form.note, violationAcknowledged: Boolean(acknowledged) }); contactValid = true; } } catch { /* Display required contact instructions. */ }
  const ready = Boolean(reads && authenticated && primary && recipe && price.data && selectedSlot && contactValid && form.consent && effectivePolicy?.selfBookingAllowed && (!effectivePolicy.acknowledgmentRequired || acknowledged) && !locked && !blocked
    && (!recurring || recurrenceRequest && recurrence.data && recurrence.isCurrent(recurrence.data) && recurrenceAllowed(recurrence.data, Boolean(acknowledged))));
  const reviewVisible = review === binding && reviewRef.current === binding;
  const submit = (): Promise<void> => {
    if (flight.current) return flight.current.promise;
    if (!current() || !ready || !recipe || !primary || !price.data || !selectedSlot || !picked || reviewRef.current !== binding) return Promise.resolve();
    const body = bookingCreateInput({ ...recipe, startAt: selectedSlot.start, contact: { name: form.name, phone: form.phone, email: form.email }, note: form.note, violationAcknowledged: Boolean(acknowledged) });
    const planBody = recurring && recurrenceRequest ? recurringCreateInput({ ...recurrenceRequest, contact: body.contact, note: body.note, violationAcknowledged: body.violationAcknowledged }) : undefined;
    const controller = new AbortController(); let cancel!: () => void;
    const cancelled = new Promise<never>((_resolve, reject) => { cancel = () => { controller.abort(); reject(new ApiError('Lượt kiểm tra đặt lịch đã dừng. Vui lòng xem lại.', 0)); }; });
    const owns = () => { if (!current() || controller.signal.aborted || !selection.isCurrent(primary) || !availability.canSelect(picked.receipt, selectedSlot)) throw new ApiError('Lựa chọn đặt lịch đã thay đổi. Vui lòng chọn lại.', 409); };
    let handedOff = false;
    const work = Promise.resolve().then(async () => {
      owns();
      if (recurring) {
        if (!planBody || !recurrence.data || !recurrence.isCurrent(recurrence.data)) throw new ApiError('Cần xem lại đủ các lần hẹn trước khi gửi.', 409);
        const fresh = await recurringPreviewApi.preview(recurrenceRequest!, primary.business.id, lease, { signal: controller.signal }); owns();
        if (!recurrence.isCurrent(recurrence.data) || recurrenceIdentity(fresh) !== recurrenceIdentity(recurrence.data) || !recurrenceAllowed(fresh, Boolean(acknowledged))) {
          void recurrence.reload(); throw new ApiError('Lịch định kỳ, giá hoặc chính sách đã thay đổi. Vui lòng xem lại toàn bộ chuỗi lịch.', 409);
        }
        // Do not start a plan if its first date has aged during this fresh read.
        if (Date.parse(fresh.occurrences[0].startAt) <= Date.parse(fresh.serverNow)) throw new ApiError('Giờ bắt đầu đã qua. Vui lòng chọn lại.', 409);
        handedOff = true; sent = Object.freeze({ owner: session!.user.id, primary, quote: fresh.occurrences[0].quote, slot: recurrenceSlot(fresh)!, recurrence: fresh });
        reviewRef.current = null; if (mounted.current) setReview(null);
        await recurringCommand.confirm({...planBody,bookingQuote:fresh.occurrences[0].quote.bookingQuote,...((fresh.occurrences[0].quote.walletDeposit||fresh.occurrences[0].quote.deposit)?{depositQuote:(fresh.occurrences[0].quote.walletDeposit||fresh.occurrences[0].quote.deposit)!.quote}:{})});
        if (recurringCheckout.getSnapshot().phase === 'REJECTED' && recurringCheckout.getSnapshot().error?.status === 409 && mounted.current && isApiSessionCurrent(lease) && routeRef.current === formKey && native.current.epoch === epoch && revision.current === version) {
          ++revision.current; setPicked(undefined); void recurrence.reload(); void availability.reload();
        }
        return;
      }
      const freshPolicy = await selfBookingPolicyApi.get({ branchId: primary.branch.id, businessId: primary.business.id }, lease, { signal: controller.signal }); owns();
      if (!freshPolicy.selfBookingAllowed || freshPolicy.acknowledgmentRequired && !acknowledged) { void policy.reload(); throw new ApiError(freshPolicy.selfBookingAllowed ? 'Cần xác nhận cảnh báo chính sách mới trước khi gửi.' : 'Tài khoản đang bị hạn chế tự đặt lịch tại cơ sở này.', freshPolicy.selfBookingAllowed ? 409 : 403); }
      if (!policy.data || policyIdentity(freshPolicy) !== policyIdentity(policy.data)) { void policy.reload(); throw new ApiError('Chính sách đặt lịch đã thay đổi. Vui lòng xem lại cảnh báo trước khi gửi.', 409); }
      const freshPrice = await pricePreviewApi.preview(recipe, { signal: controller.signal }); owns();
      if (quoteIdentity(freshPrice) !== quoteIdentity(price.data!)) { void price.reload(); throw new ApiError('Giá hoặc lựa chọn đã thay đổi. Vui lòng xem lại trước khi xác nhận.', 409); }
      const started = readBookingMonotonic(), freshSlots = await bookingAvailabilityApi.list({ ...recipe, date: form.date }, freshPrice, { signal: controller.signal }); owns();
      const actualSlot = freshSlots.slots.find(slot => slot.start === body.startAt), clock = createBookingSlotClock(freshSlots, started);
      if (!actualSlot || !clock.canSelect(actualSlot)) { void availability.reload(); throw new ApiError('Giờ đã chọn không còn phù hợp. Vui lòng chọn lại giờ trống.', 409); }
      owns(); handedOff = true; sent = Object.freeze({ owner: session!.user.id, primary, quote: freshPrice, slot: actualSlot });
      reviewRef.current = null; if (mounted.current) setReview(null);
      await command.confirm({...body,bookingQuote:freshPrice.bookingQuote,...((freshPrice.walletDeposit||freshPrice.deposit)?{depositQuote:(freshPrice.walletDeposit||freshPrice.deposit)!.quote}:{})});
      const result = checkout.getSnapshot();
      if (result.phase === 'REJECTED' && result.error?.status === 409 && mounted.current && flight.current?.controller === controller
        && isApiSessionCurrent(lease) && routeRef.current === formKey && native.current.epoch === epoch && revision.current === version) {
        // A fast rejection may arrive before React ever renders SUBMITTING.
        // Revoke the selected receipt explicitly; an existing mounted resource
        // reloads here, otherwise its next enabled lifetime reads fresh slots.
        ++revision.current; reviewRef.current = null; setReview(null); setPicked(undefined);
        void availability.reload();
      }
    });
    let ticket!: Flight;
    const timer = setTimeout(() => cancel(), 15000);
    const promise = Promise.race([work, cancelled]).catch(reason => {
      if (!handedOff && mounted.current && isApiSessionCurrent(lease) && routeRef.current === formKey && native.current.epoch === epoch) {
        const error = reason instanceof ApiError ? reason : new ApiError('Chưa kiểm tra được đặt lịch. Vui lòng thử lại.', 0);
        if (error.retryAfterMs !== undefined) cooldown.current = Math.min(Number.MAX_SAFE_INTEGER, Date.now() + error.retryAfterMs);
        ++revision.current; reviewRef.current = null; setReview(null); setPicked(undefined);
        setLocalError(Object.freeze({ status: error.status, message: error.message, retryAt: cooldown.current }));
      }
    }).finally(() => { clearTimeout(timer); if (flight.current === ticket) { flight.current = null; if (mounted.current) setPreparing(false); } });
    ticket = { controller, cancel, promise }; flight.current = ticket; setPreparing(true); return promise;
  };
  const applyPromotion = (raw: string): Promise<void> => {
    if (!editable() || blocked || !recipe || !primary || !authenticated) return Promise.resolve();
    const code=raw.trim().toUpperCase();
    if (!code) {
      if (selectedSlot) restoreSlot.current={key:timelineKey,start:selectedSlot.start};
      edit({promotionCode:''},false);return Promise.resolve();
    }
    if (!/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(code)) {setLocalError({status:400,message:'Mã cần 3–32 ký tự gồm chữ, số, - hoặc _.',retryAt:null});return Promise.resolve();}
    const controller=new AbortController();let cancel!:()=>void;
    const cancelled=new Promise<never>((_resolve,reject)=>{cancel=()=>{controller.abort();reject(new ApiError('Đã dừng kiểm tra mã.',0));};});
    const ticket={controller,promise:Promise.resolve(),cancel};flight.current=ticket;setPreparing(true);setLocalError(null);
    const deadline=setTimeout(cancel,15000);
    const work=Promise.race([pricePreviewApi.preview({...recipe,promotionCode:code},{signal:controller.signal}),cancelled]).then(()=>{
      if (flight.current!==ticket || !current() || controller.signal.aborted) return;
      if (selectedSlot) restoreSlot.current={key:timelineKey,start:selectedSlot.start};
      invalidate(false);setForm({...form,promotionCode:code});
    }).catch(reason=>{
      if (flight.current===ticket && current()) {
        const error=reason instanceof ApiError?reason:new ApiError('Chưa kiểm tra được mã. Vui lòng thử lại.',0);
        setLocalError({status:error.status,message:error.message,retryAt:error.retryAfterMs===undefined?null:Date.now()+error.retryAfterMs});
        if(error.retryAfterMs!==undefined)cooldown.current=Date.now()+error.retryAfterMs;
      }
    }).finally(()=>{clearTimeout(deadline);if(flight.current===ticket){flight.current=null;if(mounted.current)setPreparing(false);}});
    ticket.promise=work;return work;
  };
  const shownPrimary = state.locked ? retained?.primary : primary, shownRecurrence = state.locked ? retained?.recurrence : recurrence.data;
  const freshQuote=recurring ? recurrence.data?.occurrences[0]?.quote ?? price.data : price.data;
  const billScope=JSON.stringify([formKey,lease.generation,epoch,primary?.branch.id]);
  const lastBill=useRef<{scope:string;quote:PublicPricePreview}|undefined>(undefined);
  if(freshQuote && visible && authenticated)lastBill.current={scope:billScope,quote:freshQuote};
  const shownQuote=state.locked?retained?.quote:freshQuote ?? (visible&&authenticated&&!price.error&&lastBill.current?.scope===billScope?lastBill.current.quote:undefined);
  const shownSlot = state.locked ? retained?.slot : recurring ? recurrenceSlot(recurrence.data) : selectedSlot;
  return Object.freeze({ selection, primary: shownPrimary, activePrimary: primary, price, quote: shownQuote, availability, policy: recurring ? { ...policy, data: effectivePolicy, error: recurrence.error } : policy, state,
    form: state.locked && !retained ? { ...form, name: '', phone: '', email:'', promotionCode:'', consent:false, note: '' } : state.input && retained ? { ...form, name: state.input.contact.name, phone: state.input.contact.phone, email:state.input.contact.email??'', promotionCode:state.input.promotionCode??'', note: state.input.note ?? '', date: 'startAt' in state.input ? bookingDay(state.input.startAt) : state.input.startDate,
      ...('occurrenceCount' in state.input ? { recurring: true, frequency: state.input.frequency, occurrenceCount: String(state.input.occurrenceCount), staffMode: state.input.staffMode, staffId: state.input.staffId } : {}) } : form,
    recipe, applyPromotion, billUpdating: !state.locked && (!price.data && !price.error || recurring && !recurrence.data && !recurrence.error),
    recurring, recurrence, recurrencePreview: shownRecurrence,
    session, authenticated, visible, locked, navigationLocked: preparing || state.phase !== 'CREATED' && state.locked, preparing, ready, reviewVisible,
    selectedSlot, shownSlot, shownStart: state.locked ? retained?.recurrence?.occurrences[0]?.startAt ?? retained?.slot.start : selectedSlot?.start,
    assignedStaffLabel: shownSlot?.staffName ?? (shownSlot ? 'Cơ sở phân công theo từng dịch vụ' : undefined),
    acknowledged, error: localError ?? state.error, retryAt,
    selectSlot: (slot: PublicBookingSlot) => { if (editable() && availability.data && availability.canSelect(availability.data, slot)) { invalidate(false); setPicked({ key: slotKey, receipt: availability.data, slot }); setForm({ ...form }); } },
    selectDate: (date: string) => { if (/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date + 'T00:00:00Z')) && new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) === date) edit({ date }); },
    selectStaff: (id: string | undefined) => { if (id !== undefined) catalogId(id, 400); edit({ staffId: id, ...(recurring ? { staffMode: id ? 'SAME_STAFF' : 'ANY_AVAILABLE' } : {}) }); },
    selectVariant: (serviceId: string, variantId: string | undefined) => { if (!primary || primary.kind !== 'services' || !primary.services.some(service => service.id === serviceId)) return; if (variantId !== undefined) catalogId(variantId, 400); const variants = { ...form.variants }; if (variantId === undefined) delete variants[serviceId]; else variants[serviceId] = variantId; edit({ variants }); },
    setName: (name: string) => edit({ name }, false), setPhone: (phone: string) => edit({ phone }, false), setNote: (note: string) => edit({ note }, false),
    setEmail:(email:string)=>edit({email},false),setConsent:(consent:boolean)=>edit({consent},false),
    setComboQuantity:(comboQuantity:number)=>{if(primary?.kind==='combo'&&Number.isInteger(comboQuantity)&&comboQuantity>=1&&comboQuantity*primary.combo.totalUnits<=100)edit({comboQuantity});},
    setRecurring: (value: boolean) => edit({ recurring: value, ...(value ? { staffMode: form.staffId ? 'SAME_STAFF' : 'ANY_AVAILABLE' } : {}) }, false),
    setFrequency: (value: RecurringFrequency) => { if (['WEEKLY', 'BIWEEKLY', 'MONTHLY'].includes(value)) edit({ frequency: value }, false); },
    setOccurrenceCount: (value: string) => { if (/^\d{0,2}$/.test(value)) edit({ occurrenceCount: value }, false); },
    setStaffMode: (value: 'SAME_STAFF' | 'ANY_AVAILABLE') => { if (value === 'ANY_AVAILABLE') edit({ staffMode: value, staffId: undefined }); else if (value === 'SAME_STAFF') edit({ staffMode: value }, false); },
    refreshRecurrence: () => { if (editable()) { invalidate(false); setForm({ ...form }); void recurrence.reload(); } },
    acknowledge: () => { if (editable() && effectivePolicy) { invalidate(false); setAck({ receipt: effectivePolicy, value: !acknowledged }); setForm({ ...form }); } },
    openReview: () => { if (current() && ready) { reviewRef.current = binding; setReview(binding); } },
    closeReview: () => { if (current() && !locked) { reviewRef.current = null; setReview(null); } },
    submit,
    retry: () => current() && visible && !blocked ? (recurring ? recurringCommand.retry() : command.retry()) : Promise.resolve(),
    refreshSlots: () => { if (editable()) { invalidate(); setForm({ ...form }); void availability.reload(); } },
    refreshPrice: () => { if (editable()) { invalidate(); setForm({ ...form }); void price.reload(); } },
    refreshPromotions: () => {
      if (!editable() || blocked || !authenticated || !recipe || price.loading || recurrence.loading) return false;
      if (selectedSlot) restoreSlot.current = { key: timelineKey, start: selectedSlot.start };
      invalidate(false); setForm({ ...form });
      void price.reload();
      if (recurring && recurrenceRequest) void recurrence.reload();
      return true;
    },
    refreshPolicy: () => { if (editable()) { invalidate(false); setAck(undefined); setForm({ ...form }); void policy.reload(); } },
    refreshSelection: () => { if (editable()) { invalidate(); setForm({ ...form }); void selection.reload(); } },
    finish: () => {
      // A read-only success result survives harmless rerenders, while ownership,
      // route, Native lifetime and the exact committed receipt must still match.
      const actual = store.getSnapshot();
      if (!mounted.current || !visible || !nativeCurrent() || !isApiSessionCurrent(lease) || routeRef.current !== formKey
        || state.phase !== 'CREATED' || actual.phase !== 'CREATED' || actual.receipt?.id !== state.receipt?.id
        || !(recurring ? recurringCommand.reset() : command.reset())) return false;
      sent = undefined; return true;
    },
    addServiceParams: (): BrowseStackParamList['AddService'] | undefined => {
      if (!editable() || !primary || primary.kind !== 'services') return undefined;
      const sourceRevision = revision.current; let consumed = false;
      return { branchId: primary.branch.id, selected: Object.freeze(form.choices.map(choice => Object.freeze({ ...choice }))), onConfirm: choices => {
        if (consumed || revision.current !== sourceRevision || !mounted.current || !isApiSessionCurrent(lease) || AppState.currentState !== 'active' || routeRef.current !== formKey || checkout.getSnapshot().locked || recurringCheckout.getSnapshot().locked || flight.current) return false;
        try {
          const normalized = pricePreviewInput({ branchId: primary.branch.id, selections: choices.map(choice => ({ serviceId: choice.serviceId, quantity: choice.quantity })) });
          if (new Set(normalized.selections.map(choice => choice.serviceId)).size !== normalized.selections.length) return false;
          if (checkout.getSnapshot().phase === 'REJECTED' && !checkout.bind(lease).reset()) return false;
          if (recurringCheckout.getSnapshot().phase === 'REJECTED' && !recurringCheckout.bind(lease).reset()) return false;
          consumed = true;
          ++revision.current; reviewRef.current = null; setReview(null); setPicked(undefined); setLocalError(null);
          setForm(currentForm => ({ ...(currentForm.key === formKey ? currentForm : form), choices: normalized.selections.map(choice => ({ serviceId: choice.serviceId!, quantity: choice.quantity })), variants: {} })); return true;
        } catch { return false; }
      } };
    },
  });
}
