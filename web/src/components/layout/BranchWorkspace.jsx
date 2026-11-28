import React,{createContext,useContext,useEffect,useRef,useState} from 'react';
import {MapPin,Store} from 'lucide-react';
import {branchesApi} from '../../api/apiClient';
import {useAuthStore} from '../../store/authStore';
import {branchDirectoryKey,branchWorkspaceKey,useBranchWorkspaceStore} from '../../store/branchWorkspaceStore';
import {activeScopes,roleAt} from '../../utils/authScope';
import {captureSessionGeneration,isSessionGenerationCurrent} from '../../utils/sessionGeneration';
import {useOwnerResource} from '../../hooks/useOwnerResource';
import {Button,Card,EmptyState,ErrorState,Page,PageHeader,Select,Skeleton} from '../ui';

const BusyContext=createContext(null);
const freshDirectory=entry=>entry&&Date.now()-entry.loadedAt<30000?entry.items:null;
const pendingDirectories=new Map();
export function useBranchWorkspaceLock(busy){
  const update=useContext(BusyContext),token=useRef(Symbol('branch-workspace'));
  useEffect(()=>{update?.(token.current,Boolean(busy));return()=>update?.(token.current,false);},[update,busy]);
}

async function fetchWorkspaceBranches(businessId,user){
  let items;
  if(roleAt(user,'BUSINESS_OWNER',businessId)){
    const first=await branchesApi.list(businessId,1,100);
    const pages=Math.ceil(first.total/100);
    const remaining=await Promise.all(Array.from({length:Math.max(0,pages-1)},(_,index)=>branchesApi.list(businessId,index+2,100)));
    items=[...first.items,...remaining.flatMap(page=>page.items)];
  }else{
    const ids=[...new Set(activeScopes(user).filter(scope=>scope.code==='RECEPTIONIST'&&scope.businessId===businessId).map(scope=>scope.branchId))];
    items=await Promise.all(ids.map(async id=>{
      const branch=await branchesApi.getById(id);
      if(branch.id!==id)throw new Error('Chi nhánh trả về không khớp quyền truy cập.');
      return branch;
    }));
  }
  return items;
}

export async function loadWorkspaceBranches(businessId,user,permission){
  const initial=useAuthStore.getState(),revision=initial.contextRevision??0,lease=captureSessionGeneration(),directoryKey=branchDirectoryKey(user,businessId,revision);
  const cached=freshDirectory(useBranchWorkspaceStore.getState().directories[directoryKey]);
  let items=cached;
  if(!items){
    let pending=pendingDirectories.get(directoryKey);
    if(!pending){
      pending=fetchWorkspaceBranches(businessId,user);pendingDirectories.set(directoryKey,pending);
      const clear=()=>{if(pendingDirectories.get(directoryKey)===pending)pendingDirectories.delete(directoryKey);};
      pending.then(clear,clear);
    }
    items=await pending;
  }
  if(items.some(branch=>branch.businessId!==businessId||!useAuthStore.getState().can(permission,{businessId,branchId:branch.id})))throw new Error('Chi nhánh không thuộc doanh nghiệp hoặc quyền truy cập hiện tại.');
  items=items.slice().sort((a,b)=>a.name.localeCompare(b.name,'vi'));
  const current=useAuthStore.getState();
  if(!cached&&isSessionGenerationCurrent(lease)&&current.user?.id===user?.id&&current.user?.sessionId===user?.sessionId&&(current.contextRevision??0)===revision&&current.activeContext().tenantId===businessId&&branchDirectoryKey(current.user,businessId,revision)===directoryKey)useBranchWorkspaceStore.getState().cacheDirectory(directoryKey,items);
  return items;
}

