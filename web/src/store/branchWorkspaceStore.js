import {create} from 'zustand';
import {useAuthStore} from './authStore';

// Remember selections through reloads in this tab, scoped to the login session.
const storageKey='beautybook-branch-workspace';
const readSelections=()=>{try{const value=JSON.parse(window.sessionStorage.getItem(storageKey)||'{}');return value&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.entries(value).filter(([,id])=>typeof id==='string')):{};}catch{return {};}};
const saveSelections=selections=>{try{window.sessionStorage.setItem(storageKey,JSON.stringify(selections));}catch{/* Storage may be unavailable in private browser settings. */}};
export const branchWorkspaceKey=(user,businessId)=>JSON.stringify([user?.id,user?.sessionId,businessId]);
export const branchDirectoryKey=(user,businessId,revision)=>JSON.stringify([branchWorkspaceKey(user,businessId),revision,user?.scopes]);
export const useBranchWorkspaceStore=create(set=>({
  selections:readSelections(),directories:{},
  select:(key,branchId)=>set(state=>{const selections={...state.selections,[key]:branchId};saveSelections(selections);return {selections};}),
  cacheDirectory:(key,items)=>set(state=>({directories:{...state.directories,[key]:{items,loadedAt:Date.now()}}})),
  invalidateDirectories:()=>set({directories:{}}),
  reset:()=>{saveSelections({});set({selections:{},directories:{}});},
}));
useAuthStore.subscribe((state,previous)=>{
  if(previous.user&&(state.user?.id!==previous.user.id||state.user?.sessionId!==previous.user.sessionId))useBranchWorkspaceStore.getState().reset();
});
if(typeof window!=='undefined')window.addEventListener('beautybook:branches-changed',()=>useBranchWorkspaceStore.getState().invalidateDirectories());
