const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
const {apiRoot}=require('../../tests/workspace.cjs');
const root=path.join(apiRoot,'.local','ci-'+Date.now());fs.mkdirSync(root,{recursive:true});
const args=process.argv.slice(2),at=args.indexOf('--suites'),suites=(at<0?'harness,backend,db,web,mobile,controls':args[at+1]).split(',');
assert.ok(suites.length&&suites.every(s=>['harness','backend','db','web','mobile','controls'].includes(s)));
const state={suites:[],output:root},run=(argv)=>new Promise(resolve=>{const child=spawn(process.execPath,argv,{cwd:apiRoot,env:process.env,stdio:['ignore','pipe','pipe'],windowsHide:true});let out='',err='';child.stdout.on('data',d=>out+=d);child.stderr.on('data',d=>err+=d);child.once('error',error=>resolve({status:1,out:'',err:error.code}));child.once('close',status=>resolve({status:status??1,out,err}));});
(async()=>{let manifest;try{
 if(suites.some(s=>s==='backend'||s==='db')){const prep=await run(['tools/testing/logic010-postgres.mjs','--prepare']);for(const line of [...prep.out.split('\n'),...prep.err.split('\n')]){try{const result=JSON.parse(line);if(result.manifest)manifest=result.manifest;}catch{}}state.manifest=manifest;assert.equal(prep.status,0,'Isolated DB preparation failed; guarded cleanup will run when a manifest was created');assert.ok(manifest,'Preparation did not return an isolated DB manifest');}
 for(const suite of suites){const result=await run(['tools/testing/run.cjs','--suite',suite,'--output',path.join(root,suite),...(manifest&&['backend','db'].includes(suite)?['--manifest',manifest]:[])]);state.suites.push({suite,exit:result.status,results:path.join(root,suite,'results.json')});process.stdout.write(result.out);process.stderr.write(result.err);}
 }finally{if(manifest){const cleanup=await run(['tools/testing/logic010-postgres.mjs','--cleanup',manifest]);state.cleanupPassed=cleanup.status===0;process.stdout.write(cleanup.out);process.stderr.write(cleanup.err);}fs.writeFileSync(path.join(root,'summary.json'),JSON.stringify(state,null,2)+'\n');}
 process.exitCode=state.suites.length!==suites.length||state.suites.some(s=>s.exit!==0)||state.manifest&&!state.cleanupPassed?1:0;
})().catch(error=>{console.error(error.message);process.exitCode=1;});