export default function BranchWorkspace({businessId,permission,title,eyebrow='Vận hành chi nhánh',children,allowAll=false}){
  const user=useAuthStore(state=>state.user),key=branchWorkspaceKey(user,businessId);
  const revision=useAuthStore(state=>state.contextRevision??0),directoryKey=branchDirectoryKey(user,businessId,revision);
  const cachedEntry=useBranchWorkspaceStore(state=>state.directories[directoryKey]),cached=freshDirectory(cachedEntry);
  const remembered=useBranchWorkspaceStore(state=>state.selections[key]||'');
  const owner=roleAt(user,'BUSINESS_OWNER',businessId),assignedBranch=useAuthStore(state=>state.activeContext().branchId);
  const resource=useOwnerResource({businessId,permission,branchId:owner?undefined:assignedBranch,resourceKey:'workspace-branches',read:()=>loadWorkspaceBranches(businessId,user,permission)});
  const allAllowed=allowAll&&owner,allSelected=allAllowed&&!remembered;
  const branch=resource.ready?resource.value.find(item=>item.id===remembered):null;
  const displayedBranch=resource.allowed?(branch||cached?.find(item=>item.id===remembered)):null;
  const locks=useRef(new Set()),[locked,setLocked]=useState(false);
  const [updateLock]=useState(()=> (token,value)=>{if(value)locks.current.add(token);else locks.current.delete(token);setLocked(locks.current.size>0);});
  const select=id=>{if(resource.ready&&resource.isCurrent()&&!locks.current.size&&(id===''||resource.value.some(item=>item.id===id)))useBranchWorkspaceStore.getState().select(key,id);};
  useEffect(()=>{
    if(!resource.ready||!resource.isCurrent())return;
    if(resource.value.length===1&&!branch&&!allAllowed)select(resource.value[0].id);
    else if(remembered&&!branch)select('');
  },[resource.ready,resource.key,remembered,branch?.id,allAllowed]);
  const available=resource.ready?resource.value:resource.allowed?cached||[]:[];
  return <Page>
    <Card className="bb-branch-workspace-scope" aria-label="Chi nhánh đang quản lý">
      <span className="bb-branch-workspace-scope__icon" aria-hidden="true"><Store size={20}/></span>
      <div className="bb-branch-workspace-scope__summary"><p>Chi nhánh đang quản lý</p><span>{displayedBranch?displayedBranch.name:allSelected?'Toàn doanh nghiệp':resource.loading?'Đang tải chi nhánh…':'Chọn chi nhánh để bắt đầu'}</span>{displayedBranch?.address&&<small><MapPin size={12} aria-hidden="true"/>{displayedBranch.address}</small>}</div>
      <div className="bb-branch-workspace-scope__select"><Select aria-label="Chọn chi nhánh quản lý" searchable searchPlaceholder="Tìm tên chi nhánh..." placeholder="Chọn chi nhánh" icon={<Store size={16}/>} value={displayedBranch?.id||''} disabled={locked||!resource.ready||!available.length&&!allAllowed} loading={resource.loading&&!cached} onChange={event=>select(event.target.value)}>{allAllowed&&<option value="">Tất cả chi nhánh</option>}{available.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</Select></div>
      {displayedBranch&&available.length>1&&<Button size="sm" variant="ghost" disabled={locked||!resource.ready} onClick={()=>select('')}>Bỏ chọn</Button>}
    </Card>
    {!resource.allowed?<Card><ErrorState message="Bạn không có quyền quản lý chi nhánh trong doanh nghiệp này."/></Card>:resource.error?<Card><ErrorState message={resource.error} onRetry={resource.reload}/></Card>:resource.loading?<div className="min-h-[60vh]"><Skeleton rows={6}/></div>:!branch&&!allSelected?<><PageHeader eyebrow={eyebrow} title={title}/><Card><EmptyState icon={Store} title={available.length?'Chọn chi nhánh để xem và quản lý':'Chưa có chi nhánh để quản lý'} description={available.length?'Chọn chi nhánh ở phía trên. Lựa chọn được giữ khi chuyển sang các mục khác.':'Thêm chi nhánh trong Hồ sơ cơ sở để bắt đầu.'}/></Card></>:<BusyContext.Provider value={updateLock}><React.Fragment key={branch?.id||'all'}>{children(branch||null)}</React.Fragment></BusyContext.Provider>}
  </Page>;
}
