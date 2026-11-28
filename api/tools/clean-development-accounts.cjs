// ACCT-001: explicit, reversible cleanup of inventoried development fixtures only.
const fs = require('node:fs'), assert = require('node:assert/strict');
const {createHash, randomBytes, scryptSync} = require('node:crypto');
const {pathToFileURL} = require('node:url');
const ROOT='/workspace', DATABASE='mvp48_api_preview_20261016a';
const ADMIN='d7ce4ff6-fc7d-410f-aee2-e810a7d4c4af';
const hash=b=>createHash('sha256').update(b).digest('hex');
const digest=rows=>hash(JSON.stringify(rows));
async function main() {
  assert.equal(process.env.POSTGRES_DB,'beautybook_mvp48_dev');
  const schema=fs.readFileSync(ROOT+'/beauty-booking-api-main/prisma/schema.prisma','utf8');
  assert.equal(hash(schema),'f2815ac65c615c547a0488113e7d8237b04da2c95b46dbc744f7340b9f89f7f7');
  const models=[...schema.matchAll(/model (\w+) \{([\s\S]*?)\n\}/g)].map(m=>/@@map\("([^"]+)"\)/.exec(m[2])[1]);
  assert.equal(models.length,48);
  const inventory=JSON.parse(fs.readFileSync(ROOT+'/.local/mvp48/account-inventory.json','utf8').replace(/^\uFEFF/,''));
  const candidates=inventory.technical.filter(u=>u.id!==ADMIN&&/^TEST ONLY\b/.test(u.fullName)&&u.email.endsWith('@example.invalid'));
  assert.ok(candidates.length>0);
  const stage=fs.readdirSync('/tmp').filter(n=>n.startsWith('beautybook-preview-')).map(n=>'/tmp/'+n).sort((a,b)=>fs.statSync(b).mtimeMs-fs.statSync(a).mtimeMs)[0];
  const url=new URL('postgresql://host.docker.internal:55448/'+DATABASE);url.username=process.env.POSTGRES_USER;url.password=process.env.POSTGRES_PASSWORD;process.env.DATABASE_URL=url.href;
  const {PrismaService}=await import(pathToFileURL(stage+'/dist/prisma/prisma.service.js').href);
  const db=new PrismaService().client;
  const apply=process.argv.includes('--apply');
  try {
    const result=await db.$transaction(async tx=>{
      assert.equal((await tx.$queryRawUnsafe('SELECT current_database() AS db'))[0].db,DATABASE);
      await tx.$queryRawUnsafe("SELECT pg_advisory_xact_lock(88548001)::text");
      const snapshot=async()=>{const out={};for(const t of models)out[t]=await tx.$queryRawUnsafe('SELECT * FROM public."'+t+'" AS r ORDER BY row_to_json(r)::text');return out;};
      const before=await snapshot();
      const admin=before.users.find(u=>u.id===ADMIN);assert.ok(admin&&admin.deleted_at===null&&admin.is_active);
      const adminRole=before.roles.find(r=>r.code==='PLATFORM_ADMIN');
      assert.ok(before.user_roles.some(r=>r.user_id===ADMIN&&r.role_id===adminRole.id));
      const protectedUsers=new Set();
      for(const b of before.bookings.filter(b=>/^BB-/.test(b.booking_code))) {
        const c=before.customer_profiles.find(c=>c.id===b.customer_id);if(c)protectedUsers.add(c.user_id);
      }
      for(const b of before.businesses.filter(b=>b.status==='APPROVED'&&!b.deleted_at)) {const o=before.business_owner_profiles.find(o=>o.id===b.owner_id);if(o)protectedUsers.add(o.user_id);}
      const selected=candidates.filter(u=>!protectedUsers.has(u.id));
      const retained=candidates.filter(u=>protectedUsers.has(u.id)).sort((a,b)=>a.id.localeCompare(b.id));
      const families=['Nguyễn','Trần','Lê','Phạm','Hoàng','Huỳnh','Vũ','Đặng','Bùi','Đỗ','Hồ','Ngô'];
      const given=['Minh Anh','Ngọc Hà','Thanh Trúc','Bảo Ngọc','Khánh Linh','Mai Phương','Thảo Vy','Quỳnh Như','Gia Hân','Tuấn Minh','Hoài An','Nhật Nam'];
      assert.ok(retained.length<=families.length*given.length);
      const renames=retained.map((u,i)=>{const fullName=families[Math.floor(i/given.length)]+' '+given[i%given.length];const local=fullName.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/Đ/g,'D').toLowerCase().replaceAll(' ','.');return {id:u.id,fullName,email:local+'@beautybook.test'};});
      for(const c of selected) {const u=before.users.find(u=>u.id===c.id);assert.ok(u&&u.email===c.email&&u.full_name===c.fullName&&!u.deleted_at,'Fixture changed since inventory');
        const owner=before.business_owner_profiles.find(o=>o.user_id===u.id);assert.ok(!owner||!before.businesses.some(b=>b.owner_id===owner.id&&b.status==='APPROVED'&&!b.deleted_at),'Public business owner protected');}
      if(!apply)return {task:'ACCT-001',mode:'PLAN',candidates:candidates.length,archive:selected.length,renameRetained:renames.length,adminEmail:'admin@beautybook.test',tables:models.length};
      const backup=JSON.parse(fs.readFileSync(ROOT+'/.local/mvp48/account-cleanup-backup.json'));
      assert.equal(hash(fs.readFileSync(ROOT+'/'+backup.path)),backup.sha256);
      assert.equal(admin.email,'web-pla-dba0fb0c-fdf1-410c-af12-45e7be315259@example.invalid');
      assert.ok(!before.users.some(u=>u.email==='admin@beautybook.test'));
      const secret=JSON.parse(fs.readFileSync(ROOT+'/.local/mvp48/admin-login.json'));
      assert.equal(secret.email,'admin@beautybook.test');assert.ok(secret.password.length>=14);
      const salt=randomBytes(16).toString('hex');const passwordHash=`scrypt$32768$8$1$${salt}$${scryptSync(secret.password,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024}).toString('hex')}`;
      for(const r of renames){const old=before.users.find(u=>u.id===r.id),inv=retained.find(u=>u.id===r.id);assert.ok(old&&old.email===inv.email&&old.full_name===inv.fullName&&!old.deleted_at);assert.ok(!before.users.some(u=>u.email===r.email));}
      const now=new Date(),ids=selected.map(u=>u.id),changed=new Set([...ids,...renames.map(r=>r.id),ADMIN]),revoke=[...ids,ADMIN];
      const saved=await tx.user.updateMany({where:{id:{in:ids},deletedAt:null},data:{deletedAt:now,isActive:false}});assert.equal(saved.count,ids.length);
      await tx.user.update({where:{id:ADMIN},data:{email:secret.email,fullName:'Quản trị BeautyBook',passwordHash}});
      for(const r of renames)await tx.user.update({where:{id:r.id},data:{fullName:r.fullName,email:r.email}});
      await tx.userSession.updateMany({where:{userId:{in:revoke},revokedAt:null},data:{revokedAt:now}});
      await tx.accountToken.updateMany({where:{userId:{in:revoke},consumedAt:null},data:{consumedAt:now}});
      await tx.auditLog.create({data:{actorId:ADMIN,action:'DEVELOPMENT_ACCOUNT_CLEANUP',entityType:'DevelopmentFixture',entityId:'ACCT-001',metadata:{archivedUserIds:ids,renamedUserIds:renames.map(r=>r.id),backupSha256:backup.sha256,reason:'Remove historical technical fixtures from development account lists; preserve identity and booking history'}}});
      const after=await snapshot();
      for(const t of models.filter(t=>!['users','user_sessions','account_tokens','audit_logs'].includes(t)))assert.equal(digest(after[t]),digest(before[t]),t+' changed');
      assert.equal(digest(after.users.filter(u=>!changed.has(u.id))),digest(before.users.filter(u=>!changed.has(u.id))),'Other users changed');
      for(const t of ['user_sessions','account_tokens'])assert.equal(digest(after[t].filter(r=>!changed.has(r.user_id))),digest(before[t].filter(r=>!changed.has(r.user_id))),t+' unrelated rows changed');
      assert.equal(digest(after.audit_logs.filter(r=>before.audit_logs.some(b=>b.id===r.id)).sort((a,b)=>a.id.localeCompare(b.id))),digest(before.audit_logs.sort((a,b)=>a.id.localeCompare(b.id))));
      assert.equal(after.users.filter(u=>!u.deleted_at&&/^TEST ONLY\b/.test(u.full_name)).length,0);
      return {task:'ACCT-001',mode:'APPLIED',archived:ids.length,renamedRetained:renames.length,visibleBefore:before.users.filter(u=>!u.deleted_at).length,visibleAfter:after.users.filter(u=>!u.deleted_at).length,adminEmail:secret.email,allOtherUsersUnchanged:true,allOtherDomainTablesUnchanged:true,grantsUnchanged:true,bookingsUnchanged:true,backupSha256:backup.sha256,tables:models.length,schemaSha256:hash(schema)};
    },{isolationLevel:'Serializable',timeout:60000});
    console.log(JSON.stringify(result,null,2));
  } finally {await db.$disconnect();}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
