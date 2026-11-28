const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID,randomBytes}=require('node:crypto');
test('real HTTP guard denies default, cross-tenant/admin operations and live session/grant revocation',async()=>{
 const url=await require('./isolated-db.cjs').isolatedDatabase();process.env.DATABASE_URL=url.href;process.env.JWT_ACCESS_SECRET=randomBytes(48).toString('hex');
 const {Controller,Get,Module}=require('@nestjs/common'),{NestFactory,APP_GUARD}=require('@nestjs/core');
 const {PrismaService,PrismaModule}=await import('../../dist/prisma/prisma.service.js'),{TokenService}=await import('../../dist/auth/token.service.js'),{RolesGuard}=await import('../../dist/common/guards/roles.guard.js'),{RequirePermission,Public}=await import('../../dist/common/permissions.js');
 class Probe{public(){return {ok:true};} branch(){return {ok:true};} complete(){return {ok:true};} admin(){return {ok:true};} undeclared(){return {ok:true};}}
 Controller('probe')(Probe);for(const [method,route,permission] of [['public','public',null],['branch','branch/:branchId','booking.read'],['complete','complete/:branchId','booking.complete'],['admin','admin','admin.accounts'],['undeclared','undeclared',undefined]]){
  const descriptor=Object.getOwnPropertyDescriptor(Probe.prototype,method);Get(route)(Probe.prototype,method,descriptor);
  if(permission===null)Public()(Probe.prototype,method,descriptor);else if(permission)RequirePermission(permission,route.includes('branchId')?{kind:'BRANCH',param:'branchId'}:undefined)(Probe.prototype,method,descriptor);
 }
 class TestModule{}Module({imports:[PrismaModule],controllers:[Probe],providers:[TokenService,{provide:APP_GUARD,useClass:RolesGuard}]})(TestModule);
 const app=await NestFactory.create(TestModule,{logger:false});
 try{
  await app.listen(0,'127.0.0.1');const base=await app.getUrl(),db=app.get(PrismaService).client,tokens=new TokenService();
  const role=async code=>db.role.upsert({where:{code},update:{},create:{code,name:'TEST ONLY '+code}}),user=()=>db.user.create({data:{email:randomUUID()+'@example.invalid',passwordHash:'TEST-ONLY-NOT-A-LOGIN',fullName:'TEST ONLY guard'}});
  const ownerA=await user(),ownerB=await user(),reception=await user(),admin=await user(),customer=await user();
  const tenant=async u=>{const p=await db.businessOwnerProfile.create({data:{userId:u.id}}),b=await db.business.create({data:{name:'TEST ONLY tenant',slug:randomUUID(),ownerId:p.id}}),branch=await db.branch.create({data:{name:'TEST ONLY branch',address:'SYNTHETIC',businessId:b.id}});await db.userRole.create({data:{userId:u.id,roleId:(await role('BUSINESS_OWNER')).id,businessId:b.id}});return {b,branch};};
  const a=await tenant(ownerA),b=await tenant(ownerB);await db.customerProfile.create({data:{userId:customer.id}});
  const receptionGrant=await db.userRole.create({data:{userId:reception.id,roleId:(await role('RECEPTIONIST')).id,businessId:a.b.id,branchId:a.branch.id}});
  await db.userRole.create({data:{userId:admin.id,roleId:(await role('PLATFORM_ADMIN')).id}});await db.userRole.create({data:{userId:customer.id,roleId:(await role('CUSTOMER')).id}});
  const credentials={};for(const u of [ownerA,ownerB,reception,admin,customer]){const s=await db.userSession.create({data:{userId:u.id,refreshTokenHash:randomUUID(),expiresAt:new Date(Date.now()+3600000)}});credentials[u.id]={session:s,token:tokens.signAccess(u.id,s.id)};}
  const get=(route,u)=>fetch(base+'/probe/'+route,{headers:u?{authorization:'Bearer '+credentials[u.id].token}:{}});
  assert.equal((await get('public')).status,200);assert.equal((await get('branch/'+a.branch.id)).status,401);
  assert.equal((await get('undeclared',ownerA)).status,403);
  for(const [u,branch,status] of [[ownerA,a.branch,200],[ownerA,b.branch,403],[ownerB,a.branch,403],[reception,a.branch,200],[reception,b.branch,403],[admin,a.branch,403],[customer,a.branch,403]])assert.equal((await get('branch/'+branch.id,u)).status,status);
  assert.equal((await get('complete/'+a.branch.id,ownerA)).status,200);assert.equal((await get('complete/'+a.branch.id,reception)).status,403);assert.equal((await get('admin',admin)).status,200);assert.equal((await get('admin',ownerA)).status,403);
  await db.userRole.update({where:{id:receptionGrant.id},data:{expiresAt:new Date(Date.now()-1000)}});assert.equal((await get('branch/'+a.branch.id,reception)).status,403);
  await db.userSession.update({where:{id:credentials[ownerA.id].session.id},data:{revokedAt:new Date()}});assert.equal((await get('branch/'+a.branch.id,ownerA)).status,401);
  await db.user.update({where:{id:admin.id},data:{isActive:false}});assert.equal((await get('admin',admin)).status,401);
 }finally{await app.close();}
});
