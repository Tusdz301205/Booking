const { test } = require('node:test'), assert = require('node:assert/strict');
const { harness } = require('./public-resource-harness.cjs');
const { all, setup, settle } = require('./history-screen-harness.cjs');
const button = (tree, label) => all(tree, n => n.type === 'AppButton' && n.props.label === label)[0];
test('pagination hides unavailable navigation on a single page, presents exact ranges and never dispatches an invalid page', t => {
 const h = harness({entry:'src/components/BookingPagination.tsx',mocks:{'react-native':{Text:'Text',View:'View',StyleSheet:{create:v=>v}},'../ui':{AppButton:'AppButton'}}});t.after(h.dispose);
 const changes=[],props={page:1,total:5,limit:20,noun:'lịch hẹn',onChange:p=>changes.push(p)};
 let tree=h.render(props);assert.equal(button(tree,'Trang trước'),undefined);assert.equal(button(tree,'Trang tiếp'),undefined);assert.equal(all(tree,n=>n.type==='Text').length,1);
 props.total=21;tree=h.render(props);assert.equal(button(tree,'Trang trước').props.disabled,true);button(tree,'Trang trước').props.onPress();assert.equal(changes.length,0);button(tree,'Trang tiếp').props.onPress();assert.deepEqual(changes,[2]);
 props.page=2;tree=h.render(props);assert.equal(button(tree,'Trang tiếp').props.disabled,true);button(tree,'Trang tiếp').props.onPress();assert.deepEqual(changes,[2]);
 props.disabled=true;tree=h.render(props);button(tree,'Trang trước').props.onPress();assert.deepEqual(changes,[2]);
});
test('booking shortcuts live inside the list scroll area and navigate independently of pagination',async t=>{
 const s=setup();t.after(s.h.dispose);s.rows.splice(5);s.frame();await settle();s.reply(0);await settle();const tree=s.frame(),scrolls=all(tree,n=>n.type==='ScrollView');assert.equal(scrolls.length,1);
 assert.equal(button(tree,'Trang trước'),undefined);assert.equal(button(tree,'Trang tiếp'),undefined);
 const plans=all(scrolls[0],n=>n.props?.accessibilityLabel==='Quản lý lịch định kỳ')[0],requests=all(scrolls[0],n=>n.props?.accessibilityLabel==='Yêu cầu và kết quả thay đổi lịch')[0];assert.ok(plans);assert.ok(requests);plans.props.onPress();requests.props.onPress();assert.deepEqual(JSON.parse(JSON.stringify(s.routes)),[['RecurringPlans'],['ChangeRequests']]);
});
test('changing a real booking page scrolls to its beginning and preserves bounded page queries',async t=>{
 const s=setup();t.after(s.h.dispose);s.frame();await settle();s.reply(0);await settle();const tree=s.frame(),scrolled=[];
 all(tree,n=>n.type==='ScrollView')[0].props.ref.current={scrollTo:args=>scrolled.push(args)};
 button(tree,'Trang tiếp').props.onPress();s.frame();await settle();assert.deepEqual(JSON.parse(JSON.stringify(scrolled)),[{y:0,animated:false}]);assert.equal(new URL(s.h.calls.at(-1).url).searchParams.get('page'),'2');
});
