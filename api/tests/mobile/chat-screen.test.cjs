const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{harness}=require('./public-resource-harness.cjs'),{all,settle}=require('./history-screen-harness.cjs'),{session}=require('./booking-create-harness.cjs');
function setup(){const picker=[],routes=[],state={focused:true},app={currentState:'active',addEventListener:()=>({remove(){}})},props={id:randomUUID(),bookingId:randomUUID(),focused:true,onBack(){},onRefresh(){},navigation:{getParent:()=>({navigate:(...args)=>routes.push(args)})}};
 const h=harness({entry:'src/screens/ChatInboxScreen.tsx',also:['src/screens/ChatInboxScreen.tsx','src/api/client.ts','src/navigation/chatIntent.ts'],globals:{setInterval:()=>1,clearInterval(){}},mocks:{'react-native':Object.assign(Object.fromEntries(['ActivityIndicator','FlatList','Image','KeyboardAvoidingView','Modal','Pressable','Text','TextInput','View'].map(n=>[n,n])),{AppState:app,Platform:{OS:'android'},StyleSheet:{create:x=>x}}),'react-native-safe-area-context':{SafeAreaView:'SafeAreaView'},'@expo/vector-icons':{Ionicons:'Ionicons'},'@react-navigation/native':{useIsFocused:()=>state.focused},'expo-crypto':{randomUUID},'expo-image-picker':{launchImageLibraryAsync:options=>new Promise(resolve=>picker.push({options,resolve}))}}});
 const component=h.modules['src/screens/ChatInboxScreen.tsx'].ChatThread,client=h.modules['src/api/client.ts'];client.replaceApiSession(session());const frame=()=>{const tree=h.renderWith(component,props);h.flush();return tree;},thread={id:props.id,title:'TEST ONLY branch',canSend:true,peerReadSequence:0,lastSequence:0,items:[],hasMore:false};
 return {h,client,frame,props,picker,routes,state,thread,app};
}
const icon=(tree,name)=>all(tree,n=>n.props?.name===name&&typeof n.props.onPress==='function')[0];
const field=tree=>all(tree,n=>n.type==='TextInput')[0];
test('native chat UI singleflights send, keeps the exact command after lost acknowledgement, and opens attached booking through the existing tab',async()=>{
 const f=setup(),{h}=f;f.frame();h.reply(0,f.thread);await settle();let tree=f.frame();field(tree).props.onChangeText('TEST ONLY hello');tree=f.frame();icon(tree,'send').props.onPress();icon(tree,'send').props.onPress();assert.equal(h.calls.length,2);const body=JSON.parse(h.calls[1].init.body);assert.equal(body.bookingId,f.props.bookingId);
 h.calls[1].reject(Error('LOST ACK'));await settle();tree=f.frame();assert.equal(field(tree).props.editable,false);icon(tree,'refresh').props.onPress();assert.equal(h.calls.length,3);assert.equal(h.calls[2].init.body,h.calls[1].init.body);
 const m={...body,id:randomUUID(),conversationId:f.props.id,sequence:1,fromBranch:false,sender:{fullName:'TEST ONLY customer'},createdAt:'2026-10-28T00:00:00.000Z',attachment:null,booking:{id:f.props.bookingId,bookingCode:'LH-TEST',startAt:'2026-10-28T03:00:00.000Z',status:'CONFIRMED'}};
 h.reply(2,m,201);await settle();tree=f.frame();assert.equal(field(tree).props.value,'');const list=all(tree,n=>n.type==='FlatList')[0];assert.equal(list.props.data.length,1);const rendered=list.props.renderItem({item:list.props.data[0]}),link=all(rendered,n=>n.type==='Pressable'&&n.props.style?.flexDirection==='row')[0];assert.ok(link);link.props.onPress();assert.equal(f.routes[0][0],'LichHen');assert.equal(f.routes[0][1].screen,'AppointmentDetail');assert.equal(f.routes[0][1].params.id,f.props.bookingId);h.dispose();assert.equal(h.late,0);
});
test('native photo picker cannot double-open or attach an old-account selection',async()=>{
 const f=setup();f.frame();f.h.reply(0,f.thread);await settle();let tree=f.frame();icon(tree,'image-outline').props.onPress();icon(tree,'image-outline').props.onPress();assert.equal(f.picker.length,1);assert.deepEqual(Array.from(f.picker[0].options.mediaTypes),['images']);f.client.replaceApiSession(session());f.picker[0].resolve({canceled:false,assets:[{uri:'file:///TEST-ONLY.jpg',mimeType:'image/jpeg',fileName:'TEST.jpg',fileSize:100}]});await settle();tree=f.frame();assert.equal(all(tree,n=>n.type==='Image').length,0);assert.equal(f.h.calls.length,1);f.h.dispose();assert.equal(f.h.late,0);
});
test('late message responses after unmount do not publish chat data or mark messages read',async()=>{
 const f=setup();f.frame();assert.equal(f.h.calls.length,1);f.h.dispose();f.h.reply(0,{...f.thread,lastSequence:1,items:[{id:randomUUID(),conversationId:f.props.id,sequence:1,fromBranch:true,body:'TEST ONLY private',sender:{fullName:'Branch'},createdAt:'2026-10-28T00:00:00.000Z',attachment:null,booking:null}]});await settle();assert.equal(f.h.calls.length,1);assert.equal(f.h.late,0);
});

test('explicitly reopening the same booking or conversation resets a cleared inbox selection, while normal renders preserve drafts',()=>{
 const f=setup(),make=f.h.modules['src/navigation/chatIntent.ts'].chatIntent,screen=f.h.modules['src/screens/ChatInboxScreen.tsx'].default;
 for(const target of [{bookingId:randomUUID()},{conversationId:randomUUID()},{}]){
  const first=make(target),second=make(target);assert.notEqual(first.intentId,second.intentId);
  const render=params=>f.h.renderWith(screen,{route:{params},navigation:f.props.navigation}).props.children.key;
  assert.equal(render(first),render(first));assert.notEqual(render(first),render(second));
 }
 f.h.dispose();assert.equal(f.h.calls.length,0);
});
