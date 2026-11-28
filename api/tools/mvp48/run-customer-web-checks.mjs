import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {sha,sourceManifest,verifyReceipt} from './customer-web-check-receipt.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'),web=path.join(root,'../web'),manifest=sourceManifest(root),evidence=path.join(root,'docs/beautybook-mvp48/evidence/customer-web-checks.json');
fs.writeFileSync(evidence,JSON.stringify({status:'RUNNING'})+'\n');
try{
 const receipts=[];
 for(const kind of ['tests','build']){
  const args=kind==='tests'?['tests/web/run.cjs']:[path.join(web,'node_modules/vite/bin/vite.js'),'build'],cwd=kind==='tests'?root:web,result=spawnSync(process.execPath,args,{cwd,encoding:'utf8',maxBuffer:32*1024*1024,windowsHide:true}),log=(result.stdout||'')+(result.stderr||''),logPath='.local/mvp48/customer-web-'+(kind==='tests'?'full-tests':'build')+'.log';
  fs.writeFileSync(path.join(root,logPath),log);if(result.error)throw result.error;assert.deepEqual(sourceManifest(root),manifest,'Inputs changed during execution');
  const receipt={kind,command:['node',...args.map(arg=>path.isAbsolute(arg)?path.relative(root,arg).replaceAll('\\','/'):arg)],exitCode:result.status,signal:result.signal,logPath,logSha256:sha(log),timestamp:new Date().toISOString(),manifest};
  verifyReceipt(receipt,{kind,log,manifest});receipts.push(receipt);console.log(kind+' PASS');
 }
 fs.writeFileSync(evidence,JSON.stringify({status:'PASS',receipts},null,2)+'\n');
}catch(error){fs.writeFileSync(evidence,JSON.stringify({status:'FAIL',error:error.message})+'\n');throw error;}
