const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{load}=require('./source-harness.cjs');
const settle=()=>new Promise(resolve=>setTimeout(resolve,20));
function fixture(options={}){
  let generation=1,session=options.restoring?null:{user:{id:randomUUID()},sessionId:randomUUID()},phase=options.restoring?'RESTORING':'AUTHENTICATED';
  const authListeners=new Set(),appListeners=new Set(),registered=[],navigation=[],read=[],storage=new Map();let response,handler,tokenListener,tokenGate=options.tokenGate;
  const native={AndroidImportance:{HIGH:4},setNotificationChannelAsync:async()=>{},getPermissionsAsync:async()=>({granted:!options.denied,canAskAgain:!options.denied}),requestPermissionsAsync:async()=>({granted:true}),
    getDevicePushTokenAsync:async()=>{if(tokenGate)await tokenGate;return {type:'android',data:'TEST_ONLY_ANDROID_DEVICE_TOKEN'}},
    setNotificationHandler:value=>handler=value,addNotificationResponseReceivedListener:value=>{response=value;return{remove(){response=null}}},
    addPushTokenListener:value=>{tokenListener=value;return{remove(){tokenListener=null}}},getLastNotificationResponse:()=>options.initial??null,clearLastNotificationResponseAsync:async()=>{},
  };
  const lease=()=>({generation,userId:session?.user.id??null,sessionId:session?.sessionId??null});
  const api={captureApiSession:lease,getApiSession:()=>session,isApiSessionCurrent:value=>value.generation===generation&&value.userId===(session?.user.id??null)&&value.sessionId===(session?.sessionId??null)};
  const service=load('src/context/pushNotifications.ts',{mocks:{
    'react-native':{Platform:{OS:'android'},AppState:{currentState:'active',addEventListener:(_name,listener)=>{appListeners.add(listener);return{remove:()=>appListeners.delete(listener)}}}},
    'expo-constants':{__esModule:true,default:{executionEnvironment:'standalone',expoConfig:{extra:{pushEnabled:true}}},ExecutionEnvironment:{StoreClient:'storeClient'}},
    'expo-secure-store':{WHEN_UNLOCKED_THIS_DEVICE_ONLY:1,getItemAsync:async key=>storage.get(key)??null,setItemAsync:async(key,value)=>storage.set(key,value)},
    'expo-crypto':{randomUUID},'expo-notifications':native,
    './customerAuth':{customerAuth:{getSnapshot:()=>({phase,session}),subscribe:listener=>{authListeners.add(listener);return()=>authListeners.delete(listener)}}},
    '../api/client':api,'../api/push':{pushApi:{register:async(id,token,owner)=>{registered.push({id,token,owner});return{id:randomUUID(),enabled:true}},remove:async()=>{}}},
    '../api/notifications':{notificationsApi:{markRead:async(id,owner)=>{read.push({id,owner});if(options.readGate)await options.readGate;return {target:options.target??{kind:'BOOKING',id:options.bookingId??randomUUID()}}}}},
    '../navigation/navigationRef':{navigationRef:{isReady:()=>true,navigate:(...args)=>navigation.push(args)}},
  }}).pushNotifications;
  return {service,registered,navigation,read,getSession:()=>session,getHandler:()=>handler,respond:data=>response?.({notification:{request:{content:{data}}}}),
    change(next,nextPhase='AUTHENTICATED'){session=next;phase=nextPhase;generation++;for(const listener of authListeners)listener()},tokenChanged:()=>tokenListener?.()};
}
test('push payload allows only valid owned notification identifiers',()=>{
  const {pushIntent,pushMatchesSession}=load('src/utils/pushContract.ts'),id=randomUUID(),userId=randomUUID(),sessionId=randomUUID();
  assert.equal(pushIntent({notificationId:'https://untrusted',userId,sessionId}),null);
  const intent=pushIntent({notificationId:id,userId,sessionId,url:'https://untrusted'});assert.equal('url'in intent,false);
  assert(pushMatchesSession(intent,{user:{id:userId},sessionId}));assert(!pushMatchesSession(intent,{user:{id:randomUUID()},sessionId}));
});
test('registration follows current session, retries token changes and suppresses other users foreground banners',async()=>{
  const f=fixture(),stop=f.service.start();try{await settle();assert.equal(f.registered.length,1);assert.equal(f.service.getSnapshot().phase,'READY');
    const session=f.getSession(),data={notificationId:randomUUID(),userId:session.user.id,sessionId:session.sessionId};
    assert.equal((await f.getHandler().handleNotification({request:{content:{data}}})).shouldShowBanner,true);
    assert.equal((await f.getHandler().handleNotification({request:{content:{data:{...data,userId:randomUUID()}}}})).shouldShowBanner,false);
    f.tokenChanged();await settle();assert.equal(f.registered.length,2);
  }finally{stop()}
});
test('logout or account switch while native token resolves cannot register the old account',async()=>{
  let release;const gate=new Promise(resolve=>release=resolve),f=fixture({tokenGate:gate}),old=f.getSession(),stop=f.service.start();
  try{await settle();f.change({user:{id:randomUUID()},sessionId:randomUUID()});release();await settle();await settle();assert(f.registered.every(row=>row.owner.userId!==old.user.id));assert.equal(f.registered.at(-1).owner.userId,f.getSession().user.id);}finally{stop()}
});
test('a notification tap resolves its target with authenticated API before navigating',async()=>{
  const bookingId=randomUUID(),f=fixture({bookingId}),stop=f.service.start();try{await settle();const session=f.getSession(),id=randomUUID();f.respond({notificationId:id,userId:session.user.id,sessionId:session.sessionId});await settle();assert.equal(f.read[0].id,id);assert.equal(f.navigation[0][0],'MainTabs');assert.equal(f.navigation[0][1].params.params.id,bookingId);
    f.respond({notificationId:randomUUID(),userId:randomUUID(),sessionId:randomUUID()});await settle();assert.equal(f.read.length,1);
  }finally{stop()}
});
test('account switch during target lookup prevents late navigation',async()=>{
  let release;const readGate=new Promise(resolve=>release=resolve),f=fixture({readGate}),stop=f.service.start();try{await settle();const session=f.getSession();f.respond({notificationId:randomUUID(),userId:session.user.id,sessionId:session.sessionId});await settle();f.change({user:{id:randomUUID()},sessionId:randomUUID()});release();await settle();assert.equal(f.navigation.length,0);}finally{stop()}
});

