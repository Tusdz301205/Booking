const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
test('Prisma configuration has no old-project fallback and redacts invalid values',async()=>{
 const {PrismaService}=await import('../../dist/prisma/prisma.service.js');
 const previous=process.env.DATABASE_URL;
 try{
  delete process.env.DATABASE_URL;assert.throws(()=>new PrismaService().client,/DATABASE_URL is required/);
  process.env.DATABASE_URL='secret-invalid-connection';assert.throws(()=>new PrismaService().client,e=>e.message==='Invalid DATABASE_URL');
 }finally{if(previous===undefined)delete process.env.DATABASE_URL;else process.env.DATABASE_URL=previous;}
});
test('real generated Prisma adapter queries isolated PostgreSQL and rolls transaction back',async()=>{
 const {PrismaService}=await import('../../dist/prisma/prisma.service.js');
 const url=await require('./isolated-db.cjs').isolatedDatabase();
 const previous=process.env.DATABASE_URL;process.env.DATABASE_URL=url.href;const service=new PrismaService();
 try{
  const identity=await service.client.$queryRawUnsafe('SELECT current_database() AS name');assert.equal(identity[0].name,process.env.TEST_DB_CONFIRM);
  const id=randomUUID();
  await assert.rejects(()=>service.client.$transaction(async tx=>{
   await tx.user.create({data:{id,email:randomUUID()+'@example.invalid',passwordHash:'TEST-ONLY-NOT-A-LOGIN',fullName:'TEST ONLY Prisma rollback'}});
   throw new Error('TEST ONLY intentional rollback');
  }),/intentional rollback/);
  assert.equal(await service.client.user.count({where:{id}}),0);
 }finally{await service.onModuleDestroy();if(previous===undefined)delete process.env.DATABASE_URL;else process.env.DATABASE_URL=previous;}
});
