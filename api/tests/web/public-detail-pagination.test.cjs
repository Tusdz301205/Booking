const {test}=require('node:test'),assert=require('node:assert/strict');
const {catalogHarness}=require('./catalog-harness.cjs'),{find}=require('./presentation-harness.cjs');
const text=node=>typeof node==='string'||typeof node==='number'?String(node):Array.isArray(node)?node.map(text).join(''):node?.props?text(node.props.children):'',button=(tree,name)=>find(tree,n=>n.type==='button'&&text(n)===name);
async function page(total){const h=await catalogHarness('src/components/public/PublicDetailParts.jsx','PublicPagedSection'),props={resourceKey:'PUBLIC SERVICE A',label:'chuyên viên',render:value=>value.items.length};h.render(props);h.flush();await h.reply(0,{items:[],total,page:1,limit:6});return{h,props};}
test('empty and single-page detail sections omit redundant paging but retain truthful count and reload',async()=>{
 for(const total of [0,1,6]){const {h,props}=await page(total),tree=h.render(props);assert.equal(button(tree,'Trang chuyên viên trước'),null);assert.equal(button(tree,'Trang chuyên viên sau'),null);assert.ok(text(tree).includes(`${total} chuyên viên`));assert.equal(text(tree).includes('Trang 1'),false);
  button(tree,'Tải lại chuyên viên').props.onClick();assert.equal(h.calls.length,2);await h.reply(1,{items:[],total,page:1,limit:6});assert.ok(button(h.render(props),'Tải lại chuyên viên'));h.dispose();
 }
});
test('multiple pages retain next/previous and a route back when concurrent deletions shrink the last page',async()=>{
 const {h,props}=await page(7);let tree=h.render(props);assert.equal(button(tree,'Trang chuyên viên trước').props.disabled,true);assert.equal(button(tree,'Trang chuyên viên sau').props.disabled,false);
 button(tree,'Trang chuyên viên sau').props.onClick();h.render(props);h.flush();await h.reply(1,{items:[],total:0,page:2,limit:6});tree=h.render(props);assert.ok(text(tree).includes('Trang 2 · 0 chuyên viên'));assert.equal(button(tree,'Trang chuyên viên trước').props.disabled,false);assert.equal(button(tree,'Trang chuyên viên sau').props.disabled,true);
 button(tree,'Trang chuyên viên trước').props.onClick();h.render(props);h.flush();await h.reply(2,{items:[],total:0,page:1,limit:6});assert.equal(button(h.render(props),'Trang chuyên viên trước'),null);h.dispose();
});
