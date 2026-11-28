const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const path=require('node:path');
const vm=require('node:vm');
const React=require('react');
const {build}=require('esbuild');
const day='2026-10-25',staffId=randomUUID();
const booking=(start='09:00',end='10:00',staff=staffId)=>({id:randomUUID(),status:'CONFIRMED',contact:{name:'Khách kiểm tra'},items:[{id:randomUUID(),staffId:staff,staff:staff?{name:'Chuyên viên A'}:null,serviceNameSnapshot:'Chăm sóc tóc',startAt:`${day}T${start}:00+07:00`,endAt:`${day}T${end}:00+07:00`}]});
const nodes=(tree,predicate)=>{const result=[];const walk=node=>{if(!node||typeof node!=='object')return;if(predicate(node))result.push(node);for(const child of [node.props?.children].flat(Infinity))walk(child);};walk(tree);return result;};
let compiled;
async function load(){
  compiled??=build({entryPoints:[path.resolve(__dirname,'../src/components/appointments/BookingDayView.jsx')],bundle:true,write:false,format:'cjs',platform:'node',packages:'external',jsx:'automatic',loader:{'.css':'empty'}});
  const built=await compiled,module={exports:{}};let expanded=false;
  vm.runInNewContext(built.outputFiles[0].text,{module,exports:module.exports,require:id=>id==='react'?{...React,useState:()=>[expanded,next=>{expanded=typeof next==='function'?next(expanded):next;}],useRef:()=>({current:null}),useEffect:()=>{}}:require(id),console});
  return module.exports;
}

test('Empty daily calendars show one compact message without time grid or fake staff columns',async()=>{
  const m=await load(),tree=m.default({bookings:[],day,onOpen(){}});
  assert.equal(tree.props.className,'bb-day-empty');assert.equal(nodes(tree,node=>node.props?.role==='region').length,0);
  assert.equal(nodes(tree,node=>node.type==='h2')[0].props.children,'Chưa có lịch hẹn trong ngày');
  const filtered=m.default({bookings:[],day,filtered:true,onOpen(){}});assert.equal(nodes(filtered,node=>node.type==='h2')[0].props.children,'Không có lịch hẹn phù hợp');
});

test('Daily display range covers normal hours, early/late bookings and optional full-day mode',async()=>{
  const m=await load(),plain=value=>JSON.parse(JSON.stringify(value));
  assert.deepEqual(plain(m.dayViewHours([])),{start:8,end:20});
  assert.deepEqual(plain(m.dayViewHours([{startMinute:360,endMinute:405},{startMinute:1350,endMinute:1380}])),{start:6,end:23});
  assert.deepEqual(plain(m.dayViewHours([{startMinute:0,endMinute:1440}])),{start:0,end:24});
  assert.deepEqual(plain(m.dayViewHours([],true)),{start:0,end:24});
});

test('Cards preserve exact booking identity, accessible details, unassigned staff and full-day toggle',async()=>{
  const m=await load(),row=booking(),unassigned=booking('11:00','11:15',null),opened=[],props={bookings:[row,unassigned],day,onOpen:id=>opened.push(id)};
  let tree=m.default(props),cards=nodes(tree,node=>node.props?.className==='bb-day-event');assert.equal(cards.length,2);
  assert.match(cards[0].props['aria-label'],/09:00 – 10:00.*Khách kiểm tra.*Chăm sóc tóc.*Chuyên viên A.*Đã xác nhận/);
  cards[0].props.onClick();assert.equal(opened[0],row.id);assert.match(cards[1].props['aria-label'],/Chưa phân công/);
  assert.equal(nodes(tree,node=>node.type==='span'&&node.props?.children==='00:00').length,0);
  nodes(tree,node=>node.props?.['aria-pressed']===false)[0].props.onClick();tree=m.default(props);
  assert.equal(nodes(tree,node=>node.type==='span'&&node.props?.children==='00:00').length,1);
  assert.equal(nodes(tree,node=>node.props?.['aria-pressed']===true).length,1);
});

test('Overlapping and adjacent short service cards occupy separate visual lanes without changing scheduled times',async()=>{
  const m=await load(),rows=[booking('09:00','09:15'),booking('09:15','09:30'),booking('09:10','09:40')],before=JSON.stringify(rows),tree=m.default({bookings:rows,day,onOpen(){}}),cards=nodes(tree,node=>node.props?.className==='bb-day-event');
  assert.equal(cards.length,3);assert.equal(JSON.stringify(rows),before);
  const rect=card=>({x:parseFloat(card.props.style.left.slice(5)),width:parseFloat(card.props.style.width.slice(5)),y:card.props.style.top,height:card.props.style.height});
  for(let a=0;a<cards.length;a++)for(let b=a+1;b<cards.length;b++){const first=rect(cards[a]),second=rect(cards[b]);if(first.y<second.y+second.height&&first.y+first.height>second.y)assert.ok(first.x+first.width<=second.x||second.x+second.width<=first.x);}
});

test('Thirty-minute cards include the service, duration and variant while retaining their scheduled time',async()=>{
  const m=await load(),row=booking('10:56','11:26');row.items[0].durationSnapshot=30;row.items[0].variantNameSnapshot='Gói nâng cao';
  const tree=m.default({bookings:[row],day,onOpen(){}}),card=nodes(tree,node=>node.props?.className==='bb-day-event')[0];
  const detail=nodes(card,node=>node.props?.className==='bb-day-event__service')[0];assert.ok(detail);assert.equal(detail.props.children.join(''),'Chăm sóc tóc · Gói nâng cao · 30 phút');assert.match(card.props['aria-label'],/10:56 – 11:26.*Gói nâng cao, 30 phút/);
});

test('Presentation hides only known manual fixture annotations and preserves real customer and cancellation reasons',async()=>{
  const {bookingDisplayNote}=await import('../src/components/appointments/bookingDisplayNote.js');
  assert.equal(bookingDisplayNote('MANUAL_SPA_COMPLETION_REVIEW_20261028: synthetic fixture lifecycle'),'');
  assert.equal(bookingDisplayNote('DỮ LIỆU TEST: check-in rồi xác nhận hoàn thành dịch vụ.'),'');
  for(const reason of ['Khách bận việc nên hủy lịch.','Xác nhận manual theo yêu cầu khách','Khách muốn được tư vấn trước khi làm.'])assert.equal(bookingDisplayNote(reason),reason);
  assert.equal(bookingDisplayNote(null),'');
});
