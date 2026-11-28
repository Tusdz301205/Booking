const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const {load,web}=require('./presentation-harness.cjs');
test('package guidance uses the configured measurable scope, regardless of package order',async()=>{
 const {bookingPackageGuidance:guide}=await load(path.join(web,'src/utils/bookingPackageGuidance.js'));
 const hair=guide([{name:'Tóc qua vai'},{name:'Tóc chạm vai hoặc ngắn hơn'}]);assert.match(hair,/Thả tóc tự nhiên/);assert.match(hair,/chọn “Tóc chạm vai hoặc ngắn hơn”/);assert.doesNotMatch(hair,/gói đầu/);
 assert.match(guide([{name:'Phần móng nối nhô 1–3 mm khỏi đầu ngón'}]),/không tính toàn bộ/);
 assert.match(guide([{name:'Mi 3D · 3 sợi mi mỗi chùm'}]),/3 hoặc 5 sợi/);
 assert.match(guide([{name:'Một gói khác'}]),/giá trọn gói/);
 assert.doesNotMatch(guide([{name:'Tóc dài'}]),/vai/,'Unreviewed owner labels must not silently acquire invented length rules');
});
