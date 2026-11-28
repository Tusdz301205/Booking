import {clearAllBookingDrafts} from '../utils/bookingDraft';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { authApi } from '../api/apiClient.js';
import { activeContextFor, activeScopes, canAt, isCustomerAccount, roleAt, sessionState } from '../utils/authScope.js';
import { advanceSessionGeneration, assertSessionGeneration, captureSessionGeneration, isSessionGenerationCurrent, sameSessionIdentity } from '../utils/sessionGeneration.js';
let initialization=null;
const hint=value=>['CUSTOMER','SALON','PLATFORM'].includes(value)?value:null;
const selectedContext=(user,businessId,required)=>required?{tenantId:null,branchId:null}:activeContextFor(user,businessId);
const sameContext=(a,b)=>a.tenantId===b.tenantId&&a.branchId===b.branchId;
const contextChanged=()=>{const error=new Error('Doanh nghiệp đang chọn đã thay đổi. Vui lòng thử lại.');error.code='STALE_CONTEXT';return error;};
export const useAuthStore=create(persist((set,get)=>({
  user:null,accessToken:null,initialized:false,workspaceHint:null,selectedBusinessId:null,selectionRequired:false,contextRevision:0,
  isAuthenticated:()=>Boolean(get().accessToken&&get().user),
  isAdmin:()=>get().user?.sessionType==='admin',isSalon:()=>get().user?.sessionType==='salon',isCustomer:()=>isCustomerAccount(get().user),
  can:(code,ctx={})=>canAt(get().user,code,ctx),hasRoleAt:(code,businessId=null,branchId=null)=>roleAt(get().user,code,businessId,branchId),
  activeContext:()=>selectedContext(get().user,get().selectedBusinessId,get().selectionRequired),accessibleTenantIds:()=>[...new Set(activeScopes(get().user).map(s=>s.businessId).filter(Boolean))],
  selectBusiness:businessId=>{
    const state=get();if(state.user?.workspace!=='SALON'||!activeScopes(state.user).some(s=>s.code==='BUSINESS_OWNER'&&s.businessId===businessId))throw new Error('Bạn không có quyền chọn doanh nghiệp này.');
    if(state.selectedBusinessId===businessId&&!state.selectionRequired)return state.activeContext();
    const lease=captureSessionGeneration(),contextRevision=state.contextRevision+1;set({selectedBusinessId:businessId,selectionRequired:false,contextRevision});assertSessionGeneration(lease);if(get().contextRevision!==contextRevision)throw contextChanged();return get().activeContext();
  },
  clearSession:lease=>{if(lease!==undefined&&!isSessionGenerationCurrent(lease))return;advanceSessionGeneration();clearAllBookingDrafts();set({user:null,accessToken:null,initialized:true,workspaceHint:null,selectedBusinessId:null,selectionRequired:false,contextRevision:get().contextRevision+1});},
  publishSession:(result,lease)=>{
    if(lease!==undefined)assertSessionGeneration(lease);const state=sessionState(result);if(!state.user)throw new Error('Tài khoản không còn quyền truy cập không gian này.');
    const previous=get(),sameIdentity=sameSessionIdentity(state.user,previous.user),owners=activeScopes(state.user).filter(s=>s.code==='BUSINESS_OWNER');
    const selectionRequired=!state.user.onboardingRequired&&sameIdentity&&(previous.selectionRequired||Boolean(previous.selectedBusinessId&&!owners.some(s=>s.businessId===previous.selectedBusinessId)));
    const selectedBusinessId=selectionRequired?null:sameIdentity&&owners.some(s=>s.businessId===previous.selectedBusinessId)?previous.selectedBusinessId:owners[0]?.businessId??null;
    const context=selectedContext(state.user,selectedBusinessId,selectionRequired),contextRevision=previous.contextRevision+(!sameIdentity||previous.selectionRequired!==selectionRequired||!sameContext(previous.activeContext(),context)?1:0);
    if(!sameIdentity)advanceSessionGeneration();const publishedLease=captureSessionGeneration();set({...state,workspaceHint:state.user.workspace,selectedBusinessId,selectionRequired,contextRevision});assertSessionGeneration(publishedLease);if(get().contextRevision!==contextRevision)throw contextChanged();return {user:state.user,lease:publishedLease,context:{...context,revision:contextRevision}};
  },
  setSession:(result,lease)=>get().publishSession(result,lease).user,
  login:async(email,password,context={})=>{
    const lease=advanceSessionGeneration();set({user:null,accessToken:null,initialized:true,selectedBusinessId:null,selectionRequired:false,contextRevision:get().contextRevision+1});
    try{const result=await authApi.login(email,password,context,lease);assertSessionGeneration(lease);return get().setSession(result,lease);}catch(error){if(error.code!=='STALE_CONTEXT'&&isSessionGenerationCurrent(lease))get().clearSession(lease);throw error;}
  },
  googleLogin:async(credential,accountType)=>{
    const lease=advanceSessionGeneration();set({user:null,accessToken:null,initialized:true,selectedBusinessId:null,selectionRequired:false,contextRevision:get().contextRevision+1});
    try{const result=await authApi.google(credential,accountType,lease);assertSessionGeneration(lease);return get().setSession(result,lease);}catch(error){if(error.code!=='STALE_CONTEXT'&&isSessionGenerationCurrent(lease))get().clearSession(lease);throw error;}
  },
  register:async data=>{
    const lease=advanceSessionGeneration();set({user:null,accessToken:null,initialized:true,selectedBusinessId:null,selectionRequired:false,contextRevision:get().contextRevision+1});
    try{const result=await authApi.register(data,lease);assertSessionGeneration(lease);return result;}catch(error){if(error.code!=='STALE_CONTEXT'&&isSessionGenerationCurrent(lease))get().clearSession(lease);throw error;}
  },
  logout:async()=>{
    const lease=advanceSessionGeneration();clearAllBookingDrafts();const pending=authApi.logout(lease);set({user:null,accessToken:null,initialized:true,workspaceHint:null,selectedBusinessId:null,selectionRequired:false,contextRevision:get().contextRevision+1});
    try{await pending;}catch(error){if(isSessionGenerationCurrent(lease)&&error.code!=='STALE_SESSION')throw error;}return isSessionGenerationCurrent(lease);
  },
  initialize:async()=>{
    if(get().initialized)return;if(initialization&&isSessionGenerationCurrent(initialization.lease))return initialization.promise;
    const entry={lease:advanceSessionGeneration(),promise:null};entry.promise=(async()=>{
      try{const result=await authApi.refresh(entry.lease);assertSessionGeneration(entry.lease);get().setSession(result,entry.lease);}
      catch(error){if(error.code!=='STALE_CONTEXT'&&isSessionGenerationCurrent(entry.lease))get().clearSession(entry.lease);}
      finally{if(initialization===entry)initialization=null;}
    })();initialization=entry;return entry.promise;
  },
}),{name:'beautybook-mvp48-web',partialize:state=>({workspaceHint:hint(state.workspaceHint)}),merge:(stored,current)=>({...current,workspaceHint:hint(stored?.workspaceHint)})}));
