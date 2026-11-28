import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
export const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export function sourceManifest(root){
 const web='../web',walk=relative=>fs.readdirSync(path.join(root,relative),{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?walk(relative+'/'+entry.name):[relative+'/'+entry.name]);
 const files=[...walk(web+'/src'),...walk('tests/web'),...['package.json','package-lock.json','index.html','vite.config.js','tailwind.config.js','postcss.config.js'].map(file=>web+'/'+file),'tools/mvp48/customer-web-check-receipt.mjs','tools/mvp48/run-customer-web-checks.mjs','tools/mvp48/verify-customer-web.mjs'];
 return files.sort().map(file=>({file,sha256:sha(fs.readFileSync(path.join(root,file)))}));
}
export function verifyReceipt(receipt,{kind,log,manifest}){
 assert.equal(receipt.kind,kind);assert.equal(receipt.exitCode,0,'Execution must exit zero');assert.equal(receipt.signal,null);assert.equal(receipt.logSha256,sha(log),'Log changed after execution');assert.deepEqual(receipt.manifest,manifest,'Source/test/config changed after execution');
 if(kind==='tests'){
  const counts=[...log.matchAll(/^ℹ tests (\d+)\r?$/gm)],passes=[...log.matchAll(/^ℹ pass (\d+)\r?$/gm)],fails=[...log.matchAll(/^ℹ fail (\d+)\r?$/gm)];
  assert.equal(counts.length,1,'Exactly one test run required');assert.equal(passes.length,1);assert.equal(fails.length,1);assert.equal(Number(fails[0][1]),0);assert.ok(Number(counts[0][1])>=371);assert.equal(passes[0][1],counts[0][1]);
 }else{assert.equal(kind,'build');assert.equal([...log.matchAll(/✓ built in /g)].length,1,'Exactly one build required');}
 return receipt;
}
