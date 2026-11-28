// Execute the real Web modules. Only the Zustand/persistence substrate and
// transport are supplied by tests; authorization decisions remain server-side.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{randomUUID}=require('node:crypto');
const root=require('../workspace.cjs').apiRoot;
const web=[require('../workspace.cjs').webPath(),path.resolve(root,'../../Web/beauty-booking-web')].find(candidate=>fs.existsSync(path.join(candidate,'package.json')));
if(!web)throw new Error('Web workspace not found');
const strip=s=>s.replace(/^import .*;\r?\n/gm,'').replace(/\bexport (?=(?:const|async function|function))/g,'');
exports.harness=({transport,locks=false,stateFactory,timers}={})=>{
 const calls=[],queued=[];let store,persistence;
 const context={URLSearchParams,Headers,FormData,AbortController,crypto:{randomUUID},console,setTimeout:timers?.setTimeout??((...args)=>{const timer=setTimeout(...args);timer.unref();return timer;}),clearTimeout:timers?.clearTimeout??clearTimeout,
  create:creator=>{if(stateFactory){store=stateFactory(creator);return store;}let state;const get=()=>state,set=values=>{state={...state,...values};};state=creator(set,get);store={getState:get,setState:set};return store;},persist:(creator,options)=>{persistence=options;return creator;},
  fetch:transport||((url,config)=>new Promise((resolve,reject)=>calls.push({url,path:new URL(url).pathname.replace('/api/v1',''),config,resolve,reject}))),
 };
 if(locks)context.navigator={locks:{request:(_,callback)=>new Promise((resolve,reject)=>queued.push(()=>Promise.resolve().then(callback).then(resolve,reject)))}};
 vm.createContext(context);
 for(const file of ['src/utils/authScope.js','src/utils/sessionGeneration.js','src/utils/requestError.js','src/utils/requestDeadline.js','src/api/apiClient.js','src/api/publicCatalogApi.js','src/store/authStore.js'])vm.runInContext(strip(fs.readFileSync(path.join(web,file),'utf8')).replace("import.meta.env?.VITE_API_BASE||'/api/v1'","'https://web-test.invalid/api/v1'"),context,{filename:file});
 const api=vm.runInContext('({request,refreshSession,authApi,businessApi,branchesApi,branchScheduleApi,categoriesApi,servicesApi,variantsApi,combosApi,bookingsApi,changeRequestsApi,promotionsApi,staffApi,locationsApi,mediaApi,galleryApi,resultPhotosApi,documentsApi,notificationsApi,reviewsApi,reportsApi,adminAccountsApi,approvalsApi,adminReportsApi,publicCatalogApi,usersApi,sessionState,captureSessionGeneration})',context);
 return {store,api,calls,queued,persistence,reply:(n,status,body)=>calls[n].resolve(new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}})),setSession:body=>store.getState().setSession(body)};
};
exports.envelope=()=>({accessToken:'TEST-ONLY-token-'+randomUUID(),sessionId:randomUUID(),workspace:'SALON',onboardingRequired:false,user:{id:randomUUID(),email:'TEST-ONLY@example.invalid',fullName:'TEST ONLY'},scopes:[{role:'BUSINESS_OWNER',businessId:randomUUID(),branchId:null,expiresAt:null}]});
exports.tokens=e=>({accessToken:e.accessToken,sessionId:e.sessionId,workspace:e.workspace});
exports.context=e=>{const {accessToken,...safe}=e;return safe;};
exports.settle=()=>new Promise(resolve=>setImmediate(resolve));
exports.observe=p=>p.then(value=>({value}),error=>({error}));
