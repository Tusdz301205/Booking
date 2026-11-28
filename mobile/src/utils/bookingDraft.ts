import * as SecureStore from 'expo-secure-store';
import {Platform} from 'react-native';
import {getApiSession,subscribeApiSession} from '../api/client';
import type {CustomerBookingIntent,BookingServiceChoice} from '../navigation/customerTypes';
import type {RecurringFrequency} from '../types/recurringPreview';
import {bookingSelectionIntent} from './bookingSelectionContract';

export type BookingDraftForm=Readonly<{key:string;choices:readonly BookingServiceChoice[];staffId?:string;variants:Readonly<Record<string,string>>;date:string;name:string;phone:string;email:string;consent:boolean;comboQuantity:number;promotionCode:string;note:string;recurring:boolean;frequency:RecurringFrequency;occurrenceCount:string;staffMode:'SAME_STAFF'|'ANY_AVAILABLE'}>;
export type NativeBookingDraft=Readonly<{owner:string;sessionId:string;routeKey:string;intent:CustomerBookingIntent;form:BookingDraftForm;slotStart?:string;savedAt:number;unresolved:boolean}>;
const KEY='glowme.booking-draft.v1',TTL=24*3600000,options={keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY};
let cache:NativeBookingDraft|undefined,queue:Promise<unknown>=Promise.resolve();
const serial=<T>(task:()=>Promise<T>):Promise<T>=>{const next=queue.then(task,task);queue=next.catch(()=>{});return next;};
const uuid=(v:unknown)=>typeof v==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(v);
function valid(value:unknown):value is NativeBookingDraft{
 try{const row=value as NativeBookingDraft,f=row.form;
  if(!row||!uuid(row.owner)||typeof row.sessionId!=='string'||typeof row.routeKey!=='string'||!Number.isFinite(row.savedAt)||row.savedAt>Date.now()||Date.now()-row.savedAt>TTL||typeof row.unresolved!=='boolean')return false;
  if(JSON.stringify(bookingSelectionIntent(row.intent))!==row.routeKey)return false;
  if(!f||!Array.isArray(f.choices)||f.choices.length>100||f.choices.some(c=>!uuid(c.serviceId)||!Number.isInteger(c.quantity)||c.quantity<1||c.quantity>100))return false;
  if(!f.variants||Array.isArray(f.variants)||Object.entries(f.variants).some(([id,v])=>!uuid(id)||!uuid(v))||f.staffId!==undefined&&!uuid(f.staffId))return false;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(f.date)||!Number.isFinite(Date.parse(f.date))||!Number.isInteger(f.comboQuantity)||f.comboQuantity<1||f.comboQuantity>100)return false;
  if(!['WEEKLY','BIWEEKLY','MONTHLY'].includes(f.frequency)||!['SAME_STAFF','ANY_AVAILABLE'].includes(f.staffMode)||typeof f.recurring!=='boolean'||!/^\d{0,2}$/.test(f.occurrenceCount))return false;
  for(const [key,max]of [['name',120],['phone',20],['email',254],['promotionCode',32],['note',1000]]as const)if(typeof f[key]!=='string'||f[key].length>max)return false;
  return row.slotStart===undefined||Number.isFinite(Date.parse(row.slotStart));
 }catch{return false;}
}
function belongs(row:NativeBookingDraft|undefined,routeKey?:string){const session=getApiSession();return row&&valid(row)&&!row.unresolved&&session?.user.id===row.owner&&session.sessionId===row.sessionId&&(routeKey===undefined||row.routeKey===routeKey)?row:undefined;}
export function cachedBookingDraft(routeKey?:string){return belongs(cache,routeKey);}
export async function readNativeBookingDraft(routeKey?:string){
 if(belongs(cache,routeKey))return cache;
 return serial(async()=>{try{if(Platform.OS!=='web'){const raw=await SecureStore.getItemAsync(KEY,options),value=raw?JSON.parse(raw):undefined;if(valid(value))cache=value;}return belongs(cache,routeKey);}catch{return undefined;}});
}
export function saveNativeBookingDraft(row:NativeBookingDraft){
 const session=getApiSession();if(!session||session.user.id!==row.owner||session.sessionId!==row.sessionId||!valid(row))return;
 cache={...row,form:{...row.form,consent:false}};const raw=JSON.stringify(cache);
 if(Platform.OS!=='web')void serial(async()=>{const now=getApiSession();if(now?.user.id===row.owner&&now.sessionId===row.sessionId)try{await SecureStore.setItemAsync(KEY,raw,options);}catch{/* Keep the in-memory draft if device storage is unavailable. */}});
}
export function clearNativeBookingDraft(routeKey?:string){
 if(routeKey&&cache?.routeKey!==routeKey)return;cache=undefined;
 if(Platform.OS!=='web')void serial(async()=>{try{await SecureStore.deleteItemAsync(KEY,options);}catch{}});
}
let previous=getApiSession();
subscribeApiSession(()=>{const next=getApiSession();if(previous&&(next?.user.id!==previous.user.id||next.sessionId!==previous.sessionId))clearNativeBookingDraft();previous=next;});
