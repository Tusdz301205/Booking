// Generate only in an ephemeral container directory, then compile/bootstrap that
// exact freshly generated client with the actual current Backend source.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),{createHash}=require('node:crypto'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'../..'),stage=fs.mkdtempSync(path.join(os.tmpdir(),'mvp48-final-prisma-')),api=path.join(stage,'.'),modules=path.join(root,'node_modules'),sha=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const run=(args,cwd=api)=>{const r=spawnSync(process.execPath,args,{cwd,env:{...process.env,CHECKPOINT_DISABLE:'1',DATABASE_URL:'postgresql://unused@127.0.0.1:1/missing_dev_credentials'},encoding:'utf8'});process.stdout.write(r.stdout??'');process.stderr.write(r.stderr??'');if(r.error||r.status!==0)throw Error('Final Prisma check failed: '+args[0]);};
try{
 const state=JSON.parse(fs.readFileSync(path.join(root,'docs/beautybook-mvp48/SCHEMA_STATE.json')));assert.equal(state.state,'FROZEN');assert.equal(sha(path.join(root,state.path)),state.frozenSha256);
 const expected=JSON.parse(fs.readFileSync(path.join(root,'docs/beautybook-mvp48/evidence/baseline.json'))).targetModels.sort();assert.equal(expected.length,48);
 for(const name of ['src','prisma','prisma.config.ts','package.json','tsconfig.json'])fs.cpSync(path.join(root,'.',name),path.join(api,name),{recursive:true});
 // Remove the copied generator output so stale checked-in files cannot pass.
 fs.rmSync(path.join(api,'src/generated/prisma'),{recursive:true,force:true});
 fs.cpSync(path.join(root,'tests/backend'),path.join(stage,'tests/backend'),{recursive:true});fs.symlinkSync(modules,path.join(stage,'node_modules'),process.platform==='win32'?'junction':'dir');
 run([path.join(modules,'prisma/build/index.js'),'validate','--config',path.join(api,'prisma.config.ts')]);console.log('PASS final Prisma validate from frozen schema');
 run([path.join(modules,'prisma/build/index.js'),'generate','--config',path.join(api,'prisma.config.ts')]);
 const generated=fs.readdirSync(path.join(api,'src/generated/prisma/models')).filter(n=>n.endsWith('.ts')).map(n=>n.slice(0,-3)).sort();assert.deepEqual(generated,expected);console.log('PASS freshly generated exact48 model names');
 run([path.join(modules,'typescript/bin/tsc'),'-p','tsconfig.json','--noEmit']);console.log('PASS Backend typecheck with freshly generated client');
 run([path.join(modules,'typescript/bin/tsc'),'-p','tsconfig.json']);console.log('PASS Backend build with freshly generated client');
 run(['--test',path.join(stage,'tests/backend/bootstrap.test.cjs')],stage);console.log('PASS real Nest bootstrap/generated runtime smoke using freshly generated client');
 assert.equal(sha(path.join(root,state.path)),state.frozenSha256);console.log('PASS original frozen schema unchanged; no source-generated output written');
}catch(error){console.error(error.message);process.exitCode=1;}finally{fs.rmSync(stage,{recursive:true,force:true});}
