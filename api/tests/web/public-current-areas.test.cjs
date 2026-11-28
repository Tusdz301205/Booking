const {test}=require('node:test'),assert=require('node:assert/strict');
test('homepage area picker lists current wards only and never requests legacy district rows',async()=>{
 const {load}=require('./presentation-harness.cjs'),{webPath}=require('../workspace.cjs');let legacy=0;
 const {publicAreaPage}=await load(webPath('src/components/public/PublicLookupPicker.jsx'),{publicApi:{wards:async()=>({items:[{id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',name:'Phường Bến Thành'}],total:1,page:1,limit:20}),districts:async()=>{legacy++;throw Error('Legacy district query forbidden');}}});
 const page=await publicAreaPage({page:1,limit:20});assert.equal(legacy,0);assert.equal(page.total,1);assert.equal(page.items[0].id,'ward:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');assert.equal(page.items[0].areaTypeLabel,'Phường / Xã / Đặc khu');
});
