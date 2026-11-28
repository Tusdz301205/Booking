const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');

// Only service sources and Prisma SQL constructors are loaded. No app, Prisma
// client instance, .env, network/storage connection or database fixture exists.
let generated;const ready=import('../../dist/generated/prisma/client.js').then(value=>{generated=value;});
const sourceRoot=path.resolve(__dirname,'../../src'),modules=new Map();
function source(relative){
 const filename=path.resolve(sourceRoot,relative);if(modules.has(filename))return modules.get(filename).exports;
 const module={exports:{}};modules.set(filename,module);
 const compiled=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,experimentalDecorators:true,emitDecoratorMetadata:false,esModuleInterop:true}}).outputText;
 const localRequire=name=>{
  if(name.endsWith('/generated/prisma/client.js'))return generated;
  if(name.endsWith('/prisma.service.js'))return {};
  if(name.endsWith('/media-storage.js'))return {MEDIA_STORAGE:Symbol.for('test-media-storage')};
  if(name.startsWith('.')&&name.endsWith('.js')){const target=path.resolve(path.dirname(filename),name.replace(/\.js$/,'.ts'));if(fs.existsSync(target))return source(path.relative(sourceRoot,target));}
  return require(name);
 };
 vm.runInThisContext('(function(require,module,exports){'+compiled+'\n})',{filename})(localRequire,module,module.exports);return module.exports;
}
function matches(record,where){
 if(where===null||typeof where!=='object')return record===where;
 if(record===null||record===undefined)return false;
 return Object.entries(where).every(([key,value])=>key==='AND'?[value].flat().every(w=>matches(record,w)):key==='OR'?value.some(w=>matches(record,w)):key==='NOT'?!matches(record,value):key==='some'?record.some(row=>matches(row,value)):matches(record[key],value));
}
async function fixture(){
 await ready;
 const actor={userId:randomUUID(),sessionId:randomUUID(),ownerId:randomUUID(),customerId:null,grants:[]};
 const business={id:randomUUID(),status:'APPROVED',deletedAt:null,owner:{userId:actor.userId,deletedAt:null},logoMediaId:null};
 const branch={id:randomUUID(),businessId:business.id,status:'APPROVED',deletedAt:null,business,district:null,ward:{province:{code:'HCM'}}};business.branch_business=[branch];
 const staff={id:randomUUID(),branchId:branch.id,name:'Test staff',status:'ACTIVE',isBookable:true,publicVisible:true,deletedAt:null,branch};
 const media={id:randomUUID(),purpose:'PROMOTIONAL',businessId:business.id,branchId:branch.id,uploaderId:actor.userId,storageKey:'test-only.bin',mimeType:'image/png',sizeBytes:4,sha256:'0'.repeat(64),visibility:'PUBLIC',deletedAt:null};
 const staffLink={id:randomUUID(),mediaId:media.id,active:true,sortOrder:0,staff},state={owner:true,session:true,branchLink:null,queries:[],reads:0,afterRead:null};
 const model=row=>({findFirst:async({where})=>matches(typeof row==='function'?row():row,where)?typeof row==='function'?row():row:null});
 const tx={
  $executeRawUnsafe:async()=>0,$queryRaw:async query=>{state.queries.push(query);return query.sql?.includes('count(*)')?[{total:1}]:[{id:staffLink.id,mediaId:media.id,sortOrder:0,active:true,mimeType:media.mimeType,sizeBytes:4}];},
  userSession:{findFirst:async()=>state.session?{id:actor.sessionId}:null},userRole:{findFirst:async()=>state.owner?{id:randomUUID()}:null},
  business:model(business),branch:model(branch),staffProfile:model(staff),mediaFile:model(media),staffImage:model(staffLink),branchImage:model(()=>state.branchLink),
  businessImage:model(null),serviceImage:model(null),comboImage:model(null)
 };
 const prisma={client:{...tx,$transaction:async work=>work(tx)}},storage={get:async()=>{state.reads++;await state.afterRead?.();return Buffer.from([1,2,3,4]);}};
 return {actor,business,branch,staff,media,staffLink,state,tx,profile:new (source('staff/staff.service.ts').StaffService)(prisma),gallery:new (source('media/gallery.service.ts').GalleryService)(prisma),content:new (source('media/media.service.ts').MediaService)(prisma,storage)};
}
const unavailable=error=>error.getStatus()===404;

