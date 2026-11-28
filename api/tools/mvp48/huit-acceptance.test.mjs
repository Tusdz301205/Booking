import fs from 'node:fs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {verifyLinkedW01} from './huit-linked-proof.mjs';

// These unit probes validate the linked proof schema, not current source acceptance.
// Historical bytes remain data fixtures; the CLI source gate is checked separately.
const base='docs/beautybook-mvp48',fixture=JSON.parse(fs.readFileSync(base+'/evidence/huit-web-mobile.json','utf8'));
function run(change=value=>value){
 const calls=[],read=file=>file.endsWith('/huit-web-mobile.json')?JSON.stringify(change(structuredClone(fixture))):fs.readFileSync(file,'utf8');
 const sha=file=>createHash('sha256').update(read(file)).digest('hex');
 const result=verifyLinkedW01({read,hash:sha,verify:(file,hash)=>{calls.push(file);assert.equal(hash,fixture.sourceHashes[file]??sha(file));},pin:file=>({path:file,sha256:sha(file)})});
 return {calls,result};
}
test('linked-proof validator accepts its historical data fixture and checks all source-binding arguments',()=>{
 const {calls,result}=run();assert.equal(result.length,3);assert.equal(calls.length,11);for(const file of Object.keys(fixture.sourceHashes))assert.ok(calls.includes(file));
});
for(const [name,change,expected]of [
 ['missing-linked-proof',()=>{throw Error('TEST missing linked W01 proof');},/missing linked W01 proof/],
 ['wrong-linked-identity',value=>({...value,requirement:'HUIT-W02'}),/Missing actual linked W01 proof/],
 ['wrong-after-value',value=>{value.observations[1].actual.name='TEST wrong value';return value;},/W01 resource\/value mismatch/],
 ['wrong-cleanup-id',value=>({...value,sessionId:'00000000-0000-4000-8000-000000000000'}),/W01 cleanup resource binding differs/],
])test(name,()=>assert.throws(()=>run(change),expected));
test('historical CLI still rejects modified source instead of regenerating acceptance evidence',()=>{
 const result=spawnSync(process.execPath,['tools/mvp48/verify-huit-acceptance.mjs','--verify'],{encoding:'utf8',timeout:15000,windowsHide:true});assert.notEqual(result.status,0);assert.match(result.stderr,/Current evidence\/source differs/);
});
