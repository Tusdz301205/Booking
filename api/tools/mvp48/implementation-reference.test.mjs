import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {loadVerifierFunctions} from '../testing/load-exported-functions.mjs';
const {verifyEdges,verifyModelBlocks,verifyRouteRows,verifyUsecases}=await loadVerifierFunctions('tools/mvp48/verify-implementation-reference.mjs');
const b='docs/beautybook-mvp48/',r=JSON.parse(fs.readFileSync(b+'evidence/implementation-reference.json')),erd=fs.readFileSync(b+'ERD_MVP48.md','utf8').replace(/\r\n/g,'\n'),api=fs.readFileSync(b+'API_REFERENCE_MVP48.md','utf8').replace(/\r\n/g,'\n');
test('FK diagram rejects swapped/missing/duplicated physical references even when total remains115',()=>{verifyEdges(erd,r.foreignKeys,r.models);const lines=erd.split('\n'),indexes=lines.map((l,i)=>l.includes(' -->|')?i:-1).filter(i=>i>=0);lines[indexes[0]]=lines[indexes[1]];assert.throws(()=>verifyEdges(lines.join('\n'),r.foreignKeys,r.models));const wrong=structuredClone(r.foreignKeys);wrong[0].parent=wrong[1].parent;wrong[0].table=wrong[1].table;wrong[0].columns=wrong[1].columns;assert.throws(()=>verifyEdges(erd,wrong,r.models));});
test('model definitions must belong to the exact model block rather than appearing elsewhere',()=>{verifyModelBlocks(erd,r.models);const m=r.models.find(m=>m.name==='CustomerProfile'),needle='  '+m.fields.find(f=>f.name==='userId').definition;const start=erd.indexOf('\n## CustomerProfile\n'),end=erd.indexOf('\n## ',start+1);const section=erd.slice(start,end),bad=erd.slice(0,start)+section.replace(needle,needle.replace('userId','wrongUserId'))+erd.slice(end)+'\n'+needle;assert.throws(()=>verifyModelBlocks(bad,r.models));});
test('route source and DTO bindings must match the individual method/path row',()=>{verifyRouteRows(api,r.routes);const target=r.routes[0],row=api.split('\n').find(x=>x.startsWith('| '+target.method+' | `'+target.path+'` |')),bad=api.replace(row,row.replace(target.file+':'+target.line,'wrong-source.ts:1'));assert.throws(()=>verifyRouteRows(bad,r.routes));assert.throws(()=>verifyRouteRows(api+'\n'+row,r.routes));});
test('Usecase delivery requires actual linked ellipses and exact actor relationships, not only a flow table or matching counts',()=>{
 const doc=fs.readFileSync(b+'USECASES_MVP48.md','utf8').replace(/\r\n/g,'\n'),svg=fs.readFileSync(b+'diagrams/USECASES_MVP48.svg','utf8'),relations=JSON.parse(fs.readFileSync(b+'diagrams/USECASE_RELATIONS.json'));
 verifyUsecases(doc,svg,relations);
 assert.throws(()=>verifyUsecases(doc.replace('](diagrams/USECASES_MVP48.png)','](missing.png)'),svg,relations));
 assert.throws(()=>verifyUsecases(doc,svg.replace('data-usecase="UC03"><ellipse','data-usecase="UC03"><rect'),relations));
 assert.throws(()=>verifyUsecases(doc,svg.replace('id="Owner-UC03" data-actor="Owner"','id="Receptionist-UC03" data-actor="Receptionist"'),relations));
 const wrong=structuredClone(relations);wrong.usecases.find(u=>u.id==='UC03').actors=['Receptionist'];assert.throws(()=>verifyUsecases(doc,svg,wrong));
});
