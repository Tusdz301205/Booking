const {test}=require('node:test'),assert=require('node:assert/strict');
const businessId='10000000-0000-4000-8000-000000000001',branchId='20000000-0000-4000-8000-000000000001',s1='30000000-0000-4000-8000-000000000001',s2='30000000-0000-4000-8000-000000000002',comboId='40000000-0000-4000-8000-000000000001',now=new Date('2030-02-01T00:00:00Z');
const id=n=>'50000000-0000-4000-8000-'+String(n).padStart(12,'0');
async function fixture(){const {Prisma}=await import('../../dist/generated/prisma/client.js'),engine=await import('../../dist/promotions/promotion-pricing.js'),D=v=>new Prisma.Decimal(v),promo=(n,patch={})=>({id:id(n),name:'TEST ONLY Promotion '+n,businessId,branchId:null,type:'FIXED',value:D('10'),startsAt:new Date('2030-01-01T00:00:00Z'),endsAt:new Date('2030-03-01T00:00:00Z'),active:true,autoApply:true,deletedAt:null,targetMode:'ALL',serviceIds:[],comboIds:[],...patch}),group=(prices,comboPrice)=>({businessId,branchId,comboId:comboPrice===undefined?null:comboId,...(comboPrice===undefined?{}:{comboPrice:D(comboPrice)}),units:prices.map((price,i)=>({serviceId:i%2?s2:s1,price:D(price)}))});return {...engine,D,promo,group};}
test('promotion money uses exact capped cents and half-up percentages through Decimal(14,2) boundaries',async()=>{
 const {promotionDiscount:discount,D}=await fixture();
 for(const [amount,type,value,expected] of [['0.01','PERCENT','50','0.01'],['0.03','PERCENT','16.66','0.00'],['0.03','PERCENT','16.67','0.01'],['999999999999.99','PERCENT','99.99','999899999999.99'],['999999999999.99','PERCENT','100','999999999999.99'],['0.01','FIXED','999999999999.99','0.01'],['0','FIXED','10','0.00'],['10','PERCENT','0','0.00']])assert.equal(discount(D(amount),type,D(value)).toFixed(2),expected);
 for(const [amount,type,value] of [['1','PERCENT','100.01'],['1','WRONG','1'],['1','FIXED','-1'],['-1','FIXED','1'],['NaN','FIXED','1'],['1','FIXED','Infinity'],['1.001','FIXED','1'],['1','PERCENT','1.001'],['1000000000000','FIXED','1']])assert.throws(()=>discount(D(amount),type,D(value)),e=>e.getStatus()===400);
});
test('standalone pricing filters live tenant/time/targets and picks a deterministic winner from an async stream',async()=>{
 const {pricePromotionGroups:price,D,promo,group}=await fixture(),g=group(['100']);
 const p=promo(2,{type:'PERCENT',value:D('20')}),tie=promo(1,{value:D('20'),id:id(1).toUpperCase()});
 for(const candidates of [[p,tie],[tie,p]]){const [r]=await price([g],candidates,now);assert.equal(r.totalEstimatedAmount,'80.00');assert.equal(r.promotion.promotionId,id(1));assert.equal(r.items[0].promotionValueSnapshot,'20.00');assert.equal(r.items[0].discountSnapshot,'20.00');}
 const invalid=[{active:false},{autoApply:false},{deletedAt:now},{businessId:'foreign'},{branchId:'foreign'},{startsAt:new Date(+now+1)},{endsAt:now},{targetMode:'SELECTED',serviceIds:[],comboIds:[comboId]},{targetMode:'SELECTED',serviceIds:[s2]}];
 for(const patch of invalid){const [r]=await price([g],[promo(1,patch)],now);assert.equal(r.path,'BASE');assert.equal(r.promotion,null);assert.equal(r.totalEstimatedAmount,'100.00');assert.equal('promotionId' in r.items[0],false);}
 const [boundary]=await price([g],[promo(3,{startsAt:now,endsAt:new Date(+now+1),branchId,targetMode:'SELECTED',serviceIds:[s1]})],now);assert.equal(boundary.totalEstimatedAmount,'90.00');
 const [zero]=await price([group(['0'])],[promo(1)],now);assert.equal(zero.promotion,null);assert.equal(zero.totalEstimatedAmount,'0.00');
 let visits=0;async function* stream(){for(let n=1;n<=205;n++){visits++;yield promo(n,{value:D(n===205?'25':'20')});}}
 const [streamed]=await price([g],stream(),now);assert.equal(visits,205);assert.equal(streamed.promotion.promotionId,id(205));assert.equal(streamed.totalEstimatedAmount,'75.00');
 for(const [groups,time] of [[[],now],[[group(['1','1'])],now],[[group(['1'],'2')],now],[[g],new Date('invalid')],[[group(['999999999999.99']),group(['0.01'])],now]])await assert.rejects(price(groups,[],time),e=>e.getStatus()===400);
 await assert.rejects(price([g],[promo(1,{endsAt:new Date('invalid')})],now),e=>e.getStatus()===400);
});
test('combo pricing chooses one complete path, applies fixed once per purchased group and allocates discount cents in stable order',async()=>{
 const {pricePromotionGroups:price,D,promo,group}=await fixture(),g=group(['60','60'],'100'),servicePromo=promo(2,{targetMode:'SELECTED',serviceIds:[s1],value:D('40')}),comboPromo=promo(1,{targetMode:'SELECTED',comboIds:[comboId],value:D('10')});
 let [r]=await price([g],[servicePromo,comboPromo],now);assert.equal(r.path,'SERVICE');assert.equal(r.totalEstimatedAmount,'80.00');assert.deepEqual(r.items.map(i=>i.priceFinalSnapshot),['20.00','60.00']);assert.equal(r.items[0].promotionId,servicePromo.id);assert.equal('promotionId' in r.items[1],false);
 [r]=await price([g],[{...servicePromo,value:D('25')},comboPromo],now);assert.equal(r.path,'COMBO');assert.equal(r.totalEstimatedAmount,'90.00');assert.deepEqual(r.items.map(i=>i.priceFinalSnapshot),['45.00','45.00']);assert.ok(r.items.every(i=>i.promotionId===comboPromo.id));
 // A service discount below the existing combo saving adds no extra benefit.
 [r]=await price([g],[{...servicePromo,value:D('20')}],now);assert.equal(r.path,'BASE');assert.equal(r.promotion,null);assert.equal(r.totalEstimatedAmount,'100.00');
 // ALL fixed20 is never multiplied by the two component units. The combo
 // path is100-20=80; the unbundled service path is120-20=100.
 [r]=await price([g],[promo(4,{value:D('20')})],now);assert.equal(r.path,'COMBO');assert.equal(r.totalEstimatedAmount,'80.00');assert.deepEqual(r.items.map(i=>i.priceFinalSnapshot),['40.00','40.00']);
 [r]=await price([group(['1','1'],'2')],[promo(5,{value:D('0.01')})],now);assert.equal(r.path,'COMBO');assert.deepEqual(r.items.map(i=>i.priceFinalSnapshot),['0.99','1.00']);assert.equal(r.totalDiscountAmount,'0.01');
 const repeated=await price([g,g],[promo(6,{targetMode:'SELECTED',comboIds:[comboId],value:D('10')})],now);assert.deepEqual(repeated.map(x=>x.totalEstimatedAmount),['90.00','90.00'],'Each separately purchased combo gets one discount');
 [r]=await price([group(['0','0'],'0')],[promo(7)],now);assert.equal(r.totalEstimatedAmount,'0.00');assert.equal(r.promotion,null);
 [r]=await price([g],[promo(8,{value:D('999999999999.99')})],now);assert.equal(r.totalEstimatedAmount,'0.00');assert.ok(r.items.every(i=>i.priceFinalSnapshot==='0.00'));
 const original=await price([g],[comboPromo],now);comboPromo.name='TEST ONLY Changed';comboPromo.value=D('99');assert.equal(original[0].promotion.promotionNameSnapshot,'TEST ONLY Promotion 1');assert.equal(original[0].items[0].promotionValueSnapshot,'10.00');
});
test('deterministic generated combo fixtures conserve every cent and never discount a purchased group twice',async()=>{
 const {pricePromotionGroups:price,D,promo,group}=await fixture();let seed=107;const next=()=>seed=(seed*48271)%2147483647;
 for(let n=0;n<80;n++){
  const count=1+next()%12,amounts=Array.from({length:count},()=>BigInt(next()%10000)),original=amounts.reduce((a,b)=>a+b,0n),base=original?BigInt(next())%(original+1n):0n,off=BigInt(next()%100000),money=c=>D(c.toString()).div(100).toFixed(2);
  const g=group(amounts.map(money),money(base)),[r]=await price([g],[promo(9,{targetMode:'SELECTED',comboIds:[comboId],value:D(money(off))})],now),final=base-(off>base?base:off);
  assert.equal(r.totalEstimatedAmount,money(final));assert.equal(r.totalOriginalAmount,money(original));assert.equal(r.totalDiscountAmount,money(original-final));
  const itemFinal=r.items.reduce((sum,i)=>sum+BigInt(D(i.priceFinalSnapshot).mul(100).toFixed(0)),0n),itemDiscount=r.items.reduce((sum,i)=>sum+BigInt(D(i.discountSnapshot).mul(100).toFixed(0)),0n);assert.equal(itemFinal,final);assert.equal(itemDiscount,original-final);assert.ok(r.items.every(i=>D(i.priceFinalSnapshot).gte(0)&&D(i.priceFinalSnapshot).lte(i.priceOriginalSnapshot)));
 }
});
