const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {load,mobileRequire}=require('./source-harness.cjs');
const {StackRouter,StackActions,TabRouter,CommonActions}=mobileRequire('@react-navigation/routers');
const {bookingResultState}=load('src/navigation/bookingResultState.ts');
const options=names=>({routeNames:names,routeParamList:{},routeGetIdList:{}});
function fixture(){
 const browseOptions=options(['HomeMain','ServiceDetail','Booking','AddService']),tabOptions=options(['DiaDiem','TimKiem','LichHen','TaiKhoan']),historyOptions=options(['HoatDongMain','AppointmentDetail','RecurringPlanDetail','Reschedule']);
 const browse=StackRouter({initialRouteName:'HomeMain'}),tab=TabRouter({initialRouteName:'DiaDiem'}),history=StackRouter({initialRouteName:'HoatDongMain'});
 let source=browse.getInitialState(browseOptions);source=browse.getStateForAction(source,StackActions.push('ServiceDetail',{serviceId:randomUUID()}),browseOptions);source=browse.getStateForAction(source,StackActions.push('Booking',{branchId:randomUUID(),serviceIds:[randomUUID()]}),browseOptions);
 const tabs=tab.getInitialState(tabOptions);tabs.routes[0]={...tabs.routes[0],state:source};
 return{source,tabs,browse,tab,history,browseOptions,tabOptions,historyOptions};
}
test('one actual router RESET focuses the created appointment, removes only completed Booking and keeps back-to-list history',()=>{
 const f=fixture(),before=JSON.stringify(f.tabs),id=randomUUID(),next=bookingResultState(f.tabs,f.source,f.source.routes.at(-1).key,{id,recurring:false});
 const applied=f.tab.getStateForAction(f.tabs,CommonActions.reset(next),f.tabOptions);assert.ok(applied);assert.equal(applied.routes[applied.index].name,'LichHen');assert.deepEqual(Array.from(applied.routes[0].state.routes,r=>r.name),['HomeMain','ServiceDetail']);
 const details=f.history.getRehydratedState(applied.routes[2].state,f.historyOptions);assert.equal(details.routes[details.index].name,'AppointmentDetail');assert.equal(details.routes[details.index].params.id,id);
 const back=f.history.getStateForAction(details,CommonActions.goBack(),f.historyOptions);assert.equal(back.routes[back.index].name,'HoatDongMain');assert.equal(JSON.stringify(f.tabs),before);assert.equal(next.routes[1],f.tabs.routes[1]);assert.equal(next.routes[3],f.tabs.routes[3]);
});
test('existing appointment-tab history cannot redirect a new recurring result to a stale booking or reschedule form',()=>{
 const f=fixture(),id=randomUUID();let previous=f.history.getInitialState(f.historyOptions);previous=f.history.getStateForAction(previous,StackActions.push('Reschedule',{bookingId:randomUUID()}),f.historyOptions);
 f.tabs.routes[2]={...f.tabs.routes[2],params:{screen:'Reschedule'},state:previous};
 const next=bookingResultState(f.tabs,f.source,f.source.routes.at(-1).key,{id,recurring:true}),applied=f.tab.getStateForAction(f.tabs,CommonActions.reset(next),f.tabOptions),details=f.history.getRehydratedState(applied.routes[2].state,f.historyOptions);
 assert.equal(applied.routes[2].params,undefined);assert.equal(details.routes.at(-1).name,'RecurringPlanDetail');assert.equal(details.routes.at(-1).params.id,id);assert.equal(details.routes.some(r=>r.name==='Reschedule'),true);assert.equal(details.routes.at(-2).name,'HoatDongMain');
});
test('a Booking-only entry gets a valid browse home after success; inactive or foreign route proofs cannot reset navigation',()=>{
 const f=fixture(),id=randomUUID(),key=f.source.routes.at(-1).key;f.source={...f.source,index:0,routes:[f.source.routes.at(-1)]};f.tabs.routes[0]={...f.tabs.routes[0],state:f.source};
 const next=bookingResultState(f.tabs,f.source,key,{id,recurring:false});assert.equal(next.routes[0].state.routes[0].name,'HomeMain');assert.equal(typeof next.routes[0].state.routes[0].key,'string');
 assert.equal(bookingResultState({...f.tabs,index:2},f.source,key,{id,recurring:false}),undefined);assert.equal(bookingResultState(f.tabs,f.source,'foreign-key',{id,recurring:false}),undefined);assert.equal(bookingResultState({...f.tabs,type:'stack'},f.source,key,{id,recurring:false}),undefined);
});
