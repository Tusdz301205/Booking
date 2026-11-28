const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
require('reflect-metadata');

test('Unified promotion patch validates nested targets and preserves metadata-only compatibility',async()=>{
  const {PatchPromotion}=await import('../../dist/promotions/dto/promotion.dto.js');
  const {plainToInstance}=require('class-transformer'),{validate}=require('class-validator');
  const check=body=>validate(plainToInstance(PatchPromotion,body),{whitelist:true,forbidNonWhitelisted:true});
  assert.equal((await check({name:'New name'})).length,0);
  assert.equal((await check({name:'New name',targets:{targetMode:'SELECTED',serviceIds:[randomUUID()],comboIds:[]}})).length,0);
  for(const targets of [null,[],{},'ALL',{targetMode:'INVALID'},{targetMode:'ALL',other:true},{targetMode:'SELECTED',serviceIds:['invalid']}])assert.ok((await check({name:'New name',targets})).length>0);
});

test('Unified edit writes metadata and targets in one transaction and rolls back both on target-write failure',async()=>{
  const {PromotionsService}=await import('../../dist/promotions/promotions.service.js'),{Prisma}=await import('../../dist/generated/prisma/client.js');
  const businessId=randomUUID(),branchId=randomUUID(),id=randomUUID(),serviceId=randomUUID(),comboId=randomUUID(),actor={userId:randomUUID(),sessionId:randomUUID()};
  let state={row:{id,businessId,branchId,name:'Original',type:'FIXED',value:new Prisma.Decimal(10),startsAt:new Date('2026-01-01Z'),endsAt:new Date('2027-01-01Z'),active:true,autoApply:true,targetMode:'ALL'},services:[],combos:[],audit:[]},failTargets=false;
  const client={$transaction:async work=>{
    const draft={row:{...state.row},services:[...state.services],combos:[...state.combos],audit:[...state.audit]};
    const project=()=>({...draft.row,promotion_service_promotion:draft.services.map(serviceId=>({serviceId})),promotion_combo_promotion:draft.combos.map(comboId=>({comboId})),_count:{promotion_service_promotion:draft.services.length,promotion_combo_promotion:draft.combos.length}});
    const tx={$queryRaw:async()=>[],$executeRaw:async()=>1,business:{findFirst:async()=>({id:businessId})},branch:{findFirst:async()=>({id:branchId})},userSession:{findFirst:async()=>({id:actor.sessionId})},userRole:{findFirst:async()=>({id:randomUUID()})},service:{count:async({where})=>where.id.in.filter(value=>value===serviceId).length},combo:{count:async({where})=>where.id.in.filter(value=>value===comboId).length},promotion:{findFirst:async()=>draft.row,update:async({data})=>(draft.row={...draft.row,...data}),findUniqueOrThrow:async({select}={})=>select?project():draft.row},promotionService:{deleteMany:async()=>{draft.services=[];},createMany:async({data})=>{if(failTargets)throw Error('Target write failed');draft.services=data.map(item=>item.serviceId);}},promotionCombo:{deleteMany:async()=>{draft.combos=[];},createMany:async({data})=>{draft.combos=data.map(item=>item.comboId);}},auditLog:{create:async({data})=>{draft.audit.push(data);}}};
    const result=await work(tx);state=draft;return result;
  }};
  const service=new PromotionsService({client});
  let result=await service.write(actor,{name:'Updated',value:'20',targets:{targetMode:'SELECTED',serviceIds:[serviceId],comboIds:[comboId]}},id);
  assert.equal(result.name,'Updated');assert.equal(result.value,'20.00');assert.deepEqual(result.targets.serviceIds,[serviceId]);assert.deepEqual(result.targets.comboIds,[comboId]);assert.equal(state.audit.length,1);assert.equal(state.audit[0].action,'PROMOTION_UPDATE');assert.equal(state.audit[0].metadata.after.targets.targetMode,'SELECTED');
  const before=JSON.stringify(state);failTargets=true;
  await assert.rejects(service.write(actor,{name:'Must roll back',value:'30',targets:{targetMode:'SELECTED',serviceIds:[serviceId]}},id));assert.equal(JSON.stringify(state),before);
  failTargets=false;await assert.rejects(service.write(actor,{name:'Foreign target',targets:{targetMode:'SELECTED',serviceIds:[randomUUID()]}},id));assert.equal(JSON.stringify(state),before);
  result=await service.write(actor,{name:'Metadata only'},id);assert.equal(result.name,'Metadata only');assert.deepEqual(result.targets.serviceIds,[serviceId]);
  result=await service.write(actor,{targets:{targetMode:'ALL',serviceIds:[],comboIds:[]}},id);assert.equal(result.targets.targetMode,'ALL');assert.deepEqual(result.targets.serviceIds,[]);assert.deepEqual(result.targets.comboIds,[]);
});