test('staff public profile, gallery and image bytes all disappear when publicVisible is false, then recover when enabled',async()=>{
 const f=await fixture();f.staff.publicVisible=false;
 await assert.rejects(f.profile.get(f.staff.id),unavailable);
 await assert.rejects(f.gallery.list('staff',f.staff.id,{page:1,limit:20}),unavailable);
 await assert.rejects(f.content.content(f.media.id),unavailable);assert.equal(f.state.reads,0);
 f.staff.publicVisible=true;
 assert.equal((await f.profile.get(f.staff.id)).id,f.staff.id);
 const listed=await f.gallery.list('staff',f.staff.id,{page:1,limit:20});assert.equal(listed.total,1);assert.equal(listed.items[0].contentUrl,'/api/v1/media/public/'+f.media.id);
 assert.deepEqual((await f.content.content(f.media.id)).bytes,Buffer.from([1,2,3,4]));assert.equal(f.state.reads,1);
});

test('staff media continues to require active/bookable/live staff and approved HCM branch and business',async()=>{
 const changes=[f=>f.staff.status='INACTIVE',f=>f.staff.isBookable=false,f=>f.staff.deletedAt=new Date(),f=>f.branch.status='DRAFT',f=>f.branch.deletedAt=new Date(),f=>f.business.status='SUSPENDED',f=>f.business.deletedAt=new Date(),f=>f.branch.ward.province.code='OTHER'];
 for(const change of changes){const f=await fixture();change(f);await assert.rejects(f.gallery.list('staff',f.staff.id,{page:1,limit:20}),unavailable);await assert.rejects(f.content.content(f.media.id),unavailable);assert.equal(f.state.reads,0);}
});

test('an authorized owner retains private hidden-staff gallery/content access; revoked grants and sessions stay blocked',async()=>{
 const f=await fixture();f.staff.publicVisible=false;
 const listed=await f.gallery.list('staff',f.staff.id,{page:1,limit:20},f.actor);assert.equal(listed.items[0].contentUrl,'/api/v1/media/'+f.media.id+'/content');
 assert.deepEqual((await f.content.content(f.media.id,f.actor)).bytes,Buffer.from([1,2,3,4]));
 f.state.owner=false;await assert.rejects(f.gallery.list('staff',f.staff.id,{page:1,limit:20},f.actor),error=>error.getStatus()===403);await assert.rejects(f.content.content(f.media.id,f.actor),error=>error.getStatus()===403);
 f.state.owner=true;f.state.session=false;await assert.rejects(f.gallery.list('staff',f.staff.id,{page:1,limit:20},f.actor),error=>error.getStatus()===401);await assert.rejects(f.content.content(f.media.id,f.actor),error=>error.getStatus()===401);
});

test('public download rechecks visibility after storage I/O and discards bytes if staff was hidden while reading',async()=>{
 const f=await fixture();f.state.afterRead=()=>{f.staff.publicVisible=false;};
 await assert.rejects(f.content.content(f.media.id),unavailable);assert.equal(f.state.reads,1);
 f.state.afterRead=null;await assert.rejects(f.content.content(f.media.id),unavailable);assert.equal(f.state.reads,1);
 f.staff.publicVisible=true;assert.equal((await f.content.content(f.media.id)).bytes.length,4);assert.equal(f.state.reads,1); // Original bytes are cached, authorization is not.
 f.staff.publicVisible=false;await assert.rejects(f.content.content(f.media.id),unavailable);assert.equal(f.state.reads,1);
});

test('independently published branch galleries remain public when the same media is also linked to a hidden staff gallery',async()=>{
 const f=await fixture();f.staff.publicVisible=false;f.state.branchLink={id:randomUUID(),mediaId:f.media.id,active:true,branch:f.branch};
 await assert.rejects(f.gallery.list('staff',f.staff.id,{page:1,limit:20}),unavailable);
 assert.equal((await f.gallery.list('branch',f.branch.id,{page:1,limit:20})).items.length,1);
 assert.equal((await f.content.content(f.media.id)).bytes.length,4);
 f.state.branchLink.active=false;await assert.rejects(f.content.content(f.media.id),unavailable);
});

test('a visible staff cannot expose inactive image links, private media or unknown media ids',async()=>{
 const f=await fixture();f.staffLink.active=false;await assert.rejects(f.content.content(f.media.id),unavailable);
 f.staffLink.active=true;f.media.visibility='PRIVATE';await assert.rejects(f.content.content(f.media.id),unavailable);
 f.media.visibility='PUBLIC';await assert.rejects(f.content.content(randomUUID()),unavailable);assert.equal(f.state.reads,0);
});
