const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {harness}=require('./public-resource-harness.cjs'),{png}=require('../backend/media-fixture.cjs');
const root=path.resolve(__dirname,'../..'),dir=path.join(root,'.local/mvp48'),base='http://127.0.0.1:3000/api/v1';
let complete=false,cleanup=async()=>{};
process.once('beforeExit',()=>{if(!complete){process.stderr.write('Incomplete P06-T011 linked result UI acceptance\n');process.exitCode=1;}});
(async()=>{
 const env=JSON.parse(fs.readFileSync(path.join(dir,'web-browser-fixture.json'),'utf8')),f=JSON.parse(fs.readFileSync(path.join(dir,'public-browser-fixture.json'),'utf8'));
 assert.ok(env.scope.includes('mvp48_api_preview_20261016a'));assert.equal(f.branchId,env.branchId);assert.equal(f.businessId,env.businessId);
 const requests=[],results=[],listeners=new Set(),navigations=[],auditPath=path.join(dir,'result-photos-ui-fixtures-011.json');
 const audit=fs.existsSync(auditPath)?JSON.parse(fs.readFileSync(auditPath,'utf8')):{sessionIds:[],mediaIds:[],photoIds:[]};
 const remember=(key,id)=>{audit[key]=[...new Set([...audit[key],id])];fs.writeFileSync(auditPath,JSON.stringify(audit,null,2)+'\n');};
 let ownerTokens,created,hold,focused=true,disposed=false,rawPublicPages=0,rawPublicPhotos=0,heldPositive=0;
 const app={currentState:'active',isAvailable:true,addEventListener:(_kind,fn)=>{listeners.add(fn);return{remove:()=>listeners.delete(fn)}}};
 const native={AppState:app,Text:'Text',View:'View',ScrollView:'ScrollView',Image:'Image',Pressable:'Pressable',StyleSheet:{create:value=>value}};
 const ui={AppButton:'AppButton',Avatar:'Avatar',EmptyState:'EmptyState',LoadingState:'LoadingState',Notice:'Notice',ScreenHeader:'ScreenHeader'};
 const mocks={'react-native':native,'../ui':ui,'@react-navigation/native':{useIsFocused:()=>focused},'../components/DiscoveryReviews':{__esModule:true,default:'DiscoveryReviews'}};
 const transport=async(url,init)=>{
  assert.ok(url.startsWith(base+'/'));assert.equal(init.method??'GET','GET');assert.equal(init.credentials,'omit');for(const header of ['Authorization','Cookie','Idempotency-Key'])assert.equal(init.headers.has(header),false);
  const response=await fetch(url,init),body=await response.text(),route=new URL(url).pathname.replace('/api/v1','');requests.push({path:route,method:'GET',status:response.status,purpose:'anonymous-mobile',bearer:false});
  const resultRoute=route.startsWith('/media/result-photos/public/');let raw;
  if(response.ok&&resultRoute){raw=JSON.parse(body);assert.deepEqual(Object.keys(raw).sort(),['items','total','page','limit'].sort());assert.ok(Array.isArray(raw.items));rawPublicPages++;
   for(const item of raw.items){assert.deepEqual(Object.keys(item).sort(),['id','serviceId','mediaId','sortOrder','publishedAt','imageType','contentUrl'].sort());assert.equal(item.serviceId,route.slice('/media/result-photos/public/'.length));assert.equal(item.imageType,'RESULT');assert.equal(item.contentUrl,'/api/v1/media/public/'+item.mediaId);rawPublicPhotos++;}
  }
  const gate=hold&&resultRoute?hold:null;if(gate){hold=null;const contains=raw?.items.some(item=>item.id===created.id)===true;if(contains)heldPositive++;gate.ready({status:response.status,contains});await gate.release;}
  return new Response(body,{status:response.status,headers:response.headers});
 };
 const screen=harness({clock:false,base,entry:'src/screens/ServiceDetailScreen.tsx',mocks,transport});
 const child=harness({clock:false,base,entry:'src/components/ResultPhotos.tsx',also:['src/components/ResultPhotos.tsx','src/api/media.ts'],mocks,transport});
 const api=child.modules['src/api/media.ts'].mediaApi;
 async function ownerRequest(route,method='GET',body,expected){
  const response=await fetch(base+route,{method,credentials:'omit',headers:{...(ownerTokens?{Authorization:'Bearer '+ownerTokens.accessToken}:{}),...(body===undefined||body instanceof FormData?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:body instanceof FormData?body:JSON.stringify(body)})});
  requests.push({path:route,method,status:response.status,purpose:'owner-test-fixture',bearer:Boolean(ownerTokens)});if(expected!==undefined){assert.equal(response.status,expected);await response.arrayBuffer();return;}
  if(!response.ok)throw Error('TEST ONLY Owner result UI fixture '+route+' returned '+response.status);return response.json();
 }
 async function bytes(id,status){const response=await fetch(base+'/media/public/'+id,{credentials:'omit'});requests.push({path:'/media/public/'+id,method:'GET',status:response.status,purpose:'anonymous-bytes',bearer:false});assert.equal(response.status,status);assert.match(response.headers.get('cache-control'),/no-store/);const buffer=Buffer.from(await response.arrayBuffer());if(status===200){assert.equal(response.headers.get('content-type'),'image/png');assert.deepEqual(buffer,png());}}
 cleanup=async()=>{const failures=[];
  if(created)try{const current=await ownerRequest('/media/result-photos/'+created.id);if(!current.revokedAt)await ownerRequest('/media/result-photos/'+current.id+'/withdraw','POST',{expectedUpdatedAt:current.updatedAt});}catch(error){failures.push(error);}
  if(!disposed){screen.dispose();child.dispose();disposed=true;}
  if(ownerTokens)try{await ownerRequest('/auth/logout','POST',{refreshToken:ownerTokens.refreshToken,refreshTokenTransport:'BODY'});ownerTokens=undefined;}catch(error){failures.push(error);}
  if(failures.length)throw new AggregateError(failures,'Result UI fixture cleanup failed');
 };
 const pass=scenario=>{results.push({scenario,status:'PASS'});process.stdout.write('PASS '+scenario+'\n');};
 ownerTokens=await ownerRequest('/auth/login','POST',{email:env.owner.email,password:env.password,workspace:'SALON',refreshTokenTransport:'BODY'});remember('sessionIds',ownerTokens.sessionId);
 const context=await ownerRequest('/auth/context?workspace=SALON');assert.equal(context.user.id,env.owner.id);assert.ok(context.scopes.some(s=>s.role==='BUSINESS_OWNER'&&s.businessId===env.businessId));
 async function upload(purpose){const form=new FormData();for(const[k,v]of Object.entries({purpose,businessId:env.businessId,branchId:env.branchId}))form.append(k,v);form.append('file',new Blob([png()],{type:'image/png'}),'TEST ONLY synthetic UI acceptance pixel.png');const media=await ownerRequest('/media/upload','POST',form);remember('mediaIds',media.id);assert.equal(media.purpose,purpose);assert.equal(media.visibility,'PRIVATE');return media;}
 const media=await upload('RESULT'),proof=await upload('CONSENT_PROOF'),serviceId=f.services[0].id;
 created=await ownerRequest('/media/result-photos','POST',{serviceId,mediaId:media.id,proofMediaId:proof.id,consentSubjectReference:'TEST ONLY synthetic UI pixel acceptance subject '+randomUUID()});remember('photoIds',created.id);
 await bytes(media.id,404);await bytes(proof.id,404);assert.equal((await api.resultPhotos(serviceId)).items.some(item=>item.id===created.id),false);
 await ownerRequest('/media/result-photos/publish','POST',{mediaId:media.id,photos:[{id:created.id,expectedUpdatedAt:created.updatedAt}]},409);
 const props={route:{name:'ServiceDetail',key:'TEST ONLY current result UI',params:{serviceId}},navigation:{navigate:(...args)=>navigations.push(args),push:(...args)=>navigations.push(args),goBack:()=>{}}};
 const all=(tree,type,predicate=()=>true)=>{const found=[];function walk(node){if(!node||typeof node!=='object')return;if(Array.isArray(node))return node.forEach(walk);if(node.type===type&&predicate(node.props))found.push(node);walk(node.props?.children);}walk(tree);return found;};
 const childNode=tree=>{let found;function walk(node){if(!node||typeof node!=='object')return;if(Array.isArray(node))return node.forEach(walk);if(typeof node.type==='function'&&node.type.name==='ResultPhotos')found=node;walk(node.props?.children);}walk(tree);return found;};
 const flat=value=>Array.isArray(value)?value.map(flat).join(''):typeof value==='string'||typeof value==='number'?String(value):'';
 const text=tree=>all(tree,'Text').map(node=>flat(node.props.children)).join(' '),button=(tree,label)=>all(tree,'AppButton',p=>p.label===label)[0];
 const hiddenProps={primary:undefined,isCurrent:()=>false,enabled:false};let last;
 const frame=()=>{const parent=screen.render(props);screen.flush();const node=childNode(parent),tree=child.renderWith(child.modules['src/components/ResultPhotos.tsx'].default,node?.props??hiddenProps);child.flush();return last={parent,node,tree};};
 const until=async predicate=>{const deadline=Date.now()+15000;for(;;){const v=frame();if(predicate(v))return v;if(Date.now()>deadline)throw Error('Actual linked ResultPhotos readiness: '+text(v.tree));await new Promise(resolve=>setTimeout(resolve,15));}};
 const uri=base+'/media/public/'+media.id,photo=v=>all(v.tree,'Image',p=>p.source.uri===uri)[0];
 const marketing=await api.gallery('service',serviceId);
 let view=await until(v=>Boolean(button(v.tree,'Cập nhật ảnh kết quả'))&&all(v.tree,'LoadingState').length===0&&all(v.parent,'Image').length===marketing.items.length);
 assert.ok(view.node);assert.equal(view.node.props.primary.service.id,serviceId);assert.equal(view.node.props.isCurrent(view.node.props.primary),true);assert.equal(view.node.props.enabled,true);assert.equal(photo(view),undefined);
 assert.equal(all(view.parent,'Image').length,marketing.items.length);assert.ok(button(view.parent,'Đặt dịch vụ này'));assert.equal(JSON.stringify(view.tree).includes('consentSubjectReference'),false);
 pass('Actual original ServiceDetail supplies exact current Service/focus/proof to actual ResultPhotos source host; private result/proof bytes404 and no-consent publish409, separate original marketing/Booking controls remain');
 const consent=await ownerRequest('/media/result-photos/'+created.id+'/consent','PATCH',{capturedAt:new Date(Date.now()-1000).toISOString(),source:'TEST ONLY synthetic UI acceptance, no real customer or beauty outcome',version:'TEST ONLY P06-T011'});
 await ownerRequest('/media/result-photos/publish','POST',{mediaId:media.id,photos:[{id:created.id,expectedUpdatedAt:consent.updatedAt}]});
 await button(view.tree,'Cập nhật ảnh kết quả').props.onPress();view=await until(v=>Boolean(photo(v))&&all(v.tree,'LoadingState').length===0);
 assert.ok(text(view.tree).includes('Ảnh kết quả'));assert.equal(photo(view).props.style.width,260);assert.equal(photo(view).props.style.height,180);assert.equal(photo(view).props.source.cache,'reload');assert.ok(photo(view).props.accessibilityLabel.includes(view.node.props.primary.service.name));
 await bytes(media.id,200);await bytes(proof.id,404);assert.equal(all(view.parent,'Image').some(node=>node.props.source.uri===uri),false);
 const initialPhoto=photo(view);initialPhoto.props.onError();view=frame();assert.equal(photo(view),undefined);assert.ok(text(view.tree).includes('Ảnh không còn khả dụng.'));const retry=all(view.tree,'Notice',p=>p.title==='Một số ảnh không còn khả dụng')[0];assert.ok(retry);await retry.props.onAction();view=await until(v=>Boolean(photo(v)));initialPhoto.props.onError();view=frame();assert.ok(photo(view));
 pass('Real consent/publication and explicit component refresh show only published RESULT image with existing260x180 style; exact PNG200/no-store/private proof404; native Image callback removes URL, offers metadata retry and cannot hide fresh photo afterward');
 async function held(change,restore){let ready,release,timer;const observed=new Promise(resolve=>{ready=resolve;}),gate=new Promise(resolve=>{release=resolve;});hold={ready,release:gate};const staleImage=photo(view),staleRefresh=button(view.tree,'Cập nhật ảnh kết quả'),reload=staleRefresh.props.onPress();
  try{const observedBody=await Promise.race([observed,reload.then(()=>{throw Error('Linked result reload settled before hold');}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Actual linked held response missing')),30000);})]);assert.equal(observedBody.status,200);assert.equal(observedBody.contains,true);change();let hidden=frame();assert.equal(all(hidden.tree,'Image').length,0);const count=requests.length;staleImage.props.onError();await staleRefresh.props.onPress();assert.equal(requests.length,count);release();await reload;hidden=frame();assert.equal(all(hidden.tree,'Image').length,0);restore();view=await until(v=>Boolean(photo(v))&&all(v.tree,'LoadingState').length===0);staleImage.props.onError();view=frame();assert.ok(photo(view));}
  finally{clearTimeout(timer);release();await reload;hold=null;}
 }
 await held(()=>{focused=false;},()=>{focused=true;});
 const emit=state=>{app.currentState=state;for(const listener of [...listeners])listener(state);};await held(()=>emit('background'),()=>emit('active'));
 pass('Two held actual200 bodies containing the published photo are discarded across original parent blur/proof loss and Native background; old image/retry callbacks cannot dispatch, fresh original parent/foreground restores current result');
 const current=await ownerRequest('/media/result-photos/'+created.id),oldImage=photo(view),oldRefresh=button(view.tree,'Cập nhật ảnh kết quả');await ownerRequest('/media/result-photos/'+created.id+'/withdraw','POST',{expectedUpdatedAt:current.updatedAt});await bytes(media.id,404);await bytes(proof.id,404);
 oldImage.props.onError();view=frame();assert.equal(photo(view),undefined);assert.ok(all(view.tree,'Notice',p=>p.title==='Một số ảnh không còn khả dụng').length);await button(view.tree,'Cập nhật ảnh kết quả').props.onPress();view=await until(v=>Boolean(button(v.tree,'Cập nhật ảnh kết quả'))&&all(v.tree,'LoadingState').length===0);assert.equal(photo(view),undefined);assert.equal(all(view.tree,'Notice').length,0);assert.equal((await api.resultPhotos(serviceId)).items.some(item=>item.id===created.id),false);
 const retained=await ownerRequest('/media/result-photos/'+created.id);assert.equal(retained.visibility,'PRIVATE');assert.ok(retained.revokedAt);screen.dispose();child.dispose();disposed=true;const count=requests.length;oldImage.props.onError();await oldRefresh.props.onPress();assert.equal(requests.length,count);assert.equal(listeners.size,0);assert.equal(screen.late+child.late,0);await cleanup();cleanup=async()=>{};
 pass('Real withdrawal rejects former result bytes404; Image failure hides URL and fresh component metadata excludes result without false consent claim; original marketing stays separate, unmount callbacks inert/listeners0/all Owner sessions logout and private audit history retained');
 const evidence={task:'P06-T011',status:'PASS',createdAt:new Date().toISOString(),scope:'Original ServiceDetail source host supplies real props to actual ResultPhotos component source host over actual HTTP/PostgreSQL',results,requests,observed:{sourceScreenHosts:1,sourceResultComponentHosts:1,rawPublicPages,rawPublicPhotos,syntheticUploads:2,resultPhotos:1,publications:1,withdrawals:1,exactPngBytes:1,heldPositivePublished200:heldPositive,ownerSessionsLoggedOut:1,finalListeners:listeners.size,lateUpdates:screen.late+child.late},limits:['Two controlled React/Native source hosts linked through actual original child props. No emulator/device/native Image renderer/network-cache or fullRoot/P6/wholeHUIT/P7/P8 acceptance.','Existing other nested PricePreview/BranchPromotions/DiscoveryReviews children are represented by their parent source elements, not rendered in this focused result acceptance. Their earlier gates remain separate.','Synthetic TEST ONLY pixel and consent proof, no real customer/beauty outcome or genuine consent; private/revoked fixture retained in isolated development DB. Raw result API allowlist asserted before Mobile projection.','No realtime consent push or disk-cache erasure claim. Server rechecks every byte read with no-store; byte failure/manual refresh/current proof/Native lifetime remove URLs from component. Pagination/429/deadline covered offline.','No Backend/Web/OLD/schema/migration/dependency/native/emulatorADBMetro/pushPR changes.']};
 assert.ok(rawPublicPages>=6);assert.ok(rawPublicPhotos>=4);assert.equal(heldPositive,2);fs.writeFileSync(path.join(dir,'result-photos-ui-http-result.json'),JSON.stringify(evidence,null,2)+'\n');complete=true;process.stdout.write(JSON.stringify({task:evidence.task,scenarios:results.length,requests:requests.length,observed:evidence.observed})+'\n');
})().catch(async error=>{try{await cleanup();}catch(failure){process.stderr.write(failure.message+'\n');}complete=true;process.stderr.write(error.stack+'\n');process.exitCode=1;});
