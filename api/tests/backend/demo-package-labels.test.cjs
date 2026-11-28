const {test}=require('node:test'),assert=require('node:assert/strict');
test('every reviewed demo package has a bounded, explicit name and unique scope',async()=>{
 const {plan}=await import('../../tools/catalog/clarify-demo-packages.mjs'),{packageLabel}=await import('../../tools/catalog/package-label-rules.mjs');
 assert.equal(plan.length,40);assert.equal(new Set(plan.map(p=>p.serviceId)).size,20);assert.equal(new Set(plan.map(p=>p.id)).size,40);
 for(const p of plan){assert.equal(p.name,packageLabel(p.service,p.code));assert.ok(p.name.length<=160);assert.doesNotMatch(p.name,/^(Tóc dài|Tóc dài vừa|Tóc ngắn|Độ dài vừa|Độ dài ngắn|Fan 3D|Fan 5D|Tiêu chuẩn)$/);}
 for(const serviceId of new Set(plan.map(p=>p.serviceId))){const rows=plan.filter(p=>p.serviceId===serviceId);assert.equal(new Set(rows.map(p=>p.name)).size,rows.length);}
 const hair=plan.filter(p=>/Balayage|Cắt tạo kiểu nữ|Nhuộm|Uốn/.test(p.service));
 assert.ok(hair.every(p=>p.name==='Tóc chạm vai hoặc ngắn hơn'||p.name==='Tóc qua vai'));
});