test('cold-start tap waits for restored authentication before resolving its owned target',async()=>{
  const identity={user:{id:randomUUID()},sessionId:randomUUID()},notificationId=randomUUID(),bookingId=randomUUID();
  const initial={notification:{request:{content:{data:{notificationId,userId:identity.user.id,sessionId:identity.sessionId}}}}};
  const f=fixture({restoring:true,initial,bookingId}),stop=f.service.start();
  try{await settle();assert.equal(f.read.length,0);f.change(identity);await settle();assert.equal(f.read[0].id,notificationId);assert.equal(f.navigation[0][1].params.params.id,bookingId);}finally{stop()}
});
test('permission denial never registers a token or breaks the authenticated app',async()=>{
  const f=fixture({denied:true}),stop=f.service.start();try{await settle();assert.equal(f.registered.length,0);assert.equal(f.service.getSnapshot().phase,'DENIED');}finally{stop()}
});

test('waitlist push tap resolves the owned notification and opens its waitlist entry',async()=>{const id=randomUUID(),f=fixture({target:{kind:'WAITLIST',id}}),stop=f.service.start();try{await settle();const session=f.getSession();f.respond({notificationId:randomUUID(),userId:session.user.id,sessionId:session.sessionId});await settle();assert.equal(f.navigation[0][1].params.screen,'Waitlist');assert.equal(f.navigation[0][1].params.params.entryId,id);}finally{stop();}});
