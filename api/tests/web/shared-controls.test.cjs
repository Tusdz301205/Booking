const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),{load,web,webRequire}=require('./presentation-harness.cjs');
test('shared controls preserve real React presentation, field semantics and loading/empty/error states',async()=>{
 const React=webRequire('react'),{renderToStaticMarkup}=webRequire('react-dom/server'),ui=await load(path.join(web,'src/components/ui/index.jsx')),render=(component,props,...children)=>renderToStaticMarkup(React.createElement(component,props,...children));
 const button=render(ui.Button,{loading:true},'TEST ONLY');assert.match(button,/<button[^>]*disabled=""/);assert.ok(button.includes('bb-button'));assert.ok(button.includes('TEST ONLY'));assert.ok(button.includes('animate-spin'));
 const icon=render(ui.IconButton,{label:'Đóng menu'},'x');assert.ok(icon.includes('aria-label="Đóng menu"'));const field=render(ui.Field,{label:'TEST ONLY NAME',required:true,error:'TEST ONLY REQUIRED'},React.createElement(ui.Input,{id:'test-name'}));assert.ok(field.includes('for="test-name"'));assert.ok(field.includes('aria-invalid="true"'));assert.ok(field.includes('TEST ONLY REQUIRED'));assert.ok(field.includes('role="alert"'));
 assert.ok(render(ui.Badge,{},'COMPLETED').includes('Hoàn thành'));assert.ok(render(ui.EmptyState,{title:'TEST ONLY EMPTY'}).includes('TEST ONLY EMPTY'));assert.ok(render(ui.ErrorState,{message:'TEST ONLY ERROR',onRetry(){}}).includes('Thử lại'));assert.ok(render(ui.Skeleton,{rows:2}).includes('aria-busy="true"'));
});
test('current persisted booking/approval/resource labels are covered while retired and inherited keys fail safely',async()=>{
 const {STATUS_LABELS,statusLabel,statusTone,documentLabel}=await import(require('node:url').pathToFileURL(require('../workspace.cjs').webPath("src/utils/displayLabels.js")).href),schema=fs.readFileSync(path.resolve(__dirname,'../../prisma/schema.prisma'),'utf8');
 for(const name of ['BookingStatus','ApprovalStatus','ResourceStatus','DocumentStatus']){const match=schema.match(new RegExp('enum '+name+' \\{([^}]+)\\}'));assert.ok(match,name);for(const code of match[1].trim().split(/\s+/)){assert.ok(STATUS_LABELS[code],name+': '+code);assert.notEqual(statusLabel(code),'Chưa xác định');}}
 for(const code of ['PAID','PARTIALLY_PAID','REFUNDED','UNPAID','IN_PROGRESS','INVITED','PRESENT','constructor','__proto__']){assert.equal(STATUS_LABELS[code],undefined);assert.equal(statusLabel(code),'Chưa xác định');assert.equal(statusTone(code),'neutral');}assert.equal(documentLabel('BUSINESS_LICENSE'),'Giấy phép kinh doanh');assert.equal(documentLabel('constructor'),'Tài liệu đăng ký');
});
test('existing Vietnamese search normalization preserves accent-insensitive matching without changing source data',async()=>{
 const {normalizeNameSearch}=await import(require('node:url').pathToFileURL(require('../workspace.cjs').webPath("src/utils/nameSearch.js")).href);assert.equal(normalizeNameSearch('  Đặng   THỊ Ánh  '),'dang thi anh');assert.equal(normalizeNameSearch(null),'');assert.equal(normalizeNameSearch('Cắt tóc'),'cat toc');
});
test('Reviewed shared UI changes preserve forwarded date inputs, button callbacks and surface DOM semantics',async()=>{
 const ui=await load(path.join(web,'src/components/ui/index.jsx'));
 const ref={current:null},onChange=()=>{},props={type:'date',value:'2026-11-04',disabled:true,required:true,'aria-label':'TEST date',onChange};
 const date=ui.Input.render(props,ref);assert.equal(date.type.render?.name||date.type.name,'DatePicker');assert.equal(date.props.value,props.value);assert.equal(date.props.onChange,onChange);assert.equal(date.props.disabled,true);assert.equal(date.ref,ref);
 const time=ui.Input.render({...props,type:'datetime-local',value:'2026-11-04T09:00'},ref);assert.equal(time.type.render?.name||time.type.name,'DateTimePicker');assert.equal(time.props.value,'2026-11-04T09:00');
 const plain=ui.Input.render({type:'text',value:'TEST'},ref);assert.equal(plain.type,'input');assert.equal(plain.props.value,'TEST');
 let focused,clicked=false;ui.Button.render({onClick:()=>{clicked=true;},children:'TEST'},null).props.onClick({currentTarget:{focus:value=>{focused=value;}}});assert.equal(focused.preventScroll,true);assert.equal(clicked,true);
 const card=ui.Card({as:'article',id:'TEST card',children:'TEST body'}),surface=new card.type(card.props),dom=surface.render();assert.equal(dom.type,'article');assert.equal(dom.props.id,'TEST card');assert.equal(dom.props.children,'TEST body');
 const page=ui.Page({children:'TEST page'});assert.equal(new page.type(page.props).render().type,'div');
});
