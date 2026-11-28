const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const base=process.env.GLOWME_SECURITY_BUILD_DIR||path.resolve(__dirname,'../../dist');const compiled=file=>import(pathToFileURL(path.join(base,file)).href);
test('PDF admission rejects malformed, script, embedded-file and automatic-action documents',async()=>{
 const {PDFDocument,PDFName,PDFString}=require('pdf-lib'),{validatePdfContent}=await compiled('media/pdf-validation.js');
 const good=await PDFDocument.create();good.addPage();await validatePdfContent(Buffer.from(await good.save()));
 await assert.rejects(validatePdfContent(Buffer.from('%PDF-1.7\nNOT A DOCUMENT\n%%EOF\n')),e=>e.getStatus()===400);
 for(const type of ['script','open','embedded']){const doc=await PDFDocument.create();doc.addPage();if(type==='script')doc.addJavaScript('audit','app.alert("AUDIT ONLY")');if(type==='open')doc.catalog.set(PDFName.of('OpenAction'),doc.context.obj({S:PDFName.of('JavaScript'),JS:PDFString.of('AUDIT ONLY')}));if(type==='embedded')await doc.attach(Buffer.from('AUDIT ONLY'),'test.txt');await assert.rejects(validatePdfContent(Buffer.from(await doc.save())),e=>e.getStatus()===400);}
});
test('coarse API guard limits both public and actor budgets without trusting forwarded headers',async()=>{
 const {ApiBudgetGuard}=await compiled('common/guards/api-budget.guard.js');const guard=new ApiBudgetGuard(),headers={},req={method:'GET',ip:'192.0.2.1',originalUrl:'/api/v1/services',headers:{'x-forwarded-for':'203.0.113.1'}};const ctx={switchToHttp:()=>({getRequest:()=>req,getResponse:()=>({setHeader:(k,v)=>headers[k]=v})})};
 for(let i=0;i<600;i++){req.headers['x-forwarded-for']='203.0.113.'+i;assert.equal(guard.canActivate(ctx),true)}assert.throws(()=>guard.canActivate(ctx),e=>e.getStatus()===429);assert(Number(headers['Retry-After'])>0);req.originalUrl='/api/v1/health';assert.equal(guard.canActivate(ctx),true);req.originalUrl='/api/v1/wallet';req.actor={userId:'actor-one'};for(let i=0;i<300;i++)assert.equal(guard.canActivate(ctx),true);assert.throws(()=>guard.canActivate(ctx),e=>e.getStatus()===429);
});
