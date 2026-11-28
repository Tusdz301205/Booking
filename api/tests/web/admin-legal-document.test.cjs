const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{catalogHarness}=require('./catalog-harness.cjs'),{find}=require('./presentation-harness.cjs');
async function setup(name='useAdminLegalDocument'){const h=await catalogHarness('src/components/admin/AdminLegalDocument.jsx',name);h.state.user={...h.state.user,workspace:'PLATFORM',sessionType:'admin',scopes:[{code:'PLATFORM_ADMIN',businessId:null,branchId:null}]};h.state.tenantId=null;h.state.activeContext=()=>({tenantId:null,branchId:null});h.state.can=code=>h.state.permission&&code==='admin.approve';return h;}

const detail=(h,p)=>({id:p.targetId,businessId:h.businessId,updatedAt:p.revision,documents:[{id:p.documentId,mediaId:p.mediaId}]}),props=h=>{const p={kind:'BRANCH',targetId:h.branchId,documentId:randomUUID(),mediaId:randomUUID(),revision:'2026-10-17T00:00:00.000Z'};return{...p,target:detail(h,p)};},metadata=(h,p)=>({id:p.mediaId,businessId:h.businessId,branchId:null,purpose:'LEGAL_DOCUMENT',visibility:'PRIVATE',mimeType:'image/png',sizeBytes:9}),bytes=()=>new Blob(['TEST ONLY'],{type:'image/png'});

test('Admin legal viewer verifies supplied target revision and exact document/media link, then concurrent private metadata/bytes',async()=>{
 for(const mode of ['revision','document','media','purpose','visibility','business','branch','mime','size']){
  const h=await setup(),p=props(h);
  if(mode==='revision')p.target.updatedAt='2026-10-17T00:00:00.001Z';if(mode==='document')p.target.documents[0].id=randomUUID();if(mode==='media')p.target.documents[0].mediaId=randomUUID();
  h.render(p);h.flush();
  if(['revision','document','media'].includes(mode)){await new Promise(resolve=>setImmediate(resolve));assert.equal(h.calls.length,0);assert.match(h.render(p).error,/đã thay đổi/);h.dispose();continue;}
  assert.deepEqual(h.calls.map(c=>c.method),['media.getMetadata','media.privateContent']);const media=metadata(h,p);
  if(mode==='purpose')media.purpose='CONSENT_PROOF';if(mode==='visibility')media.visibility='PUBLIC';if(mode==='business')media.businessId=randomUUID();if(mode==='branch')media.branchId=randomUUID();if(mode==='mime')media.mimeType='text/html';if(mode==='size')media.sizeBytes=10485761;
  await h.reply(0,media);await h.reply(1,bytes());assert.equal(h.calls.length,2);assert.match(h.render(p).error,/không phải giấy tờ/);h.dispose();
 }
});

test('Admin legal viewer suppresses concurrent private responses after session/permission/context loss and rejects mismatched bytes',async()=>{
 for(const mode of ['session','permission','context','mime','size']){const h=await setup(),p=props(h);h.render(p);h.flush();assert.equal(h.calls.length,2);
  if(mode==='session')h.state.generation++;if(mode==='permission')h.state.permission=false;if(mode==='context')h.state.contextRevision++;
  await h.reply(0,metadata(h,p));await h.reply(1,new Blob([mode==='size'?'TEST ONLY larger':'TEST ONLY'],{type:mode==='mime'?'text/html':'image/png'}));
  if(['session','permission','context'].includes(mode)){assert.equal(h.calls.length,2);assert.equal(h.render(p).value,null);}else assert.match(h.render(p).error,/không khớp metadata/);h.dispose();
 }
});

test('Admin legal Blob preview hides/revokes object URLs on reload/target context/unmount and never exposes supplied public content links',async()=>{
 const h=await setup('default'),p=props(h),created=[],revoked=[],originalCreate=URL.createObjectURL,originalRevoke=URL.revokeObjectURL;URL.createObjectURL=()=>{const url='blob:TEST-ONLY-admin-'+created.length;created.push(url);return url;};URL.revokeObjectURL=url=>revoked.push(url);
 try{h.render(p);h.flush();await h.reply(0,{...metadata(h,p),contentUrl:'https://unsafe.invalid/proof'});await h.reply(1,bytes());let tree=h.render(p);h.flush();tree=h.render(p);assert.equal(find(tree,n=>n.type==='img').props.src,'blob:TEST-ONLY-admin-0');assert.equal(find(tree,n=>n.type==='a').props.href,'blob:TEST-ONLY-admin-0');find(tree,n=>require('./presentation-harness.cjs').hasLabel(n,'Tải lại tài liệu')).props.onClick();tree=h.render(p);h.flush();assert.equal(find(tree,n=>n.type==='img'||n.type==='a'),null);assert.deepEqual(revoked,['blob:TEST-ONLY-admin-0']);await h.reply(2,metadata(h,p));await h.reply(3,bytes());h.render(p);h.flush();assert.equal(created.length,2);h.state.contextRevision++;tree=h.render(p);h.flush();assert.equal(find(tree,n=>n.type==='img'||n.type==='a'),null);h.dispose();assert.deepEqual(created,revoked);
 }finally{h.dispose();URL.createObjectURL=originalCreate;URL.revokeObjectURL=originalRevoke;}
});
